export type LanguageSetting = 'auto' | 'en' | 'zh_CN';

export interface GlobalSettings {
  defaultTtlDays: number;
  language: LanguageSetting;
}

export interface SiteRule {
  id: string;
  domain: string;
  enabled: boolean;
  includeSubdomains: boolean;
  ttlDays?: number;
  persistSessionStorage: boolean;
  excludedCookies: string[];
  createdAt: number;
  updatedAt: number;
}

export interface CookiePartitionKey {
  topLevelSite?: string;
  hasCrossSiteAncestor?: boolean;
}

export interface TrackedCookie {
  key: string;
  storeId: string;
  name: string;
  domain: string;
  path: string;
  hostOnly: boolean;
  secure: boolean;
  partitionKey?: CookiePartitionKey;
  ruleId: string;
  persistedAt: number;
  expiresAt: number;
}

export interface ExportSchema {
  version: 1;
  exportedAt: string;
  settings: GlobalSettings;
  rules: SiteRule[];
}

export interface TabSiteStatus {
  hostname: string | null;
  suggestedRootDomain: string | null;
  matchedRule: SiteRule | null;
  persistedCookies: TrackedCookie[];
}

export const DEFAULT_SETTINGS: GlobalSettings = {
  defaultTtlDays: 30,
  language: 'auto',
};

export const MIN_TTL_DAYS = 1;
export const MAX_TTL_DAYS = 3650;

export const SESSION_STORAGE_KEY = '__staysigned_ss_v1__';

export function clampTtlDays(days: number): number {
  if (!Number.isFinite(days)) return DEFAULT_SETTINGS.defaultTtlDays;
  return Math.max(MIN_TTL_DAYS, Math.min(MAX_TTL_DAYS, Math.round(days)));
}

export function buildCookieKey(cookie: {
  storeId?: string;
  domain: string;
  path?: string;
  name: string;
  partitionKey?: CookiePartitionKey;
}): string {
  const store = cookie.storeId ?? '0';
  const path = cookie.path || '/';
  const partition = cookie.partitionKey?.topLevelSite ?? '';
  return `${store}|${cookie.domain.toLowerCase()}|${path}|${cookie.name}|${partition}`;
}

export function buildCookieUrl(cookie: {
  domain: string;
  path?: string;
  secure: boolean;
}): string {
  const protocol = cookie.secure ? 'https' : 'http';
  const host = cookie.domain.replace(/^\./, '');
  const path = cookie.path && cookie.path.startsWith('/') ? cookie.path : '/';
  return `${protocol}://${host}${path}`;
}

export type RuntimeMessage =
  | { type: 'GET_STATE' }
  | { type: 'GET_TAB_STATUS'; url?: string }
  | { type: 'UPSERT_RULE'; rule: Omit<SiteRule, 'id' | 'createdAt' | 'updatedAt'> & { id?: string } }
  | { type: 'TOGGLE_RULE'; id: string; enabled: boolean }
  | { type: 'DELETE_RULE'; id: string }
  | { type: 'REFRESH_RULE'; id: string }
  | { type: 'REVERT_COOKIE'; key: string }
  | { type: 'UPDATE_SETTINGS'; settings: Partial<GlobalSettings> }
  | { type: 'IMPORT_CONFIG'; json: string; mode: 'merge' | 'replace' }
  | { type: 'EXPORT_CONFIG' };
