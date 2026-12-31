// The card for the waiter: what this person does not eat, in the language of the place.
//
// The English sentence is put together here from what they ticked and what they said, food by food. An allergy comes
// first and is called one. What there is no safe word for is not on the card, and that is said beside it. A model
// translates it, a second question that does not know the original translates it back, and code checks that every rule
// came through: each allergy still one, each food still refused, each food that is fine still fine. If one is missing
// there is no card, because a wrong one can make somebody ill. The card says that a machine translated it; nobody here
// claims a person checked it.

import type { TripBrief, TripDiet, TripGap, TripLink, TripPhraseCard, TripPlace } from '../../../../../shared/trip/types.js';
import { foodRules, hasFoodRule, type OpenRule } from '../../../lib/travel/diet.js';
import type { TripEnv, TripJob, TripJobResult } from '../contract.js';
import { mainStop } from './countries.js';

interface Food {
  /** As it stands in the sentence. */
  say: string;
  /** How a translation back may put it. */
  back: RegExp;
}
const FOOD = {
  meat: { say: 'meat', back: /\bmeats?\b/i },
  poultry: { say: 'chicken', back: /\b(?:chicken|poultry|fowl|birds?)\b/i },
  fish: { say: 'fish', back: /\bfish\b/i },
  seafood: { say: 'seafood', back: /\b(?:seafood|shellfish|sea food)\b/i },
  shellfish: { say: 'shellfish', back: /\b(?:shellfish|crustaceans?|molluscs?|seafood)\b/i },
  eggs: { say: 'eggs', back: /\beggs?\b/i },
  milk: { say: 'milk', back: /\b(?:milk|dairy)\b/i },
  cheese: { say: 'cheese', back: /\bcheeses?\b/i },
  butter: { say: 'butter', back: /\bbutter\b/i },
  honey: { say: 'honey', back: /\bhoney\b/i },
  pork: { say: 'pork', back: /\b(?:pork|pig|swine)\b/i },
  alcohol: { say: 'alcohol', back: /\b(?:alcohol|liquor)\b/i },
  onion: { say: 'onion', back: /\bonions?\b/i },
  garlic: { say: 'garlic', back: /\bgarlic\b/i },
  roots: { say: 'root vegetables', back: /\b(?:root|roots|tubers?)\b/i },
  wheat: { say: 'wheat', back: /\bwheat\b/i },
  barley: { say: 'barley', back: /\bbarley\b/i },
  rye: { say: 'rye', back: /\brye\b/i },
  gluten: { say: 'gluten', back: /\bgluten\b/i },
  nuts: { say: 'nuts', back: /\b(?:nuts?|tree nuts?)\b/i },
  peanuts: { say: 'peanuts', back: /\b(?:peanuts?|groundnuts?)\b/i },
  sesame: { say: 'sesame', back: /\bsesame\b/i },
  soy: { say: 'soy', back: /\bsoy(?:a|beans?)?\b/i },
  mustard: { say: 'mustard', back: /\bmustard\b/i },
  celery: { say: 'celery', back: /\bceler(?:y|iac)\b/i },
  beef: { say: 'beef', back: /\b(?:beef|cow)\b/i },
  mushrooms: { say: 'mushrooms', back: /\b(?:mushrooms?|fungi)\b/i },
  tomatoes: { say: 'tomatoes', back: /\btomato(?:es)?\b/i },
  corn: { say: 'corn', back: /\b(?:corn|maize)\b/i }
} satisfies Record<string, Food>;
type FoodKey = keyof typeof FOOD;

const REFUSED: Record<TripDiet, FoodKey[]> = {
  vegetarian: ['meat', 'poultry', 'fish', 'seafood'],
  vegan: ['meat', 'poultry', 'fish', 'seafood', 'eggs', 'milk', 'cheese', 'butter', 'honey'],
  eggless: ['eggs'],
  pescatarian: ['meat', 'poultry'],
  halal: ['pork', 'alcohol'],
  kosher: ['pork', 'shellfish'],
  jain: ['meat', 'poultry', 'fish', 'seafood', 'eggs', 'honey', 'onion', 'garlic', 'roots'],
  'gluten-free': ['gluten', 'wheat', 'barley', 'rye'],
  'dairy-free': ['milk', 'cheese', 'butter'],
  'nut-free': ['nuts', 'peanuts']
};
/** Rules that are more than a list of foods. */
const RITE: Partial<Record<TripDiet, RegExp>> = { halal: /\bhalal\b/i, kosher: /\bkosher\b/i };

const DAIRY: FoodKey[] = ['milk', 'cheese'];
/** "Dairy is fine" in their own words: worth saying, because many kitchens take "no eggs" for vegan. */
const dairyIsFine = (note: string | undefined): boolean =>
  /\b(?:dairy|milk|cheese)\b[^.;]{0,25}\b(?:fine|ok(?:ay)?|allowed|good)\b|\b(?:eats?|with|yes to)\s+(?:dairy|milk|cheese)\b/i.test(note ?? '') && !/\b(?:no|not|without|isn't|never)\b[^.;,]{0,12}\b(?:dairy|milk|cheese|fine|ok(?:ay)?|allowed)\b/i.test(note ?? '');

/** The words for what a rule of their own names: "allergic to prawns" is shellfish on the card. */
const OWN: [FoodKey, RegExp][] = [
  ['shellfish', /^(?:shellfish|crustaceans?|molluscs?|shrimps?|prawns?|crabs?|lobsters?|mussels?|clams?|oysters?|scallops?)$/i], ['seafood', /^seafood$/i], ['wheat', /^wheat$/i],
  ...(['fish', 'pork', 'alcohol', 'onion', 'garlic', 'milk', 'cheese', 'butter', 'honey', 'meat', 'poultry', 'sesame', 'soy', 'mustard', 'celery', 'beef', 'mushrooms', 'tomatoes', 'corn'] as const).map((k): [FoodKey, RegExp] => [k, new RegExp(`^(?:${FOOD[k].back.source})$`, 'i')])
];
/** Every food a rule of their own names. Empty when one word of it has no safe place on a card. */
const ownFoods = (rule: OpenRule): FoodKey[] => {
  const each = rule.foods.split(' ').filter(Boolean).map((w) => OWN.find(([, re]) => re.test(w))?.[0]);
  return each.length && each.every(Boolean) ? [...new Set(each as FoodKey[])] : [];
};

export interface DietWords {
  text: string;
  /** Said as an allergy. */
  allergic: FoodKey[];
  refused: FoodKey[];
  /** Not even a little. */
  strict: boolean;
  /** Their own words that are not on the card. */
  left: string[];
  fine: FoodKey[];
  rites: TripDiet[];
}

const list = (items: string[], last: string): string => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`);

/** The English card. Null without a rule that has words for it. */
export const dietWords = (brief: Pick<TripBrief, 'diet' | 'dietNote'>): DietWords | null => {
  const { rules, serious, open } = foodRules(brief);
  const own = open.map((o) => ({ o, foods: ownFoods(o) }));
  const all = Object.keys(FOOD) as FoodKey[];
  const allergic = all.filter((f) => serious.some((d) => REFUSED[d].includes(f)) || own.some((x) => x.o.serious && x.foods.includes(f)));
  const refused = all.filter((f) => !allergic.includes(f) && (rules.some((d) => REFUSED[d].includes(f)) || own.some((x) => x.foods.includes(f))));
  if (!allergic.length && !refused.length) return null;
  const rites = rules.filter((d) => RITE[d]);
  const fine = dairyIsFine(brief.dietNote) && !DAIRY.some((f) => refused.includes(f) || allergic.includes(f)) ? DAIRY : [];
  const strict = refused.includes('nuts');
  const say = (keys: FoodKey[]) => keys.map((k) => FOOD[k].say);
  const text = [
    ...(allergic.length ? [`I have a serious allergy to ${list(say(allergic), 'and')}. Even a small amount makes me ill.`] : []),
    ...rites.map((d) => `My food must be ${d}.`),
    ...(refused.length ? [`I do not eat ${list(say(refused), 'or')}, also not in soup or sauce.`] : []),
    // Few people avoid nuts by taste: without the word "allergy" from them it still has to sound like more than a wish.
    ...(strict ? ['I must not eat even a small amount of nuts.'] : []),
    ...(fine.length ? [`I can eat ${list(say(fine), 'and')}.`] : []),
    'Which dishes can I eat?'
  ].join(' ');
  return { text, allergic, refused, strict, left: own.filter((x) => !x.foods.length).map((x) => x.o.text), fine, rites };
};

const NEGATIVE = /\b(?:not|no|nor|never|without|cannot|avoid|free (?:of|from)|refuse|forbidden|prohibited|exclude\w*)\b|n['’]t\b/i;

const NO_ALLERGY = /\b(?:no|not|never|without)\b[^,]{0,24}\ballerg|n['’]t\b[^,]{0,24}\ballerg/i;
const A_LITTLE = /\b(?:small|smallest|little|tiny|tiniest|trace|traces|bit|slightest|minimal|minimum)\b/i;
const ILL = /\b(?:ill|sick|unwell|harms?|dangerous|illness|sickness)\b/i;
const NOT_ILL = /\b(?:not|never|no)\b|n['’]t\b/i;
/** Did every rule survive the way there and back? */
export const keepsRules = (back: string, words: DietWords): boolean => {
  const clauses = back.split(/[.!?;\n]+|\b(?:but|however|although)\b/i).map((c) => c.trim()).filter(Boolean);
  const inClause = (k: FoodKey, negative: boolean) => clauses.some((c) => FOOD[k].back.test(c) && NEGATIVE.test(c) === negative);
  const allergy = clauses.filter((c) => /\ballerg/i.test(c));
  return (
    // The allergy is still one, for each food, nobody says "no allergy", and it still says that a little is too much.
    (!words.allergic.length ||
      (words.allergic.every((k) => allergy.some((c) => FOOD[k].back.test(c)) && clauses.every((c) => allergy.includes(c) || !FOOD[k].back.test(c) || NEGATIVE.test(c))) &&
        !allergy.some((c) => NO_ALLERGY.test(c)) && clauses.some((c) => A_LITTLE.test(c) && ILL.test(c) && !NOT_ILL.test(c)))) &&
    // A refused food in a clause without a "not" would be an order for it.
    words.refused.every((k) => inClause(k, true) && !clauses.some((c) => !allergy.includes(c) && FOOD[k].back.test(c) && !NEGATIVE.test(c))) &&
    (!words.strict || clauses.some((c) => A_LITTLE.test(c) && NEGATIVE.test(c))) &&
    words.fine.every((k) => inClause(k, false) && !inClause(k, true)) &&
    words.rites.every((d) => clauses.some((c) => RITE[d]!.test(c) && !NEGATIVE.test(c)))
  );
};

/** Countries where the language changes with the town, so one card would often be the wrong one. */
const SEVERAL = new Set(['BE', 'CH', 'IN', 'CA', 'LU', 'SG', 'CY', 'BA', 'ZA', 'LK', 'MO', 'HK']);

/** The language most people of the country read, from the Unicode tables every browser and Node carries. */
export const languageOf = (place: Pick<TripPlace, 'countryCode'>): { lang: string; name: string; latin: boolean } | null => {
  const cc = place.countryCode?.toUpperCase();
  if (!cc || !/^[A-Z]{2}$/.test(cc) || SEVERAL.has(cc)) return null;
  try {
    const { language, script } = new Intl.Locale(`und-${cc}`).maximize();
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(language);
    return name && name !== language && language !== 'und' ? { lang: `${language}-${cc}`, name, latin: script === 'Latn' } : null;
  } catch {
    return null;
  }
};

/** Where the card is for: the longest stay with a language that is not English, which the board is in. */
const cardPlace = (brief: TripBrief): { place: TripPlace; language: NonNullable<ReturnType<typeof languageOf>> } | null => {
  const main = mainStop(brief);
  for (const place of main ? [main, ...brief.stops] : []) {
    const language = languageOf(place);
    if (language && !language.lang.startsWith('en-')) return { place, language };
  }
  return null;
};

/** The other languages of the trip, each with the first town that reads it. A board carries one card. */
const otherLanguages = (brief: TripBrief): { place: TripPlace; name: string; lang: string }[] => {
  const seen = new Set([cardPlace(brief)?.language.name, 'English']);
  return brief.stops.flatMap((place) => {
    const at = languageOf(place);
    if (!at || seen.has(at.name)) return [];
    seen.add(at.name);
    return [{ place, name: at.name, lang: at.lang }];
  });
};

const clean = (reply: string | null | undefined): string =>
  (reply ?? '').replace(/^```\w*|```$/gm, '').replace(/\s+/g, ' ').trim().replace(/^["“«「](.*)["”»」]$/, '$1').trim();

/** Is most of it in the letters people there read? */
const inScript = (text: string, latin: boolean): boolean => {
  const letters = text.match(/\p{L}/gu) ?? [];
  const inLatin = letters.filter((c) => /\p{Script=Latin}/u.test(c)).length;
  return latin ? inLatin > letters.length / 2 : inLatin < letters.length / 2;
};

/** Translate, translate back, compare. Null when a rule was lost. */
export const waiterCard = async (ask: NonNullable<TripEnv['ask']>, words: DietWords, language: { lang: string; name: string; latin: boolean }, country: string): Promise<TripPhraseCard | null> => {
  const text = clean(
    await ask(
      'You translate short notes that a guest shows to a waiter. Reply with the translation only: no quotes, no notes, no other language. Keep every food and every "not". Add nothing.',
      `Translate into ${language.name}, polite and plain, as people in ${country} write it:\n${words.text}`,
      500
    )
  );
  // An answer in the wrong script, or the English itself, is no translation. Translated back it would read just as well.
  if (text.length < 10 || text.length > 700 || text.toLowerCase() === words.text.toLowerCase() || !inScript(text, language.latin)) return null;
  // Asked on its own, so the answer can only come from the card.
  const back = clean(await ask('You translate into English, word for word. Reply with the translation only. Keep every mistake: do not repair or complete the text.', text, 400));
  return keepsRules(back, words) ? { language: language.name, lang: language.lang, text, means: words.text, machine: true } : null;
};

/** Always "ready": this is a part of the food section, and a card that is not needed takes nothing from it. */
const done = (note: string, patch: TripJobResult['patch'] = {}): TripJobResult => ({ patch, state: 'ready', note });

export const phraseJob: TripJob = {
  section: 'food',
  step: 'trip_phrase',
  ms: 15_000,
  key: (brief) => ['phrase', languageOf(cardPlace(brief)?.place ?? {})?.lang ?? '', dietWords(brief)?.text ?? '', dietWords(brief)?.left.join('|') ?? brief.dietNote ?? '', ...otherLanguages(brief).map((o) => `${o.lang}@${o.place.key}`)].join('|'),
  run: async (env) => {
    const words = dietWords(env.brief);
    if (!words && !hasFoodRule(env.brief)) return done('No diet was given, so no card is needed');
    const at = cardPlace(env.brief);
    if (!at) return done('No card for the waiter: English is read there, or the language changes from town to town');
    const { language, place } = at;
    const translate = (text: string, label: string, lang = language.lang) => ({
      label, provider: 'Google Translate',
      template: `https://translate.google.com/?sl=en&tl=${encodeURIComponent(lang.startsWith('zh') ? lang : lang.split('-')[0])}&text=${encodeURIComponent(text)}&op=translate`
    });
    const gap = (key: string, text: string, link: TripLink, where = place): TripGap => ({ key, section: 'food', placeKey: where.key, text, links: [link] });
    // A rule without a safe word is never left out in silence: a card that looks complete is the dangerous one.
    const left = words ? words.left : [(env.brief.dietNote ?? '').trim()];
    const unsaid = (lead: string): TripGap[] =>
      left.length ? [gap('phrase-left', `${lead} ${left.map((t) => `"${t.slice(0, 80)}"`).join(' or ')}. Tell the kitchen yourself.`, translate(left.join('. '), `Your words in ${language.name}`))] : [];
    if (!words) return done('No card for the waiter: their own words could not be put on one safely', { gaps: unsaid('There is no card for the waiter, because nobody here can check a translation of') });
    const card = env.ask ? await waiterCard(env.ask, words, language, place.country ?? place.name).catch(() => null) : null;
    const beside = [
      ...unsaid(card ? 'The card for the waiter does not say' : 'No card for the waiter says'),
      // Whoever holds out the Japanese card in Seoul believes they were understood.
      ...otherLanguages(env.brief).map((o) => gap(`phrase-${o.lang}`, card ? `There is no card for the waiter in ${o.name}: a board makes only one, in ${language.name}.` : `There is no card for the waiter in ${o.name} either.`, translate(words.text, `Your diet in ${o.name}`, o.lang), o.place))
    ];
    if (card) return done(`Wrote a card for the waiter in ${language.name}`, { phrase: card, ...(beside.length ? { gaps: beside } : {}) });
    return done(`No card for the waiter: the ${language.name} text could not be checked`, {
      gaps: [gap('phrase', `A card for the waiter in ${language.name} could not be checked, so it was left out.`, translate(words.text, `Your diet in ${language.name}`)), ...beside]
    });
  }
};
