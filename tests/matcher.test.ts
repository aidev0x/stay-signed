import { describe, expect, it } from 'vitest';
import {
  buildMatchPatterns,
  extractHostnameFromUrl,
  extractRootDomainHint,
  findMatchingRule,
  matchesDomain,
  normalizeDomain,
} from '../src/core/matcher';
import type { SiteRule } from '../src/core/types';

function makeRule(overrides: Partial<SiteRule> & { domain: string }): SiteRule {
  return {
    id: overrides.id ?? overrides.domain,
    domain: overrides.domain,
    enabled: overrides.enabled ?? true,
    includeSubdomains: overrides.includeSubdomains ?? true,
    ttlDays: overrides.ttlDays,
    persistSessionStorage: overrides.persistSessionStorage ?? false,
    excludedCookies: overrides.excludedCookies ?? [],
    createdAt: 1,
    updatedAt: 1,
  };
}

describe('normalizeDomain', () => {
  it('normalizes URLs, ports, leading dots, wildcards, and casing', () => {
    expect(normalizeDomain('https://App.Example.COM:8443/login?next=/')).toBe('app.example.com');
    expect(normalizeDomain('.example.com')).toBe('example.com');
    expect(normalizeDomain('*.example.com')).toBe('example.com');
    expect(normalizeDomain('  localhost:3000/dashboard  ')).toBe('localhost');
    expect(normalizeDomain('192.168.1.1:8080')).toBe('192.168.1.1');
  });

  it('rejects invalid inputs and non-http protocols', () => {
    expect(normalizeDomain('')).toBeNull();
    expect(normalizeDomain('chrome://extensions')).toBeNull();
    expect(normalizeDomain('about:blank')).toBeNull();
    expect(normalizeDomain('not a domain')).toBeNull();
  });
});

describe('extractHostnameFromUrl & extractRootDomainHint', () => {
  it('extracts hostname only from http/https URLs', () => {
    expect(extractHostnameFromUrl('https://portal.corp.com/home')).toBe('portal.corp.com');
    expect(extractHostnameFromUrl('chrome://settings')).toBeNull();
    expect(extractHostnameFromUrl(undefined)).toBeNull();
  });

  it('suggests root domain correctly including multi-part TLDs', () => {
    expect(extractRootDomainHint('app.example.com')).toBe('example.com');
    expect(extractRootDomainHint('example.com')).toBeNull();
    expect(extractRootDomainHint('sso.service.co.uk')).toBe('service.co.uk');
    expect(extractRootDomainHint('service.co.uk')).toBeNull();
    expect(extractRootDomainHint('192.168.1.1')).toBeNull();
    expect(extractRootDomainHint('localhost')).toBeNull();
  });
});

describe('matchesDomain & findMatchingRule', () => {
  it('matches subdomains safely without false prefix matches', () => {
    expect(matchesDomain('.example.com', 'example.com', true)).toBe(true);
    expect(matchesDomain('auth.example.com', 'example.com', true)).toBe(true);
    expect(matchesDomain('notexample.com', 'example.com', true)).toBe(false);
    expect(matchesDomain('auth.example.com', 'example.com', false)).toBe(false);
    expect(matchesDomain('example.com', 'example.com', false)).toBe(true);
  });

  it('prefers exact match over subdomain match and respects excludedCookies', () => {
    const rootRule = makeRule({
      id: 'root',
      domain: 'example.com',
      includeSubdomains: true,
      ttlDays: 30,
    });
    const exactRule = makeRule({
      id: 'exact',
      domain: 'app.example.com',
      includeSubdomains: false,
      ttlDays: 7,
      excludedCookies: ['csrf_token'],
    });
    const disabledRule = makeRule({
      id: 'disabled',
      domain: 'disabled.com',
      enabled: false,
    });

    expect(findMatchingRule('app.example.com', [rootRule, exactRule])?.id).toBe('exact');
    expect(findMatchingRule('app.example.com', [rootRule, exactRule], 'csrf_token')).toBeNull();
    expect(findMatchingRule('app.example.com', [rootRule, exactRule], 'JSESSIONID')?.id).toBe(
      'exact',
    );
    expect(findMatchingRule('other.example.com', [rootRule, exactRule])?.id).toBe('root');
    expect(findMatchingRule('disabled.com', [disabledRule])).toBeNull();
  });

  it('builds content script match patterns correctly', () => {
    expect(buildMatchPatterns(makeRule({ domain: 'example.com', includeSubdomains: true }))).toEqual([
      '*://example.com/*',
      '*://*.example.com/*',
    ]);
    expect(
      buildMatchPatterns(makeRule({ domain: 'app.example.com', includeSubdomains: false })),
    ).toEqual(['*://app.example.com/*']);
  });
});
