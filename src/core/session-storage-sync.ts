import { browser } from 'wxt/browser';
import { buildMatchPatterns, extractHostnameFromUrl, matchesDomain } from './matcher';
import { SESSION_STORAGE_KEY, type GlobalSettings, type SiteRule } from './types';

const DYNAMIC_SCRIPT_ID = 'staysigned-session-storage-sync';

/**
 * Register or unregister the dynamic document_start content script so that
 * zero scripts are injected into websites that don't opt into sessionStorage sync.
 */
export async function syncSessionStorageContentScripts(
  rules: SiteRule[],
  settings: GlobalSettings,
): Promise<void> {
  const scripting = browser.scripting;
  if (!scripting?.registerContentScripts) return;

  const activeRules = rules.filter((r) => r.enabled && r.persistSessionStorage);

  try {
    const existing = await scripting.getRegisteredContentScripts({
      ids: [DYNAMIC_SCRIPT_ID],
    });
    if (existing.length > 0) {
      await scripting.unregisterContentScripts({ ids: [DYNAMIC_SCRIPT_ID] });
    }
  } catch {
    // Ignore if not yet registered
  }

  if (activeRules.length === 0) {
    return;
  }

  const matches = Array.from(new Set(activeRules.flatMap((rule) => buildMatchPatterns(rule))));
  if (matches.length === 0) return;

  try {
    await scripting.registerContentScripts([
      {
        id: DYNAMIC_SCRIPT_ID,
        js: ['session-sync.js'],
        matches,
        runAt: 'document_start',
        persistAcrossSessions: true,
      },
    ]);
  } catch (err) {
    console.warn('[StaySigned] Failed to register sessionStorage sync script:', err);
  }

  // Also ensure active tabs have their TTL config refreshed via storage (content script reads it)
  void settings;
}

/**
 * Clear the mirrored sessionStorage snapshot in localStorage on any open tabs matching `rule`.
 */
export async function clearSessionStorageSnapshotsForRule(rule: SiteRule): Promise<void> {
  if (!browser.tabs?.query || !browser.scripting?.executeScript) return;

  try {
    const tabs = await browser.tabs.query({});
    for (const tab of tabs) {
      if (!tab.id || !tab.url || tab.incognito) continue;
      const host = extractHostnameFromUrl(tab.url);
      if (!host || !matchesDomain(host, rule.domain, rule.includeSubdomains)) continue;

      await browser.scripting
        .executeScript({
          target: { tabId: tab.id },
          func: (storageKey: string) => {
            try {
              window.localStorage.removeItem(storageKey);
            } catch {
              // Ignore cross-origin or restricted storage frames
            }
          },
          args: [SESSION_STORAGE_KEY],
        })
        .catch(() => {
          // Tab might not be scriptable
        });
    }
  } catch (err) {
    console.warn('[StaySigned] Failed to clear sessionStorage snapshots:', err);
  }
}
