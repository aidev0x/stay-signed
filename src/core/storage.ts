import { browser } from 'wxt/browser';
import {
  clampTtlDays,
  DEFAULT_SETTINGS,
  type ExportSchema,
  type GlobalSettings,
  type SiteRule,
  type TrackedCookie,
} from './types';
import { normalizeDomain } from './matcher';

export const STORAGE_KEYS = {
  SETTINGS: 'staysigned_settings',
  RULES: 'staysigned_rules',
  TRACKED: 'staysigned_tracked_cookies',
} as const;

export interface StorageAreaLike {
  get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export class StorageManager {
  private readonly area: StorageAreaLike;

  constructor(area?: StorageAreaLike) {
    this.area = area ?? (browser.storage.local as unknown as StorageAreaLike);
  }

  async getSettings(): Promise<GlobalSettings> {
    const res = await this.area.get(STORAGE_KEYS.SETTINGS);
    const raw = res[STORAGE_KEYS.SETTINGS] as Partial<GlobalSettings> | undefined;
    return {
      defaultTtlDays: clampTtlDays(raw?.defaultTtlDays ?? DEFAULT_SETTINGS.defaultTtlDays),
      language:
        raw?.language === 'en' || raw?.language === 'zh_CN' || raw?.language === 'auto'
          ? raw.language
          : DEFAULT_SETTINGS.language,
    };
  }

  async saveSettings(partial: Partial<GlobalSettings>): Promise<GlobalSettings> {
    const current = await this.getSettings();
    const next: GlobalSettings = {
      defaultTtlDays:
        partial.defaultTtlDays !== undefined
          ? clampTtlDays(partial.defaultTtlDays)
          : current.defaultTtlDays,
      language: partial.language ?? current.language,
    };
    await this.area.set({ [STORAGE_KEYS.SETTINGS]: next });
    return next;
  }

  async getRules(): Promise<SiteRule[]> {
    const res = await this.area.get(STORAGE_KEYS.RULES);
    const raw = res[STORAGE_KEYS.RULES];
    if (!Array.isArray(raw)) return [];
    return raw as SiteRule[];
  }

  async saveRules(rules: SiteRule[]): Promise<void> {
    await this.area.set({ [STORAGE_KEYS.RULES]: rules });
  }

  async getTrackedCookies(): Promise<Record<string, TrackedCookie>> {
    const res = await this.area.get(STORAGE_KEYS.TRACKED);
    const raw = res[STORAGE_KEYS.TRACKED];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return raw as Record<string, TrackedCookie>;
  }

  async saveTrackedCookies(tracked: Record<string, TrackedCookie>): Promise<void> {
    await this.area.set({ [STORAGE_KEYS.TRACKED]: tracked });
  }

  async exportConfig(): Promise<ExportSchema> {
    const [settings, rules] = await Promise.all([this.getSettings(), this.getRules()]);
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      settings,
      rules,
    };
  }

  async importConfig(
    rawJson: string,
    mode: 'merge' | 'replace',
  ): Promise<{
    settings: GlobalSettings;
    rules: SiteRule[];
    addedCount: number;
    updatedCount: number;
  }> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      throw new Error('INVALID_JSON');
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('INVALID_SCHEMA');
    }

    const obj = parsed as Record<string, unknown>;
    if (obj.version !== 1 || !Array.isArray(obj.rules)) {
      throw new Error('INVALID_SCHEMA');
    }

    const incomingSettings = (obj.settings ?? {}) as Partial<GlobalSettings>;
    const nextSettings = await this.saveSettings({
      defaultTtlDays:
        typeof incomingSettings.defaultTtlDays === 'number'
          ? clampTtlDays(incomingSettings.defaultTtlDays)
          : undefined,
      language:
        incomingSettings.language === 'en' ||
        incomingSettings.language === 'zh_CN' ||
        incomingSettings.language === 'auto'
          ? incomingSettings.language
          : undefined,
    });

    const now = Date.now();
    const sanitizedIncoming: SiteRule[] = [];
    const seenDomains = new Set<string>();

    for (const item of obj.rules) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const domain = typeof r.domain === 'string' ? normalizeDomain(r.domain) : null;
      if (!domain || seenDomains.has(domain)) continue;
      seenDomains.add(domain);

      sanitizedIncoming.push({
        id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : crypto.randomUUID(),
        domain,
        enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
        includeSubdomains: typeof r.includeSubdomains === 'boolean' ? r.includeSubdomains : true,
        ttlDays: typeof r.ttlDays === 'number' ? clampTtlDays(r.ttlDays) : undefined,
        persistSessionStorage:
          typeof r.persistSessionStorage === 'boolean' ? r.persistSessionStorage : false,
        excludedCookies: Array.isArray(r.excludedCookies)
          ? r.excludedCookies
              .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
              .map((c) => c.trim())
          : [],
        createdAt: typeof r.createdAt === 'number' ? r.createdAt : now,
        updatedAt: now,
      });
    }

    let finalRules: SiteRule[];
    let addedCount = 0;
    let updatedCount = 0;

    if (mode === 'replace') {
      finalRules = sanitizedIncoming;
      addedCount = sanitizedIncoming.length;
    } else {
      const existing = await this.getRules();
      const byDomain = new Map(existing.map((r) => [r.domain, r]));
      for (const incoming of sanitizedIncoming) {
        const prev = byDomain.get(incoming.domain);
        if (prev) {
          byDomain.set(incoming.domain, {
            ...incoming,
            id: prev.id,
            createdAt: prev.createdAt,
            updatedAt: now,
          });
          updatedCount += 1;
        } else {
          byDomain.set(incoming.domain, incoming);
          addedCount += 1;
        }
      }
      finalRules = Array.from(byDomain.values());
    }

    await this.saveRules(finalRules);
    return {
      settings: nextSettings,
      rules: finalRules,
      addedCount,
      updatedCount,
    };
  }
}
