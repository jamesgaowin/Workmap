/**
 * Browser tab metadata and favicon wiring for the logged-in shell.
 * Favicons are bundled via Vite (`?url`) so paths respect `base` and work on static hosts.
 */

import faviconIcoUrl from '@/assets/app/favicon.ico?url';
import faviconPng192Url from '@/assets/app/logo192.png?url';

/** Logged-in app shell `<title>` (kept stable for existing users / bookmarks). */
export const LEGACY_APP_DOCUMENT_TITLE =
  "aim.link: Mind map as your team's work map!";

/** Auth routes (`apps/web/index.html` initial marketing/sign-in shell). */
export const SIGN_IN_DOCUMENT_TITLE = 'Sign in — aim.link';

let faviconInstalled = false;

function appendIconLink(rel: string, href: string, attrs: Record<string, string>) {
  const el = document.createElement('link');
  el.rel = rel;
  el.href = href;
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
  document.head.appendChild(el);
}

/**
 * Installs tab icons from the bundled `public/` equivalents (`favicon.ico` + `logo192.png`).
 * Removes static `<link rel="icon" href="/favicon.ico">` entries so the browser uses Vite-resolved URLs (correct with `base`, cache-friendly).
 */
export function installAppFavicon(): void {
  if (faviconInstalled) return;
  faviconInstalled = true;

  document
    .querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"], link[rel="shortcut icon"]')
    .forEach((el) => el.remove());

  appendIconLink('icon', faviconPng192Url, { type: 'image/png', sizes: '192x192', 'data-aimlink-favicon': '1' });
  appendIconLink('icon', faviconIcoUrl, { type: 'image/x-icon', 'data-aimlink-favicon': '1' });
  appendIconLink('apple-touch-icon', faviconPng192Url, { sizes: '192x192', 'data-aimlink-favicon': '1' });
}
