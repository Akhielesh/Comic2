// What the model and the person are told about a web search: dates, an earlier answer, an encyclopedia-only answer, and
// "nothing found" against "could not ask".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const webSearch = vi.fn();
vi.mock('./search.js', () => ({ webSearch: (...a: unknown[]) => webSearch(...a) }));
import { resolveTools } from './registry.js';

const [tool] = resolveTools(['web_search']);
const run = (args: object) => tool.execute({ query: 'ferry fare', ...args }, undefined as never);
const page = { title: 'Fares', url: 'https://ferry.example/fares', snippet: 'A crossing costs 14 crowns.', date: '2026-03-01' };
const found = (over: object = {}) => ({ results: [page], provider: 'x', tried: [], status: 'ok', ...over });

beforeEach(() => webSearch.mockReset());
afterEach(() => vi.restoreAllMocks());

describe('web_search', () => {
  it('gives each page’s date to the model and to the source list', async () => {
    webSearch.mockResolvedValue(found());
    const out = await run({});
    expect(out.content).toContain('Date: 2026-03-01');
    expect(out.citations![0]).toMatchObject({ url: page.url, publishedAt: '2026-03-01' });
    expect(webSearch).toHaveBeenCalledWith('ferry fare', undefined);
  });

  it('passes on how recent the pages must be, and ignores a value it does not know', async () => {
    webSearch.mockResolvedValue(found());
    await run({ recency: 'week' });
    expect(webSearch).toHaveBeenLastCalledWith('ferry fare', undefined, undefined, { recency: 'week' });
    await run({ recency: 'fortnight' });
    expect(webSearch).toHaveBeenLastCalledWith('ferry fare', undefined);
  });

  it('says when the results are an earlier answer, and when they are encyclopedia pages only', async () => {
    webSearch.mockResolvedValue(found({ stale: true, asOf: '2026-03-02T10:15:00.000Z' }));
    expect((await run({})).content).toMatch(/found earlier, on 2026-03-02 10:15 UTC/);
    webSearch.mockResolvedValue(found({ referenceOnly: true }));
    expect((await run({})).content).toMatch(/encyclopedia pages only/);
  });

  it('nothing found and could not ask are different results, and the person reads no setup words', async () => {
    webSearch.mockResolvedValue({ results: [], provider: 'none', tried: [], status: 'empty' });
    const empty = await run({});
    expect(empty).toMatchObject({ failure: 'empty', notice: { level: 'warn' } });
    webSearch.mockResolvedValue({ results: [], provider: 'none', tried: [], status: 'error' });
    const down = await run({});
    expect(down).toMatchObject({ failure: 'provider', notice: { level: 'error' } });
    expect(down.content).toMatch(/NOT evidence that nothing exists/);
    for (const { notice } of [empty, down]) expect(JSON.stringify(notice)).not.toMatch(/[A-Z]+_[A-Z]+|SearXNG|provider/);
  });
});
