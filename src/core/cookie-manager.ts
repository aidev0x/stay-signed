import { browser } from 'wxt/browser';
import {
  buildCookieKey,
  buildCookieUrl,
  clampTtlDays,
  type CookiePartitionKey,
  type SiteRule,
  type TrackedCookie,
} from './types';
import { findMatchingRule, isCookieExcluded, matchesDomain } from './matcher';
import type { StorageManager } from './storage';

export interface CookieLike {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string;
  session: boolean;
  expirationDate?: number;
  storeId: string;
  partitionKey?: CookiePartitionKey;
}

export interface CookieChangeInfoLike {
  removed: boolean;
  cookie: CookieLike;
  cause: string;
}

export interface CookieSetDetailsLike {
  url: string;
  name?: string;
  value?: string;
  domain?: string;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: string;
  expirationDate?: number;
  storeId?: string;
  partitionKey?: CookiePartitionKey;
}

export interface CookiesApiLike {
  getAll(details: Record<string, unknown>): Promise<CookieLike[]>;
  get(details: Record<string, unknown>): Promise<CookieLike | null>;
  set(details: CookieSetDetailsLike): Promise<CookieLike | null>;
  getAllCookieStores(): Promise<Array<{ id: string; tabIds: number[] }>>;
}

export interface TabsApiLike {
  get(tabId: number): Promise<{ incognito?: boolean }>;
}

const VALID_SAME_SITE = new Set(['no_restriction', 'lax', 'strict', 'unspecified']);

export class CookieManager {
  private readonly cookiesApi: CookiesApiLike;
  private readonly tabsApi?: TabsApiLike;
  private readonly storage: StorageManager;
  private readonly now: () => number;
  private readonly inFlightKeys = new Set<string>();
  private readonly incognitoStoreCache = new Map<string, boolean>();

  constructor(options: {
    storage: StorageManager;
    cookiesApi?: CookiesApiLike;
    tabsApi?: TabsApiLike;
    now?: () => number;
  }) {
    this.storage = options.storage;
    this.cookiesApi = options.cookiesApi ?? (browser?.cookies as unknown as CookiesApiLike);
    this.tabsApi = options.tabsApi ?? (browser?.tabs as unknown as TabsApiLike | undefined);
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * Determine if a cookie store belongs to an incognito/private window.
   */
  async isIncognitoStore(storeId: string): Promise<boolean> {
    if (!storeId || storeId === '0' || storeId === 'firefox-default') {
      return false;
    }
    if (storeId === 'firefox-private') {
      return true;
    }
    if (this.incognitoStoreCache.has(storeId)) {
      return this.incognitoStoreCache.get(storeId)!;
    }

    try {
      const stores = await this.cookiesApi.getAllCookieStores();
      const target = stores.find((s) => s.id === storeId);
      if (target && target.tabIds.length > 0 && this.tabsApi) {
        const tab = await this.tabsApi.get(target.tabIds[0]);
        const isIncog = Boolean(tab?.incognito);
        this.incognitoStoreCache.set(storeId, isIncog);
        return isIncog;
      }
    } catch {
      // Fall through to conservative check
    }

    // In Chromium, default store is "0" and incognito store is typically "1"
    return storeId === '1';
  }

  private buildSetDetails(
    cookie: CookieLike,
    expirationDate?: number,
  ): CookieSetDetailsLike {
    const details: CookieSetDetailsLike = {
      url: buildCookieUrl(cookie),
      name: cookie.name,
      value: cookie.value,
      path: cookie.path || '/',
      secure: cookie.secure,
      httpOnly: cookie.httpOnly,
      storeId: cookie.storeId,
    };

    // Critical: never pass `domain` for hostOnly cookies (especially `__Host-` prefixed cookies)
    if (!cookie.hostOnly) {
      details.domain = cookie.domain;
    }

    if (VALID_SAME_SITE.has(cookie.sameSite)) {
      details.sameSite = cookie.sameSite;
    }

    if (expirationDate !== undefined) {
      details.expirationDate = expirationDate;
    }

    if (cookie.partitionKey) {
      details.partitionKey = cookie.partitionKey;
    }

    return details;
  }

  /**
   * Persist a single cookie with the rule's TTL (or global default TTL).
   */
  async persistCookie(
    cookie: CookieLike,
    rule: SiteRule,
    defaultTtlDays: number,
  ): Promise<TrackedCookie | null> {
    if (await this.isIncognitoStore(cookie.storeId)) {
      return null;
    }

    const ttlDays = clampTtlDays(rule.ttlDays ?? defaultTtlDays);
    const nowMs = this.now();
    const expiresAt = Math.floor(nowMs / 1000) + ttlDays * 86400;
    const key = buildCookieKey(cookie);

    this.inFlightKeys.add(key);
    try {
      const details = this.buildSetDetails(cookie, expiresAt);
      const result = await this.cookiesApi.set(details);
      if (!result) return null;

      const trackedEntry: TrackedCookie = {
        key,
        storeId: cookie.storeId,
        name: cookie.name,
        domain: cookie.domain,
        path: cookie.path || '/',
        hostOnly: cookie.hostOnly,
        secure: cookie.secure,
        partitionKey: cookie.partitionKey,
        ruleId: rule.id,
        persistedAt: nowMs,
        expiresAt,
      };

      const tracked = await this.storage.getTrackedCookies();
      tracked[key] = trackedEntry;
      await this.storage.saveTrackedCookies(tracked);
      return trackedEntry;
    } catch (err) {
      console.warn('[StaySigned] Failed to persist cookie:', cookie.name, cookie.domain, err);
      return null;
    } finally {
      // Keep inFlight guard briefly for async onChanged callbacks triggered by cookies.set
      queueMicrotask(() => {
        this.inFlightKeys.delete(key);
      });
    }
  }

  /**
   * Scan and persist all existing session cookies (and refresh already-tracked cookies) for a rule.
   */
  async persistSiteCookies(rule: SiteRule, defaultTtlDays: number): Promise<number> {
    if (!rule.enabled) return 0;

    const allCookies = await this.cookiesApi.getAll({});
    const tracked = await this.storage.getTrackedCookies();
    let count = 0;

    for (const cookie of allCookies) {
      if (await this.isIncognitoStore(cookie.storeId)) continue;
      if (!matchesDomain(cookie.domain, rule.domain, rule.includeSubdomains)) continue;
      if (isCookieExcluded(cookie.name, rule)) continue;

      const key = buildCookieKey(cookie);
      const isAlreadyTracked = tracked[key]?.ruleId === rule.id;

      if (cookie.session || isAlreadyTracked) {
        const persisted = await this.persistCookie(cookie, rule, defaultTtlDays);
        if (persisted) count += 1;
      }
    }

    return count;
  }

  /**
   * Revert a single tracked cookie back into a session cookie (omitting expirationDate).
   */
  async revertCookieByKey(key: string): Promise<boolean> {
    const tracked = await this.storage.getTrackedCookies();
    const entry = tracked[key];
    if (!entry) return false;

    const getDetails: Record<string, unknown> = {
      url: buildCookieUrl(entry),
      name: entry.name,
      storeId: entry.storeId,
    };
    if (entry.partitionKey) {
      getDetails.partitionKey = entry.partitionKey;
    }

    this.inFlightKeys.add(key);
    try {
      const current = await this.cookiesApi.get(getDetails);
      if (current) {
        // Omitting expirationDate converts the cookie back to a session cookie
        const setDetails = this.buildSetDetails(current, undefined);
        await this.cookiesApi.set(setDetails);
      }
      delete tracked[key];
      await this.storage.saveTrackedCookies(tracked);
      return true;
    } catch (err) {
      console.warn('[StaySigned] Failed to revert cookie:', entry.name, entry.domain, err);
      return false;
    } finally {
      queueMicrotask(() => {
        this.inFlightKeys.delete(key);
      });
    }
  }

  /**
   * Revert all tracked cookies belonging to a given ruleId back to session cookies.
   */
  async revertSiteCookies(ruleId: string): Promise<number> {
    const tracked = await this.storage.getTrackedCookies();
    const keys = Object.values(tracked)
      .filter((item) => item.ruleId === ruleId)
      .map((item) => item.key);

    let reverted = 0;
    for (const key of keys) {
      const ok = await this.revertCookieByKey(key);
      if (ok) reverted += 1;
    }
    return reverted;
  }

  /**
   * Revert any tracked cookies for a rule that are now listed in `excludedCookies`.
   */
  async revertExcludedCookies(rule: SiteRule): Promise<number> {
    const tracked = await this.storage.getTrackedCookies();
    const keys = Object.values(tracked)
      .filter((item) => item.ruleId === rule.id && isCookieExcluded(item.name, rule))
      .map((item) => item.key);

    let reverted = 0;
    for (const key of keys) {
      const ok = await this.revertCookieByKey(key);
      if (ok) reverted += 1;
    }
    return reverted;
  }

  /**
   * Remove stale entries from trackedCookies that no longer exist in the browser.
   */
  async pruneExpiredTrackedCookies(): Promise<void> {
    const tracked = await this.storage.getTrackedCookies();
    const nowSec = Math.floor(this.now() / 1000);
    let dirty = false;

    for (const [key, entry] of Object.entries(tracked)) {
      if (entry.expiresAt <= nowSec) {
        delete tracked[key];
        dirty = true;
      }
    }

    if (dirty) {
      await this.storage.saveTrackedCookies(tracked);
    }
  }

  /**
   * Main handler for `browser.cookies.onChanged`.
   */
  async handleCookieChanged(changeInfo: CookieChangeInfoLike): Promise<void> {
    const { cookie, removed, cause } = changeInfo;
    if (await this.isIncognitoStore(cookie.storeId)) {
      return;
    }

    const key = buildCookieKey(cookie);
    if (this.inFlightKeys.has(key)) {
      return;
    }

    if (removed) {
      // Do not remove tracking on 'overwrite' since an immediate set follows
      if (cause === 'overwrite') return;

      // Explicit logout / expiration / eviction: clean up tracking and NEVER resurrect
      const tracked = await this.storage.getTrackedCookies();
      if (tracked[key]) {
        delete tracked[key];
        await this.storage.saveTrackedCookies(tracked);
      }
      return;
    }

    // Only intercept session cookies
    if (!cookie.session) {
      return;
    }

    const [rules, settings] = await Promise.all([
      this.storage.getRules(),
      this.storage.getSettings(),
    ]);

    const matchedRule = findMatchingRule(cookie.domain, rules, cookie.name);
    if (!matchedRule) {
      return;
    }

    await this.persistCookie(cookie, matchedRule, settings.defaultTtlDays);
  }
}
