import type { SiteRule } from './types';

const MULTI_PART_TLDS = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'com.cn',
  'net.cn',
  'org.cn',
  'gov.cn',
  'edu.cn',
  'com.hk',
  'com.tw',
  'org.tw',
  'co.jp',
  'ne.jp',
  'or.jp',
  'com.au',
  'net.au',
  'org.au',
  'co.kr',
  'com.sg',
  'com.br',
  'co.in',
]);

/**
 * Normalize user-entered domain or URL into a clean lowercase hostname.
 * Returns null if the input is not a valid hostname.
 */
export function normalizeDomain(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let candidate = trimmed;

  // Reject non-http(s) protocols explicitly (e.g. chrome://, about:, file://)
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    if (!/^https?:\/\//i.test(candidate)) return null;
    try {
      candidate = new URL(candidate).hostname;
    } catch {
      return null;
    }
  } else {
    // Strip path/query/hash and optional port
    candidate = candidate.split('/')[0].split('?')[0].split('#')[0];
    // Strip leading wildcard like *.example.com or leading dots .example.com
    candidate = candidate.replace(/^\*\./, '').replace(/^\.+/, '');
    // Strip port if not IPv6 bracketed
    if (!candidate.startsWith('[')) {
      candidate = candidate.replace(/:\d+$/, '');
    }
  }

  candidate = candidate.replace(/^\.+|\.+$/g, '').toLowerCase();
  if (!candidate || candidate.length > 253) return null;
  if (/\s/.test(candidate)) return null;

  // Allow localhost, IPv4, or standard DNS hostnames
  const isLocalhost = candidate === 'localhost';
  const isIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(candidate);
  const isHostname = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(
    candidate,
  );

  if (!isLocalhost && !isIpv4 && !isHostname) return null;
  return candidate;
}

/**
 * Extract hostname from a tab URL (only http/https).
 */
export function extractHostnameFromUrl(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return normalizeDomain(parsed.hostname);
  } catch {
    return null;
  }
}

/**
 * Suggest a root domain for a subdomain (e.g. "app.example.com" -> "example.com").
 * Returns null if the hostname is already a root domain, localhost, or an IP address.
 */
export function extractRootDomainHint(hostname: string): string | null {
  const normalized = normalizeDomain(hostname);
  if (!normalized) return null;
  if (normalized === 'localhost' || /^(\d{1,3}\.){3}\d{1,3}$/.test(normalized)) {
    return null;
  }

  const parts = normalized.split('.');
  if (parts.length <= 2) return null;

  const lastTwo = parts.slice(-2).join('.');
  if (MULTI_PART_TLDS.has(lastTwo)) {
    if (parts.length <= 3) return null;
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

/**
 * Check whether a cookie domain matches a site rule domain.
 */
export function matchesDomain(
  cookieDomain: string,
  ruleDomain: string,
  includeSubdomains: boolean,
): boolean {
  const cDomain = cookieDomain.replace(/^\.+/, '').toLowerCase();
  const rDomain = ruleDomain.replace(/^\.+/, '').toLowerCase();
  if (!cDomain || !rDomain) return false;

  if (cDomain === rDomain) return true;
  if (includeSubdomains) {
    return cDomain.endsWith(`.${rDomain}`);
  }
  return false;
}

/**
 * Check whether a cookie name is excluded by a rule.
 */
export function isCookieExcluded(cookieName: string, rule: SiteRule): boolean {
  if (!rule.excludedCookies || rule.excludedCookies.length === 0) return false;
  return rule.excludedCookies.some((excluded) => excluded.trim() === cookieName);
}

/**
 * Find the highest-priority enabled rule matching a given domain (and optionally cookie name).
 * Priority:
 * 1. Exact domain match (longest first, though exact matches have equal length)
 * 2. Subdomain match with longest rule.domain (most specific)
 * If the winning rule excludes `cookieName`, returns null.
 */
export function findMatchingRule(
  domain: string,
  rules: SiteRule[],
  cookieName?: string,
): SiteRule | null {
  const normalized = domain.replace(/^\.+/, '').toLowerCase();
  if (!normalized) return null;

  const candidates = rules.filter(
    (rule) => rule.enabled && matchesDomain(normalized, rule.domain, rule.includeSubdomains),
  );

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aExact = a.domain.toLowerCase() === normalized ? 1 : 0;
    const bExact = b.domain.toLowerCase() === normalized ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;
    return b.domain.length - a.domain.length;
  });

  const winner = candidates[0];
  if (cookieName !== undefined && isCookieExcluded(cookieName, winner)) {
    return null;
  }
  return winner;
}

/**
 * Build Chrome/Firefox content script match patterns for a SiteRule.
 */
export function buildMatchPatterns(rule: SiteRule): string[] {
  const domain = rule.domain.replace(/^\.+/, '').toLowerCase();
  if (rule.includeSubdomains) {
    return [`*://${domain}/*`, `*://*.${domain}/*`];
  }
  return [`*://${domain}/*`];
}
