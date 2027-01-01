import { browser } from 'wxt/browser';
import { findMatchingRule } from '../src/core/matcher';
import { STORAGE_KEYS } from '../src/core/storage';
import {
  clampTtlDays,
  DEFAULT_SETTINGS,
  SESSION_STORAGE_KEY,
  type GlobalSettings,
  type SiteRule,
} from '../src/core/types';

interface SessionSnapshot {
  version: 1;
  expiresAt: number;
  entries: Record<string, string>;
}

/**
 * Dynamically registered at `document_start` ONLY for websites where
 * the user explicitly enabled `persistSessionStorage: true`.
 */
export default defineUnlistedScript(() => {
  // 1. Synchronous hydration BEFORE any page scripts run
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (raw) {
      const snapshot = JSON.parse(raw) as Partial<SessionSnapshot>;
      if (
        snapshot &&
        snapshot.version === 1 &&
        typeof snapshot.expiresAt === 'number' &&
        snapshot.entries &&
        typeof snapshot.entries === 'object'
      ) {
        if (Date.now() > snapshot.expiresAt) {
          window.localStorage.removeItem(SESSION_STORAGE_KEY);
        } else if (window.sessionStorage.length === 0) {
          for (const [k, v] of Object.entries(snapshot.entries)) {
            if (typeof v === 'string') {
              window.sessionStorage.setItem(k, v);
            }
          }
        }
      }
    }
  } catch {
    // Ignore restricted storage environments (sandboxed iframes, private mode limits)
  }

  // 2. Load effective rule & TTL asynchronously, then mirror changes back
  let activeTtlDays = DEFAULT_SETTINGS.defaultTtlDays;
  let syncActive = true;
  let lastSerialized = '';

  const readCurrentSessionEntries = (): Record<string, string> => {
    const entries: Record<string, string> = {};
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const key = window.sessionStorage.key(i);
      if (key !== null) {
        const value = window.sessionStorage.getItem(key);
        if (value !== null) {
          entries[key] = value;
        }
      }
    }
    return entries;
  };

  const flushSnapshot = (): void => {
    if (!syncActive) return;
    try {
      const entries = readCurrentSessionEntries();
      const serialized = JSON.stringify(entries);
      if (serialized === lastSerialized) return;
      lastSerialized = serialized;

      if (Object.keys(entries).length === 0) {
        // User or app cleared sessionStorage (e.g. logout): remove snapshot so we don't resurrect it
        window.localStorage.removeItem(SESSION_STORAGE_KEY);
        return;
      }

      const snapshot: SessionSnapshot = {
        version: 1,
        expiresAt: Date.now() + activeTtlDays * 86400 * 1000,
        entries,
      };
      window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore quota or restricted storage errors
    }
  };

  const verifyRuleAndConfigure = async (): Promise<void> => {
    try {
      const res = await browser.storage.local.get([STORAGE_KEYS.RULES, STORAGE_KEYS.SETTINGS]);
      const rules = Array.isArray(res[STORAGE_KEYS.RULES])
        ? (res[STORAGE_KEYS.RULES] as SiteRule[])
        : [];
      const settings = (res[STORAGE_KEYS.SETTINGS] ?? DEFAULT_SETTINGS) as GlobalSettings;

      const matched = findMatchingRule(window.location.hostname, rules);
      if (!matched || !matched.enabled || !matched.persistSessionStorage) {
        syncActive = false;
        window.localStorage.removeItem(SESSION_STORAGE_KEY);
        return;
      }

      activeTtlDays = clampTtlDays(matched.ttlDays ?? settings.defaultTtlDays);
      syncActive = true;
      flushSnapshot();
    } catch {
      // Extension context may be invalidated during reload
    }
  };

  void verifyRuleAndConfigure();

  window.addEventListener('pagehide', flushSnapshot);
  window.addEventListener('beforeunload', flushSnapshot);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushSnapshot();
    }
  });

  const timer = window.setInterval(() => {
    if (!syncActive) {
      window.clearInterval(timer);
      return;
    }
    if (document.visibilityState === 'visible') {
      flushSnapshot();
    }
  }, 3000);
});
