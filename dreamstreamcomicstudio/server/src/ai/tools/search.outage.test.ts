// @vitest-environment node
// "No results" is only said when a search really ran. When nothing answered, the outcome is an error.
import { afterEach, expect, it, vi } from 'vitest';
import { webSearch } from './search.js';

afterEach(() => vi.unstubAllGlobals());

it('every source refuses: the search is reported as failed, not as having found nothing', async () => {
  vi.stubGlobal('fetch', async () => new Response('blocked', { status: 403 }));
  const out = await webSearch('outage: ferry times porto');
  expect(out.results).toEqual([]);
  expect(out.status).toBe('error');
});

it('an instance that answers with nothing is a clean search', async () => {
  vi.stubGlobal('fetch', async (url: string | URL) =>
    String(url).includes('format=json') && String(url).includes('safesearch=0')
      ? new Response('{"results":[]}', { headers: { 'content-type': 'application/json' } })
      : new Response('blocked', { status: 403 })
  );
  expect((await webSearch('clean: ferry times porto')).status).toBe('empty');
});
