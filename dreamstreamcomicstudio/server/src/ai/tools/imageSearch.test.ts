import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveTools } from './registry.js';

const rows = Array.from({ length: 15 }, (_, i) => ({
  image: `https://cdn.example.com/${i}.jpg`,
  thumbnail: `https://tse.example.com/${i}`,
  title: `Fox ${i}`,
  url: `https://www.nature.example/${i}`,
  width: 1200 + i,
  height: 800
}));

afterEach(() => vi.unstubAllGlobals());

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
