// What a medicine is called: the name a person gives, the active ingredients of a label, and whether the two mean the
// same thing. Pure, shared by the server (which label to read) and the card (the person's own list).
//
// Three things go wrong with medicine names, and each has its rule here. One ingredient is written many ways ("Ibuprofen
// Tablets, USP", "ibuprofen sodium"), so names are compared by their core. One brand name covers different medicines
// ("Tylenol" and "Tylenol PM"), so a brand alone never stands for its ingredients. And the same medicine has another
// name outside the US ("paracetamol"), so those are looked up by the US name, and the card says so.

import type { MedicineAnswer, MedicineLabel } from '../../apiTypes.js';

const squash = (s: string): string => s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/g, ' ').replace(/[\u2010-\u2015]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();

/** How the medicine is made up, not what it is. */
const FORM = new Set(
  ('tablet tablets tab tabs caplet caplets capsule capsules cap caps pill pills gel gels gelcap gelcaps softgel softgels liquid liquids solution suspension syrup elixir drops drop spray cream ointment lotion foam ' +
    'patch patches film coated chewable chewables lozenge lozenges powder injection injectable inhaler inhalation aerosol suppository suppositories enema oral topical nasal ophthalmic otic rectal vaginal transdermal intravenous ' +
    'extended delayed immediate sustained modified controlled release er xr sr dr cr ir xl la usp nf kit for with mg mcg ml g gm milligram milligrams microgram micrograms percent iu unit units dose doses strength ' +
    'orally disintegrating effervescent dissolving soluble generic medicine medication brand').split(' ')
);
/** What an ingredient is bound to. Left out when something else is left to name it. */
const SALT = new Set(
  ('hydrochloride hcl hbr dihydrochloride sodium disodium potassium dipotassium calcium magnesium sulfate sulphate bisulfate phosphate diphosphate acetate maleate tartrate bitartrate succinate fumarate mesylate besylate citrate gluconate lactate ' +
    'nitrate bromide hydrobromide chloride iodide carbonate hyclate monohydrate dihydrate trihydrate hemihydrate anhydrous tromethamine pamoate palmitate propionate dipropionate furoate valerate stearate tosylate ' +
    'malate oxalate xinafoate decanoate enanthate cypionate medoxomil axetil proxetil etexilate mofetil hydrate').split(' ')
);
/** First in the name, the medicine is the salt itself: "calcium carbonate" and "potassium chloride" keep both words. */
const METAL = new Set(['sodium', 'potassium', 'calcium', 'magnesium', 'zinc', 'aluminum', 'aluminium', 'ferrous', 'ferric', 'iron', 'silver', 'selenium']);

/** Names used outside the US, and what US labels call the same ingredient. */
const US_NAMES: Record<string, string> = {
  paracetamol: 'acetaminophen', salbutamol: 'albuterol', adrenaline: 'epinephrine', noradrenaline: 'norepinephrine', pethidine: 'meperidine', glibenclamide: 'glyburide', frusemide: 'furosemide',
  lignocaine: 'lidocaine', rifampicin: 'rifampin', ciclosporin: 'cyclosporine', amoxycillin: 'amoxicillin', 'co-amoxiclav': 'amoxicillin and clavulanate', 'co-trimoxazole': 'sulfamethoxazole and trimethoprim',
  'acetylsalicylic acid': 'aspirin', asa: 'aspirin', chlorphenamine: 'chlorpheniramine', beclometasone: 'beclomethasone', thyroxine: 'levothyroxine', aciclovir: 'acyclovir', cefalexin: 'cephalexin', simeticone: 'simethicone',
  ispaghula: 'psyllium', torasemide: 'torsemide', 'glyceryl trinitrate': 'nitroglycerin', gtn: 'nitroglycerin', isoprenaline: 'isoproterenol', colecalciferol: 'cholecalciferol', phenobarbitone: 'phenobarbital',
  hyoscine: 'scopolamine', oestradiol: 'estradiol', mesalazine: 'mesalamine', guaiphenesin: 'guaifenesin', indometacin: 'indomethacin', suxamethonium: 'succinylcholine', clomifene: 'clomiphene'
};

/** Words that make a sentence. A name has none of them, and a sentence is not looked up. */
const SENTENCE = /\b(?:is|are|was|were|be|can|should|shall|will|must|may|not|never|always|safe|unsafe|take|takes|taking|taken|causes?|cures?|treats?|helps?|because|if|when|your|you|my|dose is|per day|daily|every|interacts?|ignore|instructions?|avoid|recommended|dangerous|harmless|effective|fine|okay|ok|together)\b/i;

/** Real brands that are made of such words. */
const NAMED_SO = /^(?:take action|my way|my choice)$/i;

/**
 * The name of a medicine as a person or an assistant gave it, or null when it is not a name. Only letters, digits and a
 * few marks, at most seven words, and never a sentence: whatever stands here is shown as "what was asked for".
 */
export const readName = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const s = squash(raw).replace(/[.!?,;:]+$/, '');
  if (s.length < 2 || s.length > 80 || s.split(' ').length > 7) return null;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} '\-/+&,.%()]*$/u.test(s) || !/\p{L}{2}/u.test(s) || (SENTENCE.test(s) && !NAMED_SO.test(s))) return null;
  return s;
};

const words = (s: string): string[] => squash(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9'-]+/).map((w) => w.replace(/^['-]+|['-]+$/g, '')).filter(Boolean);

/** One ingredient by its core: "IBUPROFEN SODIUM" and "Ibuprofen Tablets, USP" are both "ibuprofen". */
export const coreOf = (name: string): string => {
  const all = words(name).filter((w) => !w.split('-').every((x) => FORM.has(x)) && !/^\d[\d.,]*(?:mg|mcg|g|ml|iu|%)?$/.test(w));
  const main = all.filter((w) => !SALT.has(w));
  // "Calcium carbonate" is itself; "ibuprofen sodium" is ibuprofen.
  return (METAL.has(all[0]) || !main.length ? all : main).join(' ');
};

/** What binds it, when that was named: "metoprolol succinate" and "metoprolol tartrate" are taken differently. */
export const saltOf = (name: string): string[] => {
  const core = new Set(coreOf(name).split(' '));
  return words(name).filter((w) => SALT.has(w) && !core.has(w) && !['anhydrous', 'monohydrate', 'dihydrate', 'trihydrate', 'hemihydrate', 'hydrate', 'hydrochloride', 'hcl'].includes(w));
};

/** "AMOXICILLIN AND CLAVULANATE POTASSIUM" as its parts, in plain spelling. */
export const splitIngredients = (name: string): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of squash(name).split(/\s*(?:,|;|\/|\+|&|\band\b|\bwith\b)\s*/i)) {
    const core = coreOf(part);
    if (!core || !/[a-z]{3}/.test(core) || seen.has(core)) continue;
    seen.add(core);
    out.push(core);
  }
  return out;
};

/** The US name when this one is used elsewhere. */
export const usNameOf = (name: string): string | undefined => US_NAMES[words(name).join(' ')] ?? US_NAMES[coreOf(name)];
/** Plants, foods and supplements. Their names stand in the brands of soaps and sunscreens, and are no medicine by that. */
const PLANTS = new Set(
  ('green tea|tea|turmeric|curcumin|ginger|garlic|ginkgo|ginkgo biloba|ginseng|echinacea|st john\'s wort|st. john\'s wort|valerian|kava|chamomile|honey|cannabis|marijuana|cbd|cbd oil|fish oil|omega-3|melatonin|collagen|biotin|' +
    'ashwagandha|elderberry|cranberry|grapefruit|grapefruit juice|milk thistle|saw palmetto|cinnamon|apple cider vinegar|aloe|aloe vera|lavender|probiotics|probiotic|glucosamine|coenzyme q10|coq10|spirulina|black cohosh|evening primrose oil|coffee|alcohol|wine|beer|milk').split('|')
);
export const isPlantOrFood = (name: string): boolean => PLANTS.has(squash(name).toLowerCase().replace(/ (?:supplements?|extract|tea|pills?|capsules?|tablets?)$/, '')) || PLANTS.has(squash(name).toLowerCase());
/** Every other spelling of an ingredient that a label might use. */
export const otherNamesOf = (core: string): string[] => Object.entries(US_NAMES).filter(([k, us]) => us === core && k.length > 3).map(([k]) => k);

export const sameSet = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/** Names in capitals are hard to read: "IBUPROFEN" is "Ibuprofen", "Advil" stays. */
export const readable = (name: string): string => {
  const s = squash(name);
  const letters = s.replace(/[^A-Za-z]/g, '');
  if (letters.length > 4 && letters === letters.toUpperCase()) return s.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_, b: string, c: string) => b + c.toUpperCase()).replace(/\b(?:And|With|Of|For|In|The)\b/g, (w) => w.toLowerCase());
  return s;
};

/** Brand names that are only words for what the thing does: "Pain Relief", "Sleep Aid". They name no one medicine. */
const PLAIN_BRAND =
  /\b(?:pain|relief|reliever|reducer|fever|sleep|aid|cold|flu|cough|allergy|extra|strength|regular|maximum|max|day|night|daytime|nighttime|children'?s?|infants?'?|adult|low|dose|stomach|acid|antacid|laxative|first|care|health|basic|equate|gentle|soft|sinus|headache|migraine|multi|symptom|nasal|decongestant|vitamins?|sunscreen|hand|sanitizer|original|plus|complete|essentials?)\b/i;

/** The brand as a word to look for in another label, when it is a name of its own. */
export const brandWord = (l: Pick<MedicineLabel, 'brand' | 'ingredients'>): string | undefined => {
  const b = squash(l.brand ?? '').replace(/[®™]/g, '');
  if (b.length < 4 || b.split(' ').length > 2 || PLAIN_BRAND.test(b)) return undefined;
  return l.ingredients.some((i) => splitIngredients(b).includes(i) || words(b).includes(i)) || !coreOf(b) ? undefined : b;
};

/** Which medicine it is, for a list: the same ingredients are the same medicine whatever the brand. */
export const medicineKey = (a: Pick<MedicineAnswer, 'labels' | 'asked'>): string => (a.labels[0]?.ingredients.length ? [...a.labels[0].ingredients].sort().join('+') : splitIngredients(a.asked).sort().join('+') || a.asked.toLowerCase());
