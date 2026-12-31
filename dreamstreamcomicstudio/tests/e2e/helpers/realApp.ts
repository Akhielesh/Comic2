// The QA build's real app (index.html), signed in with a MADE-UP local session: a fake token that exists only in this
// headless browser. Every request is answered here: Supabase auth gets the made-up user, the library read gets the
// made-up comics passed in, other Supabase reads get nothing, /api/* gets 503 (no backend), and anything else off this
// origin is refused. Nothing leaves the machine and nothing is paid. (tests/e2e/a11y.spec.ts opens Account Settings
// the same way.)

import type { Page } from '@playwright/test';

export const REAL_APP_USER = {
  id: '00000000-0000-4000-8000-0000000000b4',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'back.reader@history.test',
  email_confirmed_at: '2026-01-01T00:00:00Z',
  app_metadata: { provider: 'email' },
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z'
};

/** A made-up Comic Studio comic as the library lists it (a card row: the state keys the listing projects). */
export const studioComicRow = (id: string, name: string, at = '2026-11-01T12:00:00Z') => ({
  id,
  user_id: REAL_APP_USER.id,
  name,
  cover_image_url: null,
  is_public: false,
  is_forced_private: false,
  content_rating: null,
  likes_count: 0,
  views_count: 0,
  created_at: at,
  updated_at: at,
  studioVersion: 4,
  studioPages: 6,
  studioRendered: 0
});

const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

export interface RealAppOptions {
  /** What every list of comics answers with. */
  projects?: Record<string, unknown>[];
  /** Nobody is signed in. */
  guest?: boolean;
}

/** Route every request, store the made-up session (unless the visitor is a guest), then open `/?<query>` on the QA origin. */
export async function openRealApp(page: Page, baseURL: string, query: string, opts: RealAppOptions = {}): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const token = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: REAL_APP_USER.id, aud: 'authenticated', role: 'authenticated', email: REAL_APP_USER.email, exp: now + 86_400, iat: now })}.local-qa-not-a-signature`;
  const session = { access_token: token, token_type: 'bearer', expires_in: 86_400, expires_at: now + 86_400, refresh_token: 'local-qa', user: REAL_APP_USER };
  const origin = new URL(baseURL).origin;
  const projects = opts.projects ?? [];
  await page.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const single = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
    if (url.pathname.startsWith('/auth/v1/user')) return json(200, REAL_APP_USER);
    if (url.pathname.startsWith('/auth/v1/')) return json(200, session);
    if (url.pathname.startsWith('/rest/v1/projects') && req.method() === 'GET' && !single) return json(200, projects);
    if (url.pathname.startsWith('/rest/v1/profile_private') && req.method() === 'GET') {
      const row = { id: REAL_APP_USER.id, dob: '1990-01-01', first_name: 'Back', last_name: 'Reader', phone_number: null };
      return json(200, single ? row : [row]);
    }
    if (url.pathname.startsWith('/rest/v1/')) return single ? json(406, { code: 'PGRST116', message: 'no rows' }) : json(200, []);
    if (url.origin === origin) return json(503, { error: { message: 'Local QA: no backend', code: 'UNAVAILABLE' } });
    return route.abort('blockedbyclient');
  });
  if (!opts.guest) await page.addInitScript((s) => {
    try {
      localStorage.setItem('dreamstream_auth_token', JSON.stringify(s));
    } catch {
      /* storage blocked: the page then shows signed out and the test fails on its first check */
    }
  }, session);
  await page.goto(`/?${query}`, { waitUntil: 'domcontentloaded' });
}
