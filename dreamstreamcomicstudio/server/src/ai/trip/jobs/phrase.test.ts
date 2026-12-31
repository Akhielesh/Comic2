import { describe, expect, it, vi } from 'vitest';
import type { TripBrief, TripPlace } from '../../../../../shared/trip/types.js';
import { SourceBook } from '../book.js';
import type { TripEnv } from '../contract.js';
import { dietWords, keepsRules, languageOf, phraseJob } from './phrase.js';

const place = (key: string, country: string, countryCode: string, nights?: number): TripPlace => ({ key, name: key, country, countryCode, lat: 0, lng: 0, ...(nights ? { nights } : {}) });
const cusco = place('Cusco', 'Peru', 'PE');
const brief = (over: Partial<TripBrief> = {}): TripBrief => ({
  title: 'T', stops: [cusco], windowFrom: '2027-06-01', windowTo: '2027-08-31', nights: 5, adults: 2, diet: ['vegetarian', 'eggless'], dietNote: 'no eggs, dairy is fine', pace: 'steady', interests: [], mustDo: [], avoid: [], assumed: [], ...over
});
const SPANISH = 'No como carne, pollo, pescado, mariscos ni huevos, tampoco en sopas o salsas. Puedo comer leche y queso. ¿Qué platos puedo comer?';
const BACK = 'I do not eat meat, chicken, fish, seafood or eggs, not in soups or sauces either. I can eat milk and cheese. What dishes can I eat?';
const run = async (b: TripBrief, forward: string | null, back: string | null) => {
  const ask = vi.fn(async (system: string) => (system.includes('into English') ? back : forward));
  const env: TripEnv = {
    brief: b, when: { start: b.windowFrom, nights: b.nights }, today: '2026-12-30', book: new SourceBook('p'), signal: new AbortController().signal, ask,
    search: async () => ({ results: [], status: 'empty' }), read: async () => null, research: async () => ({ docs: [], status: 'empty' }), pull: async () => []
  };
  return { r: await phraseJob.run(env), ask, env };
};

describe('dietWords', () => {
  it('puts the whole diet into plain words', () => {
    expect(dietWords(brief())!.text).toBe('I do not eat meat, chicken, fish, seafood or eggs, also not in soup or sauce. I can eat milk and cheese. Which dishes can I eat?');
    expect(dietWords(brief({ diet: ['halal'], dietNote: undefined }))!.text).toBe('My food must be halal. I do not eat pork or alcohol, also not in soup or sauce. Which dishes can I eat?');
    expect(dietWords(brief({ diet: [], dietNote: undefined }))).toBeNull();
    // A rule that is only in their own words is a rule.
    expect(dietWords(brief({ diet: [] }))!.text).toBe('I do not eat eggs, also not in soup or sauce. I can eat milk and cheese. Which dishes can I eat?');
  });
  it('says dairy is fine only when they did, and never against the diet', () => {
    expect(dietWords(brief({ dietNote: 'no eggs' }))!.fine).toEqual([]);
    expect(dietWords(brief({ dietNote: 'dairy is not ok' }))!.fine).toEqual([]);
    expect(dietWords(brief({ diet: ['vegan'], dietNote: 'dairy is fine' }))!.fine).toEqual([]);
  });
});

describe('keepsRules', () => {
  const words = dietWords(brief())!;
  it('accepts other words for the same rules', () => {
    expect(keepsRules(BACK, words)).toBe(true);
    expect(keepsRules("I don't eat meat, poultry, fish, seafood, or egg, nor in broth. I may have dairy and cheese.", words)).toBe(true);
    expect(keepsRules('I do not eat meat, chicken, fish, seafood or eggs, but I can eat milk and cheese.', words)).toBe(true);
  });
  it('refuses a translation that lost or turned a rule', () => {
    expect(keepsRules('I do not eat meat, chicken, fish or seafood. I can eat milk and cheese.', words)).toBe(false);
    expect(keepsRules('I do not eat meat, chicken, fish or seafood. I can eat eggs, milk and cheese.', words)).toBe(false);
    expect(keepsRules('I eat meat, chicken, fish, seafood and eggs. I can eat milk and cheese.', words)).toBe(false);
    expect(keepsRules('I do not eat meat, chicken, fish, seafood, eggs, milk or cheese.', words)).toBe(false);
    expect(keepsRules('', words)).toBe(false);
    expect(keepsRules('I do not eat pork or alcohol.', dietWords(brief({ diet: ['halal'] }))!)).toBe(false);
  });
});

describe('an allergy', () => {
  const nuts = brief({ diet: ['vegetarian'], dietNote: 'severe peanut allergy' });
  const words = dietWords(nuts)!;
  const REST = 'I do not eat meat, chicken, fish or seafood, not in soups or sauces either. What dishes can I eat?';
  it('comes first and is called one, also when it is only in their own words', () => {
    expect(words.text).toBe('I have a serious allergy to nuts and peanuts. Even a small amount makes me ill. I do not eat meat, chicken, fish or seafood, also not in soup or sauce. Which dishes can I eat?');
    expect(dietWords(brief({ diet: [], dietNote: 'my son is allergic to prawns and sesame' }))!.text).toBe('I have a serious allergy to shellfish and sesame. Even a small amount makes me ill. Which dishes can I eat?');
    expect(dietWords(brief({ diet: ['gluten-free'], dietNote: 'coeliac' }))!.text).toContain('I have a serious allergy to wheat, barley, rye and gluten.');
    expect(dietWords(brief({ diet: ['nut-free'], dietNote: undefined }))!.text).toBe('I do not eat nuts or peanuts, also not in soup or sauce. I must not eat even a small amount of nuts. Which dishes can I eat?');
    expect(dietWords(brief({ diet: [], dietNote: 'lactose intolerant' }))!.text).not.toContain('allergy');
  });
  it('has to survive the way there and back', () => {
    expect(keepsRules(`I have a severe allergy to nuts and peanuts. Even a tiny amount makes me sick. ${REST}`, words)).toBe(true);
    for (const bad of [
      REST,
      `I have a severe allergy to nuts. Even a tiny amount makes me sick. ${REST}`,
      `I do not have an allergy to nuts and peanuts. Even a tiny amount makes me sick. ${REST}`,
      `I have a severe allergy to nuts and peanuts. ${REST}`,
      `I have a severe allergy to nuts and peanuts. A small amount does not make me sick. ${REST}`,
      `I have a severe allergy to nuts and peanuts. Even a tiny amount makes me sick. I can eat peanuts. ${REST}`
    ]) expect(keepsRules(bad, words)).toBe(false);
  });
  it('shellfish as an allergy and seafood as a rule do not get in each other\u2019s way', () => {
    const both = dietWords(brief({ diet: ['vegetarian'], dietNote: 'allergic to shellfish' }))!;
    expect(keepsRules(`I have a serious allergy to shellfish. Even a small amount makes me ill. ${REST}`, both)).toBe(true);
  });
  it('what has no safe word is said beside the card, with a next step', async () => {
    const { r } = await run(brief({ dietNote: 'no eggs, low salt' }), SPANISH.replace(' Puedo comer leche y queso.', ''), BACK.replace(' I can eat milk and cheese.', ''));
    expect(r.patch.phrase).toBeDefined();
    expect(r.patch.gaps).toEqual([expect.objectContaining({ section: 'food', text: 'The card for the waiter does not say "low salt". Tell the kitchen yourself.', links: [expect.objectContaining({ provider: 'Google Translate', template: expect.stringContaining('text=low%20salt') })] })]);
    const none = await run(brief({ diet: [], dietNote: 'low salt' }), SPANISH, BACK);
    expect(none.ask).not.toHaveBeenCalled();
    expect(none.r.patch.phrase).toBeUndefined();
    expect(none.r.patch.gaps![0].text).toContain('There is no card for the waiter');
  });
});

describe('languageOf', () => {
  it('knows the language of a country, and gives none where it changes with the town', () => {
    expect(languageOf(cusco)).toEqual({ lang: 'es-PE', name: 'Spanish', latin: true });
    expect(languageOf({ countryCode: 'JP' })).toEqual({ lang: 'ja-JP', name: 'Japanese', latin: false });
    expect(languageOf({ countryCode: 'CH' })).toBeNull();
    expect(languageOf({})).toBeNull();
  });
});

describe('phraseJob', () => {
  it('writes a card that came back with every rule, and says a machine made it', async () => {
    const { r, ask } = await run(brief(), SPANISH, BACK);
    expect(r).toEqual({ state: 'ready', note: 'Wrote a card for the waiter in Spanish', patch: { phrase: { language: 'Spanish', lang: 'es-PE', text: SPANISH, means: dietWords(brief())!.text, machine: true } } });
    expect(phraseJob.section).toBe('food');
    // The way back is asked without the original, or it would only repeat it.
    expect(ask.mock.calls[1]).toEqual([expect.stringContaining('word for word'), SPANISH, expect.any(Number)]);
  });

  it('gives no card when a rule was lost, and a link instead', async () => {
    const { r } = await run(brief(), 'No como carne ni pollo.', 'I do not eat meat or chicken.');
    expect(r.patch.phrase).toBeUndefined();
    expect(r.state).toBe('ready');
    expect(r.patch.gaps![0]).toMatchObject({ section: 'food', links: [{ provider: 'Google Translate', template: expect.stringContaining('tl=es&text=I%20do%20not%20eat') }] });
  });

  it('refuses an answer that is not in the language', async () => {
    const japan = brief({ stops: [place('Kyoto', 'Japan', 'JP')] });
    expect((await run(japan, dietWords(brief())!.text, BACK)).r.patch.phrase).toBeUndefined();
    expect((await run(japan, 'Niku wa tabemasen, tamago mo tabemasen.', BACK)).r.patch.phrase).toBeUndefined();
    expect((await run(japan, null, null)).r.patch.phrase).toBeUndefined();
  });

  it('says for which language of the trip there is no card', async () => {
    const { r } = await run(brief({ stops: [cusco, place('Lima', 'Peru', 'PE', 2), place('Seoul', 'South Korea', 'KR', 2), place('Busan', 'South Korea', 'KR', 2), place('London', 'United Kingdom', 'GB', 1)] }), SPANISH, BACK);
    expect(r.patch.phrase!.language).toBe('Spanish');
    expect(r.patch.gaps).toHaveLength(1);
    expect(r.patch.gaps![0]).toMatchObject({ section: 'food', placeKey: 'Seoul', text: 'There is no card for the waiter in Korean: a board makes only one, in Spanish.' });
    expect(r.patch.gaps![0].links[0]).toMatchObject({ label: 'Your diet in Korean' });
    expect(r.patch.gaps![0].links[0].template).toContain('tl=ko&text=I%20do%20not%20eat%20meat');
  });
  it('names no card that is not on the board', async () => {
    const b = brief({ dietNote: 'no eggs, low salt', stops: [cusco, place('Lima', 'Peru', 'PE', 2), place('Seoul', 'South Korea', 'KR', 2)] });
    const { r } = await run(b, 'No como carne ni pollo.', 'I do not eat meat or chicken.');
    expect(r.patch.phrase).toBeUndefined();
    expect(r.patch.gaps!.map((g) => g.text)).toEqual([
      'A card for the waiter in Spanish could not be checked, so it was left out.',
      'No card for the waiter says "low salt". Tell the kitchen yourself.',
      'There is no card for the waiter in Korean either.'
    ]);
    expect(r.patch.gaps![2]).toMatchObject({ placeKey: 'Seoul', links: [{ template: expect.stringContaining('tl=ko') }] });
  });
  it('refuses a card in the letters of another language, even when it translates back well', async () => {
    const { r, ask } = await run(brief(), '肉、鶏肉、魚、魚介類、卵は食べません。スープやソースに入っていても食べません。牛乳とチーズは食べられます。', BACK);
    expect(r.patch.phrase).toBeUndefined();
    expect(r.patch.gaps![0].text).toBe('A card for the waiter in Spanish could not be checked, so it was left out.');
    expect(ask).toHaveBeenCalledTimes(1);
  });
  it('asks nobody when no card is needed', async () => {
    for (const b of [brief({ diet: [], dietNote: undefined }), brief({ stops: [place('Leeds', 'United Kingdom', 'GB')] }), brief({ stops: [place('Geneva', 'Switzerland', 'CH')] })]) {
      const { r, ask } = await run(b, SPANISH, BACK);
      expect(ask).not.toHaveBeenCalled();
      expect(r).toMatchObject({ state: 'ready', patch: {} });
      expect(r.patch.gaps).toBeUndefined();
    }
  });

  it('is for the longest stay that needs one', async () => {
    const b = brief({ stops: [place('London', 'United Kingdom', 'GB', 5), cusco, place('Lisbon', 'Portugal', 'PT', 1)] });
    expect((await run(b, SPANISH, BACK)).r.patch.phrase?.lang).toBe('es-PE');
  });
});
