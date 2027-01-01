import { browser } from 'wxt/browser';
import { CookieManager, type CookieChangeInfoLike } from '../src/core/cookie-manager';
import {
  extractHostnameFromUrl,
  extractRootDomainHint,
  findMatchingRule,
  matchesDomain,
  normalizeDomain,
} from '../src/core/matcher';
import {
  clearSessionStorageSnapshotsForRule,
  syncSessionStorageContentScripts,
} from '../src/core/session-storage-sync';
import { StorageManager } from '../src/core/storage';
import {
  clampTtlDays,
  type RuntimeMessage,
  type SiteRule,
  type TabSiteStatus,
} from '../src/core/types';

export default defineBackground(() => {
  const storage = new StorageManager();
  const cookieManager = new CookieManager({ storage });

  async function updateBadgeForTab(tabId: number, url?: string): Promise<void> {
    const actionApi = browser.action;
    if (!actionApi) return;

    const hostname = extractHostnameFromUrl(url);
    if (!hostname) {
      await actionApi.setBadgeText({ tabId, text: '' }).catch(() => {});
      return;
    }

    const [rules, tracked] = await Promise.all([
      storage.getRules(),
      storage.getTrackedCookies(),
    ]);
    const matchedRule = findMatchingRule(hostname, rules);
    if (!matchedRule) {
      await actionApi.setBadgeText({ tabId, text: '' }).catch(() => {});
      return;
    }

    const count = Object.values(tracked).filter((t) => t.ruleId === matchedRule.id).length;
    await actionApi.setBadgeBackgroundColor({ tabId, color: '#2563EB' }).catch(() => {});
    await actionApi
      .setBadgeText({ tabId, text: count > 0 ? String(count) : 'ON' })
      .catch(() => {});
  }

  async function refreshActiveTabBadge(): Promise<void> {
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      if (tabs[0]?.id) {
        await updateBadgeForTab(tabs[0].id, tabs[0].url);
      }
    } catch {
      // Ignore when no active window
    }
  }

  async function initialize(): Promise<void> {
    await cookieManager.pruneExpiredTrackedCookies();
    const [rules, settings] = await Promise.all([storage.getRules(), storage.getSettings()]);
    await syncSessionStorageContentScripts(rules, settings);
    await refreshActiveTabBadge();
  }

  // Lifecycle listeners
  browser.runtime.onInstalled.addListener(() => {
    void initialize();
  });

  browser.runtime.onStartup.addListener(() => {
    void initialize();
  });

  // Cookie change interceptor
  browser.cookies.onChanged.addListener((changeInfo) => {
    void cookieManager
      .handleCookieChanged(changeInfo as unknown as CookieChangeInfoLike)
      .then(() => refreshActiveTabBadge());
  });

  // Tab badge listeners
  browser.tabs.onActivated.addListener((activeInfo) => {
    void browser.tabs
      .get(activeInfo.tabId)
      .then((tab) => updateBadgeForTab(activeInfo.tabId, tab.url))
      .catch(() => {});
  });

  browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.url || changeInfo.status === 'complete') {
      void updateBadgeForTab(tabId, tab.url);
    }
  });

  // Message handler for Popup & Options UI
  browser.runtime.onMessage.addListener((rawMessage, _sender, sendResponse) => {
    const message = rawMessage as RuntimeMessage;

    const handle = async (): Promise<unknown> => {
      switch (message.type) {
        case 'GET_STATE': {
          await cookieManager.pruneExpiredTrackedCookies();
          const [settings, rules, trackedCookies] = await Promise.all([
            storage.getSettings(),
            storage.getRules(),
            storage.getTrackedCookies(),
          ]);
          return { ok: true, settings, rules, trackedCookies };
        }

        case 'GET_TAB_STATUS': {
          await cookieManager.pruneExpiredTrackedCookies();
          let targetUrl = message.url;
          if (!targetUrl) {
            const tabs = await browser.tabs.query({ active: true, currentWindow: true });
            targetUrl = tabs[0]?.url;
          }
          const hostname = extractHostnameFromUrl(targetUrl);
          const [rules, trackedCookies] = await Promise.all([
            storage.getRules(),
            storage.getTrackedCookies(),
          ]);

          if (!hostname) {
            const emptyStatus: TabSiteStatus = {
              hostname: null,
              suggestedRootDomain: null,
              matchedRule: null,
              persistedCookies: [],
            };
            return { ok: true, status: emptyStatus };
          }

          const matchedRule =
            findMatchingRule(hostname, rules) ??
            rules.find((r) => matchesDomain(hostname, r.domain, r.includeSubdomains)) ??
            null;

          const persistedCookies = matchedRule
            ? Object.values(trackedCookies).filter((t) => t.ruleId === matchedRule.id)
            : [];

          const status: TabSiteStatus = {
            hostname,
            suggestedRootDomain: extractRootDomainHint(hostname),
            matchedRule,
            persistedCookies,
          };
          return { ok: true, status };
        }

        case 'UPSERT_RULE': {
          const domain = normalizeDomain(message.rule.domain);
          if (!domain) {
            return { ok: false, error: 'INVALID_DOMAIN' };
          }

          const [rules, settings] = await Promise.all([
            storage.getRules(),
            storage.getSettings(),
          ]);
          const now = Date.now();
          const excludedCookies = Array.from(
            new Set(
              (message.rule.excludedCookies ?? [])
                .map((c) => c.trim())
                .filter(Boolean),
            ),
          );

          const existingIdx = message.rule.id
            ? rules.findIndex((r) => r.id === message.rule.id)
            : rules.findIndex((r) => r.domain === domain);

          let savedRule: SiteRule;
          if (existingIdx >= 0) {
            const prev = rules[existingIdx];
            savedRule = {
              ...prev,
              domain,
              enabled: message.rule.enabled,
              includeSubdomains: message.rule.includeSubdomains,
              ttlDays:
                message.rule.ttlDays !== undefined
                  ? clampTtlDays(message.rule.ttlDays)
                  : undefined,
              persistSessionStorage: message.rule.persistSessionStorage,
              excludedCookies,
              updatedAt: now,
            };
            rules[existingIdx] = savedRule;
          } else {
            savedRule = {
              id: crypto.randomUUID(),
              domain,
              enabled: message.rule.enabled,
              includeSubdomains: message.rule.includeSubdomains,
              ttlDays:
                message.rule.ttlDays !== undefined
                  ? clampTtlDays(message.rule.ttlDays)
                  : undefined,
              persistSessionStorage: message.rule.persistSessionStorage,
              excludedCookies,
              createdAt: now,
              updatedAt: now,
            };
            rules.unshift(savedRule);
          }

          await storage.saveRules(rules);

          if (savedRule.enabled) {
            await cookieManager.revertExcludedCookies(savedRule);
            await cookieManager.persistSiteCookies(savedRule, settings.defaultTtlDays);
            if (!savedRule.persistSessionStorage) {
              await clearSessionStorageSnapshotsForRule(savedRule);
            }
          } else {
            await cookieManager.revertSiteCookies(savedRule.id);
            await clearSessionStorageSnapshotsForRule(savedRule);
          }

          await syncSessionStorageContentScripts(rules, settings);
          await refreshActiveTabBadge();
          return { ok: true, rule: savedRule };
        }

        case 'TOGGLE_RULE': {
          const [rules, settings] = await Promise.all([
            storage.getRules(),
            storage.getSettings(),
          ]);
          const rule = rules.find((r) => r.id === message.id);
          if (!rule) return { ok: false, error: 'RULE_NOT_FOUND' };

          rule.enabled = message.enabled;
          rule.updatedAt = Date.now();
          await storage.saveRules(rules);

          if (rule.enabled) {
            await cookieManager.persistSiteCookies(rule, settings.defaultTtlDays);
          } else {
            await cookieManager.revertSiteCookies(rule.id);
            await clearSessionStorageSnapshotsForRule(rule);
          }

          await syncSessionStorageContentScripts(rules, settings);
          await refreshActiveTabBadge();
          return { ok: true, rule };
        }

        case 'DELETE_RULE': {
          const [rules, settings] = await Promise.all([
            storage.getRules(),
            storage.getSettings(),
          ]);
          const target = rules.find((r) => r.id === message.id);
          if (!target) return { ok: false, error: 'RULE_NOT_FOUND' };

          await cookieManager.revertSiteCookies(target.id);
          await clearSessionStorageSnapshotsForRule(target);

          const nextRules = rules.filter((r) => r.id !== message.id);
          await storage.saveRules(nextRules);
          await syncSessionStorageContentScripts(nextRules, settings);
          await refreshActiveTabBadge();
          return { ok: true };
        }

        case 'REFRESH_RULE': {
          const [rules, settings] = await Promise.all([
            storage.getRules(),
            storage.getSettings(),
          ]);
          const target = rules.find((r) => r.id === message.id);
          if (!target) return { ok: false, error: 'RULE_NOT_FOUND' };

          const count = await cookieManager.persistSiteCookies(target, settings.defaultTtlDays);
          await refreshActiveTabBadge();
          return { ok: true, count };
        }

        case 'REVERT_COOKIE': {
          const reverted = await cookieManager.revertCookieByKey(message.key);
          await refreshActiveTabBadge();
          return { ok: reverted };
        }

        case 'UPDATE_SETTINGS': {
          const nextSettings = await storage.saveSettings(message.settings);
          const rules = await storage.getRules();
          await syncSessionStorageContentScripts(rules, nextSettings);
          return { ok: true, settings: nextSettings };
        }

        case 'EXPORT_CONFIG': {
          const data = await storage.exportConfig();
          return { ok: true, data };
        }

        case 'IMPORT_CONFIG': {
          const prevRules = await storage.getRules();
          const result = await storage.importConfig(message.json, message.mode);

          // In replace mode, revert cookies from removed rules
          if (message.mode === 'replace') {
            const nextIds = new Set(result.rules.map((r) => r.id));
            for (const oldRule of prevRules) {
              if (!nextIds.has(oldRule.id)) {
                await cookieManager.revertSiteCookies(oldRule.id);
                await clearSessionStorageSnapshotsForRule(oldRule);
              }
            }
          }

          // Persist cookies for all enabled rules
          for (const rule of result.rules) {
            if (rule.enabled) {
              await cookieManager.persistSiteCookies(rule, result.settings.defaultTtlDays);
            } else {
              await cookieManager.revertSiteCookies(rule.id);
              await clearSessionStorageSnapshotsForRule(rule);
            }
          }

          await syncSessionStorageContentScripts(result.rules, result.settings);
          await refreshActiveTabBadge();
          return { ok: true, ...result };
        }

        default:
          return { ok: false, error: 'UNKNOWN_MESSAGE' };
      }
    };

    handle()
      .then((res) => sendResponse(res))
      .catch((err) => {
        console.error('[StaySigned] Message error:', err);
        sendResponse({ ok: false, error: err instanceof Error ? err.message : 'UNKNOWN_ERROR' });
      });

    return true;
  });
});
