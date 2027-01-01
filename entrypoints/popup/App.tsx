import { useCallback, useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  RefreshCw,
  Settings,
  Trash2,
} from 'lucide-react';
import { getAppVersion, GITHUB_REPO_URL } from '../../src/core/meta';
import {
  DEFAULT_SETTINGS,
  type GlobalSettings,
  type SiteRule,
  type TabSiteStatus,
  type TrackedCookie,
} from '../../src/core/types';
import { formatTimestamp, useI18n } from '../../src/i18n';
import { extensionApi } from '../../src/ui/api';

export default function App() {
  const [settings, setSettings] = useState<GlobalSettings>(DEFAULT_SETTINGS);
  const [rules, setRules] = useState<SiteRule[]>([]);
  const [trackedCookies, setTrackedCookies] = useState<Record<string, TrackedCookie>>({});
  const [tabStatus, setTabStatus] = useState<TabSiteStatus | null>(null);
  const [domainScope, setDomainScope] = useState<'root' | 'exact'>('root');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const { locale, t } = useI18n(settings.language);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2200);
  }, []);

  const loadAll = useCallback(async () => {
    const [stateRes, tabRes] = await Promise.all([
      extensionApi.getState(),
      extensionApi.getTabStatus(),
    ]);
    if (stateRes.ok) {
      setSettings(stateRes.settings);
      setRules(stateRes.rules);
      setTrackedCookies(stateRes.trackedCookies);
    }
    if (tabRes.ok) {
      setTabStatus(tabRes.status);
      if (!tabRes.status.suggestedRootDomain) {
        setDomainScope('exact');
      }
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleEnableCurrentSite = async () => {
    if (!tabStatus?.hostname) return;
    setBusy(true);
    try {
      const targetDomain =
        domainScope === 'root' && tabStatus.suggestedRootDomain
          ? tabStatus.suggestedRootDomain
          : tabStatus.hostname;

      await extensionApi.upsertRule({
        domain: targetDomain,
        enabled: true,
        includeSubdomains: domainScope === 'root',
        persistSessionStorage: false,
        excludedCookies: [],
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRule = async (rule: SiteRule) => {
    setBusy(true);
    try {
      await extensionApi.toggleRule(rule.id, !rule.enabled);
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshRule = async (rule: SiteRule) => {
    setBusy(true);
    try {
      const res = await extensionApi.refreshRule(rule.id);
      await loadAll();
      if (res.ok) {
        showToast(t('refreshSuccess', { count: res.count ?? 0 }));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRule = async (rule: SiteRule) => {
    setBusy(true);
    try {
      await extensionApi.deleteRule(rule.id);
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const openOptions = () => {
    void browser.runtime.openOptionsPage();
  };

  const matchedRule = tabStatus?.matchedRule ?? null;
  const persistedList = tabStatus?.persistedCookies ?? [];
  const latestExpiry =
    persistedList.length > 0
      ? Math.max(...persistedList.map((c) => c.expiresAt))
      : null;

  const cookieCountByRule = Object.values(trackedCookies).reduce<Record<string, number>>(
    (acc, c) => {
      acc[c.ruleId] = (acc[c.ruleId] ?? 0) + 1;
      return acc;
    },
    {},
  );

  return (
    <div className="w-[360px] bg-slate-50 text-slate-900 select-none">
      {/* Header */}
      <header className="flex items-center justify-between bg-gradient-to-r from-blue-600 to-indigo-600 px-4 py-3 text-white">
        <div className="flex items-center gap-2.5">
          <img
            src="/icon/96.png"
            alt="StaySigned"
            className="h-8 w-8 rounded-lg shadow-xs ring-1 ring-white/25"
          />
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-sm font-semibold leading-tight">{t('appName')}</h1>
              <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-medium leading-none text-white">
                v{getAppVersion()}
              </span>
            </div>
            <p className="text-[11px] text-blue-100">
              {t('defaultTtlLabel', { days: settings.defaultTtlDays })}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openOptions}
          className="flex items-center gap-1 rounded-md bg-white/15 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/25 cursor-pointer"
        >
          <Settings className="h-3.5 w-3.5" />
          {t('openSettings')}
        </button>
      </header>

      {/* Toast */}
      {toast && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-1.5 text-xs font-medium text-emerald-700 flex items-center gap-1.5">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <main className="p-3.5 space-y-3.5">
        {/* Current Site Card */}
        <section className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {t('currentSite')}
            </span>
            {matchedRule && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  matchedRule.enabled
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    matchedRule.enabled ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                {matchedRule.enabled ? t('statusActive') : t('statusPaused')}
              </span>
            )}
          </div>

          {!tabStatus?.hostname ? (
            <p className="text-xs text-slate-500 py-1">{t('unsupportedPage')}</p>
          ) : matchedRule ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {tabStatus.hostname}
                  </p>
                  <p className="text-xs text-slate-500">
                    {matchedRule.includeSubdomains
                      ? `*.${matchedRule.domain}`
                      : matchedRule.domain}{' '}
                    · {t('daysUnit', { days: matchedRule.ttlDays ?? settings.defaultTtlDays })}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleRule(matchedRule)}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                    matchedRule.enabled
                      ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      : 'bg-blue-600 text-white hover:bg-blue-700'
                  }`}
                >
                  {matchedRule.enabled ? t('disableForSite') : t('enableForSite')}
                </button>
              </div>

              {matchedRule.enabled && (
                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-2 text-xs">
                  <div className="space-y-0.5 text-slate-600">
                    <p className="font-medium text-slate-700">
                      {persistedList.length > 0
                        ? t('persistedCookiesCount', { count: persistedList.length })
                        : t('noSessionCookiesYet')}
                    </p>
                    {latestExpiry && (
                      <p className="flex items-center gap-1 text-[11px] text-slate-500">
                        <Clock className="h-3 w-3" />
                        {t('nextExpiry', { date: formatTimestamp(latestExpiry, locale) })}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRefreshRule(matchedRule)}
                    title={t('refreshNow')}
                    className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
                    {t('refreshNow')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-slate-400 shrink-0" />
                <p className="truncate text-sm font-semibold text-slate-900">
                  {tabStatus.hostname}
                </p>
              </div>

              {tabStatus.suggestedRootDomain && (
                <div className="flex gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setDomainScope('root')}
                    className={`flex-1 truncate rounded-md border px-2 py-1 text-center font-medium transition cursor-pointer ${
                      domainScope === 'root'
                        ? 'border-blue-500 bg-blue-50 text-blue-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {t('useRootDomain', { domain: tabStatus.suggestedRootDomain })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDomainScope('exact')}
                    className={`flex-1 truncate rounded-md border px-2 py-1 text-center font-medium transition cursor-pointer ${
                      domainScope === 'exact'
                        ? 'border-blue-500 bg-blue-50 text-blue-700'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {t('exactDomainOnly', { domain: tabStatus.hostname })}
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleEnableCurrentSite()}
                className="w-full rounded-lg bg-blue-600 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {t('enableForSite')} ({t('daysUnit', { days: settings.defaultTtlDays })})
              </button>
            </div>
          )}
        </section>

        {/* Managed Sites List */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {t('enabledSites')} ({rules.length})
            </h2>
          </div>

          {rules.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-5 text-center">
              <p className="text-xs font-medium text-slate-600">{t('noSitesYet')}</p>
              <p className="mt-1 text-[11px] text-slate-400">{t('addCurrentHint')}</p>
            </div>
          ) : (
            <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
              {rules.map((rule) => {
                const count = cookieCountByRule[rule.id] ?? 0;
                return (
                  <li
                    key={rule.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`truncate text-xs font-semibold ${
                            rule.enabled ? 'text-slate-800' : 'text-slate-400 line-through'
                          }`}
                        >
                          {rule.includeSubdomains ? `*.${rule.domain}` : rule.domain}
                        </span>
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          {t('daysUnit', { days: rule.ttlDays ?? settings.defaultTtlDays })}
                        </span>
                        {count > 0 && (
                          <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                            {count}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rule.enabled}
                        disabled={busy}
                        onClick={() => void handleToggleRule(rule)}
                        className={`relative inline-flex h-5 w-9 items-center rounded-full transition cursor-pointer ${
                          rule.enabled ? 'bg-blue-600' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                            rule.enabled ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteRule(rule)}
                        title={t('delete')}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>

      <footer className="flex items-center justify-between border-t border-slate-200 bg-white px-4 py-2 text-[11px] text-slate-500">
        <span>
          {t('appName')} v{getAppVersion()}
        </span>
        <a
          href={GITHUB_REPO_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-medium text-blue-600 hover:text-blue-700 hover:underline"
        >
          GitHub
          <ExternalLink className="h-3 w-3" />
        </a>
      </footer>
    </div>
  );
}
