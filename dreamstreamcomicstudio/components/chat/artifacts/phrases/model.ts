// The cheat sheet worked out: which numbers to call and where they come from, whether a plug from home fits, and short
// answers for the glance. Pure.
import type { CheatsheetPhrase, CountryBasics, LocalCheatsheetArtifact } from '../../../../apiTypes';
import { callNumbers, type CallNumbers } from '../../../../shared/medicines/callNumbers';

export interface CallNumber {
  number: string;
  /** Whom it reaches, in words. */
  who: string;
}
export const caps = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The numbers of the checked list, else the source's, the one for everything first. None that was only told: `from` is null then. */
export const numbersOf = (d: LocalCheatsheetArtifact): { list: CallNumber[]; from: CallNumbers['from'] | null; note?: string } => {
  const found = callNumbers(d.countryCode, d.sourced?.emergency);
  // "112" for everything first, then who is needed soonest.
  const rank = (who: string): number => (/any|all|emergency (service|number|call)/i.test(who) ? 0 : /ambulan|medic/i.test(who) ? 1 : /police/i.test(who) ? 2 : 3);
  const list = (found?.list ?? []).map((l) => ({ number: l.number, who: caps(l.for || 'any emergency') })).sort((a, b) => rank(a.who) - rank(b.who));
  return { list, from: found?.from ?? null, ...(found?.note ? { note: found.note } : {}) };
};

/** A number a phone can dial: digits only, with a plus in front. Null for words. */
export const dialable = (number: string): string | null => (/^\+?[\d\s()-]{2,20}$/.test(number) ? number.replace(/[\s()-]/g, '') : null);

/** The letter a plug goes by in shops and on adapters (the IEC's world plugs list), beside the name the source uses. */
const LETTERS: [RegExp, string][] = [
  [/NEMA 1-15/i, 'A'], [/NEMA 5-15/i, 'B'], [/europlug|CEE 7\/16/i, 'C'], [/BS 546/i, 'D'], [/CEE 7\/[56]\b/i, 'E'], [/schuko|CEE 7\/[34]\b/i, 'F'], [/BS 1363/i, 'G'], [/SI 32/i, 'H'],
  [/AS(\/NZS)? ?3112/i, 'I'], [/SN 441011|SEV 1011/i, 'J'], [/107-2-D1|DS 60884/i, 'K'], [/CEI 23-(16|50)/i, 'L'], [/NBR 14136|IEC 60906-1/i, 'N'], [/TIS 166/i, 'O']
];
export const plugLetter = (name: string): string | null => /^type ([A-O])$/i.exec(name.trim())?.[1].toUpperCase() ?? LETTERS.find(([re]) => re.test(name))?.[1] ?? null;
/** "A (NEMA 1-15), B (NEMA 5-15)"; short, "A, B" when every one has a letter. */
export const plugsText = (names: readonly string[], short = false): string => {
  const letters = names.map(plugLetter);
  if (short && letters.every(Boolean)) return [...new Set(letters)].sort().join(', ');
  return names.map((n, i) => (letters[i] && !/^type /i.test(n) ? `${letters[i]} (${n})` : n)).join(', ');
};

/** "100V · 50/60Hz", "230 V" as numbers. */
const voltsIn = (list: readonly string[]): number[] => list.flatMap((v) => [...v.matchAll(/(\d{3})\s*V/gi)].map((m) => Number(m[1])));

/** Whether what somebody brings from home works there: only what both lists say. */
export const plugWords = (there: CountryBasics | undefined, home: CountryBasics | undefined): string | null => {
  if (!there?.plugs.length || !home?.plugs.length) return null;
  const shared = home.plugs.filter((p) => there.plugs.some((q) => q.toLowerCase() === p.toLowerCase()));
  const plug = !shared.length
    ? `No plug type from ${home.country} is on this list: bring an adapter.`
    : shared.length === home.plugs.length
      ? `Plugs from ${home.country} are on this list.`
      : `Of the plugs in ${home.country} only ${shared.map((p) => plugLetter(p) ?? p).join(' and ')} ${shared.length === 1 ? 'is' : 'are'} on this list: bring an adapter for the others.`;
  const [a, b] = [voltsIn(home.volts), voltsIn(there.volts)];
  const apart = a.length && b.length && a.every((x) => b.every((y) => Math.abs(x - y) > 30));
  return `${plug}${apart ? ` The mains is ${there.volts.join(' or ')}, at home it is ${home.volts.join(' or ')}: look for both on the label of whatever you plug in.` : ''}`;
};

/** The first thing a sentence says, for a line with little room: "Not customary". */
export const firstPart = (text: string | undefined, most = 34): string | null => {
  const part = text?.split(/\s*(?:[;.(]|\s[\u2013\u2014-]\s|,\s)/)[0]?.trim();
  return part && part.length <= most ? part : null;
};

/** The phrases under their topics, in the order they came. One group without a name when there are no topics. */
export const byTopic = (phrases: readonly CheatsheetPhrase[]): { topic: string; list: { p: CheatsheetPhrase; index: number }[] }[] => {
  const groups: { topic: string; list: { p: CheatsheetPhrase; index: number }[] }[] = [];
  phrases.forEach((p, index) => {
    const topic = p.topic?.trim() ?? '';
    const group = groups.find((g) => g.topic.toLowerCase() === topic.toLowerCase());
    if (group) group.list.push({ p, index });
    else groups.push({ topic, list: [{ p, index }] });
  });
  return groups;
};
