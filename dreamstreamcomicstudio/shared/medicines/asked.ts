// What somebody asked for beside the name: how strong it is and what it comes as. "Tylenol 500 mg" and the 325 mg box
// have different limits, and "diclofenac tablets" are not diclofenac eye drops, so a label is only the answer when these
// fit too. Read from the name that was asked for and from the label's own fields, and compared by plain code.

/** One amount: "500 mg", "0.5 mg", "160 mg/5 mL", "1%". */
export interface Amount {
  value: number;
  /** Weights are counted in milligrams. */
  unit: 'mg' | '%' | 'unit' | 'meq';
  /** The millilitres it is in, when that is said. */
  per?: number;
  /** As a person reads it. */
  said: string;
}

const AMOUNT = /(?<![\d.,/])(\d{1,7}(?:,\d{3}){0,2}(?:\.\d{1,4})?)\s?(mg|mcg|\u00b5g|\u03bcg|g|%|units?|iu|meq)(?:\s?(?:\/|per)\s?(\d{1,4}(?:\.\d{1,3})?)?\s?(ml|l)\b)?(?![A-Za-z])/gi;
/** "5/325": both parts of a combination, in milligrams. */
const BOTH = /(?<![\d.,/])(\d{1,4}(?:\.\d{1,3})?)\s?(?:mg)?\/(\d{1,4}(?:\.\d{1,3})?)(?:\s?mg)?(?![\d.,/A-Za-z]|\s?ml)/gi;
const number = (s: string): number => Number(s.replace(/,/g, ''));
const TO_MG: Record<string, number> = { mg: 1, g: 1000, mcg: 0.001, '\u00b5g': 0.001, '\u03bcg': 0.001 };

/** Every amount a text names, each once. */
export const amountsIn = (text: string): Amount[] => {
  const out: Amount[] = [];
  const add = (a: Amount): void => {
    if (a.value > 0 && !out.some((x) => sameAmount(x, a) && x.per === a.per)) out.push(a);
  };
  // "Active ingredient (in each 5 mL)": every amount after it is in that much liquid.
  const each = /\(?\bin each (\d{1,3}(?:\.\d{1,2})?)\s?mL\b/i.exec(text);
  for (const m of text.matchAll(AMOUNT)) {
    const u = m[2].toLowerCase();
    const per = m[4] ? (m[3] ? Number(m[3]) : 1) * (m[4].toLowerCase() === 'l' ? 1000 : 1) : each ? Number(each[1]) : undefined;
    const said = `${m[1]}${u === '%' ? '%' : ` ${u === 'iu' ? 'IU' : u === 'meq' ? 'mEq' : u.replace(/[\u00b5\u03bc]g/, 'mcg')}`}${m[4] ? `/${m[3] ? `${m[3]} ` : ''}mL` : ''}`;
    if (u === '%' || u.startsWith('unit') || u === 'iu' || u === 'meq') add({ value: number(m[1]), unit: u === '%' ? '%' : u === 'meq' ? 'meq' : 'unit', ...(per ? { per } : {}), said });
    else add({ value: number(m[1]) * TO_MG[u], unit: 'mg', ...(per ? { per } : {}), said });
  }
  for (const m of text.matchAll(BOTH)) for (const n of [m[1], m[2]]) add({ value: Number(n), unit: 'mg', said: `${n} mg` });
  return out;
};

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-6 * Math.max(a, b);
/** The same strength. In a liquid, 160 mg in 5 mL and 160 mg in 15 mL are not. */
export const sameAmount = (a: Amount, b: Amount): boolean =>
  a.unit === b.unit && (a.per && b.per ? near(a.value / a.per, b.value / b.per) : near(a.value, b.value));

/** The ways a label can be asked for in a search: "500 mg", "500mg", "0.5 g". */
export const waysToWrite = (a: Amount): string[] => {
  const n = (v: number): string => String(Number(v.toPrecision(6)));
  if (a.unit !== 'mg') return a.unit === '%' ? [`${n(a.value)}%`] : [a.said.replace(/\/.*$/, '')];
  const all = [`${n(a.value)} mg`, `${n(a.value)}mg`];
  if (a.value >= 1000) all.push(`${n(a.value / 1000)} g`, `${n(a.value).replace(/(\d)(?=\d{3}$)/, '$1,')} mg`);
  if (a.value < 1) all.push(`${n(a.value * 1000)} mcg`, `${n(a.value * 1000)}mcg`);
  return all;
};

// ------------------------------------------------------------------- forms ---

/** Where it goes in, as openFDA's `route` says it. */
export type Way = 'mouth' | 'skin' | 'eye' | 'ear' | 'nose' | 'lungs' | 'injection' | 'rectal' | 'vaginal';
type Body = 'solid' | 'liquid';
export interface Form { ways: Way[]; body?: Body; /** Lets the medicine out slowly, or later. */ slow?: boolean; /** The words, as asked. */ said?: string }

const ON_SKIN: Way[] = ['skin', 'vaginal', 'rectal'];
/** What a person calls it. Words that fit several forms name every one they fit. */
const WORDS: readonly [RegExp, Omit<Form, 'said'>][] = [
  [/\b(?:eye (?:drops?|ointment|gel|solution)|ophthalmic(?: (?:solution|suspension|ointment|drops?))?)\b/i, { ways: ['eye'] }],
  [/\b(?:ear drops?|otic(?: (?:solution|suspension|drops?))?)\b/i, { ways: ['ear'] }],
  [/\b(?:(?:nose|nasal) (?:sprays?|drops?|gel|solution)|nasal)\b/i, { ways: ['nose'] }],
  [/\b(?:inhalers?|inhalation(?: (?:aerosol|powder|solution))?|nebuli[sz]ers?)\b/i, { ways: ['lungs'] }],
  [/\b(?:injections?|injectable|intravenous|intramuscular|subcutaneous|infusion|pre-?filled (?:pen|syringe)|pen|shots?|vials?)\b/i, { ways: ['injection'] }],
  [/\b(?:suppositor(?:y|ies)|enemas?|rectal|vaginal)\b/i, { ways: ['rectal', 'vaginal'] }],
  [/\b(?:patch(?:es)?|transdermal)\b/i, { ways: ['skin'] }],
  [/\b(?:gel ?caps?|soft ?gels?|caplets?|tablets?|tabs?|capsules?|caps|pills?|chewables?|lozenges?)\b/i, { ways: ['mouth'], body: 'solid' }],
  [/\b(?:oral (?:solution|suspension|liquid|drops?)|syrup|elixir)\b/i, { ways: ['mouth'], body: 'liquid' }],
  [/\b(?:creams?|ointments?|lotion|gel|topical)\b/i, { ways: ON_SKIN }],
  [/\bliquid\b/i, { ways: ['mouth', 'skin'], body: 'liquid' }],
  [/\boral\b/i, { ways: ['mouth'] }]
];
const SLOW = /\b(?:(?:extended|sustained|controlled|modified|prolonged|delayed)[- ]release|enteric[- ]coated|er|xr|xl|sr)(?![A-Za-z.'-])/i;
/** On a label the short forms are in capitals, and "Dr." is a person. */
const SLOW_LABEL = /\b(?:(?:[Ee]xtended|EXTENDED|[Dd]elayed|DELAYED|[Ss]ustained|SUSTAINED|[Cc]ontrolled|CONTROLLED)[- ](?:[Rr]elease|RELEASE)|[Ee]nteric[- ][Cc]oated|ER|XR|XL|SR|DR)(?![A-Za-z.'-])/;

export interface AskedFor extends Form {
  amounts: Amount[];
  /** The name without its strength and form. */
  bare: string;
}
/** A name taken apart: "Diclofenac tablets 50 mg" is diclofenac, by mouth, solid, 50 mg. */
export const askedFor = (typed: string): AskedFor => {
  // "0,5 mg" is how half a milligram is written in much of the world.
  const name = typed.replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2');
  const amounts = amountsIn(name);
  const word = WORDS.map(([re, form]) => ({ m: re.exec(name), form })).find((x) => x.m);
  const slow = SLOW.exec(name);
  let bare = name.replace(AMOUNT, ' ').replace(BOTH, ' ');
  for (const [re] of WORDS) bare = bare.replace(new RegExp(re.source, 'gi'), ' ');
  bare = bare.replace(new RegExp(SLOW.source, 'gi'), ' ').replace(/\s+/g, ' ').replace(/^[\s,/+&-]+|[\s,/+&-]+$/g, '').trim();
  const said = [slow?.[0], word?.m?.[0]].filter(Boolean).join(' ').toLowerCase();
  return { amounts, ways: word ? [...word.form.ways] : [], ...(word?.form.body ? { body: word.form.body } : {}), ...(slow ? { slow: true } : {}), ...(said ? { said } : {}), bare: /\p{L}{2}/u.test(bare) ? bare : name };
};

const ROUTES: readonly [RegExp, Way][] = [
  [/ophthalmic|conjunctival|intraocular|intravitreal/i, 'eye'], [/auricular|otic/i, 'ear'], [/nasal/i, 'nose'], [/respiratory|inhalation/i, 'lungs'],
  [/intravenous|intramuscular|subcutaneous|intradermal|epidural|intra-?articular|intrathecal|parenteral|infiltration/i, 'injection'], [/rectal/i, 'rectal'], [/vaginal/i, 'vaginal'],
  [/topical|transdermal|cutaneous/i, 'skin'], [/oral|sublingual|buccal|dental|oropharyngeal/i, 'mouth']
];
/** openFDA's words for a way, to search by. */
export const ROUTE_WORDS: Record<Way, string[]> = {
  mouth: ['ORAL'], skin: ['TOPICAL', 'TRANSDERMAL', 'CUTANEOUS'], eye: ['OPHTHALMIC'], ear: ['AURICULAR'], nose: ['NASAL'], lungs: ['RESPIRATORY'],
  injection: ['INTRAVENOUS', 'INTRAMUSCULAR', 'SUBCUTANEOUS'], rectal: ['RECTAL'], vaginal: ['VAGINAL']
};
const SOLID = /\b(caplets?|tablets?|capsules?|soft ?gels?|gel ?caps?|chewables?|lozenges?)\b/i;
const LIQUID = /\b(oral solution|oral suspension|syrup|elixir|liquid|teaspoons?|mL)\b/i;
const ON = /\b(cream|ointment|lotion|foam|gel|patch(?:es)?)\b/i;

/** What a label is for: where it goes in, and the form in plain words. */
export interface LabelForm { ways: Way[]; bodies: Body[]; slow?: boolean; words?: string }
/** `routes` is openFDA's own field; `texts` are the parts of the label that name the form, the surest first. */
export const formOf = (routes: readonly string[], texts: readonly string[]): LabelForm => {
  const all = texts.join(' \n ');
  const ways = [...new Set(routes.flatMap((r) => ROUTES.filter(([re]) => re.test(r)).slice(0, 1).map(([, w]) => w)))];
  const solid = SOLID.exec(all);
  const liquid = LIQUID.exec(all);
  if (!ways.length && solid) ways.push('mouth');
  const bodies: Body[] = [...(solid ? (['solid'] as const) : []), ...(liquid ? (['liquid'] as const) : [])];
  const slow = SLOW_LABEL.test(all);
  const many = (w: string): string => {
    const one = w.toLowerCase().replace(/^soft gel/, 'softgel').replace(/^gel cap/, 'gelcap');
    return /s$/.test(one) ? one : /patch$/.test(one) ? `${one}es` : `${one}s`;
  };
  const on = ON.exec(all)?.[1].toLowerCase();
  const say: Record<Way, string> = {
    mouth: solid ? many(solid[1]) : liquid ? 'liquid to swallow' : 'by mouth',
    skin: on ? (/^patch/.test(on) ? 'skin patches' : `${on} for the skin`) : 'for the skin',
    eye: on === 'ointment' || on === 'gel' ? `eye ${on}` : 'eye drops', ear: 'ear drops', nose: 'for the nose', lungs: 'to breathe in', injection: 'injection', rectal: 'for the rectum', vaginal: 'for the vagina'
  };
  const words = ways.slice(0, 2).map((w) => `${slow && w === 'mouth' && solid ? (/\bdelayed|enteric|\bDR\b/.test(all.replace(/DELAYED|Delayed|Enteric/g, (w) => w.toLowerCase())) ? 'delayed-release ' : 'extended-release ') : ''}${say[w]}`);
  return { ways, bodies, ...(slow ? { slow } : {}), ...(words.length ? { words: words.join(' or ') } : {}) };
};

/** Whether what a label is for fits what was asked. 'unknown' is never told as a fit. */
export type Fit = 'same' | 'other' | 'unknown';
export const formFit = (asked: Form, label: LabelForm): Fit => {
  if (!asked.ways.length && !asked.slow) return 'same';
  if (asked.ways.length && label.ways.length && !asked.ways.some((w) => label.ways.includes(w))) return 'other';
  if (asked.body && label.bodies.length && !label.bodies.includes(asked.body)) return 'other';
  if (asked.slow && label.ways.length && !label.slow) return 'other';
  return asked.ways.length && !label.ways.length ? 'unknown' : 'same';
};
export const amountFit = (asked: readonly Amount[], label: readonly Amount[]): Fit =>
  !asked.length ? 'same' : !label.length ? 'unknown' : asked.every((a) => label.some((b) => sameAmount(a, b))) ? 'same' : 'other';
