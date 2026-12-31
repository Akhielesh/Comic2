// Made-up recipes for the gallery and the tests. No real site, author or page is named here.
import type { CookAlongArtifact, CookIngredient, CookRecipe } from '../../../../shared/cook/types';

const i = (qty: number | undefined, unit: string | undefined, item: string, more: Partial<CookIngredient> = {}): CookIngredient => ({
  ...(qty ? { qty } : {}), ...(unit ? { unit } : {}), item, raw: [qty, unit, item].filter(Boolean).join(' '), ...more
});

const chicken: CookRecipe = {
  id: 'demo-lemon-chicken', title: 'Lemon chicken with potatoes', from: 'chat', servings: 4, minutes: 70, prepMinutes: 15, cookMinutes: 55,
  ingredients: [
    i(800, 'g', 'potatoes', { note: 'cut into wedges' }),
    i(8, undefined, 'chicken thighs', { note: 'bone in' }),
    i(1, undefined, 'lemon', { note: 'half juiced, half sliced' }),
    i(3, 'clove', 'garlic', { note: 'crushed' }),
    i(3, 'tbsp', 'olive oil'),
    i(2, 'tsp', 'dried oregano'),
    i(undefined, undefined, 'salt and pepper', { optional: true }),
    i(200, 'g', 'Greek yogurt', { part: 'For the sauce' }),
    i(1, 'tbsp', 'honey', { part: 'For the sauce' }),
    i(1, 'tbsp', 'butter', { part: 'For the sauce', note: 'melted' })
  ],
  steps: [
    { text: 'Heat the oven to 200 \u00b0C.' },
    { text: 'Toss the potatoes with half the olive oil and some salt in a wide roasting tin. Roast for 20 minutes.' },
    { text: 'Rub the chicken thighs with the rest of the oil, the garlic, oregano, lemon juice, salt and pepper.' },
    { text: 'Set the chicken on the potatoes, skin up, and tuck in the lemon slices. Roast for 35 minutes, until the skin is crisp.' },
    { text: 'Rest the tin for 5 minutes. Stir the Greek yogurt with the honey and the melted butter and serve it beside.' }
  ]
};

const page = (id: string, title: string, minutes: number, servings: number, ingredients: CookIngredient[], more: Partial<CookRecipe> = {}): CookRecipe => ({
  id, title, from: 'page', url: `https://example.com/recipes/${id}`, site: 'example.com', servings, minutes, ingredients, steps: [], readAt: new Date(Date.now() - 6 * 60_000).toISOString(), ...more
});

const friedRice = page('demo-fried-rice', 'Egg fried rice', 15, 2, [i(300, 'g', 'cooked rice'), i(3, undefined, 'eggs'), i(3, undefined, 'spring onions', { note: 'sliced' }), i(2, 'tbsp', 'soy sauce'), i(1, 'tbsp', 'vegetable oil')]);
const pie = page('demo-spinach-pie', 'Spinach and feta pie', 60, 6, [i(500, 'g', 'spinach'), i(200, 'g', 'feta', { note: 'crumbled' }), i(3, undefined, 'eggs'), i(6, undefined, 'sheets of filo pastry'), i(50, 'g', 'butter', { note: 'melted' }), i(1, undefined, 'onion', { note: 'chopped' })], { site: 'example.org', url: 'https://example.org/spinach-pie' });
const pilaf = page('demo-green-pilaf', 'Green rice pilaf', 35, 4, [i(250, 'g', 'rice'), i(200, 'g', 'spinach'), i(1, undefined, 'onion', { note: 'chopped' }), i(500, 'ml', 'vegetable stock'), i(2, 'tbsp', 'olive oil')], { site: 'example.net', url: 'https://example.net/pilaf' });
const omelette = page('demo-omelette', 'Spinach omelette', 10, 1, [i(3, undefined, 'eggs'), i(60, 'g', 'spinach'), i(1, 'tbsp', 'butter'), i(undefined, undefined, 'salt and pepper', { optional: true })]);

/** Written in a chat, whole. */
export const cookDemo: CookAlongArtifact = { id: chicken.id, title: chicken.title, recipe: chicken };

/** A page's recipe: its ingredients and times, and its method left where it is. */
export const cookPageDemo: CookAlongArtifact = {
  id: 'demo-banana-bread', title: 'Banana bread',
  recipe: page('demo-banana-bread', 'Banana bread', 75, 10, [
    i(3, undefined, 'ripe bananas', { note: 'mashed' }), i(1.5, 'cup', 'all-purpose flour'), i(0.75, 'cup', 'sugar'), i(1 / 3, 'cup', 'butter', { note: 'melted' }), i(1, undefined, 'egg'),
    i(1, 'tsp', 'baking soda'), i(0.25, 'tsp', 'salt'), i(0.5, 'cup', 'walnuts', { note: 'chopped', optional: true })
  ], { makes: 'slices', prepMinutes: 15, cookMinutes: 60 })
};

/** "What can I make with this". */
export const cookIdeasDemo: CookAlongArtifact = {
  id: 'demo-ideas', title: 'What you can make', have: ['eggs', 'spinach', 'rice', 'butter'], ideas: [omelette, friedRice, pilaf, pie], missed: ['example.edu']
};
