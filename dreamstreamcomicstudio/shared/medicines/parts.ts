// The parts of a label as people ask about them, and finding words in them. Pure: the server fills the parts, the card
// shows and searches them.

import type { MedicineKind, MedicineLabel, MedicinePartId, MedicineQuote } from '../../apiTypes.js';
import { quoteOf, spansOf } from './sentences.js';

/** In the order the card shows them: what can hurt comes first. */
export const PARTS: readonly { id: MedicinePartId; name: string; none: string }[] = [
  { id: 'boxed', name: 'Boxed warning', none: 'This label has no boxed warning.' },
  { id: 'avoid', name: 'Who should not take it', none: 'This label has no part of its own for this. Look under Warnings.' },
  { id: 'warnings', name: 'Warnings', none: 'Not listed in the part of the label we get.' },
  { id: 'mixing', name: 'What not to mix', none: 'This label has no part about other medicines. That does not mean mixing is safe.' },
  { id: 'side_effects', name: 'Side effects', none: 'Not listed in the part of the label we get.' },
  { id: 'pregnancy', name: 'Pregnancy', none: 'Not listed in the part of the label we get. Ask a doctor or pharmacist first.' },
  { id: 'overdose', name: 'Too much taken', none: 'Not listed in the part of the label we get.' },
  { id: 'uses', name: 'What it is for', none: 'Not listed in the part of the label we get.' },
  { id: 'how', name: 'How to take it', none: 'Not listed in the part of the label we get.' },
  { id: 'storing', name: 'Storing it', none: 'Not listed in the part of the label we get.' },
  { id: 'contents', name: 'What is in it', none: 'Not listed in the part of the label we get.' }
];
export const PART_IDS: readonly MedicinePartId[] = PARTS.map((p) => p.id);
export const partName = (id: MedicinePartId): string => PARTS.find((p) => p.id === id)?.name ?? '';
export const nonePart = (id: MedicinePartId): string => PARTS.find((p) => p.id === id)?.none ?? '';

export const partOf = (label: MedicineLabel, id: MedicinePartId) => label.parts.find((p) => p.id === id);

export const KIND_NAMES: Record<MedicineKind, string> = { otc: 'over the counter', rx: 'prescription' };

// ── Finding words ────────────────────────────────────────────────────────────

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Words as typed, or null when there is nothing to look for. "food" also finds "foods"; "eat" does not find "heat". */
export const finder = (typed: string): RegExp | null => {
  const words = typed.toLowerCase().replace(/["\u201c\u201d]/g, '').trim().replace(/\s+/g, ' ').slice(0, 60);
  return /[\p{L}\p{N}]{2}/u.test(words) ? new RegExp(`(?<![\\p{L}\\p{N}])${escape(words).replace(/ /g, '[\\s-]+')}`, 'giu') : null;
};
/** Any of several words. */
export const finderOf = (words: readonly string[]): RegExp | null => {
  const all = words.flatMap((w) => finder(w)?.source ?? []);
  return all.length ? new RegExp(all.join('|'), 'giu') : null;
};

/** Every match in a line, as pieces: the ones marked are the matches. */
export const marked = (line: string, find: RegExp | null): { text: string; hit: boolean }[] => {
  if (!find) return [{ text: line, hit: false }];
  const out: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const m of line.matchAll(new RegExp(find.source, find.flags))) {
    if (!m[0]) continue;
    if (m.index > at) out.push({ text: line.slice(at, m.index), hit: false });
    out.push({ text: m[0], hit: true });
    at = m.index + m[0].length;
  }
  if (at < line.length) out.push({ text: line.slice(at), hit: false });
  return out;
};

export interface Found extends MedicineQuote { label: string; reader: 'people' | 'professionals' }
/** The sentences of a label that have the word, people's own parts first. `total` counts all of them. */
export const findIn = (label: MedicineLabel, find: RegExp | null, most = 40): { hits: Found[]; total: number } => {
  if (!find) return { hits: [], total: 0 };
  const hits: Found[] = [];
  const seen = new Set<string>();
  for (const part of label.parts) {
    for (const t of part.texts) {
      // The lines read as one text again, so a list item is found with the words that introduce its list.
      for (const line of [t.lines.join(' '), ...(t.rows ?? []).map((r) => r.join(': '))]) {
        for (const span of spansOf(line)) {
          const said = line.slice(span.from, span.to);
          const m = new RegExp(find.source, find.flags.replace('g', '')).exec(said);
          const key = said.toLowerCase();
          if (!m || seen.has(key)) continue;
          seen.add(key);
          hits.push({ label: label.id, part: part.id, from: t.from, reader: t.reader, text: quoteOf(line, span, { from: span.from + m.index, to: span.from + m.index + m[0].length }) });
        }
      }
    }
  }
  const ranked = [...hits.filter((h) => h.reader === 'people'), ...hits.filter((h) => h.reader !== 'people')];
  return { hits: ranked.slice(0, most), total: hits.length };
};
