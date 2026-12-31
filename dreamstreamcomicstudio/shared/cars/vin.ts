// A VIN is a person's own: it names one car, and through it an owner. Only the part that says what the car is leaves the
// page or the tool. The rest, its serial number, is dropped here. The card and the server share this check.

import { isBuildWord, makeName } from './names.js';

const VIN_VALUES: Record<string, number> = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
export type VinCheck = { ok: true; front: string } | { ok: false; why: string };
/** Characters that say what the car is. The six after them say which one it is, and are not needed to look it up. */
export const VIN_FRONT = 11;
/**
 * The part of a VIN that says what the car is. The rest, its serial number, is dropped here and goes no further. A typing
 * mistake shows in the ninth character of a whole VIN from North America.
 */
export const readVin = (raw: unknown): VinCheck => {
  const vin = (typeof raw === 'string' ? raw.slice(0, 200) : '').replace(/^\s*vin\b/i, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (vin.length !== 17 && vin.length !== VIN_FRONT) return { ok: false, why: vin.length ? `A VIN has 17 characters, and this one has ${vin.length}. Read it again.` : 'A VIN has 17 characters.' };
  if (/[IOQ]/.test(vin)) return { ok: false, why: 'A VIN never has the letters I, O or Q: they are 1 and 0.' };
  if (vin.length === 17 && /^[1-5]/.test(vin)) {
    const sum = [...vin].reduce((s, c, i) => s + (/\d/.test(c) ? Number(c) : (VIN_VALUES[c] ?? 0)) * VIN_WEIGHTS[i], 0) % 11;
    if (vin[8] !== (sum === 10 ? 'X' : String(sum))) return { ok: false, why: 'One character of that VIN is wrong. Read it again.' };
  }
  return { ok: true, front: vin.slice(0, VIN_FRONT) };
};

const digitsIn = (s: string): number => s.replace(/\D/g, '').length;
/** Letters and digits together, about as many as a VIN has: also one with a character too few or too many. */
const vinSized = (s: string): boolean => s.length >= 14 && s.length <= 20 && digitsIn(s) >= 5 && /[A-Z]/i.test(s);
const isYearWord = (w: string): boolean => /^(?:19|20)\d\d$/.test(w);
/** A word that belongs to the name of a car, so what stands around it is no VIN. */
const isCarWord = (w: string): boolean => /^[A-Z]{4,}$/i.test(w) || isYearWord(w) || Boolean(makeName(w)) || isBuildWord(w.toLowerCase());

/**
 * What is meant as a VIN somewhere in a text, and the text without it: whole, with dashes or spaces in it, behind the
 * word "VIN", or typed with a character too few or too many. One that is wrong is still a person's own number, so it is
 * taken out like a right one. "2021 Toyota RAV4 XLE" has seventeen letters and digits too, and is a car.
 */
export const findVin = (text: string): { vin: string; rest: string } | null => {
  const words = [...text.matchAll(/[A-Za-z0-9]+(?:-+[A-Za-z0-9]+)*/g)].slice(0, 2_000).map((m) => ({ raw: m[0], bare: m[0].replace(/-/g, ''), from: m.index, to: m.index + m[0].length }));
  const cut = (i: number, j: number): { vin: string; rest: string } => {
    const from = i > 0 && /^vin$/i.test(words[i - 1].raw) ? words[i - 1].from : words[i].from;
    return { vin: text.slice(words[i].from, words[j].to), rest: `${text.slice(0, from)} ${text.slice(words[j].to)}`.replace(/\s+/g, ' ').trim() };
  };
  const one = words.findIndex((w) => vinSized(w.bare) && !w.raw.split('-').some((p) => /^[A-Z]{5,}$/i.test(p)));
  if (one >= 0) return cut(one, one);
  for (let i = 0; i < words.length; i += 1) {
    const named = i > 0 && /^vin$/i.test(words[i - 1].raw);
    let all = '';
    let best = -1;
    for (let j = i; j < words.length && j < i + 8; j += 1) {
      const w = words[j];
      if (j > i && !/^\s+$/.test(text.slice(words[j - 1].to, w.from))) break;
      if (isCarWord(w.bare) || all.length + w.bare.length > 20) break;
      all += w.bare;
      // Seventeen is the length it should have, so a longer run does not replace it.
      if (named ? digitsIn(all) > 2 : j > i && vinSized(all)) best = best >= 0 && text.slice(words[i].from, words[best].to).replace(/[\s-]/g, '').length === 17 ? best : j;
    }
    if (best >= 0) return cut(i, best);
  }
  return null;
};
