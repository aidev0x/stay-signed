import { describe, expect, it } from 'vitest';
import {
  CookieManager,
  type CookieLike,
  type CookiesApiLike,
  type CookieSetDetailsLike,
} from '../src/core/cookie-manager';
import { StorageManager, type StorageAreaLike } from '../src/core/storage';
import { buildCookieKey, type SiteRule } from '../src/core/types';

function createMemoryStorage(): StorageAreaLike {
  const map = new Map<string, unknown>();
  return {
    async get(keys) {
      if (!keys) return Object.fromEntries(map.entries());
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (map.has(k)) out[k] = map.get(k);
      }
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) {
        map.set(k, structuredClone(v));
      }
    },
  };
}

function createMockCookiesApi(initial: CookieLike[] = []) {
  const store = new Map<string, CookieLike>();
  const setCalls: CookieSetDetailsLike[] = [];

  for (const c of initial) {
    store.set(buildCookieKey(c), { ...c });
  }

  const api: CookiesApiLike = {
    async getAll() {
      return Array.from(store.values()).map((c) => ({ ...c }));
    },
    async get(details) {
      const name = String(details.name);
      const storeId = String(details.storeId ?? '0');
      const url = new URL(String(details.url));
      for (const c of store.values()) {
        if (
          c.name === name &&
          c.storeId === storeId &&
          c.domain.replace(/^\./, '') === url.hostname
        ) {
          return { ...c };
        }
      }
      return null;
    },
    async set(details) {
      setCalls.push(structuredClone(details));
      const url = new URL(details.url);
      const hostOnly = !details.domain;
      const domain = details.domain ?? url.hostname;
      const cookie: CookieLike = {
        name: details.name ?? '',
        value: details.value ?? '',
        domain,
        hostOnly,
        path: details.path ?? '/',
        secure: Boolean(details.secure),
        httpOnly: Boolean(details.httpOnly),
        sameSite: details.sameSite ?? 'lax',
        session: details.expirationDate === undefined,
        expirationDate: details.expirationDate,
        storeId: details.storeId ?? '0',
        partitionKey: details.partitionKey,
      };
      store.set(buildCookieKey(cookie), cookie);
      return { ...cookie };
    },
    async getAllCookieStores() {
      return [
        { id: '0', tabIds: [1] },
        { id: '1', tabIds: [2] },
      ];
    },
  };

  return { api, store, setCalls };
}

const FIXED_NOW = 1_700_000_000_000; // Unix seconds: 1700000000

const sampleRule: SiteRule = {
  id: 'rule-1',
  domain: 'example.com',
  enabled: true,
  includeSubdomains: true,
  persistSessionStorage: false,
  excludedCookies: ['csrf_token'],
  createdAt: FIXED_NOW,
  updatedAt: FIXED_NOW,
};

describe('CookieManager', () => {
  it('persists session cookies on matching sites with default 30-day TTL', async () => {
    const storage = new StorageManager(createMemoryStorage());
    await storage.saveRules([sampleRule]);

    const { api, setCalls } = createMockCookiesApi();
    const manager = new CookieManager({
      storage,
      cookiesApi: api,
      tabsApi: { async get(tabId) { return { incognito: tabId === 2 }; } },
      now: () => FIXED_NOW,
    });

    const sessionCookie: CookieLike = {
      name: 'JSESSIONID',
      value: 'abc123',
      domain: '.example.com',
      hostOnly: false,
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
      session: true,
      storeId: '0',
    };

    await manager.handleCookieChanged({
      removed: false,
      cause: 'explicit',
      cookie: sessionCookie,
    });

    expect(setCalls).toHaveLength(1);
    expect(setCalls[0].domain).toBe('.example.com');
    expect(setCalls[0].httpOnly).toBe(true);
    expect(setCalls[0].expirationDate).toBe(1_700_000_000 + 30 * 86400);

    const tracked = await storage.getTrackedCookies();
    expect(Object.keys(tracked)).toHaveLength(1);
  });

  it('omits domain attribute for hostOnly / __Host- cookies', async () => {
    const storage = new StorageManager(createMemoryStorage());
    await storage.saveRules([{ ...sampleRule, ttlDays: 7 }]);

    const { api, setCalls } = createMockCookiesApi();
    const manager = new CookieManager({
      storage,
      cookiesApi: api,
      now: () => FIXED_NOW,
    });

    const hostCookie: CookieLike = {
      name: '__Host-session',
      value: 'secret',
      domain: 'app.example.com',
      hostOnly: true,
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'strict',
      session: true,
      storeId: '0',
    };

    await manager.handleCookieChanged({
      removed: false,
      cause: 'explicit',
      cookie: hostCookie,
    });

    expect(setCalls).toHaveLength(1);
    expect(setCalls[0].domain).toBeUndefined();
    expect(setCalls[0].url).toBe('https://app.example.com/');
    expect(setCalls[0].expirationDate).toBe(1_700_000_000 + 7 * 86400);
  });

  it('ignores excluded cookies, non-matching domains, and incognito stores', async () => {
    const storage = new StorageManager(createMemoryStorage());
    await storage.saveRules([sampleRule]);

    const { api, setCalls } = createMockCookiesApi();
    const manager = new CookieManager({
      storage,
      cookiesApi: api,
      tabsApi: { async get(tabId) { return { incognito: tabId === 2 }; } },
      now: () => FIXED_NOW,
    });

    // Excluded cookie
    await manager.handleCookieChanged({
      removed: false,
      cause: 'explicit',
      cookie: {
        name: 'csrf_token',
        value: 'x',
        domain: 'example.com',
        hostOnly: true,
        path: '/',
        secure: true,
        httpOnly: false,
        sameSite: 'lax',
        session: true,
        storeId: '0',
      },
    });

    // Non-matching domain
    await manager.handleCookieChanged({
      removed: false,
      cause: 'explicit',
      cookie: {
        name: 'SID',
        value: 'y',
        domain: 'other.org',
        hostOnly: true,
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'lax',
        session: true,
        storeId: '0',
      },
    });

    // Incognito store
    await manager.handleCookieChanged({
      removed: false,
      cause: 'explicit',
      cookie: {
        name: 'SID',
        value: 'z',
        domain: 'example.com',
        hostOnly: true,
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'lax',
        session: true,
        storeId: '1',
      },
    });

    expect(setCalls).toHaveLength(0);
  });

  it('respects explicit logout without resurrecting cookie, and ignores overwrite removals', async () => {
    const storage = new StorageManager(createMemoryStorage());
    await storage.saveRules([sampleRule]);

    const { api, setCalls } = createMockCookiesApi();
    const manager = new CookieManager({
      storage,
      cookiesApi: api,
      now: () => FIXED_NOW,
    });

    const cookie: CookieLike = {
      name: 'SID',
      value: 'v1',
      domain: 'example.com',
      hostOnly: true,
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
      session: true,
      storeId: '0',
    };

    await manager.handleCookieChanged({ removed: false, cause: 'explicit', cookie });
    expect(Object.keys(await storage.getTrackedCookies())).toHaveLength(1);

    // Wait a microtask so inFlight guard clears
    await Promise.resolve();

    // Overwrite removal should NOT remove tracking
    await manager.handleCookieChanged({ removed: true, cause: 'overwrite', cookie });
    expect(Object.keys(await storage.getTrackedCookies())).toHaveLength(1);

    // Explicit logout removal SHOULD untrack and NOT call cookies.set again
    await manager.handleCookieChanged({ removed: true, cause: 'explicit', cookie });
    expect(Object.keys(await storage.getTrackedCookies())).toHaveLength(0);
    expect(setCalls).toHaveLength(1);
  });

  it('reverts tracked cookies back to session cookies when disabling/deleting a site', async () => {
    const storage = new StorageManager(createMemoryStorage());
    await storage.saveRules([sampleRule]);

    const existingSession: CookieLike = {
      name: 'PHPSESSID',
      value: 'php123',
      domain: 'app.example.com',
      hostOnly: true,
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
      session: true,
      storeId: '0',
    };

    const { api, setCalls } = createMockCookiesApi([existingSession]);
    const manager = new CookieManager({
      storage,
      cookiesApi: api,
      now: () => FIXED_NOW,
    });

    const persistedCount = await manager.persistSiteCookies(sampleRule, 30);
    expect(persistedCount).toBe(1);
    expect(setCalls[0].expirationDate).toBe(1_700_000_000 + 30 * 86400);

    await Promise.resolve();

    const revertedCount = await manager.revertSiteCookies(sampleRule.id);
    expect(revertedCount).toBe(1);
    expect(setCalls).toHaveLength(2);
    expect(setCalls[1].expirationDate).toBeUndefined();
    expect(Object.keys(await storage.getTrackedCookies())).toHaveLength(0);
  });
});
