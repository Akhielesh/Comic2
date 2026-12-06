// @vitest-environment node
// Typing help's word list loader (docs/features/voice-dictation.md § Typing help): our own static file, fetched once,
// gunzipped on the device; anything that is not the list (an SPA page, a 404, a broken body) means no fixes.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { __resetLexiconForTests, LEXICON_URL, lexiconHas, lexiconNow, loadLexicon, parseLexicon } from './lexicon';

const SHIPPED = readFileSync(new URL('../../../public/lexicon/en-50.txt.gz', import.meta.url));
const ok = (body: BodyInit) => vi.fn(async () => new Response(body, { status: 200 }));

afterEach(() => __resetLexiconForTests());

describe('parseLexicon', () => {
  it('reads the front-coded sections: rank by size level, known names apart', () => {
    const lex = parseLexicon('#SCOWL test\n@10\n0cat\n2r\n1og\n@35\n0dragon\n@known\n0bo\n');
    expect([...lex.rank]).toEqual([
      ['cat', 0],
      ['car', 0],
      ['cog', 0],
      ['dragon', 2],
      ["it's", 0],
      ["he's", 0],
      ["she's", 0],
      ["that's", 0],
      ["what's", 0],
      ["there's", 0],
      ["here's", 0],
      ["who's", 0],
      ["where's", 0],
      ["how's", 0],
      ["let's", 0],
      ["when's", 0],
      ["why's", 0]
    ]);
    expect(lexiconHas(lex, 'bo')).toBe(true);
    expect(lexiconHas(lex, "dragon's")).toBe(true);
    expect(lexiconHas(lex, "dragun's")).toBe(false);
  });

  it('refuses a page that is not the list', () => {
    expect(() => parseLexicon('<!doctype html><html></html>')).toThrow();
    expect(() => parseLexicon('#SCOWL but nothing in it\n')).toThrow();
  });
});

describe('loadLexicon', () => {
  it('fetches our own file once and gunzips it on the device', async () => {
    const fetchImpl = ok(SHIPPED);
    const [a, b] = await Promise.all([loadLexicon(fetchImpl as unknown as typeof fetch), loadLexicon(fetchImpl as unknown as typeof fetch)]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String((fetchImpl.mock.calls[0] as unknown[])[0])).toBe(LEXICON_URL);
    expect(a).toBe(b);
    expect(a?.rank.get('the')).toBe(0);
    expect(lexiconNow()).toBe(a);
  });

  it('a list a cache already decoded is read as it is', async () => {
    const lex = await loadLexicon(ok('#SCOWL test\n@10\n0dog\n') as unknown as typeof fetch);
    expect(lex?.rank.has('dog')).toBe(true);
  });

  it('a 404, an HTML fallback page or a broken gzip: no list, and no second try in this page session', async () => {
    const notFound = vi.fn(async () => new Response('nope', { status: 404 }));
    expect(await loadLexicon(notFound as unknown as typeof fetch)).toBeNull();
    expect(await loadLexicon(notFound as unknown as typeof fetch)).toBeNull();
    expect(notFound).toHaveBeenCalledTimes(1);
    __resetLexiconForTests();
    expect(await loadLexicon(ok('<!doctype html><title>DreamStream</title>') as unknown as typeof fetch)).toBeNull();
    __resetLexiconForTests();
    expect(await loadLexicon(ok(new Uint8Array([0x1f, 0x8b, 1, 2, 3])) as unknown as typeof fetch)).toBeNull();
    __resetLexiconForTests();
    expect(await loadLexicon(ok(gzipSync('#SCOWL test\n@10\n0sun\n')) as unknown as typeof fetch)).not.toBeNull();
    expect(lexiconNow()).not.toBeNull();
  });

  it('the shipped list stays at or under 150 KB gzipped', () => {
    expect(SHIPPED.byteLength).toBeLessThanOrEqual(150 * 1024);
  });
});
