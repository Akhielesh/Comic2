// What the card, the chat and a board tile say about labels. Every sentence here is about the labels ("names", "does not
// mention"), never about whether something is safe, and never about how much a person should take.

import type { MedicineAnswer, MedicineLabel, MedicineLeafletArtifact, MedicineMention, MedicinePair, MedicineSupply } from '../../apiTypes.js';
import { dayWords, listOf } from '../recalls/words.js';
import { isPlantOrFood, readable } from './names.js';
import { KIND_NAMES } from './parts.js';

export const ASK_SOMEONE = 'Ask a pharmacist.';
export const SILENT = `That does not mean it is safe. ${ASK_SOMEONE}`;

const possessive = (name: string): string => `${name}${/s$/i.test(name) ? '\u2019' : '\u2019s'}`;
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "Advil (ibuprofen)", or only the name when both are the same. */
export const labelName = (l: Pick<MedicineLabel, 'brand' | 'ingredients'>): string => {
  const inside = listOf(l.ingredients);
  const brand = l.brand ? readable(l.brand) : '';
  if (!brand) return capital(inside);
  return !inside || brand.toLowerCase().replace(/[^a-z0-9]+/g, ' ').includes(inside.toLowerCase()) ? brand : `${brand} (${inside})`;
};
export const kindWords = (l: Pick<MedicineLabel, 'kind'>): string => (l.kind ? KIND_NAMES[l.kind] : 'kind not listed');
/** What a label is for, in one breath: "Zolprofen 200 mg caplets". Stands beside every amount it gives. */
export const madeAs = (l: Pick<MedicineLabel, 'strength' | 'form' | 'ingredients'>): string =>
  [l.strength ?? readable(capital(listOf(l.ingredients))), l.form].filter(Boolean).join(l.ingredients.length > 1 ? ', ' : ' ');
/** Said on top of a label that is not for the strength or the form that was asked about. */
export const otherSentence = (l: Pick<MedicineLabel, 'other' | 'strength' | 'form' | 'ingredients'>): string => {
  if (!l.other) return '';
  const asked = [l.other.strength, l.other.form].filter(Boolean).join(' ');
  const first = l.other.unsure ? `This label does not say that it is for ${asked}, which you asked about.` : `This label is for ${madeAs(l)}. You asked about ${asked}.`;
  return `${first}${l.other.withheld ? ' Its directions and limits are left out here, because they could be wrong for yours, and so could a number of tablets that its warnings name.' : ''}`;
};
/** The label a sentence stands in, when a medicine has two. */
export const labelOf = (medicines: readonly MedicineAnswer[], m: Pick<MedicineMention, 'by' | 'label'>): MedicineLabel | undefined => medicines[m.by]?.labels.find((l) => l.id === m.label);

export type PairState = 'same' | 'named' | 'group' | 'silent' | 'unread';
export const pairState = (p: MedicinePair): PairState =>
  p.shared.length ? 'same' : p.mentions.some((m) => m.how === 'name') ? 'named' : p.mentions.length ? 'group' : p.unread?.length ? 'unread' : 'silent';
const RANK: Record<PairState, number> = { same: 0, named: 1, group: 2, unread: 3, silent: 4 };
/** The pairs whose labels say the most first, in the order asked for after that. */
export const byWeight = (pairs: readonly MedicinePair[]): MedicinePair[] => [...pairs].sort((x, y) => RANK[pairState(x)] - RANK[pairState(y)]);

const nameAt = (medicines: readonly MedicineAnswer[], i: number): string => medicines[i]?.name ?? '';

/** "Warfarin’s label names ibuprofen." */
export const pairSentence = (p: MedicinePair, medicines: readonly MedicineAnswer[]): string => {
  const [a, b] = [nameAt(medicines, p.a), nameAt(medicines, p.b)];
  const state = pairState(p);
  if (state === 'same') return `${a} and ${b} both have ${listOf(p.shared)} in them.`;
  if (state === 'unread') {
    const lost = (p.unread ?? []).filter((i) => !medicines[i]?.labels.length).map((i) => nameAt(medicines, i));
    return lost.length ? `No label was read for ${listOf(lost)}, so this pair is not checked.` : 'Neither label that was read mentions the other, and one more could not be read.';
  }
  if (state === 'silent') return 'Neither label mentions the other in the parts read here.';
  const how = state === 'named' ? 'name' : 'group';
  const by = [...new Set(p.mentions.filter((m) => m.how === how).map((m) => m.by))];
  if (state === 'named') return by.length > 1 ? `The labels of ${a} and ${b} name each other.` : `${possessive(nameAt(medicines, by[0]))} label names ${nameAt(medicines, by[0] === p.a ? p.b : p.a)}.`;
  const first = p.mentions.find((m) => m.how === 'group')!;
  return by.length > 1
    ? `The labels of ${a} and ${b} each name a group the other belongs to.`
    : `${possessive(nameAt(medicines, first.by))} label names a group ${nameAt(medicines, first.about)} belongs to: \u201c${first.word}\u201d.`;
};
/** A pair in two or three words, for a row. */
export const pairWords = (p: MedicinePair): string => ({ same: 'Same ingredient', named: 'Named', group: 'Its group is named', silent: 'Not mentioned', unread: 'Not checked' })[pairState(p)];

/** The one thing to know about several medicines. */
export const pairsSentence = (pairs: readonly MedicinePair[], medicines: readonly MedicineAnswer[]): string => {
  if (pairs.length === 1) {
    const s = pairSentence(pairs[0], medicines);
    return pairState(pairs[0]) === 'silent' ? `${s} ${SILENT}` : s;
  }
  const count = (states: PairState[]) => pairs.filter((p) => states.includes(pairState(p))).length;
  const [said, unread, silent] = [count(['same', 'named', 'group']), count(['unread']), count(['silent'])];
  const n = (k: number) => `${k} of the ${pairs.length} pairs`;
  if (said) return `The labels have something to say about ${said === pairs.length ? `all ${said} pairs` : n(said)}.${silent ? ' The others are not mentioned, which does not mean they are safe.' : ''}`;
  if (unread) return `No label that was read mentions another. ${n(unread).replace(/^./, (c) => c.toUpperCase())} could not be checked.`;
  return `No label mentions another in the parts read here. ${SILENT}`;
};

/** Which label this is, so nobody takes it for their own pack's leaflet. */
export const whichLabel = (l: MedicineLabel): string =>
  `This is the US label of ${labelName(l)}${l.maker ? ` by ${readable(l.maker)}` : ''}${l.strength || l.form ? `, for ${madeAs(l)}` : ''}${l.date ? `, from ${dayWords(l.date)}` : ', with no date listed'}.`;

export const missSentence = (m: MedicineAnswer): string => {
  if (m.state === 'missed') return `The FDA\u2019s label list did not answer for ${m.name}${m.why ? ` (${m.why})` : ''}.`;
  if (m.state === 'none' && m.otherForm !== undefined) {
    const forms = [...new Set((m.choices ?? []).map((c) => c.form).filter((f): f is string => !!f))];
    return `No US label was found for ${m.name}${m.otherForm ? ` as ${m.otherForm}` : ''}.${forms.length ? ` The labels found are for ${listOf(forms, 'or')}, which is not the same.` : ''}`;
  }
  if (m.state === 'none' && isPlantOrFood(m.name)) return `${m.name} is not sold as a medicine in the US, so there is no official label to read. Ask a pharmacist before taking it together with a medicine.`;
  if (m.state === 'none') return `No US label has the name \u201c${m.asked}\u201d.${m.near?.length ? ` Did you mean ${listOf(m.near.slice(0, 4), 'or')}?` : ' It may be sold under another name where you live. Try the active ingredient on the pack.'}`;
  return '';
};

export const supplySentence = (s: MedicineSupply, name: string): string =>
  s.state === 'missed'
    ? `The FDA\u2019s shortage list could not be checked just now${s.why ? ` (${s.why})` : ''}.`
    : s.state === 'not_listed'
      ? `${name} is not on the FDA\u2019s shortage list. A pharmacy can still be out of it.`
      : `${name} is on the FDA\u2019s shortage list, with ${s.rows.length === 1 ? 'one entry' : `${s.rows.length} entries`} that ${s.rows.length === 1 ? 'is' : 'are'} not over.`;

export const US_ONLY = 'These are US labels. The same brand can hold something else in another country.';
export const NOT_ADVICE = 'The FDA asks that its open data is not used to decide on medical care. Your own doctor or pharmacist decides.';
export const CREDIT = 'Data provided by the U.S. Food and Drug Administration';
/** Under names that are only spelled like the one asked for. Its owner asks for credit, and that nobody reads it as approval. */
export const NEAR_CREDIT = 'Spellings from the U.S. National Library of Medicine, which does not endorse this app';

/** For a tile, a summary or a pasted note. Says no name when `named` is false. */
export const leafletLine = (d: Pick<MedicineLeafletArtifact, 'medicines' | 'pairs' | 'mine'>, named = true): string => {
  const read = d.medicines.filter((m) => m.labels.length);
  if (!d.medicines.length) return 'Your own list of medicines';
  if (d.pairs.length) return named ? pairsSentence(d.pairs, d.medicines) : `${d.medicines.length} medicine labels side by side`;
  if (!named) return 'A medicine label';
  return read.length ? `The US label of ${labelName(read[0].labels[0])}` : missSentence(d.medicines[0]);
};
