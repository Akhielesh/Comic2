import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { CULTURE_TOOLS, pokemonToMetrics, animeToDocument } from './culture.js';
import { DEV_TOOLS } from './dev.js';
import { KNOWLEDGE_TOOLS } from './knowledge.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';

describe('pokemonToMetrics', () => {
  const pikachu = {
    name: 'pikachu',
    id: 25,
    height: 4,
    weight: 60,
    types: [{ type: { name: 'electric' } }],
    stats: [
      { base_stat: 35, stat: { name: 'hp' } },
      { base_stat: 55, stat: { name: 'attack' } },
      { base_stat: 90, stat: { name: 'speed' } },
      { base_stat: 50, stat: { name: 'special-attack' } }
    ]
  };

  it('renders base stats as progress tiles plus type/height/weight', () => {
    const board = pokemonToMetrics(pikachu);
    expect(board.title).toBe('#25 Pikachu');
    const byLabel = Object.fromEntries(board.tiles.map((t) => [t.label, t]));
    expect(byLabel['HP']).toMatchObject({ value: 35, progress: { value: 35, max: 255 } });
    expect(byLabel['Sp. Atk'].value).toBe(50);
    expect(byLabel['Speed'].progress).toEqual({ value: 90, max: 255 });
    expect(byLabel['Type'].value).toBe('electric');
    expect(byLabel['Height']).toMatchObject({ value: 0.4, unit: 'm' });
    expect(byLabel['Weight']).toMatchObject({ value: 6, unit: 'kg' });
  });
});

describe('animeToDocument', () => {
  it('prefers the English title and renders facts + synopsis', () => {
    const doc = animeToDocument({
      title: 'Shingeki no Kyojin',
      title_english: 'Attack on Titan',
      score: 8.56,
      episodes: 25,
      year: 2013,
      status: 'Finished Airing',
      synopsis: 'Centuries ago, mankind was slaughtered to near extinction by monstrous humanoid creatures called Titans.',
      url: 'https://myanimelist.net/anime/16498',
      images: { jpg: { image_url: 'https://cdn.myanimelist.net/images/anime/aot.jpg' } },
      genres: [{ name: 'Action' }, { name: 'Drama' }]
    });
    expect(doc.title).toBe('Attack on Titan (2013)');
    expect(doc.subtitle).toBe('Action · Drama');
    expect(doc.content).toContain('![Attack on Titan](https://cdn.myanimelist.net/images/anime/aot.jpg)');
    expect(doc.content).toContain('- **Score:** 8.56/10');
    expect(doc.content).toContain('- **Episodes:** 25');
    expect(doc.content).toContain('monstrous humanoid creatures');
    expect(doc.content).toContain('[More on MyAnimeList](https://myanimelist.net/anime/16498)');
  });
});

describe('anime_info', () => {
  afterEach(() => vi.unstubAllGlobals());
  const ask = (query: string) => {
    __resetProviderUsage();
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [{ title: 'Kimi no Na wa.', title_english: 'Your Name.', titles: [{ title: 'Your Name.' }, { title: 'Kiminona' }], score: 8.8, year: 2016 }] })));
    return CULTURE_TOOLS.find((t) => t.name === 'anime_info')!.execute({ query });
  };
  it('knows a title by any of its names, and offers another title as a question, without its facts', async () => {
    for (const q of ['your name', 'Kimi no na wa', 'Kiminona']) expect((await ask(q)).artifacts?.[0].type).toBe('document');
    const other = await ask('Lantern Keepers of the Moon');
    expect(other).toMatchObject({ failure: 'empty', nextStep: { routes: [{ kind: 'send', label: 'I meant Your Name. (2016)' }, { kind: 'send' }] } });
    expect(other.artifacts).toBeUndefined();
    expect(other.content).not.toContain('8.8');
  });
});

describe('every small look-up, when its source is away', () => {
  beforeEach(() => __resetProviderUsage());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const args = { query: 'sample', name: 'sample', word: 'sample' };
  const asking = [...CULTURE_TOOLS, ...KNOWLEDGE_TOOLS, ...DEV_TOOLS].filter((t) => t.name !== 'qr_code');

  it.each(asking.map((t) => [t.name, t] as const))('%s says so, marked as a failure, without the raw error', async (_name, tool) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('upstream boom at 10.0.0.1', { status: 503 })));
    const out = await tool.execute(args);
    expect(out.failure).toBe('provider');
    expect(out.notice?.message).toMatch(/did not answer just now/);
    expect(out.notice?.message).not.toMatch(/Set |_KEY|_TOKEN/);
    expect(out.content).not.toMatch(/boom|10\.0\.0\.1|HTTP 503/);
  });

  it.each(asking.filter((t) => !/^(random_|useless_|trivia_|predict_)/.test(t.name)).map((t) => [t.name, t] as const))('%s tells "nothing found" from that, with a next step', async (_name, tool) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not here', { status: 404 })));
    expect(await tool.execute(args)).toMatchObject({ failure: 'empty', nextStep: { routes: [{ kind: 'send', text: expect.stringContaining('sample') }] } });
  });
});
