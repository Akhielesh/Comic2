// The page doctor (docs/features/comic-studio-v4.md § What the Director would change): it reads the pages the way an
// editor does and says what it would change, most worthwhile first. Free and deterministic: no model reads anything, and
// every idea it can show as pages carries the exact edits Apply makes, already checked by the planner (structure/edit.ts).
//
// An idea names a page and a reason that is true of that page. One the person set aside stays away until those pages
// change (settings.notes, noteQuiet.ts).

import type { ComicDoc, Page, ShotType } from '../doc.js';
import { boxArea, fitState, hardFitLimit, needMeter, panelFit } from '../density.js';
import { isDrawingNow } from '../composition/choose.js';
import { drawnLayoutBoxes } from '../pageGeometry.js';
import { applyOps } from '../ops.js';
import { ideaNoteHash, ideaNoteKey, listWords, type IdeaRow, type IdeasCard } from '../structure/card.js';
import { planPlaced, type PlacedEdit, type StructureOptions } from '../structure/edit.js';
import { fitEdits, layoutTakes, rowShape } from '../structure/layouts.js';
import { stampsOf } from '../structure/stamp.js';
import { plainView, structureViews } from '../structure/views.js';

export type IdeaKind = 'crowded_words' | 'same_layout' | 'no_splash' | 'busy_climax' | 'same_shots' | 'missing_character' | 'open_ending' | 'no_quiet_page';

export interface Idea extends IdeaRow {
  kind: IdeaKind;
  pageIds: string[];
  /** What Apply costs: nothing, a chat turn, or drawing a page again. */
  cost: 'free' | 'chat' | 'drawing';
  /** Higher is more worth saying. */
  score: number;
}

const PAGES_FOR_SPLASH = 6;
const PAGES_FOR_QUIET = 8;
const SAME_RUN = 3;
const PANELS_FOR_SHOTS = 8;
const MID_SHARE = 0.6;
const MID_SHOTS: ReadonlySet<ShotType> = new Set<ShotType>(['medium']);

const withPanels = (doc: ComicDoc): Page[] => [...doc.pages].sort((a, b) => a.n - b.n).filter((p) => p.panels.length > 0);
const drawn = (page: Page): boolean => !!page.render?.asset?.path;
const isBig = (page: Page): boolean => page.panels.length === 1 || page.panels.some((p) => p.size === 'splash');
const wordsOn = (page: Page): number => page.panels.reduce((sum, p) => sum + p.lines.reduce((s, l) => s + (l.text.match(/\S+/g) ?? []).length, 0), 0);
/** The person chose how this page looks: an idea never tells them to change it for variety. */
const theirs = (page: Page): boolean => page.composition?.by === 'person';

/** The page the story turns on: the one planned as its climax, else about four fifths of the way in. */
export const climaxPage = (doc: ComicDoc): Page | undefined => {
  const pages = withPanels(doc);
  for (const beat of ['climax', 'reveal'] as const) {
    const named = [...pages].reverse().find((p) => p.composition?.beat === beat);
    if (named) return named;
  }
  return pages.length >= 4 ? pages[Math.min(pages.length - 2, Math.round(pages.length * 0.8) - 1)] : undefined;
};

interface Draft {
  kind: IdeaKind;
  page: Page;
  /** Every page the reason is about (Not now lasts until one of them changes). */
  about?: Page[];
  title: string;
  why: string;
  edits?: PlacedEdit[] | null;
  say?: string;
  score: number;
}

/** A book of rows and gutters: a strip, a webtoon and a picture book have their own rhythm. */
const isPaged = (doc: ComicDoc): boolean => doc.format.kind !== 'storybook' && doc.format.kind !== 'strip' && doc.format.kind !== 'webtoon';

function sameLayout(doc: ComicDoc, pages: Page[], opts: StructureOptions): Draft | null {
  const shapes = pages.map((p) => rowShape(plainView(doc, p)));
  let best: Page[] = [];
  for (let i = 0; i < pages.length; ) {
    let j = i + 1;
    while (j < pages.length && shapes[j] === shapes[i]) j += 1;
    if (j - i > best.length && pages[i].panels.length > 1) best = pages.slice(i, j);
    i = j;
  }
  if (best.length < SAME_RUN) return null;
  // The middle of the run, a page with no drawing first: that one changes free.
  const open = best.slice(1, -1).filter((p) => !theirs(p) && !isDrawingNow(p));
  const page = open.find((p) => !drawn(p)) ?? open[Math.floor(open.length / 2)];
  const [take] = page ? layoutTakes(doc, page, 1, opts) : [];
  if (!page || !take) return null;
  const run = best.length <= 4 ? `Pages ${listWords(best.map((p) => p.n))}` : `Pages ${best[0].n} to ${best[best.length - 1].n}`;
  return { kind: 'same_layout', page, about: best, title: `Give page ${page.n} its own shape`, why: `${run} are laid out the same, so the eye stops noticing them.`, edits: take.edits, score: 70 + best.length * 3 };
}

function noSplash(doc: ComicDoc, pages: Page[], opts: StructureOptions): Draft | null {
  if (pages.length < PAGES_FOR_SPLASH || pages.some(isBig)) return null;
  const page = climaxPage(doc);
  if (!page || isDrawingNow(page)) return null;
  return {
    kind: 'no_splash',
    page,
    title: `One big picture on page ${page.n}`,
    why: `${pages.length} pages and no full-page moment yet. This is where the story turns, so it has earned one.`,
    edits: fitEdits(doc, page, 1, opts),
    score: 80
  };
}

function busyClimax(doc: ComicDoc, pages: Page[], opts: StructureOptions): Draft | null {
  const page = climaxPage(doc);
  if (!page || isDrawingNow(page) || theirs(page) || page.panels.length < 4) return null;
  const at = pages.indexOf(page);
  const near = [pages[at - 1], pages[at + 1]].filter(Boolean);
  if (!near.length || !near.every((p) => page.panels.length >= p.panels.length)) return null;
  const count = page.panels.length > 5 ? 4 : page.panels.length - 1;
  return {
    kind: 'busy_climax',
    page,
    title: `Slow down for the big moment on page ${page.n}`,
    why: `It has ${page.panels.length} panels, as many as the pages around it. Fewer, bigger pictures make it land.`,
    edits: fitEdits(doc, page, count, opts),
    score: 74
  };
}

function crowdedWords(doc: ComicDoc, pages: Page[], opts: StructureOptions): Draft | null {
  const meter = needMeter(doc);
  const hard = hardFitLimit(doc);
  let worst: { page: Page; n: number; fit: number; state: string } | null = null;
  for (const page of pages) {
    if (isDrawingNow(page)) continue;
    const boxes = drawnLayoutBoxes(doc, page);
    page.panels.forEach((panel, i) => {
      const fit = panelFit(meter.panel(panel.lines, boxes[i]), boxArea(boxes[i]));
      if (fitState(fit, hard) === 'overfull' && (!worst || fit > worst.fit)) worst = { page, n: panel.n, fit, state: 'overfull' };
    });
  }
  const w = worst as { page: Page; n: number } | null;
  if (!w) return null;
  const { page, n } = w;
  const title = `Give the words on page ${page.n} more room`;
  const why = `Panel ${n} would be mostly balloons.`;
  if (page.panels.length >= 4) {
    const cut = page.panels[Math.ceil(page.panels.length / 2)];
    return { kind: 'crowded_words', page, title, why: `${why} Two pages give everyone room to talk.`, edits: [{ do: 'split_page', pageId: page.id, panelId: cut.id }], say: `Trim the words on page ${page.n} so they fit, and keep the best line.`, score: 90 };
  }
  return { kind: 'crowded_words', page, title, why: `${why} Shorter lines read faster and leave the picture visible.`, say: `Trim the words on page ${page.n} so they fit, and keep the best line.`, score: 90 };
}

function sameShots(pages: Page[]): Draft | null {
  const panels = pages.flatMap((p) => p.panels.map((panel) => ({ p, panel })));
  if (panels.length < PANELS_FOR_SHOTS) return null;
  const mid = panels.filter(({ panel }) => MID_SHOTS.has(panel.shot));
  if (mid.length / panels.length <= MID_SHARE) return null;
  const count = (page: Page) => mid.filter((m) => m.p === page).length;
  // A page still to draw with the most of them: the camera there is free to move.
  const page = [...pages].filter((p) => !isDrawingNow(p)).sort((a, b) => Number(drawn(a)) - Number(drawn(b)) || count(b) - count(a) || a.n - b.n)[0];
  if (!page || !count(page)) return null;
  return {
    kind: 'same_shots',
    page,
    about: pages,
    title: `Move the camera on page ${page.n}`,
    why: `${mid.length} of the ${panels.length} panels are seen from the same middle distance. A wide view and a close face would change the pace.`,
    say: `On page ${page.n}, open with a wide shot and come in close on the face that matters most. Leave the words as they are.`,
    score: 58
  };
}

function missingCharacter(doc: ComicDoc, pages: Page[]): Draft | null {
  if (pages.length < 4) return null;
  let best: { name: string; first: number; last: Page; gap: number } | null = null;
  for (const c of doc.cast) {
    const on = pages.map((p, i) => ({ i, there: p.panels.some((x) => x.castIds.includes(c.id) || x.lines.some((l) => l.speakerId === c.id)) })).filter((x) => x.there);
    // Someone who matters: in at least two pages, then gone to the end.
    if (on.length < 2 || !c.name) continue;
    const last = on[on.length - 1].i;
    const gap = pages.length - 1 - last;
    if (gap * 2 >= pages.length && (!best || gap > best.gap)) best = { name: c.name, first: on[0].i, last: pages[last], gap };
  }
  if (!best) return null;
  const end = pages[pages.length - 1];
  return {
    kind: 'missing_character',
    page: end,
    about: pages.slice(pages.indexOf(best.last)),
    title: `Bring ${best.name} back before the end`,
    why: `${best.name} is last seen on page ${best.last.n}, and the story never says what became of them.`,
    say: `Bring ${best.name} back before the end: ${best.name} is last seen on page ${best.last.n}. Give them a small moment on page ${end.n} and keep the ending.`,
    score: 64
  };
}

const TO_BE_CONTINUED = /\b(?:to be continued|next (?:time|issue|chapter)|the end|fin|end of (?:part|chapter|issue))\b/i;
function openEnding(doc: ComicDoc, pages: Page[]): Draft | null {
  if (pages.length < 3) return null;
  const page = pages[pages.length - 1];
  const lines = page.panels.flatMap((p) => p.lines.map((l) => l.text.trim())).filter(Boolean);
  if (lines.some((t) => TO_BE_CONTINUED.test(t)) || TO_BE_CONTINUED.test(page.turnHook ?? '') || TO_BE_CONTINUED.test(doc.brief?.logline ?? '')) return null;
  const last = lines[lines.length - 1] ?? '';
  const trails = /(?:\.{3}|\u2026|-|\u2013|\u2014)["\u201d\u2019')]*$/.test(last);
  if (!trails && !page.turnHook?.trim()) return null;
  return {
    kind: 'open_ending',
    page,
    title: 'Give the story one last beat',
    why: trails ? `Page ${page.n} stops in the middle of a line, and there is no page after it.` : `Page ${page.n} ends on something about to happen, and there is no page after it.`,
    say: `Page ${page.n} ends mid-scene. Give the story a last beat that closes it: change the end of page ${page.n}, or add one short page.`,
    score: 78
  };
}

function noQuietPage(doc: ComicDoc, pages: Page[], opts: StructureOptions): Draft | null {
  if (pages.length < PAGES_FOR_QUIET || pages.some((p) => p.panels.length <= 2 || wordsOn(p) === 0)) return null;
  const climax = climaxPage(doc);
  const page = pages
    .slice(1, -1)
    .filter((p) => p !== climax && !theirs(p) && !isDrawingNow(p))
    .sort((a, b) => Number(drawn(a)) - Number(drawn(b)) || wordsOn(a) - wordsOn(b) || a.n - b.n)[0];
  if (!page) return null;
  return { kind: 'no_quiet_page', page, about: pages, title: `Let page ${page.n} breathe`, why: `All ${pages.length} pages are busy. One quiet page makes the loud ones louder.`, edits: fitEdits(doc, page, 2, opts), score: 60 };
}

/**
 * What the doctor would change, most worthwhile first. An idea whose edits the planner refuses is dropped, unless the
 * Director can do it in words. `all`: also the ones the person set aside.
 */
export function pageDoctor(doc: ComicDoc, opts: StructureOptions & { all?: boolean }): Idea[] {
  if (doc.handmade) return [];
  const pages = withPanels(doc);
  if (!pages.length) return [];
  const paged = isPaged(doc);
  const drafts = [
    crowdedWords(doc, pages, opts),
    paged ? noSplash(doc, pages, opts) : null,
    openEnding(doc, pages),
    paged ? busyClimax(doc, pages, opts) : null,
    paged ? sameLayout(doc, pages, opts) : null,
    missingCharacter(doc, pages),
    paged ? noQuietPage(doc, pages, opts) : null,
    sameShots(pages)
  ].filter((d): d is Draft => !!d);
  const out: Idea[] = [];
  for (const d of drafts) {
    const plan = d.edits?.length ? planPlaced(doc, d.edits, opts) : null;
    const works = plan?.ok ? plan : null;
    if (!works && !d.say) continue;
    const about = [...new Set([d.page, ...(d.about ?? [])])];
    const idea: Idea = {
      id: `${d.kind}:${d.page.id}`,
      kind: d.kind,
      title: d.title,
      why: d.why,
      stamps: stampsOf(doc, about.map((p) => p.id)),
      pageIds: about.map((p) => p.id),
      cost: works ? (works.art.length ? 'drawing' : 'free') : 'chat',
      // A page that would have to be drawn again comes after one that is free to change.
      score: d.score - (works?.art.length ? 25 : 0)
    };
    if (works) {
      const views = structureViews(doc, applyOps(doc, works.ops), works);
      idea.edits = d.edits!;
      idea.before = views.before;
      idea.after = views.after;
    } else idea.say = d.say!;
    if (!opts.all && doc.settings?.notes?.snoozed?.[ideaNoteKey(idea)] === ideaNoteHash(idea)) continue;
    out.push(idea);
  }
  return out.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

/** How every idea's name starts: a name reads as something to ask for, because its chip is sent as the person's words. */
export const IDEA_TITLE_RE = /^(?:give page \d+ its own|one big picture on|slow down for the big|give the words on|move the camera on|bring .{1,60} back before|give the story one|let page \d+ breathe)/i;

/** What the plan card says already: it marks every panel too full for its words and holds that page back. */
export const PLAN_CARD_SAYS: ReadonlySet<IdeaKind> = new Set<IdeaKind>(['crowded_words']);

/** At most this many on one card; a young creator hears one at a time. `skip`: kinds something beside it already says. */
export const ideasFor = (doc: ComicDoc, opts: StructureOptions, voice?: string, skip?: ReadonlySet<IdeaKind>): Idea[] => {
  const max = voice === 'young' ? 1 : 3;
  const seen = new Set<string>();
  // One idea a page: two for the same page would undo each other.
  return pageDoctor(doc, opts)
    .filter((i) => {
      if (skip?.has(i.kind)) return false;
      const page = i.id.slice(i.id.indexOf(':') + 1);
      return seen.has(page) ? false : (seen.add(page), true);
    })
    .slice(0, max);
};

export const ideasCard = (id: string, ideas: readonly Idea[]): IdeasCard | null =>
  ideas.length
    ? {
        type: 'ideas',
        id,
        ideas: ideas.map(({ id: ideaId, title, why, stamps, edits, say, before, after }) => ({
          id: ideaId,
          title,
          why,
          stamps,
          ...(edits ? { edits } : {}),
          ...(say ? { say } : {}),
          ...(before ? { before } : {}),
          ...(after ? { after } : {})
        }))
      }
    : null;

/** "What would you change?", "any ideas?", "what do you think?": the person asks for the Director's own view. */
export const IDEAS_ASK_RE =
  /\b(?:what (?:would|should|could) (?:you|we|i) (?:change|improve|fix|do differently)|what(?:'s| is) (?:missing|weak|not working|wrong with (?:it|this|my (?:comic|book|story)))|(?:any|got any|give me(?: some| your)?|have you(?: got)?(?: any)?|your) (?:ideas?|suggestions?|notes|thoughts|feedback)|what do you think(?: of (?:it|this|my (?:comic|book|story|pages?)|the (?:comic|book|story|plan|pages?)))?\s*(?=\?|$)|how (?:can|could|do) (?:we|i|you) (?:make it better|improve (?:it|this))|(?:be my|as an?) editor|critique (?:it|this|my))(?![A-Za-z])/i;
