// Where one label names another medicine. For two to five medicines, every label that was read is searched for the
// other's ingredient, its brand, and the group the FDA puts it in, and the sentence is copied as it stands.
//
// Nothing here judges. There is no score and no "these go together": a pair has sentences, or it has none, and none
// only means that these labels do not say. A label that was not read is never counted as a silent one.

import type { MedicineAnswer, MedicineLabel, MedicineMention, MedicinePair, MedicinePartId } from '../../apiTypes.js';
import { groupFinder } from './groups.js';
import { brandWord, otherNamesOf } from './names.js';
import { quoteOf, spansOf } from './sentences.js';

/** A stretch of a label to search, whole: longer than what the card carries. */
export interface ScanText { part: MedicinePartId; from: string; text: string }
export interface ScanLabel { label: MedicineLabel; scan: readonly ScanText[] }

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ -]/g, '[\\s-]');
/** A name as a whole word: "aspirin" also in "aspirin-containing", never in "aspirinx". */
export const nameFinder = (labels: readonly MedicineLabel[]): RegExp | null => {
  const names = new Set<string>();
  for (const l of labels) {
    for (const i of l.ingredients) for (const n of [i, ...otherNamesOf(i)]) if (n.length > 3) names.add(n);
    const brand = brandWord(l);
    if (brand) names.add(brand);
  }
  const all = [...names].sort((a, b) => b.length - a.length).map(escape);
  return all.length ? new RegExp(`(?<![A-Za-z0-9-])(?:${all.join('|')})(?![A-Za-z0-9])`, 'gi') : null;
};

/** The sentence is about taking more of the same, not about the label's own medicine. */
const ANOTHER = /\b(?:other|another|additional|any (?:other )?(?:drugs?|medicines?|products?)|(?<!\b(?:this|the) (?:product|medicine|drug) )contain(?:s|ing)|concomitant(?:ly)?|co-?administ\w+|combin\w+|together|along with|along side|more than one|in addition)\b/i;
/** A warning about allergy to its own group. It says little about taking the two, so it is shown only when nothing else names them. */
const ALLERGY = /\b(?:allerg\w+|hypersensitiv\w+|hives|asthma attack)\b/i;
/** Parts in the order in which a sentence counts. */
const WEIGHT: Record<MedicinePartId, number> = { boxed: 0, avoid: 1, mixing: 2, warnings: 3, how: 4, side_effects: 5, pregnancy: 6, overdose: 7, uses: 8, storing: 9, contents: 10 };

/** Added to the weight of a sentence that is only shown for want of a better one. */
const ASIDE = 100;
interface Hit extends MedicineMention { weight: number }
const keyOf = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** What one medicine's labels say about another. */
const saysOf = (by: number, mine: readonly ScanLabel[], about: number, theirs: readonly MedicineLabel[]): Hit[] => {
  const names = nameFinder(theirs);
  const groups = groupFinder([...new Set(theirs.flatMap((l) => l.groups))]);
  const own = new Set(mine.flatMap((m) => m.label.ingredients));
  const shared = theirs.some((l) => l.ingredients.some((i) => own.has(i)));
  // A label writes about its own group all the time. Only a sentence about another one of that group counts.
  const ownGroups = groupFinder([...new Set(mine.flatMap((m) => m.label.groups))]);
  const out: Hit[] = [];
  const seen = new Set<string>();
  for (const { label, scan } of mine) {
    for (const { part, from, text } of scan) {
      for (const span of spansOf(text)) {
        const said = text.slice(span.from, span.to);
        const lead = span.lead ? text.slice(span.lead.from, span.lead.to) : '';
        const find = (re: RegExp | null): RegExpExecArray | null => (re ? new RegExp(re.source, 'i').exec(said) : null);
        const named = find(names);
        const grouped = named ? null : find(groups);
        const m = named ?? grouped;
        if (!m) continue;
        const itself = named ? shared && own.has(m[0].toLowerCase()) : !!ownGroups && new RegExp(`^(?:${ownGroups.source})$`, 'i').test(m[0]);
        // The word for another one has to stand before the name: "any other drug that contains it", not "it or any other".
        const last = [...said.matchAll(new RegExp((named ? names : groups)!.source, 'gi'))].pop();
        if (itself && !ANOTHER.test(`${lead} ${said.slice(0, last?.index ?? m.index)}`)) continue;
        const aside = itself && ALLERGY.test(`${lead} ${said}`);
        // A heading is not a sentence: "7.1 Aspirin".
        if (!/[a-z]{2,}\s+\S+\s+\S+/i.test(said.replace(/^\d[\d.]*\s*/, ''))) continue;
        const quote = quoteOf(text, span, { from: span.from + m.index, to: span.from + m.index + m[0].length });
        const key = keyOf(quote);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ by, about, label: label.id, part, from, text: quote, word: m[0], how: named ? 'name' : 'group', weight: (aside ? ASIDE : 0) + (named ? 0 : 20) + WEIGHT[part] });
      }
    }
  }
  return out;
};

/** The most sentences kept for each direction of a pair. The rest are counted. */
export const MOST_MENTIONS = 4;

/** Several quotes from one label, each saying something of its own: one stretch inside another is said once. */
const best = (hits: Hit[]): { kept: MedicineMention[]; more: number } => {
  const ranked = (hits.some((h) => h.weight < ASIDE) ? hits.filter((h) => h.weight < ASIDE) : hits).map((h, i) => ({ h, i })).sort((x, y) => x.h.weight - y.h.weight || x.i - y.i).map(({ h }) => h);
  const single = ranked.filter((h, i) => !ranked.some((o, j) => j < i && keyOf(o.text).includes(keyOf(h.text))));
  return { kept: single.slice(0, MOST_MENTIONS).map(({ weight: _w, ...m }) => m), more: Math.max(0, single.length - MOST_MENTIONS) };
};

/** Every pair, in the order the medicines were asked for. */
export const pairsOf = (medicines: readonly MedicineAnswer[], scans: ReadonlyMap<string, readonly ScanText[]>): MedicinePair[] => {
  const mine = medicines.map((m): ScanLabel[] => m.labels.map((label) => ({ label, scan: scans.get(label.id) ?? [] })));
  const pairs: MedicinePair[] = [];
  for (let a = 0; a < medicines.length; a += 1) {
    for (let b = a + 1; b < medicines.length; b += 1) {
      const [x, y] = [best(saysOf(a, mine[a], b, medicines[b].labels)), best(saysOf(b, mine[b], a, medicines[a].labels))];
      const theirs = new Set(medicines[b].labels.flatMap((l) => l.ingredients));
      const unread = [a, b].filter((i) => !medicines[i].labels.length || !!medicines[i].unread?.length);
      const more = x.more + y.more;
      pairs.push({
        a,
        b,
        shared: [...new Set(medicines[a].labels.flatMap((l) => l.ingredients))].filter((i) => theirs.has(i)),
        mentions: [...x.kept, ...y.kept],
        ...(more ? { more } : {}),
        ...(unread.length ? { unread } : {})
      });
    }
  }
  return pairs;
};
