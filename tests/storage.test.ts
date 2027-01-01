import { describe, expect, it } from 'vitest';
import { StorageManager, type StorageAreaLike } from '../src/core/storage';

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

describe('StorageManager import/export', () => {
  it('exports and imports config in merge and replace modes', async () => {
    const storage = new StorageManager(createMemoryStorage());
    await storage.saveSettings({ defaultTtlDays: 45, language: 'zh_CN' });
    await storage.saveRules([
      {
        id: 'r1',
        domain: 'example.com',
        enabled: true,
        includeSubdomains: true,
        persistSessionStorage: false,
        excludedCookies: [],
        createdAt: 100,
        updatedAt: 100,
      },
    ]);

    const exported = await storage.exportConfig();
    expect(exported.version).toBe(1);
    expect(exported.settings.defaultTtlDays).toBe(45);
    expect(exported.rules).toHaveLength(1);

    // Import into a second storage in merge mode
    const storage2 = new StorageManager(createMemoryStorage());
    await storage2.saveRules([
      {
        id: 'existing-id',
        domain: 'existing.com',
        enabled: true,
        includeSubdomains: false,
        persistSessionStorage: false,
        excludedCookies: [],
        createdAt: 50,
        updatedAt: 50,
      },
    ]);

    const mergeRes = await storage2.importConfig(JSON.stringify(exported), 'merge');
    expect(mergeRes.addedCount).toBe(1);
    expect(mergeRes.updatedCount).toBe(0);
    expect(mergeRes.rules).toHaveLength(2);

    const replaceRes = await storage2.importConfig(JSON.stringify(exported), 'replace');
    expect(replaceRes.rules).toHaveLength(1);
    expect(replaceRes.rules[0].domain).toBe('example.com');
  });

  it('rejects malformed JSON and invalid schemas', async () => {
    const storage = new StorageManager(createMemoryStorage());
    await expect(storage.importConfig('not json', 'merge')).rejects.toThrow('INVALID_JSON');
    await expect(storage.importConfig('{"version": 2}', 'merge')).rejects.toThrow('INVALID_SCHEMA');
  });
});
