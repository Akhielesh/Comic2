// How well a recall notice fits a thing someone owns, worked out by plain code and never by a model. The server uses it
// for the first answer; the card uses it again, on the device, when a person types a model or a lot number, so those
// never have to leave it.
//
// A loose match must not frighten anyone and a close one must not be missed, so every match says how strong it is and
// why: it names the model or the lot ("exact"), it is the same brand and kind of thing ("brand"), or it shares only one
// of the two ("similar").

import type { RecallKind, RecallNotice, RecallStrength, RecallThing } from '../../apiTypes.js';

// ----------------------------------------------------------------- words -----

const plainText = (s: string): string => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Words and numbers, without accents, apostrophes and punctuation. "Pack 'n Play" is "pack", "n", "play". */
export const wordsIn = (s: string | undefined): string[] =>
  plainText(s ?? '').replace(/['’‘`´]/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];

/** The word as one of them: "cribs" is "crib", "batteries" is "battery". Words with digits are codes and stay as they are. */
export const singular = (word: string): string => {
  if (word.length <= 3 || /\d/.test(word) || /(?:ss|us|is)$/.test(word)) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(?:ch|sh|x|ss|zz)es$/.test(word)) return word.slice(0, -2);
  return word.endsWith('s') ? word.slice(0, -1) : word;
};

/**
 * The words of `phrase` one after the other in `words`, wherever the spaces and hyphens fall: "airfryer" is in "digital
 * air fryers", and "GE" is not in "large".
 */
export const hasPhrase = (words: readonly string[], phrase: readonly string[]): boolean => {
  const target = phrase.map(singular).join('');
  if (!target) return false;
  for (let from = 0; from < words.length; from += 1) {
    let run = '';
    for (let to = from; to < words.length && run.length < target.length && to - from < 6; to += 1) run += singular(words[to]);
    if (run === target) return true;
  }
  return false;
};

const COMPANY_WORDS = new Set(['inc', 'llc', 'ltd', 'limited', 'co', 'corp', 'corporation', 'company', 'gmbh', 'the', 'and']);
const brandWords = (brand: string | undefined): string[] => {
  const all = wordsIn(brand);
  const own = all.filter((w) => !COMPANY_WORDS.has(w));
  return own.length ? own : all;
};

/** Words that describe a thing without saying what it is. */
const DESCRIBING = new Set(
  ('a an the my our your his her their this that some any old new used of for with and in on ' +
    'electric cordless portable wireless smart mini small large big digital automatic rechargeable folding foldable wooden plastic metal stainless steel ' +
    'baby babys kid kids child children childrens toddler infant adult mens womens home household outdoor indoor ' +
    'black white red blue green grey gray pink silver organic fresh frozen').split(' ')
);

/** The words that say what the thing is. "My portable space heater" is a "space heater". */
export const coreWords = (product: string | undefined): string[] => {
  const all = wordsIn(product);
  const core = all.filter((w) => !DESCRIBING.has(w));
  return core.length ? core : all;
};

/** The same thing under other names, the one US notices use first. */
const SAME_THING: readonly (readonly string[])[] = [
  ['crib', 'cot', 'cot bed'],
  ['bassinet', 'moses basket'],
  ['stroller', 'pushchair', 'pram', 'buggy'],
  ['pacifier', 'soother', 'dummy'],
  ['diaper', 'nappy'],
  ['infant walker', 'baby walker'],
  ['power bank', 'portable charger', 'power pack', 'battery pack'],
  ['pressure cooker', 'multicooker', 'multi cooker'],
  ['heater', 'space heater'],
  ['sofa', 'couch', 'settee'],
  ['dresser', 'chest of drawers', 'clothing storage unit'],
  ['flashlight', 'torch'],
  ['cell phone', 'mobile phone', 'smartphone', 'phone'],
  ['laptop', 'notebook computer'],
  ['hair dryer', 'blow dryer'],
  ['faucet', 'tap'],
  ['e bike', 'electric bike', 'electric bicycle'],
  ['bicycle', 'bike'],
  ['vacuum', 'vacuum cleaner', 'hoover'],
  ['refrigerator', 'fridge'],
  ['dryer', 'tumble dryer', 'clothes dryer'],
  ['washing machine', 'clothes washer', 'washer'],
  ['mower', 'lawn mower'],
  ['pajamas', 'pyjamas', 'sleepwear', 'sleepsuit'],
  ['sweater', 'jumper'],
  ['extension cord', 'extension lead'],
  ['cooktop', 'hob'],
  ['range', 'cooker', 'stove'],
  ['zucchini', 'courgette'],
  ['arugula', 'rocket'],
  ['cilantro', 'coriander'],
  ['ground beef', 'beef mince', 'minced beef']
];
const joined = (words: readonly string[]): string => words.map(singular).join('');
const namesFor = (core: readonly string[]): readonly string[] => {
  const mine = joined(core);
  return SAME_THING.find((group) => group.some((name) => joined(wordsIn(name)) === mine)) ?? [];
};

/** What to look a kind of thing up under in a US register: its usual name there, one of them ("crib" for "baby cots"). */
export const searchName = (product: string): string => namesFor(coreWords(product))[0] ?? coreWords(product).map(singular).join(' ');

/** All of these words close together, in any order: "heaters, space" is a space heater; a bar with peanuts and butter is no peanut butter. */
const together = (words: readonly string[], wanted: readonly string[]): boolean => {
  const room = wanted.length + 2;
  for (let i = 0; i < words.length; i += 1) {
    const near = words.slice(i, i + room);
    if (wanted.every((w) => near.includes(w))) return true;
  }
  return false;
};

/** Is this the same kind of thing: every word that says what it is, or another name for it. */
export const sameKind = (product: string, words: readonly string[]): boolean => {
  const core = coreWords(product);
  if (!core.length) return false;
  if (hasPhrase(words, core) || (core.length > 1 && together(words.map(singular), core.map(singular)))) return true;
  return namesFor(core).some((name) => hasPhrase(words, wordsIn(name)));
};

// ----------------------------------------------------------- model and lot ---

interface Span { from: number; to: number }

/** A number this short is also a year, a price or a count, so it needs a word before it that says what it is. */
const BARE_NUMBER = /^\d{1,4}$/;
/** What follows makes it another one: the CW-2000 is not the CW-2000-X, the Tread not the Tread+, the Note not the Note 7. */
const GOES_ON = /^(?:\+|[-/][\p{L}\p{N}]| (?:plus|pro|max|mini|ultra|lite)\b| \d{1,3}(?![\p{L}\p{N}.,]|\s*(?:and|or|to|x|units?|inch|in|oz|lbs?|kg|g|ml|quarts?|qt|gallons?|watts?|w|v|volts?|pack|pieces?|pcs|%)\b))/iu;
const NUMBER_NAMED = /(?:model|style|item|sku|lot|batch|code|codes|upc|part|number|numbers|nos?|#)\b[^;]{0,80}$/i;

/**
 * Where a model or lot number stands in a text, spaces and hyphens aside: "CW2000X" is found in "Model CW-2000X".
 * Never inside a longer number. Null when it is not there.
 */
export const findCode = (text: string | undefined, code: string | undefined): Span | null => {
  const target = wordsIn(code).join('');
  if (!text || target.length < 3) return null;
  const parts = [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ word: plainText(m[0]), from: m.index, to: m.index + m[0].length }));
  for (let i = 0; i < parts.length; i += 1) {
    if (!target.startsWith(parts[i].word)) continue;
    let run = '';
    let to = i;
    for (; to < parts.length && run.length < target.length && to - i < 6; to += 1) run += parts[to].word;
    if (run !== target) continue;
    const span = { from: parts[i].from, to: parts[to - 1].to };
    if (GOES_ON.test(text.slice(span.to, span.to + 24)) && !(/^[-/]/.test(text.slice(span.to)) && /[-/]\s*$/.test(code ?? ''))) continue;
    if (!BARE_NUMBER.test(target) || NUMBER_NAMED.test(text.slice(Math.max(0, span.from - 90), span.from))) return span;
  }
  return null;
};

// ---------------------------------------------------------- what it is -------

const MAKES = new Set(
  ('acura alfa romeo aston martin audi bentley bmw buick byd cadillac chevrolet chevy chrysler citroen cupra dacia dodge ferrari fiat fisker ford freightliner genesis gmc ' +
    'harley davidson honda hummer hyundai infiniti isuzu jaguar jeep kawasaki kia lamborghini land rover lexus lincoln lucid maserati mazda mclaren mercedes benz mercury mini ' +
    'mitsubishi nissan oldsmobile opel peugeot plymouth polestar pontiac porsche ram renault rivian saab saturn scion seat skoda smart subaru suzuki tesla toyota triumph vauxhall volkswagen vw volvo winnebago yamaha').split(' ')
);
/** Meat, poultry and egg products have an agency of their own in the US. */
export const isMeat = (thing: Pick<RecallThing, 'product'>): boolean =>
  /\b(?:chicken|turkey|beef|pork|ham|bacon|sausages?|salami|pepperoni|deli|meat|meatballs?|burgers?|hot ?dogs?|jerky|veal|lamb|poultry|duck|egg products?|soup|pizzas?|burritos?|sandwich(?:es)?|salads?|ready meals?|noodles?|dumplings?|ravioli|lasagna)\b/.test(plainText(thing.product));

/** US car seats and tyres are recalled by the vehicle agency, which answers for whole vehicles only. */
export const isVehiclePart = (thing: Pick<RecallThing, 'product'>): boolean =>
  /\b(?:car seats?|booster seats?|child (?:safety )?seats?|infant car seats?|tires?|tyres?)\b/.test(plainText(thing.product));

/** A year someone wrote into the name: "2019 CR-V". */
export const yearIn = (text: string | undefined, thisYear = new Date().getFullYear()): number | undefined => {
  const m = /(?:^|\s)((?:19|20)\d{2})(?=\s|$)/.exec(text ?? '');
  const year = m ? Number(m[1]) : NaN;
  return year >= 1950 && year <= thisYear + 2 ? year : undefined;
};

export const RECALL_KINDS: readonly RecallKind[] = ['product', 'vehicle', 'food', 'medicine', 'device'];

/** Things made for food or drink, or with its name in them. */
const FOOD_THING = /^(?:maker|machine|grinder|cooker|grill|warmer|bottle|cup|mug|kettle|heater|cutter|slicer|dispenser|cooler|table|pan|pot|toy|filter|tank|gun|scale|mill|press|steamer|popper|oven|freezer|frother|crib|bowl|jug|pitcher|knife|board|container|opener)$/;
const THING_HEAD = new Set(
  ('grater chair flosser extractor fountain corer peeler fryer smoker roaster toaster blender mixer juicer processor thermos thermometer tumbler carafe tray rack stand holder keeper timer beater whisk spoon fork tongs towel cloth apron bag basket box case cover lid lamp light ' +
    'candle softener purifier heater pump hose bed sofa stool cart shelf cabinet fridge refrigerator dish plate glass server spreader spinner strainer sifter dehydrator sealer shaker syringe laptop phone watch monitor computer charger gift balloon book game puzzle shirt shoe slide park raft float bike kayak rod net bait').split(' ')
);

// Which register a thing is in follows from what the thing is, and that is its last word: a cheese grater is a grater,
// an egg chair a chair. The brand never counts ("Apple laptop"), and a word that is a medicine only sometimes (tablet,
// cream, syrup) needs a second sign. When the words fit two registers, both are asked.
const VEHICLE = new Set('car truck pickup suv minivan motorcycle motorbike vehicle automobile motorhome sedan hatchback'.split(' '));
const PLAYTHING = /\b(?:toys?|play ?food|rc|remote control(?:led)?|radio control(?:led)?|die ?cast|ride on|pedal car|slot car|model (?:car|truck|motorcycle)|squish(?:y|ies)|costume)\b/;
const ALSO_A_WORD = new Set('mini smart seat ram saturn genesis triumph mercury lincoln dodge lucid mercedes ford land alfa aston rover ferrari'.split(' '));
/** Makers of cars also make these, and people put a year on them. */
const NOT_A_CAR = new Set(
  ('mower generator engine motor pump trimmer blower tiller chainsaw washer tv television fridge refrigerator freezer oven phone laptop monitor watch bike bicycle scooter helmet jacket glove ' +
    'keyboard piano guitar drum receiver speaker soundbar amplifier headphone camera heater fan lamp light toy crib stroller seat charger mat cover battery jack bed wash vacuum mount ramp holder starter compressor cleaner wax polish tool').split(' ')
);
const MEDICINE =
  /\b(?:medicines?|medications?|drugs?|pills?|eye drops?|ear drops?|cough drops?|nose drops?|nasal spray|inhalers?|insulin|ointments?|antibiotics?|vaccines?|injections?|sunscreen|antacids?|laxatives?|painkillers?|losartan|valsartan|metformin|ibuprofen|acetaminophen|paracetamol|aspirin|levothyroxine|hydrocortisone|naproxen|loratadine|cetirizine|diphenhydramine|famotidine|ranitidine|warfarin|gabapentin)\b/;
/** The endings of the names medicines are sold under: lisinopril, atorvastatin, omeprazole. */
const MEDICINE_NAME = /\b[a-z]{3,}(?:sartan|statin|april|opril|olol|prazole|conazole|cillin|mycin|floxacin|cycline|dipine|thiazide|gliptin|triptan|oxetine|azepam|azolam|codone|caine|profen|metacin|tadine|setron|parin|semide|lukast)\b/;
const STRENGTH = /\b\d+(?:\.\d+)? ?(?:mg|mcg|iu)\b/;
const REMEDY = /\b(?:cough|cold|flu|fever|allergy|pain|acne|eczema|rash|itch|anti ?itch|anti ?fungal|antibiotic|numbing|steroid|hemorrhoid|psoriasis|prescription|medicated|sleeping)\b/;
/** What a medicine can come as, and much else. */
const FORM = new Set('tablet capsule caplet syrup cream gel lotion drop spray patch'.split(' '));
const NOT_TAKEN = /\b(?:android|ipad|galaxy|samsung|lenovo|amazon|fire|drawing|graphics?|kids?|gaming|windows|wifi|inch|dishwasher|dishwashing|washing|laundry|detergent|cleaning|cleaner|chlorine|pool|toilet|denture|purification|steel|stone|coffee|espresso|nespresso|tea|wardrobe|time|space)\b/;
const DEVICE = /\b(?:cpap|bipap|ventilator|pacemaker|defibrillator|glucose (?:meter|monitor|test strips?)|test strips?|insulin pump|catheter|infusion pump|hearing aids?|blood pressure (?:monitor|cuff)|thermometers?|contact lens(?:es)?|syringes?|wheelchair|pregnancy tests?|pulse oximeter|nebulizer)\b/;
/** A thermometer for the kitchen or the garden is a household item. */
const OTHER_THERMOMETER = /\b(?:meat|cooking|kitchen|food|grill|bbq|candy|oven|fridge|refrigerator|freezer|probe|pool|aquarium|outdoor|indoor|room|window|weather|wine)\b/;
const FOOD = new Set(
  ('food peanut almond cashew walnut pistachio pecan nut seed tahini hummus butter cheese milk milkshake yogurt yoghurt cream creamer egg bread bagel tortilla flour cereal granola oat oatmeal rice pasta noodle cookie biscuit cracker cake muffin pastry pie donut doughnut ' +
    'chocolate candy gum honey sugar jam jelly syrup lettuce spinach salad green kale onion cucumber tomato carrot celery mushroom sprout basil herb spice cinnamon turmeric pepper applesauce apple peach mango melon cantaloupe berry strawberry blueberry raspberry avocado banana grape ' +
    'chicken turkey beef pork ham bacon sausage salami pepperoni deli meat meatball burger hotdog jerky salmon tuna shrimp oyster clam fish lamb veal soup sauce salsa dressing mayonnaise mayo ketchup mustard pizza burrito sandwich snack chip crisp popcorn pretzel dip guacamole juice water tea coffee soda kombucha ' +
    'supplement vitamin probiotic formula treat kibble nugget tofu fruit vegetable veggie bean lentil chickpea olive pickle potato garlic corn oyster meal pudding smoothie brownie pancake waffle dumpling ravioli lasagna popsicle').split(' ')
);
/** "Cookies" and "tomatoes" come out of `singular` as "cooky" and "tomatoe". */
const isFood = (w: string): boolean => FOOD.has(w) || FOOD.has(w.replace(/y$/, 'ie')) || FOOD.has(w.replace(/oe$/, 'o'));
/** What food is cut into or packed as. After a food word it is still the food. */
const PORTION = new Set('bar slice stick strip mix bite roll wing breast thigh fillet filet patty link jar can pouch bag pack spread paste powder puree white wrap ball ring kernel kit drink shake oil cup bottle box carton crumble cube flake'.split(' '));
/** These end the name of a food and of an object alike: "salad kit", "water bottle". */
const OBJECT_TOO = new Set('cup bottle box bag jar can roll ball ring kit ice'.split(' '));
/** Creams and make-up. Their recalls are published by the food and drug agency, in a list nobody can search from here. */
const COSMETIC_SIGN = /\b(?:face|facial|hand|hands|eye|eyes|body|skin|foot|feet|hair|lip|lips|night|day|shaving|shower|moisturi[sz]ing|anti ?ag(?:e|ing)|bb|cc|makeup|cleansing|firming|whitening|aloe|vera|shea|cocoa)\b/;
const COSMETIC = /\b(?:make ?up|mascara|lipstick|lip ?(?:balm|gloss)|eyeliner|eyeshadow|blush|foundation|concealer|serum|moisturi[sz]er|shampoo|conditioner|perfume|cologne|deodorant|nail polish|body wash|bubble bath|baby powder|talcum powder)\b/;

/** The words before "for", "with" or a comma, without years and sizes: what is left ends in what the thing is. */
const headOf = (text: string): { head: string; before: string } => {
  const words = wordsIn(text.split(/[,;(]|\s(?:for|with|without|from|by|to|in|on)\s/)[0]).filter((w) => !/^\d/.test(w)).map(singular);
  return { head: words[words.length - 1] ?? '', before: words.slice(0, -1).join(' ') };
};

const kindText = (thing: Pick<RecallThing, 'product'>): string => plainText(thing.product).slice(0, 200).replace(/-/g, ' ');

/** Creams, lotions and make-up: goods in the EU, and in the US in a list of their own that cannot be asked. */
export const isCosmetic = (thing: Pick<RecallThing, 'product'>): boolean => {
  const text = kindText(thing);
  if (PLAYTHING.test(text) || MEDICINE.test(text) || REMEDY.test(text) || STRENGTH.test(text)) return false;
  const { head, before } = headOf(text);
  if (COSMETIC.test(`${before} ${head}`) && !/\b(?:brush|mirror|bag|case|holder|organi[sz]er|dispenser|remover|table|set|fridge|lamp|kit)\b/.test(head)) return true;
  return ['cream', 'lotion', 'gel', 'butter', 'oil', 'spray', 'mask', 'scrub', 'soap', 'mousse'].includes(head) && COSMETIC_SIGN.test(before);
};

/** Food for an animal. The US list of food recalls that can be asked is about food for people. */
export const isPetFood = (thing: Pick<RecallThing, 'product'>): boolean =>
  /\b(?:dog|dogs|puppy|cat|cats|kitten|pet|pets|bird|fish|horse|hamster|rabbit|animal|livestock) (?:[a-z]+ )?(?:food|foods|treat|treats|chew|chews|kibble|feed|snacks?)\b/.test(kindText(thing));

/** One or two kinds: the likely one first, and the other one the words fit as well. */
const kindsFrom = (thing: RecallThing): RecallKind[] => {
  const text = kindText(thing);
  if (isVehiclePart(thing)) return ['product'];
  const { head, before } = headOf(text);
  const maker = brandWords(thing.brand).length ? brandWords(thing.brand) : wordsIn(thing.product).filter((w) => !/^(?:19|20)\d{2}$/.test(w)).slice(0, 1);
  const make = maker.length > 0 && maker.every((w) => MAKES.has(w));
  const words = wordsIn(text).map(singular);
  const dated = thing.year !== undefined || yearIn(thing.product) !== undefined;
  if (!PLAYTHING.test(text) && !NOT_A_CAR.has(head)) {
    if (VEHICLE.has(head) || (make && dated) || (words.some((w) => VEHICLE.has(w)) && words.some((w) => MAKES.has(w)))) return ['vehicle'];
    // "Honda CR-V" without a year is still a car, and the year is asked for. "Mini" and "smart" are words of their own.
    const sure = make && (brandWords(thing.brand).length > 0 || (wordsIn(thing.product).length > 1 && !ALSO_A_WORD.has(maker[0])));
    if (sure && !words.some((w) => THING_HEAD.has(w) || FOOD_THING.test(w) || isFood(w))) return ['vehicle', 'product'];
  }
  if (PLAYTHING.test(text) || isCosmetic(thing)) return ['product'];

  if (DEVICE.test(text)) {
    if (/\bthermometers?\b/.test(text)) return OTHER_THERMOMETER.test(text) ? ['product'] : ['device', 'product'];
    // "Wheelchair ramp", "CPAP bag": a thing for the device.
    return /^(?:ramp|bag|case|cover|holder|stand|battery|charger|cushion|basket|cleaner|organi[sz]er)$/.test(head) ? ['device', 'product'] : ['device'];
  }

  const pillBox = /^(?:box|organi[sz]er|cutter|crusher|splitter|dispenser|case|bag|cooler|holder|fridge|chest|cabinet|reminder|bottle|test)$/.test(head);
  const named = MEDICINE.test(text) || MEDICINE_NAME.test(text);
  const supplement = /\b(?:vitamins?|supplements?|probiotics?|fish oil|protein|collagen|creatine|multivitamins?|omega|melatonin)\b/.test(text);
  if (named || STRENGTH.test(text)) {
    if (supplement) return ['food', 'medicine'];
    return pillBox ? ['product', 'medicine'] : ['medicine'];
  }
  if (supplement && !THING_HEAD.has(head)) return ['food', ...(FORM.has(head) ? (['medicine'] as const) : [])];
  if (FORM.has(head)) {
    if (REMEDY.test(before)) return ['medicine'];
    if (head === 'tablet' || head === 'capsule' || head === 'caplet') {
      if (/\b(?:coffee|espresso|nespresso|tea)\b/.test(text)) return ['product', 'food'];
      if (NOT_TAKEN.test(text) || PLAYTHING.test(text)) return ['product'];
      // "Metoprolol tablets" are taken; "a tablet" is a screen.
      const many = /\b(?:tablets|capsules|caplets)\b/.test(text);
      return many && before ? ['medicine', 'product'] : many ? ['product', 'medicine'] : ['product'];
    }
    if (head === 'syrup') return ['food'];
    if (head === 'cream' && (!before || /\b(?:ice|whipped|sour|heavy|double|single|clotted|custard|whipping|vanilla)\b/.test(before) || before.split(' ').some(isFood))) return before ? ['food'] : ['food', 'medicine'];
    return NOT_TAKEN.test(text) ? ['product'] : ['product', 'medicine'];
  }

  if (isFood(head) || /\bhot dogs?$/.test(`${before} ${head}`)) return ['food'];
  // "Apple", "orange" and "blackberry" name companies and colours at least as often as fruit.
  const foods = before.split(' ').filter((w) => isFood(w) && !['apple', 'orange', 'green', 'seed', 'food'].includes(w));
  if (/\b(?:pet|dog|cat|baby|infant|canned|frozen) food\b/.test(text) && PORTION.has(head)) return OBJECT_TOO.has(head) ? ['food', 'product'] : ['food'];
  if (!foods.length || THING_HEAD.has(head) || FOOD_THING.test(head)) return ['product'];
  if (PORTION.has(head)) return OBJECT_TOO.has(head) ? (/^(?:water|coffee|tea|milk|juice|egg|soup|popcorn|candy|lunch|fish)$/.test(before) ? ['product'] : ['food', 'product']) : ['food'];
  return ['product', 'food'];
};

/** Which register to ask. What the caller says wins; otherwise the words decide, and an unknown thing is a household product. */
export const kindOf = (thing: RecallThing): RecallKind => (thing.kind && RECALL_KINDS.includes(thing.kind) ? thing.kind : kindsFrom(thing)[0]);
/** The other kinds the words fit as well, when nobody said which it is. Their registers are asked too. */
export const alsoOf = (thing: RecallThing): RecallKind[] =>
  thing.kind && RECALL_KINDS.includes(thing.kind) ? (thing.also ?? []).filter((k) => RECALL_KINDS.includes(k) && k !== thing.kind && k !== 'vehicle') : kindsFrom(thing).slice(1);
/** The thing with the kind its words say, and what else it may be. A kind that was given stays. */
export const withKind = (thing: RecallThing): RecallThing & { kind: RecallKind } => {
  const { also: _also, ...rest } = thing;
  const also = alsoOf(thing);
  return { ...rest, kind: kindOf(thing), ...(also.length ? { also } : {}) };
};

const TWO_WORD_MAKES = ['alfa romeo', 'aston martin', 'harley davidson', 'land rover', 'mercedes benz'];
/** Short names people use, and what the register calls the make. */
const MAKE_NAMES: Record<string, string> = { chevy: 'Chevrolet', vw: 'Volkswagen', mercedes: 'Mercedes-Benz', 'mercedes benz': 'Mercedes-Benz', 'land rover': 'Land Rover', 'harley davidson': 'Harley-Davidson' };
const ONLY_A_CAR = /^(?:my |the |a )?(?:car|cars|truck|pickup|suv|van|minivan|motorcycle|motorbike|vehicle|automobile|sedan|hatchback)$/i;

/**
 * A vehicle with its make, model and year each in their own place, however they were given: "2021 Honda CR-V" as one
 * name, or "car" with the model beside it.
 */
export const asVehicle = (thing: RecallThing): RecallThing => {
  const year = thing.year ?? yearIn(thing.product) ?? yearIn(thing.model);
  const bare = (s: string | undefined): string => (s ?? '').replace(/(^|\s)(?:19|20)\d{2}(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  let brand = (thing.brand ?? '').trim();
  let product = bare(thing.product);
  let model = bare(thing.model);
  if (ONLY_A_CAR.test(product) && model) [product, model] = [model, ''];
  const words = product.split(' ');
  if (!brand && words.length > 1) {
    const two = words.length > 2 && TWO_WORD_MAKES.includes(wordsIn(words.slice(0, 2).join(' ')).join(' ')) ? 2 : 1;
    if (two === 2 || wordsIn(words[0]).every((w) => MAKES.has(w))) [brand, product] = [words.slice(0, two).join(' '), words.slice(two).join(' ')];
  } else if (brand && wordsIn(brand).length < words.length && plainText(product).startsWith(`${plainText(brand)} `)) product = product.slice(brand.length).trim();
  const known = MAKE_NAMES[wordsIn(brand).join(' ')];
  const { year: _year, brand: _brand, model: _model, ...rest } = thing;
  return { ...rest, ...(brand ? { brand: known ?? brand } : {}), product, ...(model && model !== product ? { model } : {}), ...(year ? { year } : {}), kind: 'vehicle' };
};

/** "2021 Honda CR-V", "Graco crib", "peanut butter". */
export const thingName = (thing: RecallThing): string =>
  [thing.year ? String(thing.year) : '', thing.brand, thing.product].map((s) => (s ?? '').trim()).filter(Boolean).join(' ');

// ----------------------------------------------------------- the verdict ----

export type NoticeWords = Pick<RecallNotice, 'source' | 'title' | 'products' | 'companies' | 'codes' | 'codesCut' | 'text'>;
export interface Verdict { strength: RecallStrength; why: string }

const whole = (n: NoticeWords): string => [n.title, ...(n.products ?? []), ...(n.companies ?? []), n.codes, n.text].filter(Boolean).join(' ; ');

const OTHER_POWER: ReadonlySet<string> = new Set(['hybrid', 'phev', 'hev', 'plug', 'electric', 'ev', 'bev', 'energi', 'diesel']);
const someOf = (names: readonly string[]): string => (names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and '));

/** Null: it has nothing to do with the thing. */
export const judge = (thing: RecallThing, notice: NoticeWords): Verdict | null => {
  // The vehicle register is asked for one make, model and year, so what it sends back is for exactly that. The hybrid and
  // the electric one of a model are cars of their own there: theirs is only "yours" when that was said.
  if (notice.source === 'nhtsa') {
    const said = new Set(wordsIn(`${thingName(thing)} ${thing.model ?? ''}`));
    const powered = (p: string): boolean => wordsIn(p).some((w) => OTHER_POWER.has(w) && !said.has(w));
    const listed = notice.products ?? [];
    if (listed.length && listed.every(powered)) return { strength: 'brand', why: `Listed for the ${someOf(listed)}, which is not the same car as the one with only a gas engine.` };
    const own = wordsIn(thingName(thing)).join('');
    const builds = listed.filter((p) => !powered(p));
    return { strength: 'exact', why: `Listed for the ${!builds.length || builds.some((p) => wordsIn(p).join('') === own) ? thingName(thing) : someOf(builds)}. Often only some of those cars are included.` };
  }
  const names = wordsIn([notice.title, ...(notice.products ?? [])].join(' ; '));
  const makers = wordsIn((notice.companies ?? []).join(' ; '));
  const brand = brandWords(thing.brand);
  const byBrand = brand.length > 0 && (hasPhrase(names, brand) || hasPhrase(makers, brand));
  const byKind = sameKind(thing.product, names);
  if (!byBrand && !byKind) return null;
  if (thing.kind === 'vehicle' && notice.source !== 'cpsc') {
    if (!byBrand) return null;
    return byKind
      ? { strength: 'brand', why: 'The same make and model. The notice lists the years and types it covers.' }
      : { strength: 'similar', why: 'The same make, but another model.' };
  }

  const all = whole(notice);
  const isIt = byBrand || !brand.length;
  if (isIt && thing.lot && findCode(all, thing.lot)) return { strength: 'exact', why: `It lists lot ${thing.lot.trim()}, the one you gave.` };
  if (isIt && thing.model && findCode(all, thing.model)) return { strength: 'exact', why: `It names ${thing.model.trim()}, the model you gave.` };
  if (byBrand && byKind) {
    const typed = thing.model?.trim() || thing.lot?.trim();
    const kind = 'The same brand and kind of product';
    return {
      strength: 'brand',
      why: !typed ? `${kind}.` : notice.codesCut ? `${kind}. ${typed} is not in the part of its list we could keep, so check the notice.` : `${kind}, but ${typed} is not named in it.`
    };
  }
  if (byBrand) return { strength: 'similar', why: 'The same brand, but another kind of product.' };
  if (!brand.length) return { strength: 'similar', why: 'The same kind of product. You did not give a brand.' };
  return { strength: 'similar', why: `The same kind of product, from ${notice.companies?.[0] ?? 'another brand'}.` };
};

const ORDER: Record<RecallStrength, number> = { exact: 0, brand: 1, similar: 2 };
/** The closest first, then the newest. */
export const byFit = (a: Pick<RecallNotice, 'strength' | 'date'>, b: Pick<RecallNotice, 'strength' | 'date'>): number =>
  ORDER[a.strength] - ORDER[b.strength] || (b.date ?? '').localeCompare(a.date ?? '');

/** The notices again, for a thing whose model or lot has changed. Anything that no longer fits goes. */
export const rejudge = (thing: RecallThing, notices: readonly RecallNotice[]): RecallNotice[] =>
  notices
    .flatMap((n) => {
      const v = judge(thing, n);
      return v ? [{ ...n, ...v }] : [];
    })
    .sort(byFit);

export const countByStrength = (notices: readonly Pick<RecallNotice, 'strength'>[]): Record<RecallStrength, number> => {
  const found = { exact: 0, brand: 0, similar: 0 };
  for (const n of notices) found[n.strength] += 1;
  return found;
};

/** One short name from a long legal one: "Dorel Juvenile Group Inc., of Columbus, Ind." is "Dorel Juvenile Group". */
export const shortCompany = (name: string): string =>
  name
    .slice(0, 400)
    .replace(/\s+/g, ' ')
    .split(/, (?:of|a|an|dba|d\/b\/a) | \(|;| d\/b\/a | dba /i)[0]
    .replace(/[,\s]+(?:inc|llc|l\.l\.c|ltd|limited|corp|corporation|co|company|gmbh|s\.a|plc)\.?$/i, '')
    .replace(/[,.\s]+$/, '')
    .trim();
