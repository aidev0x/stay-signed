import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cookie,
  Download,
  Edit3,
  ExternalLink,
  Info,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  APP_LICENSE,
  getAppVersion,
  GITHUB_ISSUES_URL,
  GITHUB_REPO_URL,
} from '../../src/core/meta';
import { normalizeDomain } from '../../src/core/matcher';
import {
  clampTtlDays,
  DEFAULT_SETTINGS,
  type GlobalSettings,
  type LanguageSetting,
  type SiteRule,
  type TrackedCookie,
} from '../../src/core/types';
import { formatTimestamp, useI18n } from '../../src/i18n';
import { extensionApi } from '../../src/ui/api';

interface RuleFormState {
  id?: string;
  domain: string;
  includeSubdomains: boolean;
  ttlDays: string;
  persistSessionStorage: boolean;
  excludedCookies: string;
  enabled: boolean;
}

const EMPTY_FORM: RuleFormState = {
  domain: '',
  includeSubdomains: true,
  ttlDays: '',
  persistSessionStorage: false,
  excludedCookies: '',
  enabled: true,
};

export default function App() {
  const [settings, setSettings] = useState<GlobalSettings>(DEFAULT_SETTINGS);
  const [ttlInput, setTtlInput] = useState<string>(String(DEFAULT_SETTINGS.defaultTtlDays));
  const [rules, setRules] = useState<SiteRule[]>([]);
  const [trackedCookies, setTrackedCookies] = useState<Record<string, TrackedCookie>>({});
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<RuleFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const { locale, t } = useI18n(settings.language);

  const showToast = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 3000);
  }, []);

  const loadState = useCallback(async () => {
    const res = await extensionApi.getState();
    if (res.ok) {
      setSettings(res.settings);
      setTtlInput(String(res.settings.defaultTtlDays));
      setRules(res.rules);
      setTrackedCookies(res.trackedCookies);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const handleSaveGlobalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const parsed = clampTtlDays(Number(ttlInput));
      const res = await extensionApi.updateSettings({
        defaultTtlDays: parsed,
        language: settings.language,
      });
      if (res.ok && res.settings) {
        setSettings(res.settings);
        setTtlInput(String(res.settings.defaultTtlDays));
        showToast(t('savedToast'));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleLanguageChange = async (language: LanguageSetting) => {
    setSettings((prev) => ({ ...prev, language }));
    await extensionApi.updateSettings({ language });
  };

  const openAddForm = () => {
    setForm(EMPTY_FORM);
    setFormError(null);
    setShowForm(true);
  };

  const openEditForm = (rule: SiteRule) => {
    setForm({
      id: rule.id,
      domain: rule.domain,
      includeSubdomains: rule.includeSubdomains,
      ttlDays: rule.ttlDays !== undefined ? String(rule.ttlDays) : '',
      persistSessionStorage: rule.persistSessionStorage,
      excludedCookies: rule.excludedCookies.join(', '),
      enabled: rule.enabled,
    });
    setFormError(null);
    setShowForm(true);
  };

  const handleSubmitRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeDomain(form.domain);
    if (!normalized) {
      setFormError(t('invalidDomain'));
      return;
    }

    setBusy(true);
    try {
      const ttlParsed = form.ttlDays.trim()
        ? clampTtlDays(Number(form.ttlDays))
        : undefined;
      const excluded = form.excludedCookies
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await extensionApi.upsertRule({
        id: form.id,
        domain: normalized,
        enabled: form.enabled,
        includeSubdomains: form.includeSubdomains,
        ttlDays: ttlParsed,
        persistSessionStorage: form.persistSessionStorage,
        excludedCookies: excluded,
      });

      if (!res.ok) {
        setFormError(t('invalidDomain'));
        return;
      }

      setShowForm(false);
      setForm(EMPTY_FORM);
      await loadState();
      showToast(t('savedToast'));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRule = async (rule: SiteRule) => {
    setBusy(true);
    try {
      await extensionApi.toggleRule(rule.id, !rule.enabled);
      await loadState();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRule = async (rule: SiteRule) => {
    if (!window.confirm(t('deleteConfirm', { domain: rule.domain }))) return;
    setBusy(true);
    try {
      await extensionApi.deleteRule(rule.id);
      await loadState();
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshRule = async (rule: SiteRule) => {
    setBusy(true);
    try {
      const res = await extensionApi.refreshRule(rule.id);
      await loadState();
      if (res.ok) {
        showToast(t('refreshSuccess', { count: res.count ?? 0 }));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRevertCookie = async (key: string) => {
    setBusy(true);
    try {
      const res = await extensionApi.revertCookie(key);
      await loadState();
      if (res.ok) {
        showToast(t('revertSuccess'));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    const res = await extensionApi.exportConfig();
    if (!res.ok) return;
    const blob = new Blob([JSON.stringify(res.data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `staysigned-config-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await extensionApi.importConfig(text, importMode);
      if (res.ok) {
        await loadState();
        showToast(
          t('importSuccess', {
            added: res.addedCount ?? 0,
            updated: res.updatedCount ?? 0,
          }),
        );
      } else {
        showToast(t('importError'), 'error');
      }
    } catch {
      showToast(t('importError'), 'error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const trackedList = Object.values(trackedCookies).sort((a, b) => b.persistedAt - a.persistedAt);

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      {/* Top Banner */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-5">
          <div className="flex items-center gap-3">
            <img
              src="/icon/96.png"
              alt="StaySigned"
              className="h-10 w-10 rounded-xl shadow-sm"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold text-slate-900">{t('appName')}</h1>
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                  v{getAppVersion()}
                </span>
              </div>
              <p className="text-xs text-slate-500">{t('tagline')}</p>
            </div>
          </div>

          {toast && (
            <div
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                toast.type === 'success'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              {toast.type === 'success' ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5" />
              )}
              {toast.text}
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto mt-6 max-w-4xl space-y-6 px-6">
        {/* Global Settings */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900 mb-4">{t('globalSettings')}</h2>
          <form onSubmit={handleSaveGlobalSettings} className="grid gap-5 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {t('defaultDuration')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={ttlInput}
                  onChange={(e) => setTtlInput(e.target.value)}
                  className="w-32 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  {t('saveSettings')}
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">{t('defaultDurationHint')}</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {t('language')}
              </label>
              <select
                value={settings.language}
                onChange={(e) => void handleLanguageChange(e.target.value as LanguageSetting)}
                className="w-full max-w-xs rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="auto">{t('langAuto')}</option>
                <option value="zh_CN">{t('langZh')}</option>
                <option value="en">{t('langEn')}</option>
              </select>
            </div>
          </form>
        </section>

        {/* Site Rules */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900">
              {t('siteRules')} ({rules.length})
            </h2>
            <button
              type="button"
              onClick={openAddForm}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('addSite')}
            </button>
          </div>

          {/* Add / Edit Rule Form */}
          {showForm && (
            <form
              onSubmit={handleSubmitRule}
              className="mb-5 rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-4"
            >
              <h3 className="text-sm font-semibold text-slate-900">
                {form.id ? t('editSite') : t('addSite')}
              </h3>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('domainLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    value={form.domain}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, domain: e.target.value }));
                      setFormError(null);
                    }}
                    placeholder={t('domainPlaceholder')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                  {formError && <p className="mt-1 text-xs text-rose-600">{formError}</p>}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('customTtlLabel')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={form.ttlDays}
                    onChange={(e) => setForm((prev) => ({ ...prev, ttlDays: e.target.value }))}
                    placeholder={t('customTtlPlaceholder', { days: settings.defaultTtlDays })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('excludedCookiesLabel')}
                </label>
                <input
                  type="text"
                  value={form.excludedCookies}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, excludedCookies: e.target.value }))
                  }
                  placeholder={t('excludedCookiesPlaceholder')}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.includeSubdomains}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, includeSubdomains: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  {t('includeSubdomainsLabel')}
                </label>

                <label className="flex items-start gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.persistSessionStorage}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, persistSessionStorage: e.target.checked }))
                    }
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>
                    <span className="block">{t('persistSessionStorageLabel')}</span>
                    <span className="block font-normal text-slate-500">
                      {t('persistSessionStorageHint')}
                    </span>
                  </span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                >
                  {t('saveRule')}
                </button>
              </div>
            </form>
          )}

          {rules.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500">
              {t('noSitesYet')}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {rules.map((rule) => {
                const count = trackedList.filter((c) => c.ruleId === rule.id).length;
                return (
                  <div
                    key={rule.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-sm font-semibold ${
                            rule.enabled ? 'text-slate-900' : 'text-slate-400 line-through'
                          }`}
                        >
                          {rule.domain}
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                          {rule.includeSubdomains ? t('subdomainsBadge') : t('exactBadge')}
                        </span>
                        <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                          {t('daysUnit', { days: rule.ttlDays ?? settings.defaultTtlDays })}
                        </span>
                        {rule.persistSessionStorage && (
                          <span className="rounded-md bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">
                            {t('sessionStorageBadge')}
                          </span>
                        )}
                        {rule.excludedCookies.length > 0 && (
                          <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                            {t('excludedCount', { count: rule.excludedCookies.length })}
                          </span>
                        )}
                        {count > 0 && (
                          <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            {count} cookies
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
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

                      {rule.enabled && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRefreshRule(rule)}
                          title={t('refreshNow')}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-blue-600 cursor-pointer"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openEditForm(rule)}
                        title={t('edit')}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteRule(rule)}
                        title={t('delete')}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Persisted Cookies Inspector */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-center gap-2 mb-4">
            <Cookie className="h-4 w-4 text-blue-600" />
            <h2 className="text-base font-semibold text-slate-900">
              {t('persistedCookiesTitle')} ({trackedList.length})
            </h2>
          </div>

          {trackedList.length === 0 ? (
            <p className="text-xs text-slate-500">{t('noPersistedCookies')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="pb-2 font-semibold">{t('cookieName')}</th>
                    <th className="pb-2 font-semibold">{t('cookieDomain')}</th>
                    <th className="pb-2 font-semibold">{t('cookieExpires')}</th>
                    <th className="pb-2 text-right font-semibold"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {trackedList.map((cookie) => (
                    <tr key={cookie.key} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-3 font-mono font-medium text-slate-800">
                        {cookie.name}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        {cookie.domain}
                        <span className="text-slate-400">{cookie.path}</span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        {formatTimestamp(cookie.expiresAt, locale)}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRevertCookie(cookie.key)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          {t('revertCookie')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Import & Export */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900 mb-4">{t('dataManagement')}</h2>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              {t('exportJson')}
            </button>

            <div className="h-5 w-px bg-slate-200 hidden sm:block" />

            <select
              value={importMode}
              onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-700"
            >
              <option value="merge">{t('importMerge')}</option>
              <option value="replace">{t('importReplace')}</option>
            </select>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={(e) => void handleImportFile(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-900 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              {t('importJson')}
            </button>
          </div>
        </section>

        {/* How it works & Caveats */}
        <section className="rounded-2xl border border-blue-100 bg-blue-50/60 p-5">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <div className="space-y-1">
              <h3 className="text-xs font-semibold text-blue-950">{t('caveatTitle')}</h3>
              <p className="text-xs leading-relaxed text-blue-900/80">{t('caveatBody')}</p>
            </div>
          </div>
        </section>

        {/* About & GitHub */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 max-w-xl">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900">{t('aboutTitle')}</h2>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                  {t('versionLabel')} v{getAppVersion()}
                </span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  {t('licenseLabel')}: {APP_LICENSE}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">{t('aboutDescription')}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {t('viewOnGithub')}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <a
                href={GITHUB_ISSUES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {t('reportIssue')}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
