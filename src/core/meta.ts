import { browser } from 'wxt/browser';

export const GITHUB_REPO_URL = 'https://github.com/aidev0x/stay-signed';
export const GITHUB_ISSUES_URL = 'https://github.com/aidev0x/stay-signed/issues';
export const APP_LICENSE = 'MIT';

export function getAppVersion(): string {
  try {
    return browser?.runtime?.getManifest?.()?.version ?? '1.0.1';
  } catch {
    return '1.0.1';
  }
}
