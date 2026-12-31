#!/usr/bin/env node
// Wait until the web app serves the marks this commit names, before something that names them ships.
//
// The comics address, the e-mails and the backend's e-mails name the icon files with a revision
// (`/icons/….png?v=<MARK_REV>`, shared/brand/icons.ts), and Cloudflare Pages serves the files. All of them deploy on
// the same push. Were one of these first, a browser or a mail service would keep the old drawing under the new address for
// a day and more. The web app's manifest names its icons with the same revision, so it says which marks are live.
//
//   node scripts/ci/waitForMarks.mjs [--timeout-min=10]
//
// Asks the Pages address: it is not behind the custom domain's bot protection, and the manifest is a plain file there
// (public/_routes.json). A push that leaves the marks alone goes straight through. It never stops a release: when the time is
// up it warns and exits 0, since an old icon for a day is better than a fix that cannot ship.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const MANIFEST_URL = 'https://comic2.pages.dev/app.webmanifest';

/** The revision this checkout names. Read as text: the job has no TypeScript loader. */
export function markRev(source = readFileSync(path.join(APP, 'shared/brand/icons.ts'), 'utf8')) {
  const rev = /MARK_REV = '(\w+)'/.exec(source)?.[1];
  if (!rev) throw new Error('No MARK_REV in shared/brand/icons.ts');
  return rev;
}

export const namesRev = (manifest, rev) => manifest.includes(`?v=${rev}"`);

export async function waitForMarks({ rev, timeoutMs, everyMs = 15_000, get = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now, log = console.log }) {
  const until = now() + timeoutMs;
  for (let attempt = 1; ; attempt++) {
    let seen;
    try {
      const res = await get(`${MANIFEST_URL}?marks=${rev}-${attempt}`, { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
      if (res.status === 200 && namesRev(await res.text(), rev)) return true;
      seen = res.status === 200 ? 'other marks' : `HTTP ${res.status}`;
    } catch (err) {
      seen = err instanceof Error ? err.message : String(err);
    }
    if (now() + everyMs > until) return false;
    log(`attempt ${attempt}: ${seen}; waiting for the web app to serve marks ${rev}`);
    await sleep(everyMs);
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const minutes = Number(/^--timeout-min=(\d+)$/.exec(process.argv[2] ?? '')?.[1] ?? 10);
  const rev = markRev();
  if (await waitForMarks({ rev, timeoutMs: minutes * 60_000 })) console.log(`The web app serves marks ${rev}.`);
  else console.log(`::warning::After ${minutes} minutes the web app still does not serve marks ${rev} (${MANIFEST_URL}). Deploying anyway: some e-mails and link previews can show the old icon for about a day. See that the Cloudflare Pages build of this commit went live.`);
}
