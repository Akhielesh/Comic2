import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveTools } from './registry.js';
import { imageSearch, parseCommons, parseOpenverse, __resetImageSearch } from './imageSearch.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';

const rows = Array.from({ length: 15 }, (_, i) => ({
  image: `https://cdn.example.com/${i}.jpg`,
  thumbnail: `https://tse.example.com/${i}`,
  title: `Fox ${i}`,
  url: `https://www.nature.example/${i}`,
  width: 1200 + i,
  height: 800
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
  __resetImageSearch();
  __resetProviderUsage();
});

const search = async (results: unknown[]) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: unknown) =>
      String(url).includes('/i.js') ? new Response(JSON.stringify({ results }), { status: 200 }) : new Response('<script>vqd="4-123456789"</script>', { status: 200 })
    )
  );
  const [tool] = resolveTools(['image_search']);
  return tool.execute({ query: 'red fox' }, undefined as never);
};

describe('image_search', () => {
  it('answers with the card and, for the Library and older apps, the plain list', async () => {
    const out = await search([rows[0], ...rows]);
    expect(out.images).toHaveLength(12);
    expect(new Set(out.images!.map((i) => i.url)).size).toBe(12);
    expect(out.images![0]).toMatchObject({ url: rows[0].image, source: rows[0].url, width: 1200, height: 800 });
    expect(out.artifacts).toHaveLength(1);
    const { type, data } = out.artifacts![0] as { type: string; data: any };
    expect(type).toBe('image_results');
    expect(data.query).toBe('red fox');
    expect(data.images).toHaveLength(12);
    expect(data.images[0]).toEqual({ url: rows[0].image, thumbnail: rows[0].thumbnail, title: 'Fox 0', source: 'nature.example', pageUrl: rows[0].url, width: 1200, height: 800 });
  });

  it('says so, and sends no card, when nothing was found', async () => {
    const out = await search([]);
    expect(out.artifacts).toBeUndefined();
    expect(out.images).toBeUndefined();
    expect(out.notice?.level).toBe('warn');
  });
});

const commonsPage = (i: number, over: object = {}, meta: object = {}) => ({
  title: `File:Red_fox_${i}.jpg`,
  index: i,
  imageinfo: [
    {
      url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/Red_fox_${i}.jpg`,
      thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Red_fox_${i}.jpg/500px-Red_fox_${i}.jpg`,
      descriptionurl: `https://commons.wikimedia.org/wiki/File:Red_fox_${i}.jpg`,
      mime: 'image/jpeg',
      width: 4000,
      height: 3000,
      extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' }, Artist: { value: '<a href="//x.example">A. Painter &amp; Co</a>' }, ...meta },
      ...over
    }
  ]
});
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

/** A web with one answer per service. Records who was asked. */
const web = (services: { ddg?: () => Response; commons?: () => Response; openverse?: (url: string, init?: RequestInit) => Response }) => {
  const asked: string[] = [];
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('commons.wikimedia.org')) {
        asked.push('commons');
        return services.commons?.() ?? json({}, 503);
      }
      if (url.includes('api.openverse.org')) {
        asked.push(url.includes('/token/') ? 'openverse:pass' : 'openverse');
        return services.openverse?.(url, init) ?? json({}, 503);
      }
      asked.push('duckduckgo');
      if (!services.ddg) return new Response('', { status: 403 });
      return url.includes('/i.js') ? services.ddg() : new Response('<script>vqd="4-123456789"</script>', { status: 200 });
    })
  );
  return asked;
};
const fromDdg = (n: number) => () => json({ results: rows.slice(0, n) });
const fromCommons = (n: number) => () => json({ query: { pages: Array.from({ length: n }, (_, i) => commonsPage(i + 1)) } });

describe('imageSearch', () => {
  it('a good first answer costs one search', async () => {
    const asked = web({ ddg: fromDdg(12), commons: fromCommons(6) });
    expect((await imageSearch('red fox')).results).toHaveLength(12);
    expect(asked).not.toContain('commons');
    const before = asked.length;
    await imageSearch(' Red  fox ');
    expect(asked).toHaveLength(before); // kept
  });

  it('when the picture search refuses, open collections answer, each picture with its licence and author', async () => {
    web({ commons: fromCommons(3) });
    const out = await imageSearch('red fox');
    expect(out.status).toBe('ok');
    expect(out.missed.map((m) => m.source)).toContain('duckduckgo');
    expect(out.results).toHaveLength(3);
    expect(out.results[0]).toMatchObject({ license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', author: 'A. Painter & Co', pageUrl: 'https://commons.wikimedia.org/wiki/File:Red_fox_1.jpg' });
  });

  it('a thin first answer is filled up, the general search first', async () => {
    web({ ddg: fromDdg(2), commons: fromCommons(5) });
    const { results } = await imageSearch('red fox');
    expect(results).toHaveLength(7);
    expect(results.slice(0, 2).every((r) => r.license === undefined)).toBe(true);
  });

  it('asked for pictures that may be used, it never shows one whose source says nothing about rights', async () => {
    const asked = web({ ddg: fromDdg(12), commons: fromCommons(6) });
    const { results } = await imageSearch('red fox', undefined, 12, { freeToUse: true });
    expect(asked).not.toContain('duckduckgo');
    expect(results).toHaveLength(6);
    expect(results.every((r) => r.license)).toBe(true);
  });

  it('Openverse is asked only with an app of our own, with one pass for many searches', async () => {
    const answer = { results: [{ title: 'Fox', url: 'https://live.example/fox.jpg', foreign_landing_url: 'https://live.example/p/1', creator: 'B. Lens', license: 'by', license_version: '2.0', license_url: 'https://creativecommons.org/licenses/by/2.0/', width: 1024, height: 683 }] };
    const services = {
      commons: fromCommons(1),
      openverse: (url: string) => (url.includes('/token/') ? json({ access_token: 'pass-1', expires_in: 36_000 }) : json(answer))
    };
    let asked = web(services);
    await imageSearch('red fox', undefined, 12, { freeToUse: true });
    expect(asked).toEqual(['commons']);

    __resetImageSearch();
    vi.stubEnv('OPENVERSE_CLIENT_ID', 'app');
    vi.stubEnv('OPENVERSE_CLIENT_SECRET', 'app-word');
    asked = web(services);
    const { results } = await imageSearch('red fox', undefined, 12, { freeToUse: true });
    expect(results.at(-1)).toMatchObject({ license: 'CC BY 2.0', author: 'B. Lens', width: 1024 });
    await imageSearch('grey owl', undefined, 12, { freeToUse: true });
    expect(asked.filter((a) => a === 'openverse:pass')).toHaveLength(1);
    expect(asked.filter((a) => a === 'openverse')).toHaveLength(2);
  });

  it('tells "nothing found" from "nobody answered", and then shows the last good answer with its day', async () => {
    web({ ddg: fromDdg(0), commons: fromCommons(0) });
    expect((await imageSearch('zzqx')).status).toBe('empty');
    web({});
    expect((await imageSearch('grey owl')).status).toBe('error');

    vi.useFakeTimers({ toFake: ['Date'] });
    __resetProviderUsage();
    web({ ddg: fromDdg(12) });
    await imageSearch('red fox');
    const found = new Date().toISOString();
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    web({});
    expect(await imageSearch('red fox')).toMatchObject({ status: 'ok', asOf: found });
  });
});

describe('what a collection says', () => {
  it('a Commons file: a screen-sized copy, its real size, and nothing without a stated licence', () => {
    const [a, ...rest] = parseCommons({
      query: { pages: [commonsPage(2), commonsPage(1), commonsPage(3, {}, { LicenseShortName: undefined }), commonsPage(4, { mime: 'application/pdf' }), commonsPage(5, { width: 640, height: 480 })] }
    });
    expect(a).toMatchObject({ title: 'Red fox 1', width: 4000, height: 3000, url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Red_fox_1.jpg/1280px-Red_fox_1.jpg' });
    expect(rest).toHaveLength(2);
    expect(rest[1].url).toBe('https://upload.wikimedia.org/wikipedia/commons/a/ab/Red_fox_5.jpg');
    expect(parseCommons(null)).toEqual([]);
  });

  it('an Openverse picture: the licence as people write it, and an unknown one is left out', () => {
    const row = (license: string, license_version = '4.0') => ({ url: `https://x.example/${license}.jpg`, license, license_version });
    expect(parseOpenverse({ results: [row('by-sa'), row('cc0', '1.0'), row('pdm', '1.0'), row('odd')] }).map((r) => r.license)).toEqual(['CC BY-SA 4.0', 'CC0 1.0', 'Public domain']);
  });
});

describe('the tool', () => {
  it('an outage is not "no pictures", and the person is told nothing about how it works', async () => {
    web({});
    const [tool] = resolveTools(['image_search']);
    const out = await tool.execute({ query: 'red fox' }, undefined as never);
    expect(out.failure).toBe('provider');
    expect(out.content).toMatch(/does not mean there are no pictures/);
    expect(out.notice?.message).toBe('The picture search did not answer just now. Try again in a few minutes.');
  });

  it('carries the licence to the card and to the model', async () => {
    web({ commons: fromCommons(6) });
    const [tool] = resolveTools(['image_search']);
    const out = await tool.execute({ query: 'red fox', free_to_use: true }, undefined as never);
    expect((out.artifacts![0].data as any).images[0]).toMatchObject({ license: 'CC BY-SA 4.0', author: 'A. Painter & Co' });
    expect(out.content).toContain('(CC BY-SA 4.0, by A. Painter & Co)');
  });
});
