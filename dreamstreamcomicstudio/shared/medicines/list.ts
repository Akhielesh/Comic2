// The medicines a person keeps on their own list. It is the most private list in the app, so it stays on the device it
// was made on (services/board/datasets.ts), and only a name leaves it, when the person asks for that label. Pure: every
// change gives a new list.

import type { MedicineAnswer, MedicineKind } from '../../apiTypes.js';
import type { MedicinesData, OwnMedicine } from '../board/data/types.js';
import { readable, readName, splitIngredients } from './names.js';

export const MOST_LISTED = 30;
/** Labels put side by side in one question. */
export const MOST_COMPARED = 5;

const plain = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const same = (a: Pick<OwnMedicine, 'name' | 'kind'>, b: Pick<OwnMedicine, 'name' | 'kind'>): boolean => plain(a.name) === plain(b.name) && (!a.kind || !b.kind || a.kind === b.kind);

export const findOwn = (d: MedicinesData, m: Pick<OwnMedicine, 'name' | 'kind'>): OwnMedicine | undefined => d.medicines.find((x) => same(x, m));

/** On the list, once. Unchanged when it is there, the list is full, or it is not a name. */
export const addMedicine = (d: MedicinesData, m: { name: string; ingredients?: readonly string[]; kind?: MedicineKind }, id: string, today: string): MedicinesData => {
  const name = readName(m.name);
  if (!name || d.medicines.length >= MOST_LISTED || findOwn(d, { name, kind: m.kind })) return d;
  return { ...d, medicines: [...d.medicines, { id, name, ...(m.ingredients?.length ? { ingredients: [...m.ingredients].slice(0, 6) } : {}), ...(m.kind ? { kind: m.kind } : {}), added: today }] };
};
export const removeMedicine = (d: MedicinesData, id: string): MedicinesData => ({ ...d, medicines: d.medicines.filter((m) => m.id !== id) });
/** The person's own words beside it: "mornings", "from Dr. Lee". */
export const noteMedicine = (d: MedicinesData, id: string, note: string): MedicinesData => ({
  ...d,
  medicines: d.medicines.map((m) => {
    if (m.id !== id) return m;
    const { note: _old, ...rest } = m;
    const words = note.replace(/\s+/g, ' ').trim().slice(0, 120);
    return words ? { ...rest, note: words } : rest;
  })
});

/** What the card already shows, as something to keep. */
export const ownFrom = (m: MedicineAnswer): { name: string; ingredients?: string[]; kind?: MedicineKind } => {
  const l = m.labels[0];
  // The strength or the form that was asked for is the person's own to keep: "Tylenol 500 mg".
  const name = plain(m.asked) === plain(m.name) || !readName(m.asked) ? m.name : readable(m.asked).replace(/^./, (c) => c.toUpperCase());
  return { name, ...(l?.ingredients.length ? { ingredients: l.ingredients } : {}), ...(l?.kind && m.labels.length === 1 ? { kind: l.kind } : {}) };
};
/** Only a name goes out, and which of the two versions was meant. */
export const questionOf = (m: OwnMedicine): { medicine: string; version?: MedicineKind } => ({ medicine: m.name, ...(m.kind ? { version: m.kind } : {}) });

/** The same ingredient twice on the list, by the ingredients their labels gave. */
export const doubled = (d: MedicinesData): { ingredient: string; names: string[] }[] => {
  const by = new Map<string, string[]>();
  for (const m of d.medicines) for (const i of m.ingredients ?? splitIngredients(m.name)) by.set(i, [...(by.get(i) ?? []), m.name]);
  return [...by].filter(([, names]) => names.length > 1).map(([ingredient, names]) => ({ ingredient, names }));
};

/** What a label that was read says is in a listed medicine, where the list does not know yet. The same list when there is nothing to add. */
export const learnFrom = (d: MedicinesData, answers: readonly MedicineAnswer[]): MedicinesData => {
  let changed = false;
  const medicines = d.medicines.map((m) => {
    if (m.ingredients?.length) return m;
    const read = answers.find((a) => a.labels.length && plain(a.asked) === plain(m.name));
    if (!read) return m;
    changed = true;
    return { ...m, ingredients: read.labels[0].ingredients.slice(0, 6) };
  });
  return changed ? { ...d, medicines } : d;
};

/** The list as plain words, to show or send to a pharmacist. */
export const listText = (d: MedicinesData): string =>
  ['Medicines I take', ...d.medicines.map((m) => {
    const inside = m.ingredients?.length && plain(m.ingredients.join(' ')) !== plain(m.name) ? ` (${m.ingredients.join(', ')})` : '';
    return `- ${m.name}${inside}${m.kind ? `, ${m.kind === 'otc' ? 'over the counter' : 'prescription'}` : ''}${m.note ? `: ${m.note}` : ''}`;
  })].join('\n');
