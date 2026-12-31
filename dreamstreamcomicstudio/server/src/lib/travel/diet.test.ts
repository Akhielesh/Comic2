// @vitest-environment node
// Tags: wiki.openstreetmap.org/wiki/Key:diet:* (only, yes, limited, no).
import { describe, expect, it } from 'vitest';
import type { TripDiet } from '../../../../shared/trip/types.js';
import { cooksWith, deniesDiet, dietFilters, dietSearchWords, dietsFrom, foodRules, hasFoodRule, isDiet, mustConfirm, namesForbidden, osmDiet, saysDiet, saysNoRule } from './diet.js';

describe('what the map says about a diet', () => {
  it('only, yes, limited and no are four different answers', () => {
    expect(osmDiet({ 'diet:vegetarian': 'only' }, ['vegetarian'])).toMatchObject({ match: 'all', why: 'OpenStreetMap: diet:vegetarian=only' });
    expect(osmDiet({ 'diet:vegetarian': 'yes' }, ['vegetarian'])).toMatchObject({ match: 'marked', why: 'OpenStreetMap: diet:vegetarian=yes' });
    expect(osmDiet({ 'diet:vegetarian': 'limited' }, ['vegetarian'])).toMatchObject({ match: 'ask', lead: true });
    expect(osmDiet({ 'diet:vegetarian': 'no' }, ['vegetarian'])).toBeNull();
    expect(osmDiet({}, ['vegetarian'])).toEqual({ match: 'ask', lead: false });
  });
  it('a vegan kitchen stands in for egg-free, and says that the tag is not the same', () => {
    expect(osmDiet({ 'diet:vegan': 'only' }, ['eggless'])).toMatchObject({ match: 'all', why: 'OpenStreetMap: diet:vegan=only. The map has no egg-free tag; vegan food has no eggs.' });
    expect(osmDiet({ 'diet:vegan': 'yes' }, ['eggless'])).toMatchObject({ match: 'marked' });
    // Vegetarian food may hold eggs: a reason to ask, never a yes.
    expect(osmDiet({ 'diet:vegetarian': 'only' }, ['eggless'])).toMatchObject({ match: 'ask', lead: true });
  });
  it('a vegan kitchen is not a Jain one', () => {
    const a = osmDiet({ 'diet:vegan': 'only' }, ['jain'])!;
    expect(a.match).toBe('marked');
    expect(a.why).toContain('onion');
  });
  it('two rules are as sure as the weaker one', () => {
    expect(osmDiet({ 'diet:vegetarian': 'only' }, ['vegetarian', 'gluten-free'])).toMatchObject({ match: 'ask', lead: true });
    expect(osmDiet({ 'diet:vegan': 'only', 'diet:gluten_free': 'yes' }, ['vegan', 'gluten-free'])).toMatchObject({ match: 'marked' });
    expect(osmDiet({ 'diet:vegan': 'only', 'diet:gluten_free': 'no' }, ['vegan', 'gluten-free'])).toBeNull();
  });
  it('no rule means no question', () => {
    expect(osmDiet({}, [])).toMatchObject({ match: 'all' });
  });
});

describe('words', () => {
  it('reads diets out of what people write', () => {
    expect(dietsFrom('vegetarian, no eggs')).toEqual(['vegetarian', 'eggless']);
    expect(dietsFrom('allergic to peanuts')).toEqual(['nut-free']);
    expect(dietsFrom('My son is allergic to eggs and tree nuts, and has a milk allergy.').sort()).toEqual(['dairy-free', 'eggless', 'nut-free']);
    expect(dietsFrom('not allergic to nuts')).toEqual([]);
    expect(dietsFrom('allergic to cats. Loves doughnuts')).toEqual([]);
    expect(dietsFrom('dinner downtown')).toEqual([]);
    expect(isDiet('halal')).toBe(true);
    expect(isDiet('toString')).toBe(false);
  });
  it('searches with the strictest word', () => {
    expect(dietSearchWords(['vegetarian', 'eggless'])).toBe('vegan');
    expect(dietSearchWords(['halal', 'gluten-free'])).toBe('halal gluten free');
    expect(dietSearchWords([])).toBe('');
  });
  it('asks the map for every tag that helps', () => {
    expect(dietFilters(['eggless'])).toEqual(expect.arrayContaining(['["diet:vegan"~"^(only|yes|limited)$"]', '["diet:vegetarian"~"^(only|yes|limited)$"]']));
    expect(dietFilters(['nut-free'])).toEqual([]);
  });
  it('a sentence that says no is not a yes', () => {
    expect(saysDiet('They make a lovely vegan breakfast.', 'vegan')).toBe(true);
    expect(saysDiet('There are no vegan options here.', 'vegan')).toBe(false);
    expect(deniesDiet('There are no vegan options here.', 'vegan')).toBe(true);
    expect(saysDiet('Ask for the pancakes without eggs.', 'eggless')).toBe(true);
    expect(deniesDiet('Great soup.', 'vegan')).toBe(false);
  });
  it.each([
    ["The kitchen can't do gluten-free dishes", 'gluten-free'],
    ['they cannot guarantee gluten free food', 'gluten-free'],
    ['Nothing gluten free on the menu for my coeliac wife.', 'gluten-free'],
    ['Zero vegan options', 'vegan'],
    ['This place isn\u2019t vegan', 'vegan'],
    ['They don\u2019t have any vegan dishes', 'vegan'],
    ["The chef couldn't make it nut free", 'nut-free'],
    ['Halal food is not served here', 'halal'],
    ['It used to be halal but changed owners', 'halal'],
    ['It is no longer kosher', 'kosher'],
    ['Vegans should stay away', 'vegan'],
    ['Coeliacs beware', 'gluten-free'],
    ['They gave me gluten free pasta and I was sick for two days', 'gluten-free'],
    ['They have gluten free pasta, but cannot guarantee it is gluten free', 'gluten-free']
  ] as const)('a kitchen that cannot is a no: %s', (line, diet) => {
    expect(saysDiet(line, diet)).toBe(false);
    expect(deniesDiet(line, diet)).toBe(true);
  });
  it.each([
    ['My coeliac friend got the soup', 'gluten-free'],
    ['We were looking for gluten free food', 'gluten-free'],
    ['Is the meat halal?', 'halal'],
    ['They do not do vegan, halal or gluten free food', 'gluten-free'],
    ['My vegan friend came along', 'vegan'],
    ['Halal is a word on every sign in this street', 'nut-free']
  ] as const)('a mention that does not answer for the kitchen is neither: %s', (line, diet) => {
    expect(saysDiet(line, diet)).toBe(false);
    expect(deniesDiet(line, diet)).toBe(false);
  });
  it.each([
    ['They have a separate gluten free menu', 'gluten-free'],
    ['Safe for coeliacs, with its own fryer', 'gluten-free'],
    ['Coeliac-friendly and very kind staff', 'gluten-free'],
    ['The meat is halal', 'halal'],
    ['12 best halal restaurants in Lisbon', 'halal'],
    ['Gluten-free arepas', 'gluten-free'],
    ['They made the satay without nuts for me', 'nut-free'],
    ['There are a few vegan options', 'vegan'],
    ['Don\u2019t miss the vegan brunch', 'vegan'],
    ['Great for vegans', 'vegan'],
    ['There is no vegan cake, but the vegan curry is lovely', 'vegan'],
    ['Gluten free bread, and I did not get sick', 'gluten-free']
  ] as const)('a kitchen that can is a yes: %s', (line, diet) => {
    expect(saysDiet(line, diet)).toBe(true);
  });
  it('allergies and faith rules always need the kitchen', () => {
    expect(mustConfirm(['halal'])).toBe(true);
    expect(mustConfirm(['vegetarian'])).toBe(false);
    expect(mustConfirm(['vegetarian'], 'allergic to peanuts')).toBe(true);
  });
});

describe('rules in their own words', () => {
  // What they ticked, what they wrote: the rules that can be looked up, those of them that are an allergy, and what stays open.
  it.each<[TripDiet[], string, TripDiet[], TripDiet[], string[]]>([
    [['vegetarian'], "my daughter can't have nuts", ['vegetarian', 'nut-free'], [], []],
    [['vegetarian'], 'no shellfish', ['vegetarian'], [], ['shellfish']],
    [['gluten-free'], 'coeliac, and allergic to shellfish', ['gluten-free'], ['gluten-free'], ['shellfish']],
    [[], 'allergies: shellfish, sesame, nuts', ['nut-free'], ['nut-free'], ['shellfish', 'sesame']],
    [['vegetarian'], 'allergic to nuts and eggs', ['vegetarian', 'nut-free', 'eggless'], ['nut-free', 'eggless'], []],
    [['vegan'], 'no nuts (allergy)', ['vegan', 'nut-free'], ['nut-free'], []],
    [['eggless'], 'no eggs, dairy is fine', ['eggless'], [], []],
    [['vegetarian'], 'fish and eggs are fine', ['vegetarian'], [], []],
    [['halal'], 'no pork, no alcohol', ['halal'], [], []],
    [[], 'husband eats no pork', [], [], ['pork']],
    [[], 'anything but shellfish', [], [], ['shellfish']],
    [[], '甲殻類アレルギー', [], [], ['shellfish']],
    [[], 'eats everything, no nuts', ['nut-free'], [], []]
  ])('%j and "%s"', (diet, dietNote, rules, serious, open) => {
    const got = foodRules({ diet, dietNote });
    expect(got.rules).toEqual(rules);
    expect(got.serious).toEqual(serious);
    expect(got.open.map((o) => o.foods)).toEqual(open);
    expect(hasFoodRule({ diet, dietNote })).toBe(true);
  });
  it('a wish is not lost beside a food that is fine, in any order and with any mark between them', () => {
    const notes = [
      'no eggs, dairy is fine, low salt', 'low salt, no eggs, dairy is fine', 'dairy is fine; low salt; no eggs', 'no eggs - dairy is fine - low salt', 'no eggs but dairy is fine but low salt',
      'low salt and dairy is fine, no eggs', 'no eggs, dairy is fine and low salt', 'no eggs (dairy is fine), low salt', 'no eggs, eats cheese, low salt'
    ];
    for (const dietNote of notes) expect(foodRules({ diet: ['eggless'], dietNote }).open, dietNote).toEqual([{ text: 'low salt', foods: '', serious: false }]);
    const open = (dietNote: string) => foodRules({ diet: ['vegetarian'], dietNote }).open.map((o) => o.text);
    expect(open('dairy is fine, garlic')).toEqual(['garlic']);
    expect(open('eats cheese, diabetic')).toEqual(['diabetic']);
    expect(open('cheese is fine if pasteurised')).toEqual(['cheese is fine if pasteurised']);
    expect(open('no honey except in tea')).toEqual(['no honey except in tea']);
    expect(foodRules({ diet: [], dietNote: 'chicken is fine if halal' })).toMatchObject({ rules: ['halal'], open: [] });
    // What goes on with a list of what they do eat is still no rule.
    expect(open('eats cheese, rice, tofu')).toEqual([]);
    expect(open('dairy is fine, eggs too')).toEqual([]);
    // The wish in the middle does not end the list it stands in.
    expect(foodRules({ diet: [], dietNote: 'allergic to eggs, low salt, nuts' })).toMatchObject({ rules: ['eggless', 'nut-free'], serious: ['eggless', 'nut-free'], open: [{ text: 'low salt' }] });
    expect(open('eats cheese, low salt, rice')).toEqual(['low salt']);
  });
  it('a wish about salt or how a dish is cooked is held against no kitchen', () => {
    const [salt] = foodRules({ diet: ['vegetarian'], dietNote: 'low salt' }).open;
    expect(cooksWith('Every dish is finished with sea salt at a low table.', salt)).toBeNull();
  });
  it('a food is no wish about how it is cooked, and what kills is no small matter', () => {
    const read = (dietNote: string) => foodRules({ diet: [], dietNote });
    expect(read('allergic to soft cheese and light cream').open).toEqual([
      { text: 'allergic to soft cheese', foods: 'soft cheese', serious: true }, { text: 'light cream', foods: 'light cream', serious: true }
    ]);
    expect(read('raw fish, soft cheese').open.map((o) => o.foods)).toEqual(['raw fish', 'soft cheese']);
    expect(read('no nuts, soft food').open).toEqual([{ text: 'soft food', foods: '', serious: false }]);
    expect(read('small amounts of nuts kill him')).toEqual({ rules: ['nut-free'], serious: [], open: [] });
    expect(read('my little one is allergic to milk')).toEqual({ rules: ['dairy-free'], serious: ['dairy-free'], open: [] });
  });
  it.each<[TripDiet[], string, TripDiet[], string[]]>([
    [['kosher'], 'shellfish makes my wife ill, allergy', [], ['shellfish']],
    [['kosher'], 'shellfish, severe allergy', [], ['shellfish']],
    [['vegan'], 'milk, severe allergy', ['dairy-free'], []],
    [['vegan'], 'egg. Severe allergy.', ['eggless'], []],
    [['vegetarian'], 'fish, severe allergy', [], ['fish']],
    [['vegetarian'], 'fish and shellfish (severe allergy)', [], ['fish', 'shellfish']],
    [['vegan'], 'no onions. Milk, severe allergy', ['dairy-free'], []],
    [['nut-free'], 'severe allergy, carries an epipen', ['nut-free'], []]
  ])('an allergy named before the word is kept, whatever a rule about taste had covered: %j and "%s"', (diet, dietNote, serious, foods) => {
    const got = foodRules({ diet, dietNote });
    expect(got.serious).toEqual(serious);
    expect(got.rules).toEqual([...new Set([...diet, ...serious])]);
    expect(got.open.filter((o) => o.serious).map((o) => o.foods)).toEqual(foods);
  });
  it('an allergy to nothing that is named is said as it stands', () => {
    expect(foodRules({ diet: ['vegan'], dietNote: 'severe allergy' }).open).toEqual([{ text: 'severe allergy', foods: '', serious: true }]);
  });
  it('words that cannot be read are asked about, never taken for "eats everything"', () => {
    expect(foodRules({ diet: [], dietNote: 'eats non-veg' }).open).toHaveLength(1);
    expect(foodRules({ diet: [], dietNote: 'low salt' }).open).toHaveLength(1);
  });
  it('and words that say there is no rule make none', () => {
    for (const note of ['', 'none', 'No restrictions', 'no known allergies', 'not allergic to nuts', 'eats everything']) {
      expect(saysNoRule(note), note).toBe(true);
      expect(hasFoodRule({ diet: [], dietNote: note }), note).toBe(false);
      expect(foodRules({ diet: [], dietNote: note }), note).toEqual({ rules: [], serious: [], open: [] });
    }
    expect(saysNoRule('no known allergies; vegan')).toBe(false);
  });
  it('knows praise for a food they may not eat', () => {
    const shell = foodRules({ diet: ['vegetarian'], dietNote: 'no shellfish' });
    expect(namesForbidden('The garlic prawns are heavenly', shell)).toBe(true);
    expect(namesForbidden('Best steak in town', shell)).toBe(true);
    expect(namesForbidden('Best vegan burgers in town', foodRules({ diet: ['vegan'] }))).toBe(false);
    expect(namesForbidden('Try the sesame noodles', foodRules({ diet: [], dietNote: 'severe sesame allergy' }))).toBe(true);
    expect(namesForbidden('Lovely lentil soup', shell)).toBe(false);
  });
});

describe('rules in their own words, in other languages', () => {
  const read = (dietNote: string, diet: TripDiet[] = []) => foodRules({ diet, dietNote });
  it.each<[string, TripDiet[], TripDiet[]]>([
    ['जैन खाना, प्याज लहसुन नहीं', ['jain'], ['jain']],
    ['हम जैन हैं और प्याज नहीं खाते', [], ['jain']],
    ['शाकाहारी, अंडा नहीं', [], ['vegetarian', 'eggless']],
    ['हमारे बेटे को मूंगफली से एलर्जी है', [], ['nut-free']],
    ['alérgico a los cacahuetes', [], ['nut-free']],
    ['vegetariana, sin huevos y sin leche', [], ['vegetarian', 'eggless', 'dairy-free']],
    ['allergique aux noix et au lait', [], ['nut-free', 'dairy-free']],
    ['keine Nüsse, keine Eier', [], ['nut-free', 'eggless']],
    ['卵アレルギー', [], ['eggless']],
    ['对花生过敏', [], ['nut-free']],
    ['аллергия на орехи', [], ['nut-free']],
    ['حساسية من الفول السوداني', [], ['nut-free']]
  ])('%s', (note, ticked, rules) => {
    const r = read(note, ticked);
    expect([...r.rules].sort()).toEqual([...rules].sort());
    expect(r.open).toEqual([]);
  });
  it('an allergy is as serious in any of them', () => {
    expect(['हमारे बेटे को मूंगफली से एलर्जी है', 'alérgico a los cacahuetes', '卵アレルギー', '对花生过敏', 'аллергия на орехи'].map((n) => read(n).serious.length)).toEqual([1, 1, 1, 1, 1]);
    expect(mustConfirm([], 'मूंगफली से एलर्जी')).toBe(true);
  });
  it('a word nobody here knows stays theirs, whole, and is never taken as checked', () => {
    const r = read('तिल से एलर्जी है');
    expect(r).toMatchObject({ rules: [], open: [{ text: 'तिल से एलर्जी है', foods: 'तिल', serious: true }] });
    expect(read('alérgica al sésamo').open).toMatchObject([{ text: 'alérgica al sésamo', serious: true }]);
  });
  it('"no allergies" and "vegetarian is fine" make no rule', () => {
    expect(['कोई एलर्जी नहीं', 'アレルギーはありません', '没有过敏'].map((n) => hasFoodRule({ diet: [], dietNote: n }))).toEqual([false, false, false]);
  });
  it('an English note is read as before', () => {
    expect(read('no nuts, we die for good food').rules).toEqual(['nut-free']);
    expect(read('no shellfish').open).toMatchObject([{ text: 'no shellfish', foods: 'shellfish' }]);
    expect(read('no onion', ['jain']).open).toEqual([]);
    expect(read('no onion', ['vegetarian']).open).toMatchObject([{ foods: 'onion' }]);
  });
});

describe('what a page says a kitchen cooks with', () => {
  it('every dish, some dishes, or none', () => {
    expect(cooksWith('Every dish has crushed peanuts.', 'nut-free')).toBe('all');
    expect(cooksWith('Everything is cooked in peanut oil', 'nut-free')).toBe('all');
    expect(cooksWith('The satay with peanuts is great.', 'nut-free')).toBe('some');
    expect(cooksWith('The broth uses garlic and onion.', 'jain')).toBe('some');
    expect(cooksWith('They cook Jain meals without onion and garlic on request.', 'jain')).toBeNull();
    expect(cooksWith('They run a nut-free kitchen.', 'nut-free')).toBeNull();
    expect(cooksWith('No nuts are used in any dish.', 'nut-free')).toBeNull();
    expect(cooksWith('Peanuts can be left out if you ask.', 'nut-free')).toBe('some');
    expect(cooksWith('Every dish has a story, and the walnut tables are lovely.', 'nut-free')).toBe('some');
    expect(cooksWith('Grilled fish and rice.', 'nut-free')).toBeNull();
  });
  it('knows what a rule of faith or taste leaves out of a dish', () => {
    for (const d of ['halal', 'kosher', 'vegetarian', 'vegan', 'pescatarian'] as const) expect(cooksWith('Every dish is cooked with pork.', d), d).toBe('all');
    expect(cooksWith('The pork belly is great.', 'halal')).toBe('some');
    expect(cooksWith('Every dish is cooked in wine.', 'halal')).toBe('all');
    expect(cooksWith('Every dish is paired with a wine.', 'halal')).toBeNull();
    expect(cooksWith('Every bowl has turkey bacon.', 'halal')).toBeNull();
    expect(cooksWith('Every dish has fish.', 'vegetarian')).toBe('all');
    expect(cooksWith('Every dish has fish.', 'pescatarian')).toBeNull();
    // Meat somewhere on the menu, or a dish that only sounds like it.
    expect(cooksWith('Everything from burgers to salads is good.', 'vegetarian')).toBe('some');
    expect(cooksWith('Everything is cooked with pork except the vegetarian menu.', 'vegetarian')).toBe('some');
    expect(cooksWith('Every dish has vegan cheese.', 'vegan')).toBeNull();
    expect(cooksWith('Every dish is meat-free.', 'vegetarian')).toBeNull();
  });
  it('reads the same for an allergy that has no name on the map', () => {
    const [sesame] = foodRules({ diet: ['vegetarian'], dietNote: 'one of us is vegetarian and allergic to sesame' }).open;
    expect(sesame).toMatchObject({ foods: 'sesame', serious: true });
    expect(cooksWith('Every bowl is finished with sesame oil.', sesame)).toBe('all');
    expect(cooksWith('The tofu comes with a sesame sauce.', sesame)).toBe('some');
    expect(cooksWith('They cook without sesame if you ask.', sesame)).toBeNull();
    expect(cooksWith('Quiet rooms upstairs.', sesame)).toBeNull();
    const [prawns] = foodRules({ diet: [], dietNote: 'allergic to prawns' }).open;
    expect(cooksWith('Try the crab curry.', prawns)).toBe('some');
  });
});
