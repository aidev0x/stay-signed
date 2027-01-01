import { browser } from 'wxt/browser';
import type {
  ExportSchema,
  GlobalSettings,
  RuntimeMessage,
  SiteRule,
  TabSiteStatus,
  TrackedCookie,
} from '../core/types';

export interface FullStateResponse {
  ok: boolean;
  settings: GlobalSettings;
  rules: SiteRule[];
  trackedCookies: Record<string, TrackedCookie>;
  error?: string;
}

export async function sendMessage<T>(message: RuntimeMessage): Promise<T> {
  return (await browser.runtime.sendMessage(message)) as T;
}

export const extensionApi = {
  getState: () => sendMessage<FullStateResponse>({ type: 'GET_STATE' }),
  getTabStatus: (url?: string) =>
    sendMessage<{ ok: boolean; status: TabSiteStatus }>({ type: 'GET_TAB_STATUS', url }),
  upsertRule: (rule: Omit<SiteRule, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) =>
    sendMessage<{ ok: boolean; rule?: SiteRule; error?: string }>({ type: 'UPSERT_RULE', rule }),
  toggleRule: (id: string, enabled: boolean) =>
    sendMessage<{ ok: boolean; rule?: SiteRule; error?: string }>({
      type: 'TOGGLE_RULE',
      id,
      enabled,
    }),
  deleteRule: (id: string) =>
    sendMessage<{ ok: boolean; error?: string }>({ type: 'DELETE_RULE', id }),
  refreshRule: (id: string) =>
    sendMessage<{ ok: boolean; count?: number; error?: string }>({ type: 'REFRESH_RULE', id }),
  revertCookie: (key: string) =>
    sendMessage<{ ok: boolean }>({ type: 'REVERT_COOKIE', key }),
  updateSettings: (settings: Partial<GlobalSettings>) =>
    sendMessage<{ ok: boolean; settings?: GlobalSettings }>({
      type: 'UPDATE_SETTINGS',
      settings,
    }),
  exportConfig: () => sendMessage<{ ok: boolean; data: ExportSchema }>({ type: 'EXPORT_CONFIG' }),
  importConfig: (json: string, mode: 'merge' | 'replace') =>
    sendMessage<{
      ok: boolean;
      addedCount?: number;
      updatedCount?: number;
      error?: string;
    }>({ type: 'IMPORT_CONFIG', json, mode }),
};
