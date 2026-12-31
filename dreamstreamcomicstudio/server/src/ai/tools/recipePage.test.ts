import { describe, expect, it } from 'vitest';
import { ingredientLines, jsonLdBlocks, minutesOf, plainText, recipeFromCollection, recipeFromPage, yieldOf } from './recipePage.js';
import { copiedSteps, notOnPage } from './recipeWords.js';

const page = (...blocks: unknown[]) => `<html><head>${blocks.map((b) => `<script type="application/ld+json">${typeof b === 'string' ? b : JSON.stringify(b)}</script>`).join('\n')}</head><body><p>Hello</p></body></html>`;
const AT = '2026-12-30T10:00:00.000Z';
const URL_ = 'https://www.kitchen.example/tomato-soup';
const soup = {
  '@context': 'https://schema.org', '@type': 'Recipe', name: 'Tomato soup', author: { '@type': 'Person', name: 'A. Cook' }, recipeYield: ['4', '4 servings'], prepTime: 'PT10M', cookTime: 'PT25M', totalTime: 'PT35M',
  recipeIngredient: ['1 kg ripe tomatoes, halved', '2 tbsp olive oil', '1 onion, chopped', 'Basil, to serve'],
  recipeInstructions: [
    { '@type': 'HowToStep', text: 'Heat the oven to 200°C and roast the tomatoes for 25 minutes until they collapse and their edges start to darken.' },
    { '@type': 'HowToStep', text: 'Fry the onion in the oil, then blend everything until smooth.' }
  ]
};

describe('a recipe page', () => {
  it('reads the facts and keeps the method apart from them', () => {
    const r = recipeFromPage(page(soup), URL_, AT)!;
    expect(r.recipe).toMatchObject({ title: 'Tomato soup', from: 'page', url: URL_, site: 'kitchen.example', author: 'A. Cook', servings: 4, minutes: 35, prepMinutes: 10, cookMinutes: 25, readAt: AT, steps: [] });
    expect(r.recipe.ingredients).toMatchObject([{ qty: 1, unit: 'kg', item: 'ripe tomatoes', note: 'halved' }, { qty: 2, unit: 'tbsp', item: 'olive oil' }, { qty: 1, item: 'onion' }, { item: 'Basil', optional: true }]);
    expect(r.method).toHaveLength(2);
    expect(JSON.stringify(r.recipe)).not.toContain('collapse');
  });
  it.each([
    ['inside @graph', { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, soup] }],
    ['in a list', [{ '@type': 'Organization' }, soup]],
    ['with several types', { ...soup, '@type': ['Recipe', 'NewsArticle'] }],
    ['with a full type name', { ...soup, '@type': 'http://schema.org/Recipe' }],
    ['as the main thing of the page', { '@type': 'WebPage', mainEntity: soup }]
  ])('finds it %s', (_n, data) => {
    expect(recipeFromPage(page(data), URL_, AT)?.recipe.title).toBe('Tomato soup');
  });
  it('is not stopped by a broken block, raw line breaks or a comment around the data', () => {
    expect(recipeFromPage(page('{"@type":', soup), URL_, AT)?.recipe.title).toBe('Tomato soup');
    expect(recipeFromPage(page(`<!-- ${JSON.stringify(soup).replace('Fry the onion', 'Fry\nthe onion')} -->`), URL_, AT)?.method).toHaveLength(2);
  });
  it('reads sections, plain text with markup, and lists of words', () => {
    const sections = recipeFromPage(page({ ...soup, recipeInstructions: [{ '@type': 'HowToSection', name: 'Sauce:', itemListElement: [{ '@type': 'HowToStep', text: 'Stir.' }] }, { '@type': 'HowToSection', name: 'Pasta', itemListElement: [{ '@type': 'HowToStep', name: 'Boil it.' }] }] }), URL_, AT)!;
    expect(sections.method).toEqual([{ text: 'Stir.', part: 'Sauce' }, { text: 'Boil it.', part: 'Pasta' }]);
    const text = recipeFromPage(page({ ...soup, recipeInstructions: '<ol><li>1. Chop &amp; salt.</li><li>Step 2</li><li>Bake.</li></ol>' }), URL_, AT)!;
    expect(text.method.map((m) => m.text)).toEqual(['Chop & salt.', 'Bake.']);
    expect(recipeFromPage(page({ ...soup, recipeInstructions: ['Chop.', 'Bake.'] }), URL_, AT)?.method).toHaveLength(2);
  });
  it('takes half an answer: no method, no yield, no times', () => {
    const r = recipeFromPage(page({ '@type': 'Recipe', name: 'Toast', recipeIngredient: '2 slices bread\n1 tsp butter' }), URL_, AT)!;
    expect(r.recipe.ingredients).toHaveLength(2);
    expect(r).toMatchObject({ method: [], recipe: { title: 'Toast' } });
    expect(r.recipe.servings).toBeUndefined();
    expect(r.recipe.minutes).toBeUndefined();
  });
  it('has nothing to say of a page without a recipe, without ingredients, or without data', () => {
    expect(recipeFromPage(page({ '@type': 'Article', name: 'Soup' }), URL_, AT)).toBeNull();
    expect(recipeFromPage(page({ '@type': 'Recipe', name: 'Soup' }), URL_, AT)).toBeNull();
    expect(recipeFromPage(page('null', '[]', '"x"', '5'), URL_, AT)).toBeNull();
    expect(recipeFromPage('<html><script type="application/ld+json">{', URL_, AT)).toBeNull();
    expect(recipeFromPage('', URL_, AT)).toBeNull();
  });
  it('marks a page for subscribers', () => {
    expect(recipeFromPage(page({ ...soup, isAccessibleForFree: 'False' }), URL_, AT)?.paid).toBe(true);
    expect(recipeFromPage(page({ ...soup, isAccessibleForFree: true }), URL_, AT)?.paid).toBeUndefined();
  });
  it('cuts long things short and drops markup from every field', () => {
    const r = recipeFromPage(page({ ...soup, name: `<b>Soup</b> ${'x'.repeat(900)}`, recipeIngredient: Array.from({ length: 300 }, (_, i) => `${i + 1} things number ${'abcdefghij'[i % 10]}${i}`) }), URL_, AT)!;
    expect(r.recipe.title.length).toBeLessThanOrEqual(140);
    expect(r.recipe.title.startsWith('Soup x')).toBe(true);
    expect(r.recipe.ingredients.length).toBeLessThanOrEqual(60);
    expect(plainText('&lt;script&gt;x&lt;/script&gt;Salt\u202e')).not.toMatch(/[<>\u202e]/);
  });
  it('looks at the data blocks only', () => {
    expect(jsonLdBlocks('<script>var a = 1</script><SCRIPT TYPE="application/ld+json">{"a":1}</SCRIPT>')).toEqual(['{"a":1}']);
  });
  it.each([['PT1H30M', 90], ['P0DT0H45M', 45], ['P1D', 1440], ['PT90S', 2], ['1 hour 15 mins', 75], ['40', 40], [30, 30], ['PT0M', null], ['soon', null], [null, null], ['PT999H', null]])('reads the time %s', (said, min) => expect(minutesOf(said)).toBe(min));
  it.each([
    [4, { servings: 4 }], ['Serves 6-8', { servings: 6 }], [['12', '12 cookies'], { servings: 12, makes: 'cookies' }], ['1 loaf', { servings: 1, makes: 'loaf' }], ['one 9 inch pie', {}], ['2 cups', {}], ['', {}], [undefined, {}], ['0', {}],
    [{ '@type': 'QuantitativeValue', value: 8, unitText: 'servings' }, { servings: 8 }], ['24 (2-inch) cookies', { servings: 24 }]
  ])('reads the yield %j', (said, want) => expect(yieldOf(said)).toEqual(want));
  it('names the parts of a list and does not repeat a line', () => {
    expect(ingredientLines(['For the sauce:', '1 onion', '1 onion', 'For the pasta:', '1 onion'])).toMatchObject([{ item: 'onion', part: 'For the sauce' }, { item: 'onion', part: 'For the pasta' }]);
  });
});

describe('a record of the collections', () => {
  const meal = { idMeal: '52982', strMeal: 'Spaghetti alla Carbonara', strInstructions: 'Boil the pasta.\r\nFry the pork.', strIngredient1: 'Spaghetti', strMeasure1: '320g', strIngredient2: 'Egg Yolks', strMeasure2: '6', strIngredient3: '', strMeasure3: ' ', strIngredient4: null };
  it('is read into facts, with a link to its page', () => {
    const r = recipeFromCollection(meal, 'meal', AT)!;
    expect(r.recipe).toMatchObject({ site: 'TheMealDB', url: 'https://www.themealdb.com/meal/52982', ingredients: [{ qty: 320, unit: 'g', item: 'Spaghetti' }, { qty: 6, item: 'Egg Yolks' }] });
    expect(r.method.map((m) => m.text)).toEqual(['Boil the pasta.', 'Fry the pork.']);
  });
  it.each([null, 'x', {}, { idMeal: 'x', strMeal: 'A', strIngredient1: 'B' }, { idMeal: '1', strMeal: 'A' }])('is nothing when the shape is wrong: %j', (r) => expect(recipeFromCollection(r, 'meal', AT)).toBeNull());
});

describe('the method in other words', () => {
  const { method, recipe } = recipeFromPage(page(soup), URL_, AT)!;
  it('refuses the author\'s own sentences and takes new ones', () => {
    expect(copiedSteps(['Heat the oven to 200°C and roast the tomatoes for 25 minutes until they collapse.'], method)).toEqual([1]);
    expect(copiedSteps(['First, fry the onion in the oil, then blend everything until smooth, and taste it.'], method)).toEqual([1]);
    expect(copiedSteps(['Roast the tomatoes at 200 °C for 25 minutes. They should slump and catch at the edges.', 'Soften the onion in the oil. Blend it with the tomatoes.'], method)).toEqual([]);
    expect(copiedSteps(['Serve at once.'], [{ text: 'Serve at once.' }])).toEqual([]);
  });
  it('finds a time, a heat or an amount that the page does not state', () => {
    expect(notOnPage(['Roast at 200 °C for 25 minutes.', 'Rest.'], { method, recipe })).toEqual([]);
    expect(notOnPage(['Roast at 220 °C for 40 minutes.', 'Pour in 3 tbsp oil.'], { method, recipe })).toEqual(['Step 1 says 40 min', 'Step 1 says 220 °C', 'Step 2 says 3 tbsp']);
    expect(notOnPage(['Roast at 390 °F.'], { method, recipe })).toEqual([]);
  });
  it('counts both ends of a range, a bare oven figure, and many times in one paragraph', () => {
    const long = [{ text: 'Bake at 180 for 20-25 minutes. Rest 5 minutes. Chill 10 minutes. Fry 3 minutes. Stir 2 minutes. Wait 40 minutes.' }];
    expect(notOnPage(['Bake at 180 °C for 25 minutes.', 'Wait 40 minutes.'], { method: long, recipe })).toEqual([]);
  });
});
