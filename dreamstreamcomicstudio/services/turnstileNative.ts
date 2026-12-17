// The native sign-in verification page (docs/ios/README.md § 3.2): https://comics.dreamstreamstudio.ai/turnstile-native.html
//
// The iOS app's email sign-in needs a Cloudflare Turnstile token for Supabase. It opens this static page
// (public/turnstile-native.html + public/turnstile-native.js) in a throwaway WebKit view; the page renders the same
// Turnstile widget the web sign-in uses, with the same public site key, and posts each outcome to the app's
// `dsTurnstile` message handler. This module holds what the build, the Pages middleware and the tests share: the
// names, and the one build step that writes the public site key into the page.
//
// Dependency-free on purpose: vite.config.ts, functions/_middleware.ts and the tests import it.

/** The page's address on the comics host (and the apex, which serves the same files). */
export const TURNSTILE_NATIVE_PATH = '/turnstile-native.html';
/** Its pretty name: Pages answers the .html with a 308 to it, so the middleware asks the asset server for both. */
export const TURNSTILE_NATIVE_PRETTY_PATH = '/turnstile-native';
/** Its one script (no inline script on the page). */
export const TURNSTILE_NATIVE_SCRIPT_PATH = '/turnstile-native.js';
/** The only `?action=` the page accepts. */
export const TURNSTILE_NATIVE_ACTION = 'native_signin';
/** The WebKit message handler the iOS app registers for this page (never `dsBridge`). */
export const TURNSTILE_NATIVE_HANDLER = 'dsTurnstile';
/** Written into the page's `<meta name="ds-turnstile-site-key">` at build time. */
export const TURNSTILE_SITE_KEY_PLACEHOLDER = '%VITE_TURNSTILE_SITE_KEY%';
/** The public file the build renders (relative to the build's output folder). */
export const TURNSTILE_NATIVE_FILE = 'turnstile-native.html';

/** The page by either name, with or without a trailing slash. */
export const isTurnstileNativePath = (pathname: string): boolean => {
  const p = pathname.replace(/\/+$/, '');
  return p === TURNSTILE_NATIVE_PATH || p === TURNSTILE_NATIVE_PRETTY_PATH;
};

/** What a Turnstile site key looks like (Cloudflare's are `0x4AAAA…`): anything else is left out, never written. */
const SITE_KEY_RE = /^[0-9A-Za-z_-]{8,128}$/;

/**
 * The page with the public site key in its meta tag (the build's VITE_TURNSTILE_SITE_KEY, the same key the web
 * sign-in uses). A missing or malformed key leaves the tag empty: the page then says verification isn't available and
 * tells the app it failed, so nothing waits forever.
 */
export const renderTurnstileNativePage = (html: string, siteKey: string | undefined | null): string => {
  const key = String(siteKey ?? '').trim();
  return html.split(TURNSTILE_SITE_KEY_PLACEHOLDER).join(SITE_KEY_RE.test(key) ? key : '');
};
