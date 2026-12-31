// What a diet means on the map and on a page, in one place: the trip's food specialist and the find_places tool use
// the same rules, so they never disagree about the same kitchen.
//
// OpenStreetMap: diet:X=only (nothing else is served), yes (a proper choice), limited (little), no. A missing tag is
// "nobody said", never "no". Eggless and Jain have no tag, so a vegan kitchen stands in, and the words say so.

import type { DietMatch, TripBrief, TripDiet } from '../../../../shared/trip/types.js';
import { inEnglish, isEnglishNote, splitAnd } from './foodWords.js';

interface DietRule {
  /** For a search: "best <word> restaurants in Cusco". */
  word: string;
  /** Tags that answer the question itself. */
  own: string[];
  /** Tags of a stricter kitchen, whose food fits as well. */
  stricter: string[];
  /** What to add when only a stricter tag says so. */
  because?: string;
  /** Tags that make a kitchen worth asking, though they do not settle it. */
  lead?: string[];
  /** Words on a page that say it. */
  said: RegExp;
}

const RULES: Record<TripDiet, DietRule> = {
  vegetarian: { word: 'vegetarian', own: ['diet:vegetarian'], stricter: ['diet:vegan'], said: /\b(?:vegetarians?|vegans?|veggie|plant[- ]based|meat[- ]free|meatless|vegetariano?s?|végétariens?)\b/i },
  vegan: { word: 'vegan', own: ['diet:vegan'], stricter: [], lead: ['diet:vegetarian'], said: /\b(?:vegans?|plant[- ]based|vegano?s?)\b/i },
  eggless: {
    word: 'vegan',
    own: [],
    stricter: ['diet:vegan'],
    because: 'The map has no egg-free tag; vegan food has no eggs.',
    lead: ['diet:vegetarian'],
    said: /\b(?:egg[- ]?less|egg[- ]free|without eggs?|no eggs?|vegans?|plant[- ]based)\b/i
  },
  pescatarian: { word: 'pescatarian', own: ['diet:pescetarian'], stricter: ['diet:vegetarian', 'diet:vegan'], said: /\b(?:pesc[ae]tarians?|seafood|fish|sushi|ceviche|vegetarians?|vegans?)\b/i },
  halal: { word: 'halal', own: ['diet:halal'], stricter: [], said: /\bhalal\b/i },
  kosher: { word: 'kosher', own: ['diet:kosher'], stricter: [], said: /\bkosher\b/i },
  jain: {
    word: 'Jain vegetarian',
    own: ['diet:jain'],
    stricter: ['diet:vegan'],
    because: 'The map has no Jain tag. A vegan kitchen may still cook with onion, garlic and root vegetables: ask.',
    lead: ['diet:vegetarian'],
    said: /\bjains?\b/i
  },
  'gluten-free': { word: 'gluten free', own: ['diet:gluten_free'], stricter: [], said: /\b(?:gluten[- ]?free|coeliacs?|celiacs?|sin gluten|senza glutine|sans gluten|glutenfrei)\b/i },
  'dairy-free': { word: 'dairy free', own: ['diet:dairy_free'], stricter: ['diet:vegan'], because: 'Vegan food has no dairy.', lead: ['diet:lactose_free'], said: /\b(?:dairy[- ]free|without dairy|no dairy|vegans?|plant[- ]based)\b/i },
  'nut-free': { word: 'nut free', own: [], stricter: [], said: /\b(?:nut[- ]free|without nuts|no nuts)\b/i }
};

export const isDiet = (v: unknown): v is TripDiet => typeof v === 'string' && Object.hasOwn(RULES, v);

/** Any wording a person or a model may use, as diets we know. */
export const dietsFrom = (words: string): TripDiet[] => {
  const w = words.toLowerCase();
  const out: TripDiet[] = [];
  const add = (d: TripDiet, re: RegExp) => {
    if (re.test(w) && !out.includes(d)) out.push(d);
  };
  add('vegan', /\bvegan|plant[- ]based/);
  add('vegetarian', /\bvegetarian|\bveggie|\bveg\b/);
  add('eggless', /egg[- ]?less|egg[- ]free|no eggs?|without eggs?|\beggs? (?:allerg|intoleran)/);
  add('pescatarian', /pesc[ae]tarian/);
  add('halal', /\bhalal/);
  add('kosher', /\bkosher/);
  add('jain', /\bjain/);
  add('gluten-free', /gluten|coeliac|celiac/);
  add('dairy-free', /dairy[- ]?free|no dairy|without dairy|lactose|\b(?:dairy|milk) (?:allerg|intoleran)/);
  add('nut-free', /nut[- ]?free|nuts? (?:allerg|intoleran)|no nuts|without nuts/);
  // "Allergic to eggs and peanuts", "an allergy to milk": the same rules in their own words.
  for (const [, to] of w.matchAll(/(?<!\bnot )(?<!\bno )\b(?:allergic|allergy|allergies|intolerant|intolerance)\b[^.;!?]{0,12}?\b(?:to|:)\s+([^.;!?]{1,80})/g)) {
    for (const [d, re] of [['nut-free', /\b(?:pea|wal|hazel|tree )?nuts?\b|\b(?:almonds?|cashews?|pistachios?)\b/], ['gluten-free', /\b(?:wheat|gluten)\b/], ['dairy-free', /\b(?:milk|dairy|lactose)\b/], ['eggless', /\beggs?\b/]] as const) {
      if (re.test(to) && !out.includes(d)) out.push(d);
    }
  }
  return out;
};

// -------------------------------------------------- rules in their own words ---
//
// "My daughter can't have nuts", "coeliac, and allergic to shellfish". What has a name here becomes a rule that can be
// looked up. What has none stays open, in their words: nobody can be called safe for it, and that is always said. A
// remark that cannot be read counts as open too. A sentence that only allows something ("dairy is fine") is no rule.

const MEAT = /\b(?:chicken|poultry|beef|steaks?|veal|lamb|mutton|goat|pork|ham|bacon|sausages?|chorizo|duck|turkey|alpaca|cuy|guinea pig|rabbit|ribs|brisket|burgers?|lomo|anticuchos?|meat\w*|pastrami|prosciutto|pepperoni|salami|foie|kebabs?|oxtail|tripe)\b/i;
const FISH = /\b(?:fish|salmon|tuna|trout|cod|sea ?bass|sardines?|mackerel|ceviche|anchov\w+|sushi|sashimi|eel|paella)\b/i;
const SHELLFISH = /\b(?:shellfish|seafood|crustaceans?|molluscs?|shrimps?|prawns?|crabs?|lobsters?|crayfish|octopus|squid|calamari|mussels?|clams?|oysters?|scallops?)\b/i;
const EGG = /\b(?:eggs?|omelet\w*|frittata|quiche|mayonnaise|aioli|meringue|custard|carbonara|shakshuka|benedict|tortilla española|huevos?|tamago\w*|pavlova|souffl\w+)\b/i;
const DAIRY = /\b(?:cheese\w*|milk|butter|cream\w*|yogh?urt|paneer|ghee|mozzarella|parmesan|feta|ricotta|gelato|latte|burrata|halloumi)\b/i;
const PORK = /\b(?:pork|lard|ham|jam[oó]n|gammon|bacon|pancetta|guanciale|chorizo|prosciutto|pepperoni|salami)\b/i;
/** Jain food has nothing in it that grows under the ground. */
const ROOTS = /\b(?:onions?|garlic\w*|shallots?|leeks?|spring onions?|scallions?|potato\w*|carrots?|beetroots?|radish\w*|turnips?|root vegetables?)\b/i;
/** Food that breaks a rule. */
export const CLASHES: Partial<Record<TripDiet, RegExp[]>> = {
  vegetarian: [MEAT, FISH, SHELLFISH], vegan: [MEAT, FISH, SHELLFISH, EGG, DAIRY], eggless: [EGG], pescatarian: [MEAT], jain: [MEAT, FISH, SHELLFISH, EGG, ROOTS], 'dairy-free': [DAIRY],
  halal: [PORK, /\b(?:wine|beer|alcohol)\b/i], kosher: [PORK, SHELLFISH],
  'gluten-free': [/\b(?:pasta|bread|pizzas?|noodles?|ramen|udon|burgers?|sandwich\w*|cakes?|croissants?|pastr\w+|dumplings?|gnocchi|seitan)\b/i],
  'nut-free': [/\b(?:nuts?|peanuts?|almonds?|walnuts?|cashews?|pistachios?|hazelnuts?|pecans?|satay|pesto|praline|marzipan|baklava)\b/i]
};

/** An allergy in their words: the kitchen has to confirm it. */
export const ALLERGY = /al+[eé]rg|coeliac|celiac|c[eé]lia[cq]|intol[eé]ran|anaphyla|epi-?pen|アレルギー|过敏|過敏|알레르기|알러지|एलर्जी|अलर्जी|एलर्जिक|аллерг|алерг|حساسي[ةه]|حساسیت|แพ้|alerji|dị ứng|uczul/i;
/** One where a small amount is dangerous. An intolerance is not called an allergy. */
const SERIOUS = /al+[eé]rg|coeliac|celiac|c[eé]lia[cq]|anaphyla|epi-?pen|アレルギー|过敏|過敏|알레르기|알러지|एलर्जी|अलर्जी|एलर्जिक|аллерг|алерг|حساسي[ةه]|حساسیت|แพ้|alerji|dị ứng|uczul/i;

/** Rules by their own name, in any sentence that does not say "fine". */
const BY_NAME: [TripDiet, RegExp][] = [
  ['vegetarian', /\b(?:vegetarians?|veggies?|veg)\b/i], ['vegan', /\b(?:vegans?|plant[- ]based)\b/i], ['eggless', /\begg[- ]?(?:less|free)\b/i], ['pescatarian', /\bpesc[ae]tarians?\b/i], ['halal', /\bhalal\b/i],
  ['kosher', /\bkosher\b/i], ['jain', /\bjains?\b/i], ['gluten-free', /\b(?:gluten[- ]?free|co?eliacs?|celiacs?)\b/i], ['dairy-free', /\b(?:dairy|lactose)[- ]?free\b/i], ['nut-free', /\b(?:pea)?nut[- ]?free\b/i]
];
/** Food that makes a rule when they say no to it. */
const BY_FOOD: [TripDiet, RegExp][] = [
  ['nut-free', /\b(?:tree )?(?:pea|wal|hazel)?nuts?\b|\b(?:brazil nuts?|almonds?|cashews?|pistachios?|pecans?|macadamias?)\b/i], ['gluten-free', /\b(?:gluten|wheat)\b/i],
  ['dairy-free', /\b(?:dairy|lactose|milk)\b/i], ['eggless', /\beggs?\b/i]
];
const NOT_A = /\b(?:not|isn't|never|no longer|non)[\s-]+(?:an? |strict(?:ly)? |fully |really )*(?=(?:veg|vegetarian|vegan|pesc[ae]tarian|halal|kosher|jain|co?eliac|celiac)\b)/i;
/** "Not allergic to nuts", "no known allergies", "no problem with fish": nothing to keep to. */
const NOTHING_TO_KEEP = /\b(?:not|isn't|aren't|never)\s+(?:been )?(?:allergic|intolerant)\b|\bno\s+(?:known |food |other |real )*(?:allerg(?:y|ies)|intolerances?|restrictions?|problems?|issues?)\b/gi;
const REFUSES = /\b(?:no|not|nor|none|never|nothing|without|cannot|cant|dont|avoid\w*|except|other than|apart from|unless|skip\w*|free|off|away|stopp\w+|quit|hates?|refus\w+|forbidden|exclu\w+|sick|ill|unwell|dangerous|deadly|fatal|lethal|kill\w*|react\w*|problems?|issues?|trouble|only|must)\b|n't\b/i;
const ALLOWS = /\b(?:fine|ok|okay|allowed|good|welcome|loves?|likes?|enjoys?|eats?|can (?:eat|have)|happy|picky|fussy|adventurous|curious)\b/i;
/** A wish about how much of it or how it is cooked: no food to look for on a page, and nothing to lose either. */
const LIMITS = /\b(?:low(?:er)?|less|light|reduced|mild|bland|plain|soft|puree\w*|small (?:amounts?|portions?|quantit\w+)|(?<!\b(?:my|our|his|her|their) )little(?! (?:one|boy|girl|son|daughter|brother|sister|kid|child)\b)|moderation|occasional\w*|well[- ]done|cooked through|diabet\w*|pregnan\w*|keto\w*|paleo|fodmaps?|salt|sodium|sugar|carbs?)\b/i;
/** "Soft cheese" and "light cream" are foods of their own, whatever "soft food" and "light meals" are. */
const SORT_OF = /\b(?:light(?! on\b)|mild|plain|soft)\b/i;
const namesFood = (text: string): boolean => [...Object.values(CLASHES).flat(), ...BY_FOOD.map(([, re]) => re)].some((re) => re.test(text));
/** "Chicken is fine if halal": what comes after it is the wish. */
const ONLY_IF = /\b(?:if|when(?:ever)?|as long as|so long as|provided(?: that)?)\b(.*)$/i;
/** "Dairy is fine" is said and done. "Eats fish" may go on: "rice, tofu". */
const CLOSED = /\b(?:fine|ok|okay|allowed|good|welcome)\b(?:\s+(?:for|with|by|to)\s+(?:me|us|him|her|them|eat))?$/i;
/** Words that say who, how strongly and how, but name no food. */
const SAYS_NOTHING = new RegExp(
  `^(?:${[
    'i|we|he|she|they|you|it|my|our|his|her|their|me|us|him|them|the|an|and|or|nor|but|also|too|plus|very|really|so|just|please|all|any|anything|everything|every|some|both|one|two|three|of|is|are|am|was|be|been|being|has|have|had|having|do|does|dont|did',
    'son|daughter|sons|daughters|wife|husband|partner|girlfriend|boyfriend|fiance|fiancee|mum|mom|mother|dad|father|child|children|kid|kids|baby|toddler|friend|friends|sister|brother|family|group|people|person|someone|somebody|everyone|everybody|who|which|that|this|there|these|those|youngest|oldest|older|younger|old|year|years',
    'no|not|none|never|nothing|without|cannot|cant|can|could|will|would|should|must|only|except|other|than|apart|from|avoid|avoids|avoiding|eat|eats|eating|ate|touch|take|takes|need|needs|want|wants|keep|keeps|keeping|prefer|prefers|contain|contains|containing|skip|free|off|away|stay|stays|refuse|refuses|fine|ok|okay|allowed|good',
    'allergy|allergies|allergic|allergen|allergens|intolerant|intolerance|intolerances|anaphylaxis|anaphylactic|epipen|epi|pen|carries|carry|carrying|reaction|reactions|react|reacts|disease|condition|medical|sick|ill|unwell|dangerous|deadly|makes?|making|gives?|kill|kills|killed|fatal|lethal|little|life|threatening|severe|severely|serious|seriously|strong|strongly|bad|mild|slight|strict|strictly|completely|totally|fully|absolutely|at|to|for|with|as|by|because|due',
    'diet|diets|dietary|food|foods|meal|meals|dish|dishes|product|products|thing|things|kind|kinds|sort|type|type of|form|small|amount|amounts|trace|traces|even|important|rule|rules|requirement|requirements|restriction|restrictions|problem|problems|issue|issues|likes|loves|enjoys|like|love|enjoy|if|when|whenever|where|possible|possibly|ideally|preferably'
  ].join('|')})$`, 'i'
);

export interface OpenRule {
  /** As they put it: "no shellfish". */
  text: string;
  /** The words in it that no known rule speaks for: "shellfish". Empty for a wish that names no food, like "low salt". */
  foods: string;
  /** A small amount is dangerous. */
  serious: boolean;
}
export interface FoodRules {
  /** What the map and the pages can be asked about. */
  rules: TripDiet[];
  /** Those of them that are an allergy. */
  serious: TripDiet[];
  /** What nothing here can check. */
  open: OpenRule[];
}

const plainWords = (text: string): string => text.replace(/[\u2018\u2019\u02BC`]/g, "'").replace(/\s+/g, ' ').trim();
interface Remark {
  text: string;
  /** The same in English, for reading only. */
  read: string;
  says: 'no' | 'yes';
  own: boolean;
  serious: boolean;
  /** About how much or how it is cooked, or about nothing a word here names: said as it stands, and held against no kitchen. */
  loose: boolean;
  rules: TripDiet[];
  foods: string;
}

/** The rules a remark makes, and the words in it that no rule speaks for. */
const foodIn = ({ read, says, serious }: Pick<Remark, 'read' | 'says' | 'serious'>, refused: boolean, known: TripDiet[]): Pick<Remark, 'rules' | 'foods'> => {
  // Of "chicken is fine if halal" the rule is the end of it.
  const text = says === 'no' && ALLOWS.test(read) && !REFUSES.test(read) ? ONLY_IF.exec(read)?.[1] ?? read : read;
  const named = NOT_A.test(text) || (says === 'yes' && !/\b(?:eats?|needs?)\b/i.test(text)) ? [] : BY_NAME.filter(([, re]) => re.test(text)).map(([d]) => d);
  const rules = [...new Set([...named, ...(refused ? BY_FOOD.filter(([, re]) => re.test(text)).map(([d]) => d) : [])])];
  // What a known rule already forbids is spoken for. An allergy is more than a rule about taste: only its own name counts.
  // Shellfish is asked about by somebody who gets ill from it far more often than by taste, so it is never taken as covered.
  const spoken = [...known, ...rules].filter((d) => !serious || rules.includes(d) || BY_FOOD.some(([f]) => f === d)).flatMap((d) => [...(CLASHES[d] ?? []).filter((re) => re !== SHELLFISH || d === 'kosher'), ...BY_NAME.filter(([n]) => n === d).map(([, re]) => re), ...BY_FOOD.filter(([n]) => n === d).map(([, re]) => re)]);
  const rest = [...spoken, NOT_A].reduce((t, re) => t.replace(new RegExp(re.source, 'gi'), ' '), text.replace(/\b(?<=halal |kosher )meat\b/i, ' ').replace(/^[A-Z][a-z]+(?= (?:can't|cannot|doesn't|does|has|eats|avoids)\b)/, ' ').replace(/\b(?:not )?(?:even )?in (?:any|cakes?|sauces?|soups?|baking|food|dishes)\b.*$/i, ' '));
  const foods = says === 'yes' ? '' : (rest.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'-]*/gu) ?? []).filter((w) => !SAYS_NOTHING.test(w) && !/n't$/i.test(w) && (w.length > 1 || !/[a-z0-9]/i.test(w))).join(' ');
  return { rules, foods };
};

/** A note, remark by remark: "allergic to nuts, eggs and shellfish" is three, and the last two are allergies as well. */
const remarks = (note: string, known: TripDiet[]): Remark[] => {
  const out: Remark[] = [];
  const english = isEnglishNote(note);
  /** Where this sentence begins in the list, and the one before it. */
  let [start, earlier] = [0, 0];
  for (const sentence of plainWords(note).split(/[.;!?\n\u0964\u3002\uff01\uff1f\uff1b\u061b\u061f]+/)) {
    if (out.length > start) [start, earlier] = [out.length, start];
    let before: Remark | undefined = out[out.length - 1]?.says === 'no' ? out[out.length - 1] : undefined;
    // "No eggs, low salt, nuts": the wish between the two says nothing about the nuts.
    let list = out.filter((r) => !r.loose).pop();
    if (list?.says !== 'no') list = undefined;
    const parts = sentence.replace(/\b(fine|ok|okay|allowed|good)\s+(?=(?:no|not|never|without|avoids?|allergic|can't|cannot)\b)/gi, '$1, ').split(/\s*[,()\u3001\uff0c\u060c\uff08\uff09]\s*|\s+[-\u2013\u2014]\s+|\s+(?=(?:but|however|except|other than|apart from)\b)/i).filter(Boolean);
    for (const part of parts) {
      // "No meat except chicken": the chicken is what they do eat, and the wish keeps those words.
      if (before?.says === 'no' && before.foods && /^(?:except(?: for)?|other than|apart from)\b/i.test(part) && !/\b(?:no|not|never)\b/i.test(part)) {
        before.text = `${before.text} ${part}`;
        continue;
      }
      const items = part.split(/\s*(?:[/&+]|\b(?:and|or|nor|plus|as well as)\b)\s*/i).flatMap((t) => (english ? [t] : splitAnd(t))).map((t) => t.trim()).filter(Boolean);
      const reads = items.map((t) => (english ? t : inEnglish(t)).replace(/^(?:also|however)\s+/i, ''));
      const own = reads.map((text): 'no' | 'yes' | 'limit' | null => {
        const left = text.replace(NOTHING_TO_KEEP, ' ');
        if (REFUSES.test(left) || ALLERGY.test(left)) return 'no';
        const allows = left !== text || ALLOWS.test(left);
        if ((LIMITS.test(left) && !(SORT_OF.test(left) && namesFood(left))) || (allows && ONLY_IF.test(left))) return 'limit';
        return allows ? 'yes' : /^but\b/i.test(left) ? 'no' : null;
      });
      reads.forEach((text, i) => {
        // "Fish and dairy are fine": the fish is fine as well. Else a bare word goes with what was said before it, unless that is said and done.
        const next = own.slice(i).find((x) => x === 'no' || x === 'yes');
        const goesOn = text.split(' ').length <= 2 && (!CLOSED.test(list?.read ?? '') || /\b(?:also|too|as well)\b/i.test(items[i]));
        const says = own[i] === 'limit' ? 'no' : own[i] ?? (next === 'yes' ? 'yes' : list?.says === 'yes' && !goesOn ? 'no' : list?.says ?? 'no');
        const refused = says === 'no' && own[i] !== 'limit' && (own[i] === 'no' || list?.says === 'no');
        const serious = SERIOUS.test(text) || (own[i] === null && refused && !!list?.serious);
        const one: Remark = { text: items[i].replace(/^(?:also|however)\s+/i, ''), read: text, says, own: own[i] !== null, serious, loose: own[i] === 'limit', ...foodIn({ read: text, says, serious }, refused, known) };
        // "No nuts (severe allergy)", "shellfish makes me ill, allergy": the last words are about the ones before them, and
        // what a rule about taste had already covered there is an allergy now.
        if (serious && !one.rules.length && !one.foods) {
          let about = false;
          for (let n = out.length - 1; n >= (out.length > start ? start : earlier) && out[n].says === 'no'; n -= 1) {
            if (out[n].loose) continue;
            const again = foodIn({ ...out[n], serious: true }, true, known);
            Object.assign(out[n], again, { serious: true, rules: [...new Set([...out[n].rules, ...again.rules])] });
            about = true;
            if (out[n].own) break;
          }
          // An allergy to what they ticked, or to something they did not name: that is said as well.
          if (!about) Object.assign(one, { rules: known.filter((d) => BY_FOOD.some(([f]) => f === d)) }, known.some((d) => BY_FOOD.some(([f]) => f === d)) ? {} : { loose: true, foods: text });
        }
        out.push(one);
        before = one;
        if (!one.loose) list = one;
      });
    }
  }
  return out;
};

/** Everything they may not eat: what they ticked and what they said, and the part of it nothing here can check. */
export const foodRules = (brief: Pick<TripBrief, 'diet' | 'dietNote'>): FoodRules => {
  const note = saysNoRule(brief.dietNote ?? '') ? '' : plainWords(brief.dietNote!);
  const first = remarks(note, brief.diet);
  const rules = [...new Set([...brief.diet, ...first.flatMap((r) => r.rules)])];
  const all = rules.length === brief.diet.length ? first : remarks(note, rules);
  const open = all.filter((r) => r.foods).map(({ text, foods, serious, loose }) => ({ text: text.replace(/^but\s+/i, '').slice(0, 80), foods: loose ? '' : foods, serious }));
  return {
    rules,
    serious: [...new Set(all.filter((r) => r.serious).flatMap((r) => r.rules.filter((d) => BY_FOOD.some(([f]) => f === d))))],
    // Words that hold no rule we can see are not taken for "eats everything".
    open: !rules.length && !open.length && note ? [{ text: note.slice(0, 80), foods: '', serious: ALLERGY.test(note) }] : open
  };
};
/** Is there anything they may not eat? The one question every part of the trip asks before it names a meal. */
export const hasFoodRule = (brief: Pick<TripBrief, 'diet' | 'dietNote'>): boolean => brief.diet.length > 0 || !saysNoRule(brief.dietNote ?? '');
/** Nothing said, "none", "no known allergies", "eats everything": words that hold no rule at all, and would otherwise be read as one. */
export const saysNoRule = (note: string): boolean =>
  /^(?:|none|no|nothing|nil|n\/?a|any|anything|not (?:specified|given|known|mentioned)|unknown|-*)\.?$/i.test(plainWords(note)) ||
  remarks(note, []).every((r) => r.says === 'yes' && (r.read.replace(NOTHING_TO_KEEP, '') !== r.read || /\beats? (?:everything|anything)\b/i.test(r.read)));
/** `"no shellfish" or "no sesame"`. */
export const openWords = (open: OpenRule[]): string => open.map((o) => `"${o.text}"`).join(' or ');

/** The words to search with: the strictest rules first, no word twice ("vegan" already covers eggless). */
export const dietSearchWords = (diets: TripDiet[]): string => {
  const words = [...new Set(diets.map((d) => RULES[d].word))];
  // Vegan covers vegetarian; searching for both only blurs the answer.
  return words.filter((w) => !(w === 'vegetarian' && words.includes('vegan'))).join(' ');
};

/** Diets where a wrong answer makes somebody ill or breaks a law they keep: always ask the kitchen. */
const CONFIRM = new Set<TripDiet>(['halal', 'kosher', 'gluten-free', 'dairy-free', 'nut-free']);
export const mustConfirm = (diets: TripDiet[], note = ''): boolean =>
  diets.some((d) => CONFIRM.has(d)) || ALLERGY.test(note);

/** Overpass filters: any one of them makes a place worth looking at for these diets. */
export const dietFilters = (diets: TripDiet[]): string[] => {
  const keys = [...new Set(diets.flatMap((d) => [...RULES[d].own, ...RULES[d].stricter, ...(RULES[d].lead ?? [])]))];
  const cuisines = [...new Set(diets.flatMap((d) => cuisineWords(d)))];
  return [...keys.map((k) => `["${k}"~"^(only|yes|limited)$"]`), ...(cuisines.length ? [`["cuisine"~"${cuisines.join('|')}",i]`] : [])];
};
const cuisineWords = (d: TripDiet): string[] =>
  d === 'vegetarian' ? ['vegetarian', 'vegan'] : d === 'vegan' || d === 'eggless' ? ['vegan'] : d === 'pescatarian' ? ['seafood', 'fish', 'sushi'] : d === 'jain' ? ['jain'] : [];

export interface DietAnswer {
  match: DietMatch;
  /** The tag, and what it does not settle. */
  why?: string;
  /** A match of `ask` with a reason to ask: a vegetarian kitchen for somebody who eats no eggs. */
  lead: boolean;
}

const ORDER: DietMatch[] = ['all', 'marked', 'said', 'ask'];
/** 0 is the surest. */
export const matchRank = (m: DietMatch): number => ORDER.indexOf(m);

const oneDiet = (tags: Record<string, string>, diet: TripDiet): (DietAnswer & { tags: string[]; add?: string }) | null => {
  const rule = RULES[diet];
  const own = rule.own.find((k) => tags[k]);
  const value = own ? tags[own].toLowerCase() : '';
  if (value === 'no') return null;
  if (own && (value === 'only' || value === 'yes')) return { match: value === 'only' ? 'all' : 'marked', lead: true, tags: [`${own}=${value}`] };
  for (const wanted of ['only', 'yes']) {
    const k = rule.stricter.find((x) => tags[x]?.toLowerCase() === wanted);
    if (!k) continue;
    // A vegan kitchen is not a Jain one: it never counts as "the whole kitchen fits".
    const match: DietMatch = diet === 'jain' ? (wanted === 'only' ? 'marked' : 'ask') : wanted === 'only' ? 'all' : 'marked';
    return { match, lead: true, tags: [`${k}=${wanted}`], add: rule.because };
  }
  const cuisine = (tags.cuisine ?? '').toLowerCase().split(';').map((c) => c.trim());
  const word = cuisineWords(diet).find((w) => cuisine.includes(w));
  if (word) return { match: 'marked', lead: true, tags: [`cuisine=${word}`], add: diet === 'eggless' ? 'Vegan food has no eggs.' : undefined };
  if (own && value === 'limited') return { match: 'ask', lead: true, tags: [`${own}=limited`], add: 'Few choices: ask first.' };
  const hint = [...(rule.lead ?? []), ...rule.stricter].find((k) => /^(only|yes|limited)$/i.test(tags[k] ?? ''));
  if (hint) {
    const what = diet === 'eggless' ? 'Eggs are not mentioned: ask.' : diet === 'dairy-free' ? 'Lactose-free can still hold milk protein: ask.' : `It does not say ${rule.word}: ask.`;
    return { match: 'ask', lead: true, tags: [`${hint}=${tags[hint].toLowerCase()}`], add: hint.endsWith('vegan') && rule.because ? rule.because : what };
  }
  return { match: 'ask', lead: false, tags: [] };
};

/** What the map says about these diets together: as sure as the least sure of them. Null when it says no to one. */
export const osmDiet = (tags: Record<string, string>, diets: TripDiet[]): DietAnswer | null => {
  if (!diets.length) return { match: 'all', lead: false };
  const each = diets.map((d) => oneDiet(tags, d));
  if (each.some((a) => a === null)) return null;
  const all = each as NonNullable<(typeof each)[number]>[];
  const match = all.reduce<DietMatch>((worst, a) => (matchRank(a.match) > matchRank(worst) ? a.match : worst), 'all');
  const tagsSaid = [...new Set(all.flatMap((a) => a.tags))];
  if (!tagsSaid.length) return { match, lead: false };
  const silent = diets.filter((_, i) => !all[i].tags.length).map((d) => RULES[d].word);
  const extra = [...new Set([...all.map((a) => a.add).filter(Boolean), ...(silent.length ? [`Nothing about ${[...new Set(silent)].join(' or ')}: ask.`] : [])])];
  // A tag alone keeps its bare form, which the board reads and says in words.
  const said = `OpenStreetMap: ${tagsSaid.join(', ')}`;
  return { match, lead: true, why: extra.length ? [`${said}.`, ...extra].join(' ') : said };
};

// ------------------------------------------------------------- words on a page ---
//
// A sentence that names a diet is not yet an answer about the kitchen: "my coeliac wife", "used to be halal",
// "nothing vegan here". Each mention is read on its own, with the words around it. For a rule that makes somebody ill
// or breaks a law they keep, one no outweighs every yes, and a bare mention settles nothing.

const NO = "no|not|none|nothing|nobody|zero|never|neither|nor|without|lacks?|lacking|hardly|barely|scarcely|(?<!\\ba )few|limited|avoid|non|unable|refused?|cannot|\\w+n't|no longer|used to|stopped|former(?:ly)?";
/** Right before the diet: "not much for vegans", "can't do gluten-free", "nothing on the menu that was suitable for vegans". */
const NO_BEFORE = new RegExp(`\\b(?:${NO})\\b(?:[^.;,!]{0,28}|[^.;,!]{0,80}\\b(?:suitable|anything|something|options?|choices?)\\b[^.;,!]{0,24})$`, 'i');
/** The same words anywhere earlier in the sentence: enough to doubt a strict rule ("no halal, kosher or gluten free food"). */
const NO_EARLIER = new RegExp(`\\b(?:${NO})\\b(?:(?!\\b(?:but|however|though|although)\\b)[^.;!])*$`, 'i');
/** After it: "is not served here", "should stay away". */
const NO_AFTER = /^(?:(?!\bbut\b)[^.;!])*?(?:\b(?:unavailable|stay away|steer clear|look elsewhere|go elsewhere|give (?:it|this)[\w ]* a miss|beware|will struggle|out of luck|hard to find|(?:ran|run|sold) out|disappointed)\b|\b(?:not|no longer|never|cannot|\w+n't)\b[^.;!]{0,20}\b(?:served?|available|offered|possible|provided|catered|guaranteed?|an option|on the menu|eat here|come here|trust(?:ed)?)\b)/i;
const DOUBT_AFTER = new RegExp(`^(?:(?!\\bbut\\b)[^.;,!])*\\b(?:${NO})\\b`, 'i');
/** A no in form only: "don't miss the vegan brunch", "not only vegan". */
const NOT_A_NO = /\b(?:don't|do not|never) (?:miss|forget|worry|skip|overlook|hesitate|get me wrong)\b|\bnot (?:only|just|to mention)\b|\b(?:no|without(?: any)?) (?:problems?|trouble|issues?|worries|fuss|doubt)\b/gi;
/** A wish, a question or a condition, not an answer. */
const WISH = /\b(?:looking|searching|hunting) for\b|\bhop(?:ed|ing)\b|\b(?:want|need)(?:ed|s)?\b|\basked (?:for|if|about|whether)\b|\bask (?:if|about|whether)\b|\b(?:if|whether|unless)\b|\bwish/i;
/** "My vegan friend", "I'm coeliac": the diet of a guest. */
const GUEST_AFTER = /^[\s-]*(?:friends?|wife|husband|partner|girlfriend|boyfriend|son|daughter|kids?|child|children|mum|mom|mother|dad|father|sister|brother|colleagues?|guests?|people|person|myself)\b/i;
const GUEST_BEFORE = /\b(?:as an?|i'm(?: an?)?|i am(?: an?)?|he's|she's|who's)\s+(?:\w+\s+)?$/i;
const A_PERSON = /^(?:co?eliacs?|celiacs?|vegans|vegetarians|pesc[ae]tarians|jains)$/i;
/** What stands next to the diet when the kitchen does it: "serves halal meat", "a gluten-free menu", "safe for coeliacs". */
const DOES = /\b(?:offer(?:s|ed|ing)?|has|have|had|got|serv(?:es?|ed|ing)|do|does|did|mak(?:es?|ing)|made|cook(?:s|ed)?|prepare[sd]?|provide[sd]?|sells?|sold|stocks?|bakes?|baked|is|are|was|were|all|fully|entirely|completely|totally|everything|100%|certified|strictly|with|plenty|lots|range|choice|choices|selection|separate|dedicated|even|both|available|try|order)\b[^.;!]{0,40}$/i;
const FOR_THEM = /\b(?:safe|suitable|great|good|excellent|perfect|ideal|fine|heaven|paradise|haven|menus?|options?|choices?|dishes|food|caters?|catering|catered|accommodat\w+|welcom\w+|friendly)\b[^.;!]{0,24}$/i;
const THINGS = /^(?:(?!\b(?:but|and i|when i|so i)\b)[^.;!]){0,30}\b(?:friendly|safe|certified|accredited|menus?|options?|choices?|choice|selection|dish(?:es)?|food|meals?|breakfasts?|brunch|meat|chicken|beef|lamb|kitchens?|restaurants?|places|cafés?|cafes?|baker(?:y|ies)|bread|pasta|pizzas?|cakes?|desserts?|sandwich\w*|beer|versions?|versiones|opciones|platos|available|stall|street food|guide|eats)\b/i;
const FRIENDLY = /^[\s-]*(?:friendly|safe|menus?|options?|dish(?:es)?|food|meals?|certified|accredited)\b/i;
const SICK = /\b(?:sick|ill|unwell|glutened|food poisoning|(?:allergic )?reaction|cross[- ]?contaminat\w+)\b/i;
/** "nothing I ate made me ill", "careful about cross-contamination": the opposite. */
const WELL = new RegExp(`\\b(?:${NO}|prevent\\w*|avoid\\w*|careful\\w*|serious\\w*|strict\\w*|aware)\\b`, 'i');

type Stance = 'yes' | 'no' | 'silent';
const mentionSays = (before: string, word: string, after: string, strict: boolean): Stance => {
  if (NO_BEFORE.test(before) || NO_AFTER.test(after)) return 'no';
  if (WISH.test(before) && !/\bbut\b/i.test(before)) return 'silent';
  const person = A_PERSON.test(word);
  if (!strict) return GUEST_AFTER.test(after) || GUEST_BEFORE.test(before) ? 'silent' : 'yes';
  if (NO_EARLIER.test(before) || DOUBT_AFTER.test(after) || GUEST_AFTER.test(after)) return 'silent';
  if (person) return FRIENDLY.test(after) || FOR_THEM.test(before) ? 'yes' : 'silent';
  // A name of a dish or a guide has no verb: "Halal platter", "Gluten-free arepas".
  const short = `${before}${word}${after}`.trim().split(/\s+/).length <= 5;
  return DOES.test(before) || FOR_THEM.test(before) || THINGS.test(after) || short ? 'yes' : 'silent';
};

const stanceOf = (text: string, diet: TripDiet): Stance => {
  const strict = CONFIRM.has(diet);
  const said = new RegExp(RULES[diet].said.source, 'gi');
  const all: Stance[] = [];
  for (const sentence of text.replace(/[\u2018\u2019\u02BC`]/g, "'").replace(NOT_A_NO, ' ').split(/(?<=[.!?])\s+/)) {
    const asks = /\?\s*$/.test(sentence);
    for (const m of sentence.matchAll(said)) all.push(asks ? 'silent' : mentionSays(sentence.slice(0, m.index), m[0], sentence.slice(m.index + m[0].length), strict));
    const sick = strict && all.length ? SICK.exec(sentence) : null;
    if (sick && !WELL.test(sentence.slice(Math.max(0, sick.index - 48), sick.index + sick[0].length + 24))) all.push('no');
  }
  const order: Stance[] = strict ? ['no', 'yes'] : ['yes', 'no'];
  return order.find((s) => all.includes(s)) ?? 'silent';
};

/** Do these words say the kitchen can do it? "without eggs" is a yes; "nothing vegan here" and "my coeliac wife" are not. */
export const saysDiet = (text: string, diet: TripDiet): boolean => stanceOf(text, diet) === 'yes';
/** Do they say it cannot? */
export const deniesDiet = (text: string, diet: TripDiet): boolean => stanceOf(text, diet) === 'no';

/** Do these words praise a food they may not eat? "The garlic prawns are heavenly" is no good point for somebody who said "no shellfish". */
export const namesForbidden = (text: string, { rules, open }: Pick<FoodRules, 'rules' | 'open'>): boolean =>
  rules.some((d) => (CLASHES[d] ?? []).some((re) => re.test(text)) && !saysDiet(text, d)) ||
  open.some((o) => foodsOf(o).some((re) => re.test(text)));
/** The foods of a rule in their own words, as they stand on a page: "sesame", and every kind of shellfish for "prawns". */
const foodsOf = ({ foods }: Pick<OpenRule, 'foods'>): RegExp[] => [
  ...(SHELLFISH.test(foods) ? [SHELLFISH] : []),
  ...foods.toLowerCase().split(' ').filter((w) => w.length > 2).map((w) => new RegExp(`(?<![\\p{L}])${w.replace(/(?:es|s)$/, '').replace(/[^\p{L}\p{N}]/gu, '.')}`, 'iu'))
];

/** The words for "in all of it": every dish, everything, all our sauces. */
const IN_ALL = /\b(?:every(?:thing| (?:single )?(?:dish|plate|meal|bowl|sauce|curry|soup|recipe))?|all (?:of )?(?:the |our |their )?(?:dishes|food|plates|meals|sauces|curries|soups|recipes)|each (?:dish|plate|meal|bowl))\b/i;
const LEFT_OUT = /\b(?:no|not|never|without|free of|zero|avoids?|skips?|leaves? out|[a-z]+n't)\b[^.;,!]{0,40}$/i;
const FREE_AFTER = /^[\s-]*free\b/i;
/** What a dish is cooked with, for these rules: a peanut for "no nuts", a clove of garlic for Jain food, pork for halal. */
const FOUND_IN = (d: TripDiet): RegExp[] => {
  if (d === 'nut-free') return CLASHES['nut-free']!;
  if (d === 'jain') return [ROOTS];
  // A glass of wine on the table is not in the food.
  if (d === 'halal') return [PORK, IN_WINE];
  const own = BY_FOOD.find(([f]) => f === d)?.[1];
  return own ? [own] : CLASHES[d] ?? [];
};
const IN_WINE = /\b(?:cooked|braised|marinated|stewed|simmered|poached|flamb\S+)\s+(?:in|with)\s+(?:\w+\s+)?(?:wine|beer|rum|brandy|alcohol)\b/i;
/** Rules with a food of their own to look for. The others forbid whole shelves, whose names stand in dishes that fit as well: "vegan cheese". */
const ONE_FOOD: ReadonlySet<TripDiet> = new Set<TripDiet>(['nut-free', 'jain', 'gluten-free', 'dairy-free', 'eggless']);
const IN_ITS_PLACE = /\b(?:vegan|vegetarian|veggie|plant[- ]based|mock|faux|fake|soya?|oat|almond|coconut|rice|tofu|jackfruit|mushroom|halal|kosher)[\s-]+(?:\w+\s+)?$/i;
/** "Turkey bacon", "beef sausage". */
const NOT_PORK = /\b(?:turkey|beef|lamb|chicken|veal|duck)[\s-]+$/i;
/** Between "every dish" and the food: only words that put the one in the other. */
const PUTS_IN = /^[\s\w'-]*\b(?:has|have|had|contains?|comes?|came|includes?|is|are|was|were|uses?|used|cook\w*|made|with|in)\b[\s\w'-]*$/i;
const NOT_ALL = /\b(?:from|but|or|to|for|like|than|about|if|when|except|unless|while|though)\b/i;
/**
 * Does this sentence say the kitchen cooks with what they may not eat? `all` when it says so of everything it serves.
 * A sentence about leaving it out is not one, and neither is one that only says they can do without.
 */
export const cooksWith = (text: string, diet: TripDiet | OpenRule): 'all' | 'some' | null => {
  const each = typeof diet === 'string' ? FOUND_IN(diet).map((food) => servedWith(text, food, ONE_FOOD.has(diet) ? undefined : diet)) : foodsOf(diet).map((food) => servedWith(text, food));
  return each.includes('all') ? 'all' : each.includes('some') ? 'some' : null;
};
/** `wide`: the rule forbids a whole shelf, so the words around the food are read more closely. */
const servedWith = (text: string, food: RegExp, wide?: TripDiet): 'all' | 'some' | null => {
  let some = false;
  for (const sentence of text.replace(/[\u2018\u2019\u02BC`]/g, "'").split(/(?<=[.!?])\s+/)) {
    if (/\?\s*$/.test(sentence)) continue;
    for (const m of sentence.matchAll(new RegExp(food.source, food.unicode ? 'giu' : 'gi'))) {
      const [before, after] = [sentence.slice(0, m.index), sentence.slice(m.index + m[0].length)];
      if (LEFT_OUT.test(before) || FREE_AFTER.test(after)) continue;
      if (wide && (IN_ITS_PLACE.test(before) || (food === PORK && NOT_PORK.test(before)))) continue;
      const all = IN_ALL.exec(before);
      const between = all ? before.slice(all.index + all[0].length) : '';
      // "Every dish has peanuts", with nothing but the verb between the two.
      if (all && !/[,;]|\band the\b/i.test(before.slice(all.index)) && (!wide || (PUTS_IN.test(between) && !NOT_ALL.test(between) && !/\b(?:except|unless|apart from|other than)\b/i.test(after)))) return 'all';
      some = true;
    }
  }
  return some ? 'some' : null;
};

/** Said of a kitchen when a page names what they leave out in its food. */
export const cooksWithWords = (open: OpenRule[]): string => `A page says it cooks with ${open.map((o) => o.foods).join(' and ')}.`;
/** That sentence again, read back out of why a kitchen is here. */
export const heldAgainst = (why: string | undefined): string | null => /\bA page says it cooks with [^.]+/.exec(why ?? '')?.[0] ?? null;

/** A place to ask for which the map or a page said something, only not enough. "Nothing says" would be wrong of it. */
export const partlyKnown = (why: string | undefined): boolean => /OpenStreetMap: |\bListed by |: "/.test(why ?? '');
