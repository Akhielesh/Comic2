// Laying a page out in words (docs/features/comic-studio-v4.md § Change the structure): the free ways to show one page
// (try_variations), the best layout for a feel, and how a page gets down to the number of pictures a layout has. Pure and
// deterministic: the same page always gets the same versions.
//
// Works on a drawn page too: it is seen as it would be laid out if it were drawn again, and the caller asks first.

import type { ComicDoc, LayoutBeat, Page } from '../doc.js';
import { applyOps } from '../ops.js';
import { chooseCompositions } from '../composition/choose.js';
import { COMPOSITIONS, compositionById } from '../composition/catalog.js';
import { compositionName, whyLine } from '../composition/why.js';
import { DOC_LIMITS } from '../limits.js';
import { openPages, planPlaced, type PlacedEdit, type StructureOptions } from './edit.js';
import { plainView } from './views.js';
import type { LayoutTake, PageView } from './card.js';

type SetLayout = Extract<PlacedEdit, { do: 'set_layout' }>;

/** The pictures of a page as rows, coarsely ("2:30|1:70"): two layouts a person would call the same have one shape. */
export const rowShape = (view: Pick<PageView, 'pictures'>): string => {
  const rows = new Map<number, { n: number; h: number; widths: number[] }>();
  for (const { box } of view.pictures) {
    const key = Math.round(box[1] * 12);
    const row = rows.get(key) ?? { n: 0, h: 0, widths: [] };
    row.n += 1;
    row.h = Math.max(row.h, box[3]);
    row.widths.push(box[2]);
    rows.set(key, row);
  }
  return [...rows.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, r]) => `${r.n}:${Math.round(r.h * 8)}`)
    .join('|');
};

/** The next layouts the chooser would give this page, best first, each once. */
function* layoutsFor(doc: ComicDoc, page: Page, opts: StructureOptions & { beat?: LayoutBeat; skip?: readonly string[] }): Generator<SetLayout> {
  const open = openPages(doc, new Set([page.id]));
  const avoid = [...(opts.skip ?? [])];
  for (let i = 0; i < 24; i += 1) {
    const [choice] = chooseCompositions(open, {
      pageIds: [page.id],
      reopen: [page.id],
      kids: opts.kids,
      family: doc.format.layoutFamily ?? 'classic',
      // Every family that suits the book is worth a look when the person asks for versions.
      variety: opts.kids ? 'varied' : 'bold',
      cells: !!opts.composed && !!opts.cells,
      avoid: { [page.id]: avoid },
      ...(opts.beat ? { hints: { [page.id]: { beat: opts.beat } } } : {})
    });
    if (!choice || avoid.includes(choice.composition.id)) return;
    avoid.push(choice.composition.id);
    const c = choice.composition;
    yield { do: 'set_layout', pageId: page.id, layout: c.id, ...(c.params ? { params: c.params } : {}), ...(c.beat ? { beat: c.beat } : {}), by: 'person' };
  }
}

const sentence = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** The most pictures that still come in several layouts: a fuller page has other versions only with some of them joined. */
const MOST_PICTURES = Math.max(...COMPOSITIONS.filter((c) => COMPOSITIONS.filter((o) => o.panels === c.panels).length > 2).map((c) => c.panels));

/** Up to `n` free ways to lay this page out, each a different shape from the page now and from each other. */
export function layoutTakes(doc: ComicDoc, page: Page, n: number, opts: StructureOptions): LayoutTake[] {
  const seen = new Set([rowShape(plainView(doc, page))]);
  const out: LayoutTake[] = [];
  const add = (from: ComicDoc, at: Page, first: PlacedEdit[], words: string) => {
    for (const edit of layoutsFor(from, at, opts)) {
      if (out.length >= n) return;
      const edits = [...first, edit];
      const plan = planPlaced(doc, edits, opts);
      const entry = compositionById(edit.layout);
      if (plan.ok === false || !entry) continue;
      const after = applyOps(doc, plan.ops);
      const laid = after.pages.find((p) => p.id === page.id);
      if (!laid) continue;
      const view = plainView(after, laid);
      const shape = rowShape(view);
      if (seen.has(shape)) continue;
      seen.add(shape);
      const name = compositionName(entry, opts.kids);
      out.push({ id: entry.id, name, why: `${sentence(whyLine(entry, undefined, opts.kids).replace(`${name}: `, ''))}${words}`, view, edits });
    }
  };
  add(doc, page, [], '');
  if (out.length < n && page.panels.length > MOST_PICTURES) {
    const joins = fitEdits(doc, page, MOST_PICTURES, opts);
    const plan = joins?.length ? planPlaced(doc, joins, opts) : null;
    if (joins && plan?.ok) {
      const joined = applyOps(doc, plan.ops);
      add(joined, joined.pages.find((p) => p.id === page.id)!, joins, `. Joins ${page.panels.length} pictures into ${MOST_PICTURES}; every word stays`);
    }
  }
  return out;
}

/** The best layout for a feel, or the next best one for its moment (`skip`: the layouts it has had). Null: only the one. */
export function layoutFor(doc: ComicDoc, page: Page, opts: StructureOptions & { beat?: LayoutBeat; skip?: readonly string[] }): SetLayout | null {
  for (const edit of layoutsFor(doc, page, opts)) {
    if (planPlaced(doc, [edit], opts).ok) return edit;
  }
  return null;
}

/** Bigger pictures and the ones with a crowd are kept whole when panels must merge. */
const weight = (page: Page, i: number): number => page.panels[i].lines.length * 2 + (page.panels[i].size === 'splash' || page.panels[i].size === 'large' ? 3 : 0);

/**
 * How a page gets down to `count` pictures with every word kept: neighbours merge, the lightest first. One picture: the
 * page's biggest moment takes it all, or, when the words won't fit in one picture, it gets the page and the rest move to
 * a new one. Empty: it already has that many. Null: it has fewer (a new picture needs saying what it shows).
 */
export function fitEdits(doc: ComicDoc, page: Page, count: number, opts: StructureOptions): PlacedEdit[] | null {
  const n = page.panels.length;
  if (n === count) return [];
  if (count < 1 || n < count) return null;
  if (count === 1) {
    const star = page.panels.reduce((best, p, i) => (weight(page, i) > weight(page, best) ? i : best), 0);
    const make = (rest: 'merge' | 'new_page'): PlacedEdit => ({ do: 'make_splash', pageId: page.id, panelId: page.panels[star].id, rest });
    return [planPlaced(doc, [make('merge')], opts).ok ? make('merge') : make('new_page')];
  }
  let groups = page.panels.map((p, i) => ({ ids: [p.id], lines: p.lines.length, w: weight(page, i) }));
  while (groups.length > count) {
    let at = -1;
    for (let i = 0; i < groups.length - 1; i += 1) {
      if (groups[i].lines + groups[i + 1].lines > DOC_LIMITS.linesPerPanel) continue;
      if (at < 0 || groups[i].w + groups[i + 1].w < groups[at].w + groups[at + 1].w) at = i;
    }
    if (at < 0) return null;
    const joined = { ids: [...groups[at].ids, ...groups[at + 1].ids], lines: groups[at].lines + groups[at + 1].lines, w: groups[at].w + groups[at + 1].w };
    groups = [...groups.slice(0, at), joined, ...groups.slice(at + 2)];
  }
  return groups.filter((g) => g.ids.length > 1).map((g): PlacedEdit => ({ do: 'merge_panels', pageId: page.id, panelIds: g.ids }));
}

const NUMBERS: Record<string, number> = { one: 1, single: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const ONE_BIG = /\b(?:(?:one|a|single)\s+(?:big|large|huge|giant|full|full[- ]page|whole[- ]page|single)\s+(?:picture|image|panel|drawing|moment)|splash(?: page)?|full[- ]page (?:picture|image|panel|drawing)|one (?:picture|image|panel))\b/i;
const COUNT = /\b(one|two|three|four|five|six|seven|eight|[1-8])\s+(?:big |small |equal |wide |tall )?(?:panels?|pictures?|frames?|boxes)\b/i;
/** How many pictures the person's words ask a page to have ("one big picture", "in three panels"), or undefined. */
export const picturesAsked = (text: string | undefined): number | undefined => {
  if (!text) return undefined;
  if (ONE_BIG.test(text)) return 1;
  const m = COUNT.exec(text);
  return m ? NUMBERS[m[1].toLowerCase()] ?? Number(m[1]) : undefined;
};
