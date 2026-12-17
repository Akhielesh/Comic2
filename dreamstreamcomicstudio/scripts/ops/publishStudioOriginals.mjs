import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { githubIdentityToken } from './actionsIdentity.mjs';
import { isPublishableOriginal, ORIGINAL_SLUGS } from '../../shared/comic/originals.ts';

const endpoint = 'https://dreamstream-api.akhieleshsrirangam.workers.dev/api/internal/originals/';
const audience = 'urn:dreamstream:originals-publisher';

/** One line per book for the workflow log: its reader address and how many missing public files came back. */
export const restoredLine = ({ url, restored }) =>
  url + (restored ? ' (restored ' + restored + ' missing ' + (restored === 1 ? 'file' : 'files') + ')' : ' (no files missing)');

/** Publishes, or for a live edition checks and restores, one book. Resolves to its reader URL and the restored count. */
export async function publish(key, env = process.env, fetcher = fetch) {
  if (!isPublishableOriginal(key)) throw new Error('Select a Studio Original currently open for publication.');
  for (let poll = 0; poll < 100; poll++) {
    const token = await githubIdentityToken(audience, env, fetcher);
    const reply = await fetcher(endpoint + key, {
      method: 'POST', headers: {Authorization: 'Bearer ' + token, Accept: 'application/json'},
      redirect: 'error', signal: AbortSignal.timeout(45_000)
    });
    if (reply.status === 202 || reply.status === 409 || reply.status === 429) {
      await delay(12_000);
      continue;
    }
    if (!reply.ok) {
      const error = await reply.json().catch(() => null);
      const code = typeof error?.code === 'string' && /^[A-Z_]{1,40}$/.test(error.code) ? error.code : 'REQUEST_FAILED';
      throw new Error('Publishing ' + key + ' returned HTTP ' + reply.status + ' (' + code + ')');
    }
    const result = await reply.json();
    if (result.state !== 'published' || result.slug !== ORIGINAL_SLUGS[key] || !Number.isInteger(result.restored) || result.restored < 0) {
      throw new Error('Publishing ' + key + ' returned an incomplete result.');
    }
    return { url: 'https://comics.dreamstreamstudio.ai/c/' + result.slug, restored: result.restored };
  }
  throw new Error('Timed out waiting for ' + key);
}
// A content release may start before its matching backend image reaches production.
async function waitForRevision(revision) {
  if (!/^[a-f0-9]{40}$/.test(revision ?? '')) throw new Error('Missing production revision.');
  let ready = false;
  for (let attempt = 0; attempt < 180 && !ready; attempt++) {
    try {
      const version = await fetch('https://dreamstream-api.akhieleshsrirangam.workers.dev/api/system/version', {
        redirect: 'error', signal: AbortSignal.timeout(12_000)
      });
      ready = version.ok && (await version.json()).gitSha === revision;
    } catch { /* A new image may still be starting. */ }
    if (!ready) await delay(15_000);
  }
  if (!ready) throw new Error('The reviewed backend revision is not serving yet.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await waitForRevision(process.env.GITHUB_SHA);
  console.log(restoredLine(await publish(process.env.ORIGINAL_BOOK)));
}
