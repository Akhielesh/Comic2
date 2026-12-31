// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CookAlongArtifact } from '../../../apiTypes';
import { resetTimersForTests } from '../board/data/timers';
import { DensityProvider } from './kit';
import { CardFrameProvider } from './kit/flow';
import { CookAlongCard } from './CookAlongCard';
import { cookDemo, cookIdeasDemo, cookPageDemo } from './cook/cookDemo';
import { resetCookForTests } from './cook/cookState';

const buy = vi.fn();
const keep = vi.fn();
let mine: unknown[] = [];
vi.mock('./cook/useKitchen', () => ({ useKitchen: () => ({ recipes: mine, buy, keep, isKept: () => false }) }));

const draw = (data: CookAlongArtifact, density: 'compact' | 'detailed' = 'detailed') => render(<DensityProvider value={density}><CookAlongCard data={data} /></DensityProvider>);
const words = () => document.body.textContent ?? '';
const press = (name: RegExp | string) => fireEvent.click(screen.getAllByRole('button', { name })[0]);
const recipe = cookDemo.recipe!;

beforeEach(() => {
  mine = [];
  buy.mockClear();
  keep.mockClear();
  resetTimersForTests();
  resetCookForTests();
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('the whole recipe', () => {
  it('says that it was written here and not tested, and shows every amount and step', () => {
    draw(cookDemo);
    expect(words()).toContain('Written for you in this chat. Not tested in a kitchen.');
    expect(words()).toContain('800 g');
    expect(words()).toContain('For the sauce');
    expect(within(screen.getByRole('region', { name: 'Steps' })).getAllByRole('listitem')).toHaveLength(recipe.steps.length);
  });

  it('scales by servings, tells it apart from the recipe, and goes back', () => {
    draw(cookDemo);
    press('Fewer servings');
    press('Fewer servings');
    expect(words()).toContain('400 g');
    expect(words()).toContain('2 servings');
    expect(words()).toContain('The times are for the recipe as written');
    press('Back to 4 servings');
    expect(words()).toContain('800 g');
  });

  it('fits the recipe to what is there', async () => {
    draw(cookDemo);
    press(/^potatoes$/);
    fireEvent.change(await screen.findByLabelText('I only have'), { target: { value: '500' } });
    expect(words()).toContain('Enough for 2.5 servings');
    press('Fit to it');
    expect(words()).toContain('Scaled to your 500 g of potatoes.');
    expect(screen.getAllByRole('button', { name: /chicken thighs/ })[0].textContent).toContain('5');
  });

  it('gives the official temperature with its source where the chicken cooks', () => {
    draw(cookDemo);
    expect(words()).toContain('74 °C (165 °F) inside');
    expect(screen.getAllByRole('link', { name: 'FoodSafety.gov' })[0].getAttribute('href')).toContain('https://www.foodsafety.gov/');
  });

  it('says so when a recipe names a lower temperature than the official one', () => {
    draw({ ...cookDemo, id: 'low', recipe: { ...recipe, id: 'low', steps: [{ text: 'Roast the chicken thighs until 60 °C inside.' }] } });
    expect(words()).toContain('This recipe says 60 °C, which is lower than the official figure.');
  });

  it('marks what does not fit a diet by name only, offers a swap, and never calls it safe', async () => {
    draw({ ...cookDemo, diet: 'vegan' });
    expect(words()).toContain('Not vegan by name');
    expect(words()).toContain('It is not a check for allergies');
    press(/^chicken thighs$/);
    expect(await screen.findByText(/They are not a check for allergies/)).toBeTruthy();
    press('Use');
    expect(words()).toContain('firm tofu, instead of chicken thighs');
    // The temperature for chicken goes with the chicken.
    expect(words()).not.toContain('74 °C');
    expect(words()).not.toMatch(/\bsafe for\b/i);
  });

  it('names what a swap brings in, and leaves out the ones with what the person avoids', async () => {
    const r = { ...recipe, id: 'nut', ingredients: [{ item: 'peanut butter', qty: 100, unit: 'g', raw: '' }, { item: 'coconut milk', qty: 400, unit: 'ml', raw: '' }, { item: 'pesto', raw: '' }], steps: [{ text: 'Mix.' }] };
    draw({ ...cookDemo, id: 'nut', recipe: r });
    press(/coconut milk/);
    expect((await screen.findByText('Cashew cream')).textContent).toContain('Has nuts');
    cleanup();
    draw({ ...cookDemo, id: 'nut', recipe: r, avoid: ['nuts', 'peanuts'] });
    expect(words()).toContain('Has peanuts by name');
    expect(words()).toContain('Check the packet: may have nuts');
    expect(words()).toContain('What you avoid is checked by name only. It is not a check for allergies');
    press(/coconut milk/);
    expect(await screen.findByText('Cream')).toBeTruthy();
    expect(screen.queryByText('Cashew cream')).toBeNull();
  });

  it('scales a doubled recipe without doubling the size of a ball, and says which line it could not scale', () => {
    const r = { ...recipe, id: 'balls', ingredients: [{ item: 'beef mince', qty: 500, unit: 'g', note: 'about 1 pack', raw: '' }, { item: 'scant 1 cup breadcrumbs', raw: '' }], steps: [{ text: 'Mix the 500 g of beef mince and roll it into 40 g balls.' }] };
    draw({ ...cookDemo, id: 'balls', recipe: { ...r, servings: 1 } });
    expect(words()).toContain('about 1 pack');
    expect(words()).not.toContain('not scaled');
    press('More servings');
    expect(words()).toContain('Mix the 1 kg of beef mince and roll it into 40 g balls.');
    expect(words()).toContain('As the recipe says it, not scaled');
    expect(words()).not.toContain('about 1 pack');
  });

  it('puts the warning where the low temperature stands, also when that step names no food', () => {
    draw({ ...cookDemo, id: 'low2', recipe: { ...recipe, id: 'low2', steps: [{ text: 'Fry the chicken thighs for 5 minutes.' }, { text: 'Cook on until the thickest part reads 60 °C.' }] } });
    const steps = within(screen.getByRole('region', { name: 'Steps' })).getAllByRole('listitem');
    expect(steps[1].textContent).toContain('This recipe says 60 °C, which is lower than the official figure.');
  });

  it('sends what is not ticked to the shopping list, scaled and without salt', () => {
    draw(cookDemo);
    fireEvent.click(screen.getByRole('checkbox', { name: 'potatoes is ready' }));
    press('More servings');
    press(/Add the other/);
    const things = buy.mock.calls[0][0] as { item: string; qty?: string }[];
    expect(things.map((t) => t.item)).toEqual(expect.arrayContaining(['chicken thighs', 'Greek yogurt']));
    expect(things.map((t) => t.item)).not.toEqual(expect.arrayContaining(['potatoes']));
    expect(things.map((t) => t.item)).not.toEqual(expect.arrayContaining(['salt and pepper']));
    expect(things.find((t) => t.item === 'chicken thighs')?.qty).toBe('10');
  });

  it('turns cups into grams with the source of the weights, and says they are averages', () => {
    draw(cookPageDemo);
    expect(words()).not.toContain('U.S. Department of Agriculture');
    fireEvent.click(screen.getByRole('radio', { name: 'Metric' }));
    expect(words()).toContain('150 g');
    expect(words()).toContain('U.S. Department of Agriculture: cup weights, which are averages.');
  });

  it('works back from when to eat', async () => {
    draw(cookDemo);
    press('1 hr 10 min');
    fireEvent.change(await screen.findByLabelText('Eat at'), { target: { value: '19:30' } });
    expect(words()).toMatch(/Start at (?:6:20\sPM|18:20)/);
  });

  it('keeps all of it when the card is drawn again', () => {
    draw(cookDemo);
    press('Fewer servings');
    fireEvent.click(screen.getByRole('checkbox', { name: 'honey is ready' }));
    cleanup();
    resetCookForTests();
    draw(cookDemo);
    expect(words()).toContain('3 servings');
    expect((screen.getByRole('checkbox', { name: 'honey is ready' }) as HTMLInputElement).checked).toBe(true);
  });
});

describe('a recipe from a page', () => {
  it('links to the page, says where the method is, and does not make one up', () => {
    draw(cookPageDemo);
    expect(words()).toContain('The method is on example.com');
    expect(screen.getByRole('link', { name: 'Read it there' }).getAttribute('href')).toBe(cookPageDemo.recipe!.url);
    expect(words()).toContain('ingredients and times, read');
    expect(screen.queryByRole('button', { name: /Start cooking/ })).toBeNull();
    expect(words()).toContain('10 slices');
  });

  it('says what the page does not list, and never draws a link that is not one', () => {
    const { minutes: _m, servings: _s, makes: _k, prepMinutes: _p, cookMinutes: _c, ...rest } = cookPageDemo.recipe!;
    draw({ ...cookPageDemo, id: 'bare', recipe: { ...rest, id: 'bare', url: 'javascript:alert(1)' } });
    expect(words()).toContain('Time not listed');
    expect(words()).toContain('As written');
    expect(screen.queryByRole('link', { name: 'Read it there' })).toBeNull();
    press('More servings');
    expect(words()).toContain('1.5 times');
  });
});

describe('the cook screen', () => {
  const start = () => {
    draw(cookDemo);
    press('Start cooking');
    return screen.getByRole('dialog');
  };

  it('goes from getting ready to the last step, with the keys too, and starts again when finished', () => {
    const d = start();
    expect(d.textContent).toContain('Get these out first');
    press('First step');
    expect(d.textContent).toContain('Step 1 of 5');
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(d.textContent).toContain('Step 2 of 5');
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(d.textContent).toContain('Step 1 of 5');
    for (let i = 0; i < 9; i++) fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(d.textContent).toContain('Step 5 of 5');
    press('Finished');
    expect(screen.queryByRole('dialog')).toBeNull();
    press('Start cooking');
    expect(screen.getByRole('dialog').textContent).toContain('Get these out first');
  });

  it('runs two timers at once, by name, and keeps them outside the screen', () => {
    const d = start();
    press('First step');
    press('Next step');
    press('Start 20 min');
    expect(within(d).getByRole('list', { name: 'Timers' }).textContent).toContain('Roast, step 2');
    expect(within(d).getByRole('button', { name: /20 min running/ })).toHaveProperty('disabled', true);
    press('Next step');
    press('Next step');
    fireEvent.keyDown(document, { key: 't' });
    // A second press does not start the same one again.
    fireEvent.keyDown(document, { key: 't' });
    expect(within(within(d).getByRole('list', { name: 'Timers' })).getAllByRole('listitem')).toHaveLength(2);
    press('Add a minute to Roast, step 4');
    expect(d.textContent).toContain('36:00');
    expect(d.textContent).toContain('They ring only while this page is open and the screen is on.');
    press('Cancel Roast, step 2');
    expect(d.textContent).not.toContain('Roast, step 2');
    press(/Whole recipe/);
    expect(screen.getByRole('list', { name: 'Timers' }).textContent).toContain('Roast, step 4');
    press('Cancel Roast, step 4');
  });

  it('says that amounts are for the whole recipe when another step takes from them', () => {
    const d = start();
    press('First step');
    press('Next step');
    expect(d.textContent).toContain('Amounts are for the whole recipe.');
  });

  it('holds the screen on while it is open and lets it go when it closes', async () => {
    const release = vi.fn(async () => undefined);
    const request = vi.fn(async () => ({ released: false, release, addEventListener: () => undefined }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    const d = start();
    await waitFor(() => expect(d.textContent).toContain('The screen stays on while this is open'));
    expect(request).toHaveBeenCalledTimes(1);
    press(/Whole recipe/);
    await waitFor(() => expect(release).toHaveBeenCalled());
    Reflect.deleteProperty(navigator, 'wakeLock');
  });

  it('does not promise to keep the screen on where the browser cannot', () => {
    expect(start().textContent).toContain('This browser may let the screen go dark');
  });

  it('is what the expanded view of the card opens on, and Finished closes that view', () => {
    const close = vi.fn();
    render(<CardFrameProvider value={{ framed: true, inAnswer: true, edged: true, close }}><CookAlongCard data={cookDemo} /></CardFrameProvider>);
    expect(words()).toContain('Get these out first');
    for (let i = 0; i < 9; i++) fireEvent.keyDown(document, { key: 'ArrowRight' });
    press('Finished');
    expect(close).toHaveBeenCalled();
  });
});

describe('the glance', () => {
  it('names what the person avoids, which the short card has no list to mark', () => {
    draw({ ...cookDemo, id: 'avoid', avoid: ['milk'] }, 'compact');
    expect(words()).toContain('Has milk by name: greek yogurt, butter');
    expect(words()).toContain('Checked by name only: read every label.');
    cleanup();
    // Nothing found is not told as safe.
    draw({ ...cookDemo, id: 'avoid-2', avoid: ['sesame'] }, 'compact');
    expect(words()).not.toContain('Has sesame');
    expect(words()).toContain('Checked by name only: read every label.');
    cleanup();
    draw(cookDemo, 'compact');
    expect(words()).not.toContain('by name');
  });

  it('says who it feeds, how long it takes and what goes in, and opens the cook screen in the frame', () => {
    const expand = vi.fn();
    render(<CardFrameProvider value={{ framed: true, inAnswer: true, edged: false, expand }}><DensityProvider value="compact"><CookAlongCard data={cookDemo} /></DensityProvider></CardFrameProvider>);
    expect(words()).toContain('Serves 4 in 1 hr 10 min. 5 steps.');
    expect(words()).toContain('Written in this chat, not tested');
    press('Start cooking');
    expect(expand).toHaveBeenCalled();
  });

  it('leads with the step the person is at', () => {
    draw(cookDemo);
    press('Start cooking');
    press('First step');
    press('Next step');
    cleanup();
    draw(cookDemo, 'compact');
    expect(words()).toContain('Step 2 of 5. Toss the potatoes');
    expect(screen.getByRole('button', { name: 'Go on' })).toBeTruthy();
  });

  it('points a recipe without steps to its page', () => {
    draw(cookPageDemo, 'compact');
    expect(words()).toContain('Makes 10 slices in 1 hr 15 min. The method is on example.com.');
    expect(screen.queryByRole('button', { name: /cooking/ })).toBeNull();
  });
});

describe('what can I make', () => {
  const titles = () => [...document.querySelectorAll('ul li button')].map((b) => b.textContent ?? '').filter((t) => /omelette|fried rice|pilaf|pie/.test(t)).map((t) => /omelette|fried rice|pilaf|pie/.exec(t)![0]);

  it('orders by what is missing, says what that is and what it takes as there', () => {
    draw(cookIdeasDemo);
    expect(words()).toContain('You have everything for Spinach omelette.');
    expect(words()).toContain('Missing spring onions and soy sauce');
    expect(words()).toMatch(/Water, .*are taken as there/);
    expect(words()).toContain('example.edu did not answer just now, so its recipe is not here.');
  });

  it('says what a swap holds, and leaves out what the person avoids, the recipes of the person too', () => {
    const list = { ...cookIdeasDemo, id: 'swap', ideas: [{ ...recipe, id: 'a', title: 'Toast', ingredients: [{ item: 'peanut butter', raw: '' }, { item: 'bread', raw: '' }] }], have: ['bread', 'tahini'] };
    draw(list);
    expect(words()).toContain('You could use tahini instead of peanut butter (has sesame)');
    expect(words()).toContain('Swaps are for taste. They are not a check for allergies');
    cleanup();
    mine = [{ id: 'mine-2', title: 'Sesame rice', from: 'mine', ingredients: [{ item: 'sesame seeds', raw: '' }, { item: 'bread', raw: '' }], steps: [] }];
    draw({ ...list, avoid: ['sesame'], leftOut: 2 });
    expect(words()).not.toContain('tahini instead');
    expect(words()).not.toContain('Sesame rice');
    expect(words()).toContain('Left out 2 with sesame in the list. Checked by name only, which is not a check for allergies');
  });

  it('orders again at once when something is used up or added', () => {
    draw(cookIdeasDemo);
    expect(titles()[0]).toBe('omelette');
    press('eggs is used up');
    press('butter is used up');
    fireEvent.change(screen.getByLabelText('Add what you have'), { target: { value: 'onion, vegetable stock' } });
    press('Add');
    expect(titles()[0]).toBe('pilaf');
    expect(words()).toContain('You have everything for Green rice pilaf.');
  });

  it('opens one in place with what is there ticked, and goes back', () => {
    draw(cookIdeasDemo);
    press(/Green rice pilaf/);
    expect((screen.getByRole('checkbox', { name: 'rice is ready' }) as HTMLInputElement).checked).toBe(true);
    press(/Add the other 2/);
    expect((buy.mock.calls[0][0] as { item: string }[]).map((t) => t.item)).toEqual(['onion', 'vegetable stock']);
    press('Other recipes');
    expect(words()).toContain('What you can make');
  });

  it('adds the recipes of the person that are close, as theirs', () => {
    mine = [{ id: 'mine-1', title: 'Buttered rice', from: 'mine', ingredients: [{ item: 'rice', raw: 'rice' }, { item: 'butter', raw: 'butter' }], steps: [{ text: 'Boil the rice.' }] }];
    draw(cookIdeasDemo);
    expect(words()).toContain('Your recipe');
    expect(words()).toContain('You have everything for 2 of these.');
  });

  it('says in a glance what was left out for the person, and that only names were read', () => {
    draw({ ...cookIdeasDemo, avoid: ['milk'], leftOut: 2 }, 'compact');
    expect(words()).toContain('Left out 2 with milk in the list. Checked by name only, which is not a check for allergies: read every label.');
  });

  it('shows the first few in a glance', () => {
    draw(cookIdeasDemo, 'compact');
    expect(words()).toContain('Spinach omelette');
    expect(screen.queryByLabelText('Add what you have')).toBeNull();
  });
});

describe('a card that is not whole', () => {
  it('says so in words when there is nothing in it', () => {
    draw({ id: 'x', title: 'Nothing' });
    expect(words()).toContain('There is no recipe in this card.');
  });

  it('keeps going when the photo does not load', () => {
    draw({ ...cookDemo, photo: { url: 'https://example.com/a.jpg', alt: 'A dish', author: 'A. Cook', license: 'CC BY 4.0' } });
    act(() => void fireEvent.error(screen.getByRole('img', { name: 'A dish' })));
    expect(screen.queryByRole('img', { name: 'A dish' })).toBeNull();
  });
});
