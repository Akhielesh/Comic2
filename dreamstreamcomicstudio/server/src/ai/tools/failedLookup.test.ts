// @vitest-environment node
// A source that does not answer: the step did not work, and the person is told what could not be looked up.
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveTools } from './registry.js';

const answers = (status: number) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"upstream trouble"}', { status, headers: { 'content-type': 'application/json' } })));

const run = (name: string, args: Record<string, unknown>) => resolveTools([name])[0].execute(args);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const LOOKUPS: [tool: string, args: Record<string, unknown>, said: string][] = [
  ['get_weather', { location: 'Zebraville' }, 'The weather could not be looked up right now.'],
  ['show_map', { places: ['Zebraville'] }, 'The places for the map could not be looked up right now.'],
  ['exchange_rate', { from: 'USD', to: 'EUR' }, 'Live exchange rates are unavailable right now.'],
  ['wiki_lookup', { query: 'Zebraville' }, 'Wikipedia could not be read right now.'],
  ['define_word', { word: 'zebraville' }, 'The dictionary could not be read right now.'],
  ['word_assoc', { word: 'zebraville' }, 'Related words could not be looked up right now.'],
  ['search_books', { query: 'Zebraville' }, 'Books could not be searched right now.'],
  ['search_papers', { query: 'Zebraville' }, 'Research papers on arXiv could not be searched right now.'],
  ['hacker_news', { query: 'Zebraville' }, 'Hacker News could not be read right now.'],
  ['find_recipe', { query: 'Zebraville' }, 'Recipes could not be looked up right now.'],
  ['find_cocktail', { query: 'Zebraville' }, 'Cocktails could not be looked up right now.'],
  ['pokemon_info', { name: 'zebraville' }, 'The Pokémon could not be looked up right now.'],
  ['trivia_questions', {}, 'Trivia questions could not be loaded right now.'],
  ['tv_show', { query: 'Zebraville' }, 'The TV show could not be looked up right now.'],
  ['anime_info', { query: 'Zebraville' }, 'The anime could not be looked up right now.'],
  ['random_joke', {}, 'A joke could not be loaded right now.'],
  ['random_advice', {}, 'A piece of advice could not be loaded right now.'],
  ['useless_fact', {}, 'A random fact could not be loaded right now.'],
  ['github_repo', { query: 'zebraville' }, 'GitHub could not be searched right now.'],
  ['npm_package', { name: 'zebraville' }, 'The npm package could not be looked up right now.'],
  ['pypi_package', { name: 'zebraville' }, 'The Python package could not be looked up right now.'],
  ['predict_name', { name: 'Zebraville' }, 'The guess about the name could not be made right now.'],
  ['country_info', { country: 'Zebraville' }, 'Facts about the country could not be looked up right now.'],
  ['ip_lookup', { ip: '192.0.2.77' }, 'The internet address could not be looked up right now.'],
  ['public_holidays', { country: 'ZZ' }, 'Public holidays could not be looked up right now.'],
  ['sun_times', { location: 'Zebraville' }, 'Sunrise and sunset could not be looked up right now.'],
  ['world_time', { location: 'Zebraville' }, 'The local time could not be looked up right now.'],
  ['zip_lookup', { zip: '99999' }, 'The postal code could not be looked up right now.'],
  ['iss_location', {}, 'The position of the space station could not be looked up right now.'],
  ['earthquakes', {}, 'Earthquakes could not be looked up right now.'],
  ['space_launches', {}, 'Rocket launches could not be looked up right now.'],
  ['nasa_apod', {}, 'The astronomy picture of the day could not be loaded right now.']
];

it('research papers: a page in place of the list is no answer, an empty list is one', async () => {
  const body = (text: string) => vi.stubGlobal('fetch', vi.fn(async () => new Response(text)));
  body('<html>Down for maintenance</html>');
  expect((await run('search_papers', { query: 'otters' })).notice?.message).toBe('Research papers on arXiv could not be searched right now.');
  body('<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>arXiv Query</title></feed>');
  expect(await run('search_papers', { query: 'otters' })).toEqual({ content: 'No arXiv papers found for "otters".' });
});

it('funding rates: sources that are down are not blamed on the symbols', async () => {
  answers(503);
  const down = await run('get_funding_rates', { symbols: ['OTTER', 'BTC'] });
  expect(down.notice?.message).toBe('Live funding rates are unavailable right now.');
  expect(down.content).not.toMatch(/check the symbols/);
  // The second source knows no such contract: that is an answer.
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('okx') ? Response.json({ data: [] }) : new Response('', { status: 451 }))));
  expect((await run('get_funding_rates', { symbols: ['OTTER'] })).content).toMatch(/check the symbols/);
});

it('a live page that cannot be drawn', async () => {
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  const out = await run('render_live_template', { template: '<p>{{ loop }}</p>', data: { loop } });
  expect(out.notice).toEqual({ level: 'warn', message: 'The live page could not be drawn.' });
});

it('a price that no source has: the person reads which one, the log keeps why', async () => {
  answers(503);
  const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const out = await run('get_stock', { symbol: 'ZQXW' });
  expect(out.notice).toEqual({ level: 'error', message: 'The price of ZQXW could not be looked up right now.' });
  const line = log.mock.calls.map(([l]) => String(l)).find((l) => l.includes('chat_market_quote_failed'));
  expect(JSON.parse(line!)).toMatchObject({ symbol: 'ZQXW', reason: expect.stringContaining('503') });
  log.mockRestore();
});

it('a page that is no public address, and a card whose lookup brought nothing', async () => {
  expect((await run('read_url', { url: 'ftp://files.example/a' })).notice?.message).toBe('One address is not a public web page, so it was not read.');
  answers(503);
  expect((await run('create_monitor', { tool: 'get_weather', args: { location: 'Zebraville' } })).notice?.message).toBe(
    'The live card could not be set up, because its first lookup brought nothing.'
  );
});

describe('a source that is down', () => {
  it.each(LOOKUPS)('%s says so to the person, and gives the model the reason', async (tool, args, said) => {
    vi.stubEnv('IPINFO_TOKEN', 'test');
    answers(503);
    const out = await run(tool, args);
    expect(out.notice).toEqual({ level: 'warn', message: said });
    expect(out.content).toMatch(/503|offline|unreachable|none of the name sources/);
    expect(out.artifacts ?? out.images ?? out.citations).toBeUndefined();
  });
});

it.each([
  ['define_word', { word: 'zebraville' }, 'No dictionary entry found for "zebraville".'],
  ['npm_package', { name: 'zebraville' }, 'No npm package found named "zebraville".'],
  ['tv_show', { query: 'zebraville' }, 'No TV show found for "zebraville".']
])('%s: a source that answers "there is no such thing" has not failed', async (tool, args, said) => {
  answers(404);
  expect(await run(tool, args)).toEqual({ content: said });
});

it.each([
  ['get_weather', { location: 'Zebraville' }, 'Couldn\'t find a place called "Zebraville".'],
  ['show_map', { places: ['Zebraville'] }, "Couldn't locate any of: Zebraville."]
])('%s: a place nobody knows is no failure either', async (tool, args, said) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })));
  expect(await run(tool, args)).toEqual({ content: said });
});

it('no tool answers with a failure and nothing for the person', () => {
  const quiet = ['server/src/ai/tools', 'server/src/ai/agents'].flatMap((dir) =>
    readdirSync(dir)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .flatMap((f) => readFileSync(`${dir}/${f}`, 'utf8').split('\n').map((line) => `${f}: ${line.trim()}`))
      .filter((line) => /return \{ content: .*(\bfailed: \$|Could not reach)/.test(line) && !line.includes('notice:'))
  );
  expect(quiet).toEqual([]);
});
