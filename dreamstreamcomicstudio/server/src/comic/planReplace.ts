// Writing the pages again, and bringing the old ones back (docs/features/comic-studio-v4.md § Writing again).
//
// Written pages are the person's: nothing writes them all again without their tap on a button that says what goes and
// what it costs (jobs.ts planPages holds that one guard), and the plan a new one replaces is kept, words only, so it can
// come back for free. This file is the reading behind both: what counts as writing the whole book again, which pages
// somebody took meanwhile, what is kept, and what bringing it back does to the comic. Pure: no I/O, no model.

import {
  emptyRender,
  findPage,
  isPageStale,
  newId,
  trashOf,
  versionsOf,
  type Character,
  type ComicDoc,
  type KeptPlan,
  type Page,
  type RenderState
} from '../../../shared/comic/doc.js';
import { stableStringify } from '../../../shared/comic/hash.js';
import { DOC_LIMITS } from '../../../shared/comic/limits.js';
import { applyOps, type DocOp } from '../../../shared/comic/ops.js';
import { priceMoved } from '../../../shared/comic/workPlan.js';
import { fitPlanToNow } from './planMerge.js';

const plural = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;
const busy = (r: RenderState): boolean => r.status === 'queued' || r.status === 'rendering';
const inOrder = (pages: readonly Page[]): Page[] => [...pages].sort((a, b) => a.n - b.n);
const listed = (ns: readonly number[]): string => (ns.length < 2 ? ns.join('') : `${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`);
/** "Page 2 is", "Pages 2 and 5 are" */
export const pagesWord = (pages: readonly Page[], verb: readonly [string, string]): string => {
  const ns = inOrder(pages).map((p) => p.n);
  return `${ns.length === 1 ? 'Page' : 'Pages'} ${listed(ns)} ${ns.length === 1 ? verb[0] : verb[1]}`;
};

// ── What a page holds ────────────────────────────────────────────────────────

/** A page with words of its own (a blank page added by hand has nothing to lose). */
export const isWritten = (p: Page): boolean => !!p.summary?.trim() || p.panels.some((x) => !!x.action?.trim() || x.lines.length > 0);

const showsOnlyLooks = (doc: Pick<ComicDoc, 'style'>, page: Page): boolean => {
  const own = versionsOf(page.render).map((v) => v.path);
  if (!own.length) return false;
  // The look in use counts too: its own option may be gone from the list by now.
  const looks = new Set([...doc.style.options.flatMap((o) => versionsOf(o.render).map((v) => v.path)), ...(doc.style.board ? [doc.style.board.path] : [])]);
  return own.every((path) => looks.has(path));
};

/**
 * Its only pictures are looks tried on it, and the book has no other: they stay in Look, so the page itself is still to
 * be drawn. Once another page is drawn, the look it shows is that page's picture in a book under way, kept like the rest.
 */
export const onlyLookPictures = (doc: Pick<ComicDoc, 'pages' | 'style'>, page: Page): boolean =>
  showsOnlyLooks(doc, page) && !doc.pages.some((p) => versionsOf(p.render).length > 0 && !showsOnlyLooks(doc, p));

/** A page with a picture of its own, now or before. */
export const isDrawnPage = (doc: Pick<ComicDoc, 'pages' | 'style'>, page: Page): boolean => versionsOf(page.render).length > 0 && !onlyLookPictures(doc, page);

// ── The one question ─────────────────────────────────────────────────────────

/**
 * Whether writing these pages (absent = all of them) writes the whole book again: every written page still to be drawn,
 * or every written page there is, more than one of them and at least half the book. Some pages of a book ("make page 2 a
 * splash", the last two of twelve) are not. `already`: pages rewritten earlier in the same reply, so two halves are a whole.
 */
export function rewritesBook(doc: Pick<ComicDoc, 'pages' | 'style'>, pageIds?: readonly string[], already: readonly string[] = []): boolean {
  const written = doc.pages.filter(isWritten);
  if (!written.length) return false;
  if (!pageIds) return true;
  const asked = new Set([...pageIds, ...already]);
  const hit = written.filter((p) => asked.has(p.id));
  const toDraw = written.filter((p) => !isDrawnPage(doc, p));
  return hit.length > 1 && hit.length * 2 >= written.length && (toDraw.length ? toDraw : written).every((p) => asked.has(p.id));
}

/** A yes to `usd`: a positive price was shown, and it has not grown past it since. */
export const saidYesTo = (quotedUsd: unknown, usd: number): boolean => typeof quotedUsd === 'number' && Number.isFinite(quotedUsd) && quotedUsd > 0 && !priceMoved(quotedUsd, usd);

/** A second press of a button that does not say what it was made for counts as the first one's this long. */
const SAME_TAP_MS = 3_000;

/** The pages that button was about are already replaced: a second tap, an old card, another tab. */
export const alreadyReplaced = (doc: Pick<ComicDoc, 'keptPlan'>, of: string | undefined, now: number): boolean =>
  of === undefined ? now - (doc.keptPlan?.at ?? 0) < SAME_TAP_MS : of !== (doc.keptPlan?.id ?? '');

/**
 * The words of the question and of its one button. `to`: the new length. `pageIds`: only those pages, in place.
 * `drawnStay`: the drawn pages are not part of it at all (another length for a comic that is partly drawn).
 */
export function writeAgainWords(doc: ComicDoc, to: number, how: { pageIds?: readonly string[]; drawnStay?: boolean } = {}): { label: string; text: string } {
  const pages = inOrder(doc.pages);
  const target = how.pageIds ? pages.filter((p) => how.pageIds!.includes(p.id)) : pages;
  const drawn = pages.filter((p) => isDrawnPage(doc, p));
  const some = target.length < pages.length;
  const kept = pages.length === 1 ? 'I keep the old one, so you can bring it back for free.' : 'I keep the old ones, so you can bring them back for free.';
  if (some) return { label: `Write ${plural(target.length, 'page')} again`, text: `This writes ${target.length} of your ${plural(pages.length, 'page')} again. ${kept}` };
  const label = to === pages.length ? (pages.length === 1 ? 'Write the page again' : 'Write the pages again') : `Write the pages again as ${plural(to, 'page')}`;
  if (how.drawnStay) {
    const rest = pages.filter((p) => !drawn.includes(p));
    return { label: `Make it ${plural(to, 'page')}`, text: `This writes ${pagesWord(rest, ['', '']).trim().toLowerCase()} again, so your comic is ${plural(to, 'page')}. ${pagesWord(drawn, ['stays', 'stay'])} exactly as drawn. ${kept}` };
  }
  const goes = to !== pages.length ? `This replaces the ${plural(pages.length, 'page')} you have.` : pages.length === 1 ? 'This writes your page again.' : `This writes all ${pages.length} pages again.`;
  const looks = pages.filter((p) => onlyLookPictures(doc, p));
  const art = drawn.length
    ? ` ${pagesWord(drawn, ['is', 'are'])} drawn. ${drawn.length === 1 ? 'It keeps its picture until you draw it again.' : 'They keep their pictures until you draw them again.'}`
    : looks.length
      ? ` ${pagesWord(looks, ['gets', 'get'])} drawn again with the new story.`
      : '';
  return { label, text: `${goes} ${kept}${art}` };
}

// ── While the writer works ───────────────────────────────────────────────────

/** Pages somebody took while the writer worked: being drawn now, or with a new picture since `read`. A look put on a
 *  page is no reason to keep its words. */
export function takenSince(read: Pick<ComicDoc, 'pages'>, now: ComicDoc): Set<string> {
  const was = new Map(read.pages.map((p) => [p.id, p]));
  return new Set(
    now.pages
      .filter((p) => {
        const before = was.get(p.id);
        if (!before) return false;
        if (busy(p.render)) return true;
        const had = new Set(versionsOf(before.render).map((v) => v.path));
        return !onlyLookPictures(now, p) && versionsOf(p.render).some((v) => !had.has(v.path));
      })
      .map((p) => p.id)
  );
}

// ── The plan that was replaced ───────────────────────────────────────────────

const wordsOfPerson = (c: Character): Character => ({ ...c, refs: [], sheet: emptyRender() });
const samePerson = (a: Character, b: Character): boolean => stableStringify(wordsOfPerson(a)) === stableStringify(wordsOfPerson(b));
const nameKey = (name: string): string => name.replace(/\s+/g, ' ').trim().toLowerCase();

/** A page as words: no picture, and nothing on it that is one (pins and doodles, an overlay's photo). */
const wordsOfPage = (p: Page): Page => {
  const { pins: _pins, guides: _guides, layers, ...rest } = p;
  const flat = layers?.filter((l) => !l.src?.path);
  return { ...rest, ...(flat?.length ? { layers: flat } : {}), render: emptyRender() };
};

/** The plan the comic has, as it is kept: words only. `came`: the people the plan that replaces it brought. */
export function keptPlanOf(doc: ComicDoc, o: { id: string; at: number; pages?: readonly Page[]; came?: readonly Character[] }): KeptPlan {
  const pages = inOrder(o.pages ?? doc.pages).map(wordsOfPage);
  const came = o.came ?? [];
  return {
    id: o.id,
    at: o.at,
    pageCount: pages.length,
    ...(doc.format.storyShape ? { storyShape: doc.format.storyShape } : {}),
    ...(doc.planInputHash ? { planInputHash: doc.planInputHash } : {}),
    castAdded: came.map((c) => c.id),
    ...(came.length ? { cast: came.map(wordsOfPerson) } : {}),
    pages
  };
}

/** "This replaced your 12-page plan. I kept it." and the free way back. */
export const replacedLine = (kept: Pick<KeptPlan, 'pageCount'>, now: number): string =>
  kept.pageCount === now ? 'I kept the pages from before.' : `This replaced your ${kept.pageCount}-page plan. I kept it.`;
export const bringBackLabel = (kept: Pick<KeptPlan, 'pageCount'>, now: number): string =>
  kept.pageCount === now ? 'Bring back the pages from before' : `Bring back the ${kept.pageCount}-page plan`;

/** A page under fresh ids (its panels and lines too, and everything on it that points at them). */
const freshCopy = (doc: ComicDoc, page: Page): Page => {
  const id = newId('pg');
  const copy = findPage(applyOps({ ...doc, pages: [page] }, [{ op: 'page_duplicate', id: page.id, newId: id }], doc.updatedAt), id);
  return copy ? { ...copy, n: page.n } : { ...page, id };
};

export interface Restored {
  ops: DocOp[];
  /** The plan that was put away for it. */
  kept: KeptPlan;
  /** Page numbers whose pictures belong to the other plan: they are in Media, Deleted. */
  toDeleted: number[];
}

/**
 * Bring the kept plan back, and keep the one the comic has in its place. A picture that was on a page when its plan was
 * put away (or that still shows those very words) is on it again; one drawn for the other plan moves to Media, Deleted,
 * and its page comes back under a new id, so no picture is ever shown under another story's words. People who came only
 * with the other plan leave with it when nobody touched them; the ones who left come back. Nothing is written or drawn.
 */
export function restorePlanOps(doc: ComicDoc, kept: KeptPlan, o: { id: string; at: number }): Restored {
  const used = new Set(kept.pages.flatMap((p) => p.panels.flatMap((x) => [...x.castIds, ...x.lines.map((l) => l.speakerId)])));
  const asKept = new Map((kept.cast ?? []).map((c) => [c.id, c]));
  const leaving = doc.cast.filter((c) => {
    const came = asKept.get(c.id);
    return kept.castAdded.includes(c.id) && !!came && !used.has(c.id) && !c.refs.length && !busy(c.sheet) && !versionsOf(c.sheet).length && samePerson(c, came);
  });
  const names = new Set(doc.cast.map((c) => nameKey(c.name)));
  const back = (kept.cast ?? []).filter((c) => !kept.castAdded.includes(c.id) && !doc.cast.some((d) => d.id === c.id) && !names.has(nameKey(c.name)));
  const castOps: DocOp[] = [
    ...leaving.map((c): DocOp => ({ op: 'character_remove', id: c.id })),
    ...back.map((c): DocOp => ({ op: 'character', id: c.id, patch: wordsOfPerson(c) }))
  ];
  const shape = kept.storyShape as ComicDoc['format']['storyShape'];
  const peopled = applyOps(doc, castOps, doc.updatedAt);
  const words = fitPlanToNow(peopled, { pages: kept.pages, newCast: [] }).pages;
  const staged: ComicDoc = { ...peopled, format: { ...peopled.format, pageCount: words.length, storyShape: shape }, pages: words };
  const inTrash = new Map(trashOf(doc).map((t) => [t.page.id, t.page]));
  /** The page as it was drawn, when that picture belongs to these words. */
  const itsPicture = (page: Page, was: Page | undefined): Page | null => {
    const r = was?.render;
    if (!was || !r?.asset || busy(r) || onlyLookPictures(doc, was)) return null;
    const drawn: Page = { ...page, render: r, ...(was.layers ? { layers: was.layers } : {}), ...(was.pins ? { pins: was.pins } : {}), ...(was.guides ? { guides: was.guides } : {}) };
    const shown = { ...staged, pages: staged.pages.map((p) => (p.id === page.id ? drawn : p)) };
    return r.asset.at <= kept.at || (r.status === 'ready' && !!r.specHash && !isPageStale(shown, drawn)) ? drawn : null;
  };
  const stays = new Set<string>();
  const fromTrash: string[] = [];
  const pages = words.map((page): Page => {
    const now = findPage(doc, page.id);
    const onPage = itsPicture(page, now);
    if (onPage) {
      stays.add(page.id);
      return onPage;
    }
    const deleted = now ? null : itsPicture(page, inTrash.get(page.id));
    if (deleted && words.length + fromTrash.length < DOC_LIMITS.pages) {
      fromTrash.push(page.id);
      return deleted;
    }
    const bare: Page = { ...page, balloons: [] };
    return (now && versionsOf(now.render).length) || inTrash.has(page.id) ? freshCopy(staged, bare) : bare;
  });
  const gone = inOrder(doc.pages).filter((p) => isDrawnPage(doc, p) && !stays.has(p.id));
  // Whoever leaves now comes back with the plan put away; whoever came back leaves again with this one.
  const swapped: KeptPlan = {
    ...keptPlanOf(doc, { id: o.id, at: o.at, came: back }),
    ...(back.length + leaving.length ? { cast: [...back, ...leaving].map(wordsOfPerson) } : {})
  };
  return {
    ops: [
      ...castOps,
      ...gone.map((p): DocOp => ({ op: 'page_delete', id: p.id, deletedAt: o.at })),
      // Out of Deleted and onto its page: the list below puts it where it goes.
      ...fromTrash.map((id): DocOp => ({ op: 'page_restore', id })),
      { op: 'pages', pages },
      { op: 'format', patch: { pageCount: pages.length, ...(shape !== doc.format.storyShape ? { storyShape: shape ?? (null as never) } : {}) } },
      { op: 'plan_status', status: 'draft' },
      { op: 'kept_plan', plan: swapped },
      { op: 'plan_input_hash', hash: kept.planInputHash ?? null }
    ],
    kept: swapped,
    toDeleted: gone.map((p) => p.n)
  };
}
