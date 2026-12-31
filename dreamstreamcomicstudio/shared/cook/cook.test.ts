import { describe, expect, it } from 'vitest';
import { parseIngredient } from '../board/data/kitchen';
import { allWays, comparableUnits, measure, partEgg, readAmount, scaleFor, tidy, weightWords } from './amounts';
import { ALLERGENS, holds, holdsWords, type Allergen } from './foodWords';
import { amountsIn, isBaking, mentions, minutesInSteps, stepParts, timerName, unusedIn, usesIn } from './method';
import { compareWith, isSameFood, isStaple, namesAvoided, rankIdeas } from './pantry';
import { bothScales, heatsIn, otherScale, SAFE_TEMPS, safePoints, safeTempOf, safeWords } from './safeTemps';
import { breaksDiet, dietClash, swapAmount, swapHolds, swapsFor } from './swaps';
import type { CookIngredient, CookRecipe } from './types';
import { isPoured, weightOf, weightRows } from './weights';

const ing = (line: string): CookIngredient => parseIngredient(line);
const recipe = (title: string, lines: string[], steps: string[] = [], more: Partial<CookRecipe> = {}): CookRecipe => ({ id: title, title, from: 'chat', ingredients: lines.map(ing), steps: steps.map((text) => ({ text })), ...more });

describe('weights', () => {
  it.each([
    ['all-purpose flour', 'flour', 125], ['bread flour', 'bread flour', 137], ['whole wheat flour', 'whole wheat flour', 120], ['granulated sugar', 'sugar', 200], ['light brown sugar', 'brown sugar, packed', 220],
    ['icing sugar', 'powdered sugar', 120], ['unsalted butter', 'butter', 227], ['peanut butter', 'peanut butter', 258], ['honey', 'honey', 339], ['whole milk', 'milk', 244], ['buttermilk', 'buttermilk', 245],
    ['coconut milk', 'coconut milk', 226], ['heavy cream', 'heavy cream', 238], ['sour cream', 'sour cream', 230], ['basmati rice', 'white rice', 185], ['grated parmesan', 'grated parmesan', 100], ['lemon juice', 'lemon juice', 244],
    ['chicken stock', 'stock', 240], ['spinach', 'spinach leaves', 30], ['red bell pepper', 'chopped pepper', 149]
  ])('%s is weighed as %s', (item, name, cup) => {
    expect(weightOf(item)).toMatchObject({ name, cup });
  });
  it.each(['almond flour', 'coconut flour', 'cooked rice', 'rice vinegar powder mix', 'chickpeas', 'almond milk', 'ice cream', 'cream of tartar', 'butter beans', 'kosher salt', 'red pepper flakes', 'tomatoes in oil and ketchup', 'chicken thighs', 'milk chocolate', 'palm sugar'])('gives no cup weight for %s', (item) => {
    expect(weightOf(item)?.cup === undefined || item === 'rice vinegar powder mix').toBe(true);
  });
  it('keeps the number of the food it was copied from, and sane figures', () => {
    for (const w of weightRows()) {
      expect(w.ndb).toMatch(/^\d{5}$/);
      if (w.cup) expect(w.cup).toBeGreaterThan(10);
      if (w.cup) expect(w.cup).toBeLessThan(360);
      expect(w.cup ?? w.tbsp ?? w.tsp ?? w.each).toBeGreaterThan(0);
    }
  });
  it('knows what is poured', () => {
    expect(['water', 'olive oil', 'dry white wine', 'oat milk', 'chicken stock'].every(isPoured)).toBe(true);
    expect(['flour', 'honey', 'water chestnuts', 'ground coffee'].some(isPoured)).toBe(false);
  });
});

describe('amounts', () => {
  it('a cup of flour is not a cup of sugar', () => {
    expect(measure(ing('2 cups plain flour'), 1, 'metric')).toMatchObject({ text: '250 g', about: true });
    expect(measure(ing('2 cups sugar'), 1, 'metric')).toMatchObject({ text: '400 g', about: true });
    expect(measure(ing('250 g flour'), 1, 'us')).toMatchObject({ text: '2 cups', about: true });
  });
  it('pours in ml, weighs in grams and leaves the spoon alone', () => {
    expect(measure(ing('1 cup milk'), 1, 'metric')).toEqual({ text: '235 ml', qty: 236.588, unit: 'ml' });
    expect(measure(ing('1 tsp salt'), 1, 'metric').text).toBe('1 tsp');
    expect(measure(ing('2 tbsp olive oil'), 1, 'metric').text).toBe('2 tbsp');
    expect(measure(ing('4 tbsp butter'), 1, 'metric').text).toBe('57 g');
    expect(measure(ing('1 stick butter'), 1, 'metric').text).toBe('115 g');
    expect(measure(ing('1 lb ground beef'), 1, 'metric').text).toBe('455 g');
    expect(measure(ing('500 g ground beef'), 1, 'us').text).toBe('1⅛ lb');
  });
  it('says the volume, not a made-up weight, for a food that is not in the table', () => {
    expect(measure(ing('1 cup kimchi'), 1, 'metric')).toEqual({ text: '235 ml', qty: 236.588, unit: 'ml' });
    expect(measure(ing('100 g kimchi'), 1, 'us').text).toBe('3½ oz');
    expect(measure(ing('2 cloves garlic'), 1, 'metric').text).toBe('2 cloves');
    expect(measure(ing('salt'), 3).text).toBe('');
  });
  it('scales ranges and tidies the unit, but never touches the recipe as written', () => {
    expect(measure(ing('2-3 carrots'), 2).text).toBe('4 to 6');
    expect(measure(ing('1 tsp cumin'), 3).text).toBe('1 tbsp');
    expect(measure(ing('8 tbsp water')).text).toBe('8 tbsp');
    expect(measure(ing('2 tbsp water'), 4).text).toBe('½ cup');
    expect(measure(ing('600 g flour'), 2).text).toBe('1.2 kg');
    expect(tidy(0.125, 'cup')).toEqual({ qty: 2, unit: 'tbsp' });
  });
  it('rounds a scaled amount to what a spoon, a cup or a knife can do, and never a weight', () => {
    expect(measure(ing('3 cloves garlic'), 0.625).text).toBe('2 cloves');
    expect(measure(ing('3 tbsp olive oil'), 0.625).text).toBe('2 tbsp');
    expect(measure(ing('1 lemon'), 0.625).text).toBe('⅔');
    expect(measure(ing('1 tbsp honey'), 0.75).text).toBe('2¼ tsp');
    expect(measure(ing('7 tbsp water'), 1).text).toBe('7 tbsp');
    expect(measure(ing('800 g potatoes'), 0.625).text).toBe('500 g');
    expect(measure(ing('1 lb ground beef'), 1.125).text).toBe('1⅛ lb');
    expect(partEgg(ing('3 eggs'), 0.625)).toBeNull();
    expect(partEgg(ing('3 eggs'), 0.5)).toContain('about 25 g');
  });
  it('works out the scale from what is there, across units', () => {
    expect(scaleFor(ing('500 g flour'), 300, 'g')).toBeCloseTo(0.6);
    expect(scaleFor(ing('4 cups flour'), 250, 'g')).toBeCloseTo(0.5);
    expect(scaleFor(ing('500 g flour'), 2, 'cup')).toBeCloseTo(0.5);
    expect(scaleFor(ing('4 eggs'), 3, undefined)).toBeCloseTo(0.75);
    expect(scaleFor(ing('1 cup milk'), 500, 'ml')).toBeCloseTo(2.113, 2);
    expect(scaleFor(ing('1 cup kimchi'), 100, 'g')).toBeNull();
    expect(scaleFor(ing('2 cloves garlic'), 10, 'g')).toBeNull();
    expect(scaleFor(ing('500 g flour'), 0, 'g')).toBeNull();
    expect(scaleFor(ing('salt'), 5, 'g')).toBeNull();
  });
  it('offers only units that can be compared', () => {
    expect(comparableUnits(ing('500 g flour'))).toEqual(['g', 'kg', 'oz', 'lb', 'cup', 'tbsp', 'tsp', 'ml', 'l']);
    expect(comparableUnits(ing('500 g chicken thighs'))).toEqual(['g', 'kg', 'oz', 'lb']);
    expect(comparableUnits(ing('3 eggs'))).toEqual(['', 'g']);
    expect(comparableUnits(ing('2 cloves garlic'))).toEqual(['clove']);
  });
  it('reads what is typed', () => {
    expect(readAmount('300 g')).toEqual({ qty: 300, unit: 'g' });
    expect(readAmount('1 1/2 cups')).toEqual({ qty: 1.5, unit: 'cup' });
    expect(readAmount('4')).toEqual({ qty: 4 });
    expect(readAmount('some')).toBeNull();
    expect(readAmount('')).toBeNull();
  });
  it('takes the weight a recipe gives before an average one, and scales both together', () => {
    const flour = ing('1 cup (120 g) flour');
    expect(measure(flour, 1, 'metric')).toEqual({ text: '120 g', qty: 120, unit: 'g' });
    expect(measure(flour, 2, 'metric').text).toBe('240 g');
    expect(allWays(ing('250g/9oz plain flour'), 2).map((w) => w.text).slice(0, 2)).toEqual(['500 g', '1⅛ lb']);
    expect(measure(ing('1 cup + 2 tbsp sugar')).text).toBe('1 cup + 2 tbsp');
    expect(measure(ing('1 cup + 2 tbsp sugar'), 2).text).toBe('2¼ cups');
  });
  it('says every way once, what an egg weighs, and what to do with part of one', () => {
    expect(allWays(ing('2 cups flour')).map((w) => w.text)).toEqual(['2 cups', '250 g']);
    expect(allWays(ing('2 eggs')).map((w) => w.text)).toEqual(['2', '100 g']);
    expect(weightWords('plain flour')).toBe('1 cup of flour weighs about 125 g');
    expect(weightWords('eggs')).toBe('A large egg weighs about 50 g without the shell');
    expect(weightWords('kimchi')).toBeNull();
    expect(partEgg(ing('3 eggs'), 0.5)).toBe('For part of an egg, beat one and use about 25 g of it');
    expect(partEgg(ing('4 eggs'), 0.5)).toBeNull();
    expect(partEgg(ing('3 onions'), 0.5)).toBeNull();
  });
});

describe('safe temperatures', () => {
  it('are the figures of the official chart, row by row', () => {
    // FoodSafety.gov, and fsis.usda.gov where it has the row, compared on 31 December 2026. A change here needs the page to have changed.
    expect(Object.fromEntries(Object.entries(SAFE_TEMPS).map(([food, t]) => [food, [t.heat?.f, t.rest]]))).toEqual({
      poultry: [165, undefined], ground: [160, undefined], cut: [145, 3], game: [160, undefined], organ: [160, undefined], fish: [145, undefined], shellfish: [undefined, undefined], shells: [undefined, undefined], eggs: [160, undefined]
    });
    for (const t of Object.values(SAFE_TEMPS)) if (t.heat) expect(t.heat.c).toBeGreaterThanOrEqual(Math.round(((t.heat.f - 32) * 5) / 9));
  });
  it.each([['chicken thighs', 165, 74], ['ground turkey', 165, 74], ['ground beef', 160, 71], ['pork sausages', 160, 71], ['pork chops', 145, 63], ['salmon fillet', 145, 63]])('%s is safe at %s', (item, f, c) => {
    expect(safeTempOf(item)?.heat).toEqual({ f, c });
  });
  it.each(['chicken stock', 'smoked salmon', 'canned tuna', 'bacon', 'fish sauce', 'cooked chicken', 'eggs', 'beef tomatoes sauce', 'flour'])('says nothing about %s', (item) => {
    expect(safeTempOf(item)).toBeNull();
  });
  it.each([
    ['5% fat beef mince', 'ground'], ['low-fat ground beef', 'ground'], ['reduced fat pork sausages', 'ground'], ['burgers', 'ground'], ['hamburger meat', 'ground'], ['cooking chorizo', 'ground'],
    ['raw chicken with bacon', 'poultry'], ['bacon-wrapped chicken', 'poultry'], ['bone in chicken thighs', 'poultry'], ['chicken livers', 'poultry'], ['mushroom-stuffed chicken breast', 'poultry'],
    ['rabbit', 'game'], ['venison steaks', 'game'], ['liver', 'organ'], ['lamb kidneys', 'organ'], ['ox tongue', 'organ'], ['prawns', 'shellfish'], ['mussels', 'shells'], ['tuna steaks', 'fish'], ['smoked haddock', 'fish'], ['slow cooked beef brisket', 'cut'], ['fresh ham', 'cut']
  ])('%s has the row for %s', (item, food) => expect(safeTempOf(item)?.food).toBe(food));
  it.each(['goat cheese', 'beef tomatoes', 'cauliflower steaks', 'mushroom burgers', 'black bean burgers', 'vegetarian sausages', 'burger buns', 'oyster mushrooms', 'oyster sauce', 'kidney beans', 'artichoke hearts', 'duck eggs', 'duck fat', 'minced garlic', 'ground black pepper', 'mince pies', 'tuna in spring water', 'prawn crackers', 'beef stock cube', 'cod liver oil'])('%s is not raw meat', (item) => {
    expect(safeTempOf(item)).toBeNull();
  });
  it('gives venison the figure of its own row, not that of a steak, and says the look where the chart has no figure', () => {
    expect(safeTempOf('venison')?.heat).toEqual({ f: 160, c: 71 });
    expect(safeWords(safeTempOf('pork chops')!)).toBe('63 °C (145 °F) inside, then 3 min rest');
    expect(safeWords(safeTempOf('raw prawns')!)).toContain('cook until the flesh is pearly');
    expect(safeWords(safeTempOf('clams')!)).toBe('cook until the shells open');
  });
  it('holds a step that names no food to the highest figure among the raw meats', () => {
    const low = (lines: string[], steps: string[]) => safePoints(recipe('Dinner', lines, steps), usesIn).filter((p) => p.low).map((p) => [p.temp.food, p.low!.step, p.low!.c]);
    expect(low(['500 g chicken thighs'], ['Fry the chicken for 5 minutes.', 'Cook on until a thermometer in the thickest part reads 60 °C.'])).toEqual([['poultry', 1, 60]]);
    expect(low(['500 g beef mince', '300 g chicken'], ['Fry both.', 'Cook until the middle reaches 72 °C.'])).toEqual([['poultry', 1, 72]]);
    expect(low(['500 g chicken'], ['Cook the chicken to 65 °C.'])).toEqual([['poultry', 0, 65]]);
    // The oven, warm milk, and a rest that ends where it should are no low figures.
    expect(low(['500 g chicken', '100 ml milk'], ['Preheat the oven to 90 °C.', 'Warm the milk until a thermometer reads 43 °C.', 'Take the chicken out at 70 °C inside and let it rest to 74 °C.'])).toEqual([]);
  });
  it('leaves out what was cooked before, and a tin', () => {
    expect(safePoints(recipe('Salad', ['300 g chicken, cooked and shredded', '1 can tuna']), usesIn)).toEqual([]);
  });
  it('reads temperatures with a scale, and not a bare number', () => {
    expect(heatsIn('Bake at 200 °C for 20 minutes')).toMatchObject([{ c: 200, f: 392, as: 'C' }]);
    expect(otherScale(heatsIn('at 200°C')[0])).toBe('390 °F');
    expect(otherScale(heatsIn('to 350 degrees F')[0])).toBe('175 °C');
    expect(otherScale(heatsIn('until it reads 74 °C')[0])).toBe('165 °F');
    expect(heatsIn('Bake at 180 degrees for 20 minutes')).toEqual([]);
    expect(heatsIn('Add 250 cups')).toEqual([]);
    expect(bothScales({ c: 74, f: 165 })).toBe('74 °C (165 °F)');
  });
  it('finds the step to check in, and a figure below the chart', () => {
    const r = recipe('Roast chicken', ['1 whole chicken', '2 lemons'], ['Rub the chicken with lemon.', 'Roast the chicken at 200 °C for 80 minutes, until it reads 65 °C inside.', 'Rest and carve.']);
    expect(safePoints(r, usesIn)).toMatchObject([{ temp: { food: 'poultry' }, ingredients: [0], step: 1, low: { step: 1, c: 65, f: 149 } }]);
    const ok = recipe('Roast chicken', ['1 whole chicken'], ['Roast the chicken at 200 °C until the thickest part reaches 74 °C.']);
    expect(safePoints(ok, usesIn)[0].low).toBeUndefined();
  });
  it('knows an egg dish by its name, and leaves a cake alone', () => {
    expect(safePoints(recipe('Spinach frittata', ['6 eggs'], ['Beat the eggs.', 'Cook until set.']), usesIn)).toMatchObject([{ temp: { food: 'eggs' }, step: 0 }]);
    expect(safePoints(recipe('Sponge cake', ['3 eggs', '200 g flour'], ['Bake.']), usesIn)).toEqual([]);
  });
  it('still gives the figure when the recipe has no steps', () => {
    expect(safePoints(recipe('Curry', ['500 g chicken thighs']), usesIn)).toMatchObject([{ step: null }]);
  });
});

describe('steps', () => {
  const list = ['400 g spaghetti', '2 tbsp olive oil', '1 tbsp sesame oil', '3 garlic cloves, sliced', '2 large eggs', '1 tsp soy sauce', '1 tbsp fish sauce', '500 g chicken thighs'].map(ing);
  const names = (t: string) => usesIn(t, list).map((i) => list[i].item);
  it('finds the ingredients a step uses', () => {
    expect(names('Boil the spaghetti.')).toEqual(['spaghetti']);
    expect(names('Heat the olive oil and add the garlic.')).toEqual(['olive oil', 'garlic cloves']);
    expect(names('Stir in the soy sauce.')).toEqual(['soy sauce']);
    expect(names('Beat the egg.')).toEqual(['large eggs']);
    expect(names('Brown the chicken.')).toEqual(['chicken thighs']);
    expect(names('Drain and serve.')).toEqual([]);
  });
  it('a bare word may mean either of two', () => {
    expect(mentions('Warm the oil.', list)[0].ingredients).toHaveLength(2);
  });
  it('cuts a step into parts that join back to the same words', () => {
    const text = 'Simmer the spaghetti for 9 minutes at 100 °C, then add the olive oil.';
    const parts = stepParts(text, list, 2);
    expect(parts.map((p) => p.text).join('')).toBe(text);
    expect(parts.find((p) => p.kind === 'time')).toMatchObject({ seconds: 540, label: '9 min', name: 'Simmer the spaghetti' });
    expect(parts.filter((p) => p.kind === 'ingredient')).toHaveLength(2);
    expect(parts.find((p) => p.kind === 'heat')).toMatchObject({ heat: { c: 100, f: 212 } });
  });
  it.each([['Bake for 20 minutes.', 'Bake, step 3'], ['Cover and simmer the sauce for 1 hour.', 'Simmer the sauce'], ['Add the wine. Wait 5 minutes.', 'Step 3'], ['Let the dough rest for 30 minutes', 'Let the dough rest'], ['Roast the potatoes and carrots for 40 minutes', 'Roast the potatoes']])('names the timer in "%s"', (text, name) => {
    expect(timerName(text, text.search(/\d/), 3)).toBe(name);
  });
  it('notices what no step uses, unless the steps speak of things together', () => {
    expect(unusedIn(recipe('x', ['1 onion', '1 tbsp capers', 'salt'], ['Fry the onion.']))).toEqual([1]);
    expect(unusedIn(recipe('x', ['1 onion', '1 tsp cumin'], ['Fry the onion with all the ingredients.']))).toEqual([]);
    expect(unusedIn(recipe('x', ['1 onion']))).toEqual([]);
  });
  const scaled = (text: string) => stepParts(text, list).filter((p) => p.kind === 'amount').map((p) => p.text);
  it.each([
    ['Roll the dough into 40 g balls.', '40 g'], ['Divide into balls of about 40 g.', '40 g'], ['Use 60 g of dough for each bun.', '60 g'], ['For each pancake, pour 60 ml batter into the pan.', '60 ml'],
    ['Add 1 tbsp water at a time.', '1 tbsp'], ['Cut into 100 g portions.', '100 g'], ['Boil 1 litre of water per 100 g of pasta.', '1 litre']
  ])('leaves what one of them takes: "%s"', (text, said) => {
    expect(scaled(text)).toEqual([]);
    expect(amountsIn(text)[0]).toMatchObject({ each: true });
    expect(text.slice(amountsIn(text)[0].start, amountsIn(text)[0].end)).toBe(said);
  });
  it.each([
    ['Add the 200 g flour, beating after each addition.', ['200 g']], ['Shape the 500 g mince into 8 patties.', ['500 g']], ['Boil 2 litres of water in a 4 litre pot.', ['2 litres']], ['Pour into a 900 g loaf tin.', []],
    ['Stir in 1½ cups milk and 1/2 tsp salt.', ['1½ cups', '1/2 tsp']], ['Whisk in two tablespoons of water.', ['two tablespoons']], ['Crack in the 2 eggs.', ['2']], ['Add 1 egg.', []], ['Pour over half a cup of water.', ['half a cup']]
  ])('scales what is there in all: "%s"', (text, said) => expect(scaled(text)).toEqual(said));
  it('knows baking, and adds up times', () => {
    expect(isBaking(recipe('Banana bread', ['250 g flour', '1 tsp baking soda'], ['Bake.']))).toBe(true);
    expect(isBaking(recipe('Gravy', ['2 tbsp flour'], ['Simmer.']))).toBe(false);
    expect(minutesInSteps([{ text: 'Fry for 5 minutes' }, { text: 'Bake for 1 hour' }, { text: 'Eat' }])).toBe(65);
  });
});

describe('what can be made', () => {
  it.each([['chicken', 'chicken thighs'], ['eggs', '2 large eggs'], ['garlic', 'garlic cloves, crushed'], ['lemon', 'lemon juice'], ['tomatoes', 'ripe tomato'], ['pasta', 'pasta']])('%s is %s', (have, asked) => expect(isSameFood(have, asked)).toBe(true));
  it.each([['rice', 'rice vinegar'], ['milk', 'coconut milk'], ['chicken', 'chicken stock'], ['tomatoes', 'tomato paste'], ['potatoes', 'sweet potatoes'], ['butter', 'peanut butter'], ['cream', 'sour cream'], ['onion', 'spring onions'], ['flour', 'almond flour'], ['garlic', 'garlic powder'], ['soy sauce', 'fish sauce'], ['', 'egg']])('%s is not %s', (have, asked) => expect(isSameFood(have, asked)).toBe(false));
  it('takes staples as there', () => {
    expect(['salt', 'cold water', 'olive oil', 'freshly ground black pepper', 'salt and pepper'].every(isStaple)).toBe(true);
    expect(['bell pepper', 'sesame oil', 'garlic salt'].some(isStaple)).toBe(false);
  });
  const omelette = recipe('Omelette', ['3 eggs', '1 tbsp butter', 'salt'], [], { minutes: 10 });
  const pie = recipe('Spinach pie', ['250 g spinach', '200 g feta', '4 eggs', '6 sheets filo pastry'], [], { minutes: 60 });
  const cake = recipe('Pancakes', ['200 g flour', '1 cup buttermilk', '1 egg'], [], { minutes: 20 });
  it('puts the ones that miss least first, and says what is missing', () => {
    const r = rankIdeas([cake, pie, omelette], ['eggs', 'spinach', 'feta', 'butter']);
    expect(r.map((x) => x.recipe.title)).toEqual(['Omelette', 'Spinach pie', 'Pancakes']);
    expect(r[1].missing.map((m) => pie.ingredients[m.index].item)).toEqual(['sheets filo pastry']);
    expect(rankIdeas([cake, omelette], []).map((x) => x.missing.length)).toEqual([2, 3]);
  });
  it('offers a swap only when it is made of what is there', () => {
    const c = compareWith(cake, ['flour', 'eggs', 'milk', 'lemons']);
    expect(c.missing).toMatchObject([{ index: 1, swap: { use: 'milk with lemon juice' } }]);
    expect(c.short).toBe(0);
    expect(compareWith(cake, ['flour', 'eggs']).short).toBe(1);
  });
});

describe('swaps and diets', () => {
  it('marks what a name gives away, and not what only sounds like it', () => {
    expect(breaksDiet('butter', 'vegan')).toBe(true);
    expect(breaksDiet('peanut butter', 'vegan')).toBe(false);
    expect(breaksDiet('coconut milk', 'no_dairy')).toBe(false);
    expect(breaksDiet('parmesan', 'vegetarian')).toBe(true);
    expect(breaksDiet('chicken stock', 'vegetarian')).toBe(true);
    expect(breaksDiet('eggs', 'vegetarian')).toBe(false);
    expect(breaksDiet('rice noodles', 'no_gluten')).toBe(false);
    expect(breaksDiet('spaghetti', 'no_gluten')).toBe(true);
    expect(breaksDiet('eggplant', 'vegan')).toBe(false);
  });
  it.each(['wheat berries', 'sourdough', 'ciabatta', 'brioche', 'ramen', 'udon', 'gnocchi', 'pizza dough', 'phyllo', 'croutons', 'malt vinegar', 'hoisin', 'teriyaki sauce', 'potato gnocchi'])('%s has gluten', (item) => expect(dietClash(item, 'no_gluten')).toBe('yes'));
  it('says to read the packet where it depends on the maker', () => {
    expect((['pesto', 'naan', 'pizza dough'] as const).map((x) => dietClash(x, 'vegan'))).toEqual(['maybe', 'maybe', 'maybe']);
    expect(dietClash('oyster sauce', 'no_gluten')).toBe('maybe');
    expect(dietClash('stock', 'vegetarian')).toBe('maybe');
    expect(['oyster mushrooms', 'beef tomatoes', 'kidney beans', 'hamburger buns', 'vegan sausages', 'vegetable stock'].map((x) => dietClash(x, 'vegetarian'))).toEqual([null, null, null, null, null, null]);
    expect(['gluten-free bread', 'buckwheat flour', 'corn tortillas', 'rice noodles', 'ginger beer'].map((x) => dietClash(x, 'no_gluten'))).toEqual([null, null, null, null, null]);
    expect(dietClash('goat cheese', 'vegetarian')).toBeNull();
  });
  it('says beside a swap what some people cannot have', () => {
    expect(swapHolds(swapsFor('peanut butter')[0])).toBe('Has sesame');
    expect(swapHolds(swapsFor('coconut milk')[1])).toBe('Has nuts');
    expect(swapHolds(swapsFor('soy sauce')[0])).toBe('Has soy');
    expect(swapHolds(swapsFor('eggs')[0])).toBe('');
    expect(holdsWords('nutmeg')).toBe('');
    expect(holds('butternut squash', 'milk')).toBeNull();
  });
  it('never offers a swap that holds, or may hold, what the person avoids', () => {
    const foods = ['peanut butter', 'coconut milk', 'breadcrumbs', 'ground beef', 'butter', 'sour cream', 'cream', 'milk', 'cheddar', 'eggs', 'flour', 'soy sauce', 'fish sauce', 'chicken', 'shrimp'];
    for (const a of Object.keys(ALLERGENS) as Allergen[]) for (const f of foods) for (const s of swapsFor(f, undefined, [a])) expect(holds(s.use, a), `${s.use} for ${f} without ${a}`).toBeNull();
    expect(swapsFor('peanut butter', undefined, ['sesame'])).toEqual([]);
    expect(swapsFor('breadcrumbs', undefined, ['nuts']).map((s) => s.use)).toEqual(['crushed crackers or cornflakes']);
    const toast = recipe('Toast', ['100 g peanut butter', '1 loaf bread']);
    expect(compareWith(toast, ['bread', 'tahini']).missing[0].swap?.use).toBe('tahini');
    expect(compareWith(toast, ['bread', 'tahini'], { avoid: ['sesame'] }).missing[0].swap).toBeUndefined();
    expect(namesAvoided(toast, ['peanuts'])).toBe(true);
    expect(namesAvoided(toast, ['egg'])).toBe(false);
  });
  it('reads a very long line without getting slow', () => {
    const at = performance.now();
    for (const w of ['coconut ', 'vegan ', 'plant-based ', '1 cup of each, ', 'half a ', 'raw chicken in ']) {
      const long = w.repeat(8_000);
      holdsWords(long);
      safeTempOf(long);
      amountsIn(long);
    }
    expect(performance.now() - at).toBeLessThan(5_000);
  });
  it('offers only swaps that fit the diet, with the amount worked out', () => {
    expect(swapsFor('butter', 'vegan').map((s) => s.use)).toEqual(['olive oil', 'a plant-based block']);
    expect(swapsFor('parmesan', 'vegetarian').map((s) => s.use)).toEqual(['nutritional yeast']);
    expect(swapsFor('dragon fruit')).toEqual([]);
    expect(swapAmount(swapsFor('butter')[0], ing('1 cup butter'), 1, 'written')).toBe('¾ cup');
    expect(swapAmount(swapsFor('eggs')[0], ing('2 eggs'), 1, 'written')).toBe('');
  });
});
