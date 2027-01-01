import { useMemo } from 'react';
import type { LanguageSetting } from '../core/types';
import { en, type TranslationKey } from './en';
import { zh_CN } from './zh_CN';

export type ResolvedLocale = 'en' | 'zh_CN';

export function resolveLocale(setting: LanguageSetting): ResolvedLocale {
  if (setting === 'en' || setting === 'zh_CN') return setting;
  const navLang =
    typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : 'en';
  return navLang.startsWith('zh') ? 'zh_CN' : 'en';
}

export function translate(
  locale: ResolvedLocale,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const dict = locale === 'zh_CN' ? zh_CN : en;
  let template: string = dict[key] ?? en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      template = template.replaceAll(`{${k}}`, String(v));
    }
  }
  return template;
}

export function useI18n(languageSetting: LanguageSetting) {
  const locale = useMemo(() => resolveLocale(languageSetting), [languageSetting]);
  const t = useMemo(
    () => (key: TranslationKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale],
  );
  return { locale, t };
}

export function formatTimestamp(unixSeconds: number, locale: ResolvedLocale): string {
  try {
    return new Intl.DateTimeFormat(locale === 'zh_CN' ? 'zh-CN' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(unixSeconds * 1000));
  } catch {
    return new Date(unixSeconds * 1000).toLocaleDateString();
  }
}
