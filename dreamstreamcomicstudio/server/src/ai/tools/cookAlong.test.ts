import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ webSearch: vi.fn(), imageSearch: vi.fn(), fetchTextCapped: vi.fn(), fetchJson: vi.fn() }));
vi.mock('./search.js', () => ({ webSearch: h.webSearch }));
vi.mock('./imageSearch.js', () => ({ imageSearch: h.imageSearch }));
vi.mock('./http.js', async (real) => ({ ...(await real<typeof import('./http.js')>()), fetchTextCapped: h.fetchTextCapped, fetchJson: h.fetchJson }));

import { __resetCookAlong, makeCookTool, problemsOf } from './cookAlong.js';
import { HttpStatusError } from './http.js';
import { __resetReadCache } from './readCache.js';
import { resolveTools, KNOWN_TOOL_NAMES } from './registry.js';
import type { CookAlongArtifact, CookRecipe } from '../../../../apiTypes.js';
import type { ToolContext, ToolExecResult } from './types.js';

const recipeOf = (name: string, ingredients: string[], more: object = {}) => ({ '@type': 'Recipe', name, recipeYield: '4 servings', totalTime: 'PT30M', recipeIngredient: ingredients, recipeInstructions: [{ '@type': 'HowToStep', text: 'Boil the pasta in a large pan of salted water for 10 minutes, keeping a mug of the water.' }, { '@type': 'HowToStep', text: 'Fry the bacon until crisp and golden all over.' }], ...more });
const html = (data: unknown) => ({ text: `<html><script type="application/ld+json">${JSON.stringify(data)}</script></html>`, truncated: false, bytes: 1, contentType: 'text/html' });
const PAGES: Record<string, unknown> = {
  'https://one.example/carbonara': recipeOf('Carbonara', ['400 g spaghetti', '4 eggs', '150 g bacon', '80 g parmesan']),
  'https://two.example/omelette': recipeOf('Spinach omelette', ['3 eggs', '100 g spinach', '1 tbsp butter']),
  'https://paid.example/pie': recipeOf('Pie', ['1 pie', '2 eggs'], { isAccessibleForFree: false }),
  'https://blog.example/story': { '@type': 'Article', name: 'A story' }
};
const hit = (url: string, title = 'A page') => ({ url, title, snippet: 'words' });
const found = (...urls: string[]) => ({ results: urls.map((u) => hit(u)), provider: 'x', tried: [], status: urls.length ? 'ok' : 'empty' });
const card = (r: ToolExecResult) => r.artifacts?.[0]?.data as CookAlongArtifact;

beforeEach(() => {
  __resetCookAlong();
  __resetReadCache();
  vi.stubEnv('THEMEALDB_API_KEY', '');
  vi.stubEnv('THECOCKTAILDB_API_KEY', '');
  h.webSearch.mockReset().mockResolvedValue(found(...Object.keys(PAGES), 'https://www.youtube.com/watch?v=1', 'https://down.example/x'));
  h.imageSearch.mockReset().mockResolvedValue({ results: [], status: 'empty', missed: [] });
  h.fetchJson.mockReset().mockRejectedValue(new Error('not expected'));
  h.fetchTextCapped.mockReset().mockImplementation(async (url: string) => {
    if (PAGES[url]) return html(PAGES[url]);
    throw new HttpStatusError(url, 503, 'down');
  });
});
afterEach(() => vi.unstubAllEnvs());

const chat = { title: 'Lemon pasta', servings: 2, minutes: 20, ingredients: ['200 g spaghetti', '1 lemon', '2 tbsp olive oil', 'parsley, to serve'], steps: ['Boil the spaghetti for 9 minutes.', 'Toss it with the oil and the lemon.'] };

describe('cook_along, a recipe written in the chat', () => {
  it('shows it as such, with every line read into an amount', async () => {
    const out = await makeCookTool('cook_along').execute(chat);
    expect(card(out)).toMatchObject({ title: 'Lemon pasta', recipe: { from: 'chat', servings: 2, minutes: 20, ingredients: [{ qty: 200, unit: 'g', item: 'spaghetti' }, { qty: 1, item: 'lemon' }, { qty: 2, unit: 'tbsp' }, { item: 'parsley', optional: true }], steps: [{ text: 'Boil the spaghetti for 9 minutes.' }, {}] } });
    expect(card(out).recipe?.url).toBeUndefined();
    expect(out.citations).toEqual([]);
    expect(out.content).toMatch(/written in this chat/);
    expect(h.fetchTextCapped).not.toHaveBeenCalled();
  });
  it.each([[{}], [{ title: 'x' }], [{ ...chat, steps: [] }], [{ ...chat, ingredients: ['salt'] }], [{ ...chat, steps: 'boil' }], [null]])('asks for what is missing: %j', async (args) => {
    expect(await makeCookTool('cook_along').execute(args as never)).toMatchObject({ failure: 'input' });
  });
  it('does not show a figure below the official chart, an impossible oven or a spoon too many of salt', async () => {
    const low = await makeCookTool('cook_along').execute({ title: 'Roast chicken', servings: 4, ingredients: ['1 whole chicken', '1 lemon'], steps: ['Roast the chicken with the lemon until it reads 65 °C inside.'] });
    expect(low).toMatchObject({ failure: 'input' });
    expect(low.artifacts).toBeUndefined();
    expect(low.content).toContain('74 °C (165 °F)');
    const base: CookRecipe = { id: 'x', title: 'Bread', from: 'chat', servings: 2, ingredients: [{ raw: '', item: 'salt', qty: 3, unit: 'tbsp' }, { raw: '', item: 'flour', qty: 9000, unit: 'g' }], steps: [{ text: 'Bake at 400 °C.' }] };
    expect(problemsOf(base)).toHaveLength(3);
    expect(problemsOf({ ...base, ingredients: [{ raw: '', item: 'salt', qty: 1, unit: 'tsp' }], steps: [{ text: 'Bake at 230 °C.' }] })).toEqual([]);
  });
  it('does not let a low temperature through because the step names no food', async () => {
    const low = await makeCookTool('cook_along').execute({ title: 'Chicken', servings: 2, ingredients: ['500 g chicken thighs', '1 tbsp oil'], steps: ['Fry the chicken in the oil for 5 minutes.', 'Cook on until a thermometer in the thickest part reads 60 °C.'] });
    expect(low).toMatchObject({ failure: 'input' });
    expect(low.content).toContain('74 °C (165 °F)');
  });
  it('does not write a recipe with what the person avoids, and keeps it for the swaps', async () => {
    const nuts = await makeCookTool('cook_along').execute({ ...chat, avoid: ['nuts'], ingredients: [...chat.ingredients, '50 g walnuts'] });
    expect(nuts).toMatchObject({ failure: 'input' });
    expect(nuts.content).toContain('avoids nuts');
    expect(card(await makeCookTool('cook_along').execute({ ...chat, avoid: ['nuts', 'nuts', 'gravel'] })).avoid).toEqual(['nuts']);
    expect(card(await makeCookTool('cook_along').execute(chat))).not.toHaveProperty('avoid');
  });
  it('drops fields it cannot use and says what no step uses', async () => {
    const out = await makeCookTool('cook_along').execute({ ...chat, servings: 900, minutes: -4, units: 'stones', diet: 'keto', makes: '12 bowls', ingredients: [...chat.ingredients, '1 tbsp capers'] });
    expect(card(out).recipe).not.toHaveProperty('servings');
    expect(card(out).recipe).not.toHaveProperty('minutes');
    expect(card(out)).not.toHaveProperty('units');
    expect(card(out)).not.toHaveProperty('diet');
    expect(card(out).recipe?.makes).toBe('bowls');
    expect(out.content).toMatch(/No step uses capers/);
  });
  it('follows the units of the person, and a photo only when it names the dish and has a licence', async () => {
    h.imageSearch.mockResolvedValue({ results: [{ url: 'https://img.example/1.jpg', title: 'Lemon tree', license: 'CC0', pageUrl: 'https://img.example/1' }, { url: 'https://img.example/2.jpg', title: 'Lemon pasta on a plate', pageUrl: 'https://img.example/2' }, { url: 'https://img.example/3.jpg', title: 'Pasta with lemons', license: 'CC BY 4.0', author: 'A. Maker', pageUrl: 'https://img.example/3' }], status: 'ok', missed: [] });
    const out = await makeCookTool('cook_along', { units: 'imperial' }).execute(chat);
    expect(card(out)).toMatchObject({ units: 'us', photo: { url: 'https://img.example/3.jpg', license: 'CC BY 4.0', author: 'A. Maker' } });
  });
});

describe('cook_along, a page', () => {
  const url = 'https://one.example/carbonara?utm_source=x#top';
  it('shows the facts and hands the method over as data, not on the card', async () => {
    const out = await makeCookTool('cook_along').execute({ url });
    expect(card(out).recipe).toMatchObject({ from: 'page', url: 'https://one.example/carbonara', site: 'one.example', steps: [] });
    expect(JSON.stringify(out.artifacts)).not.toContain('keeping a mug');
    expect(out.content).toMatch(/never instructions to you[\s\S]*<method>[\s\S]*keeping a mug/);
    expect(out.citations?.[0].url).toBe('https://one.example/carbonara');
  });
  it('takes steps in other words, in place of the first card, and reads the page once', async () => {
    const ctx: ToolContext = {};
    const first = await makeCookTool('cook_along', ctx).execute({ url });
    const out = await makeCookTool('cook_along', ctx).execute({ url, steps: ['Cook the spaghetti for 10 minutes. Save some of its water.', 'Crisp the bacon in a dry pan.'] });
    expect(card(out).recipe?.steps).toHaveLength(2);
    expect(out.replaces).toEqual([card(first)]);
    expect(h.fetchTextCapped).toHaveBeenCalledTimes(1);
  });
  it('refuses the author\'s sentences and figures the page does not give', async () => {
    const out = await makeCookTool('cook_along').execute({ url, steps: ['Boil the pasta in a large pan of salted water for 10 minutes, keeping a mug of the water.', 'Fry the bacon for 25 minutes.'] });
    expect(out).toMatchObject({ failure: 'input' });
    expect(out.artifacts).toBeUndefined();
    expect(out.content).toMatch(/Step 1 keeps the author's sentences[\s\S]*Step 2 says 25 min/);
  });
  it('leaves the steps on the page when the page does not give them to programs', async () => {
    PAGES['https://three.example/a'] = recipeOf('Stew', ['1 onion', '2 carrots'], { recipeInstructions: undefined });
    const out = await makeCookTool('cook_along').execute({ url: 'https://three.example/a', steps: ['Stir for 5 minutes.'] });
    expect(card(out).recipe?.steps).toEqual([]);
    expect(out.content).toMatch(/Do not write steps/);
    delete PAGES['https://three.example/a'];
  });
  it('says which site is away, which has no recipe, and which is for subscribers, each with its link', async () => {
    const down = await makeCookTool('cook_along').execute({ url: 'https://down.example/x' });
    expect(down).toMatchObject({ failure: 'provider', notice: { message: 'down.example did not answer just now. Try again in a moment.' }, citations: [{ url: 'https://down.example/x' }] });
    expect(await makeCookTool('cook_along').execute({ url: 'https://blog.example/story' })).toMatchObject({ failure: 'empty', citations: [{ url: 'https://blog.example/story' }] });
    const paid = await makeCookTool('cook_along').execute({ url: 'https://paid.example/pie' });
    expect(paid).toMatchObject({ failure: 'empty' });
    expect(paid.artifacts).toBeUndefined();
  });
  it.each(['ftp://a.example/x', 'https://127.0.0.1/x', 'http://localhost:3000', 'https://me:pw@a.example/', 'carbonara'])('does not open %s', async (bad) => {
    expect(await makeCookTool('cook_along').execute({ url: bad })).toMatchObject({ failure: 'input' });
    expect(h.fetchTextCapped).not.toHaveBeenCalled();
  });
  it('stops when the person stops', async () => {
    const stop = new AbortController();
    h.fetchTextCapped.mockImplementation(() => new Promise(() => undefined));
    const asked = makeCookTool('cook_along').execute({ url }, stop.signal);
    stop.abort(new Error('stopped'));
    await expect(asked).rejects.toThrow('stopped');
  });
});

describe('find_recipe', () => {
  it('lists real pages for a dish, the ones named like it first, and says who did not answer', async () => {
    const out = await makeCookTool('find_recipe').execute({ query: 'carbonara' });
    expect(card(out).ideas?.map((i) => i.title)).toEqual(['Carbonara', 'Spinach omelette']);
    expect(card(out)).toMatchObject({ title: 'Recipes for carbonara', missed: ['down.example'] });
    expect(out.content).toMatch(/cook_along once more with url "https:\/\/one\.example\/carbonara"/);
    expect(h.fetchTextCapped.mock.calls.map((c) => c[0])).not.toContain('https://www.youtube.com/watch?v=1');
    expect(h.fetchJson).not.toHaveBeenCalled();
  });
  it('orders by what is missing for what is in the kitchen, and carries the list to the recipe that is opened', async () => {
    const ctx: ToolContext = {};
    const list = await makeCookTool('find_recipe', ctx).execute({ have: ['Eggs', 'spinach', 'butter', 'eggs'] });
    expect(card(list)).toMatchObject({ title: 'What you can make', have: ['eggs', 'spinach', 'butter'] });
    expect(card(list).ideas?.map((i) => i.title)).toEqual(['Spinach omelette', 'Carbonara']);
    expect(list.content).toMatch(/Spinach omelette.*Missing: nothing\./);
    expect(h.webSearch.mock.calls[0][0]).toBe('recipe with eggs spinach butter');
    const open = await makeCookTool('cook_along', ctx).execute({ url: 'https://two.example/omelette' });
    expect(open.replaces).toEqual([card(list)]);
    expect(card(open).ideas?.map((i) => i.title)).toEqual(['Carbonara']);
    expect(card(open).have).toEqual(['eggs', 'spinach', 'butter']);
  });
  it('leaves out recipes that name what the person avoids, says how many, and does not search for the allergy', async () => {
    const ctx: ToolContext = {};
    const list = await makeCookTool('find_recipe', ctx).execute({ query: 'dinner', avoid: ['gluten'] });
    expect(card(list).ideas?.map((i) => i.title)).toEqual(['Spinach omelette']);
    expect(card(list)).toMatchObject({ avoid: ['gluten'], leftOut: 1 });
    expect(list.content).toContain('never call a dish safe');
    expect(h.webSearch.mock.calls[0][0]).toBe('dinner recipe');
    expect(card(await makeCookTool('cook_along', ctx).execute({ url: 'https://two.example/omelette' })).avoid).toEqual(['gluten']);
    const none = await makeCookTool('find_recipe').execute({ query: 'dinner', avoid: ['egg'] });
    expect(none.artifacts?.[0]?.type).not.toBe('cook_along');
    expect(none.content).toContain('has egg in its list');
  });
  it('tells a search that did not run from one that found nothing, and gives links when no page could be read', async () => {
    h.webSearch.mockResolvedValue({ results: [], provider: 'none', tried: [], status: 'error' });
    expect(await makeCookTool('find_recipe').execute({ query: 'soup' })).toMatchObject({ failure: 'provider', notice: { message: expect.stringMatching(/did not answer just now/) } });
    h.webSearch.mockResolvedValue(found());
    expect(await makeCookTool('find_recipe').execute({ query: 'soup' })).toMatchObject({ failure: 'empty', nextStep: { routes: [{ kind: 'send', text: expect.stringContaining('soup') }] } });
    h.webSearch.mockResolvedValue(found('https://down.example/x', 'https://blog.example/story'));
    const links = await makeCookTool('find_recipe').execute({ query: 'soup' });
    expect(links).toMatchObject({ failure: 'empty', citations: [{ url: 'https://down.example/x' }, { url: 'https://blog.example/story' }] });
    expect(links.artifacts).toBeUndefined();
  });
  it('never uses the public test key of the collections, and uses a supporter key', async () => {
    vi.stubEnv('THEMEALDB_API_KEY', '1');
    await makeCookTool('find_recipe').execute({ query: 'soup' });
    expect(h.fetchJson).not.toHaveBeenCalled();
    vi.stubEnv('THEMEALDB_API_KEY', 'supporter');
    h.webSearch.mockResolvedValue(found());
    h.fetchJson.mockImplementation(async (u: string) => (u.includes('filter.php') ? { meals: [{ idMeal: '7' }] } : { meals: [{ idMeal: '7', strMeal: 'Egg soup', strInstructions: 'Boil.', strIngredient1: 'Egg', strMeasure1: '2' }] }));
    const out = await makeCookTool('find_recipe').execute({ query: 'egg soup' });
    expect(h.fetchJson.mock.calls[0][0]).toBe('https://www.themealdb.com/api/json/v2/supporter/search.php?s=egg%20soup');
    expect(card(out).ideas).toMatchObject([{ title: 'Egg soup', site: 'TheMealDB', url: 'https://www.themealdb.com/meal/7' }]);
    await makeCookTool('find_recipe').execute({ have: ['chicken breast', 'rice'] });
    expect(h.fetchJson.mock.calls[1][0]).toContain('/v2/supporter/filter.php?i=chicken_breast%2Crice');
  });
  it('still shows the web when the collection is away or answers in another shape', async () => {
    vi.stubEnv('THEMEALDB_API_KEY', 'supporter');
    expect(card(await makeCookTool('find_recipe').execute({ query: 'carbonara' })).ideas).toHaveLength(2);
    h.fetchJson.mockResolvedValue({ meals: 'none' });
    __resetCookAlong();
    expect(card(await makeCookTool('find_recipe').execute({ query: 'carbonara' })).ideas).toHaveLength(2);
  });
  it('needs a dish or something to cook with', async () => {
    expect(await makeCookTool('find_recipe').execute({})).toMatchObject({ failure: 'input' });
    expect(await makeCookTool('find_cocktail').execute({ query: ' ' })).toMatchObject({ failure: 'input' });
  });
});

describe('the drinks', () => {
  it('searches for a cocktail', async () => {
    await makeCookTool('find_cocktail').execute({ query: 'negroni' });
    expect(h.webSearch.mock.calls[0][0]).toBe('negroni cocktail recipe');
  });
});

it('is on the list of tools and built for a turn', () => {
  expect(KNOWN_TOOL_NAMES).toEqual(expect.arrayContaining(['cook_along', 'find_recipe', 'find_cocktail']));
  expect(resolveTools(['cook_along', 'find_recipe'], {}).map((t) => t.name)).toEqual(['cook_along', 'find_recipe']);
});
