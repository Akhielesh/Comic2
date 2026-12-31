// @vitest-environment node
/** The gate that keeps the web app first when the marks change (docs/design/brand.md). */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MARK_REV } from '../../shared/brand/icons';
import { MANIFEST_URL, markRev, namesRev, waitForMarks } from './waitForMarks.mjs';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8');

/** A web app that answers each request in turn (the last answer stays), on a clock that only the waiting moves. */
function web(...answers: (Response | Error)[]) {
  let clock = 0;
  const asked: string[] = [];
  return {
    asked,
    waited: () => clock,
    options: {
      rev: 'new1',
      timeoutMs: 60_000,
      everyMs: 15_000,
      get: async (url: string) => {
        asked.push(url);
        const answer = answers[Math.min(asked.length, answers.length) - 1];
        if (answer instanceof Error) throw answer;
        return answer.clone();
      },
      sleep: async (ms: number) => void (clock += ms),
      now: () => clock,
      log: () => {}
    }
  };
}
const manifest = (rev: string) => new Response(`{"icons":[{"src":"/icons/app-192.png?v=${rev}"}]}`);

describe('waitForMarks', () => {
  it('reads the revision this commit names, and the real manifest names it', () => {
    expect(markRev()).toBe(MARK_REV);
    expect(namesRev(read('public/app.webmanifest'), MARK_REV)).toBe(true);
    expect(() => markRev('export const OTHER = 1;')).toThrow(/MARK_REV/);
  });

  it('goes straight on when the web app has the marks', async () => {
    const w = web(manifest('new1'));
    expect(await waitForMarks(w.options)).toBe(true);
    expect(w.waited()).toBe(0);
    expect(w.asked[0].startsWith(MANIFEST_URL)).toBe(true);
  });

  it('waits through the old marks, an error page, a redirect and no answer', async () => {
    const w = web(manifest('old'), new Response('new1', { status: 503 }), new Response(null, { status: 301 }), new Error('no answer'), manifest('new1'));
    expect(await waitForMarks(w.options)).toBe(true);
    expect(w.waited()).toBe(60_000);
  });

  it('gives up when the time is over, and never takes a longer revision for this one', async () => {
    const w = web(manifest('new12'));
    expect(await waitForMarks(w.options)).toBe(false);
    expect(w.waited()).toBe(60_000);
  });

  // The Functions would send the Pages address on to the main site, and that one stops a data centre's requests.
  it('asks for a file that Pages serves without its Functions', () => {
    expect(JSON.parse(read('public/_routes.json')).exclude).toContain(new URL(MANIFEST_URL).pathname);
  });

  it.each(['deploy-comics-edge.yml', 'deploy-email-worker.yml', 'deploy-api-proxy.yml'])('%s waits before it deploys', (file) => {
    const yml = read(`../.github/workflows/${file}`);
    const wait = yml.indexOf('run: node dreamstreamcomicstudio/scripts/ci/waitForMarks.mjs');
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThan(yml.search(/run: npx .*wrangler.* deploy/));
  });

  // Waiting takes minutes: without a queue an older push that gives up last would deploy over a newer one.
  it.each(['deploy-comics-edge.yml', 'deploy-email-worker.yml', 'deploy-api-proxy.yml'])('%s runs one at a time', (file) => {
    expect(read(`../.github/workflows/${file}`)).toMatch(/\nconcurrency:\n {2}group: [\w-]+\n {2}cancel-in-progress: false\n/);
  });

  it.each(['deploy-comics-edge.yml', 'deploy-email-worker.yml', 'deploy-api-proxy.yml'])('%s is never stopped by an icon', (file) => {
    const yml = read(`../.github/workflows/${file}`);
    const step = yml.slice(yml.indexOf('- name: Wait for the web app to serve the same marks'), yml.indexOf('run: node dreamstreamcomicstudio/scripts/ci/waitForMarks.mjs'));
    expect(step).toContain('continue-on-error: true');
    expect(read('scripts/ci/waitForMarks.mjs')).not.toContain('process.exit(1)');
  });
});
