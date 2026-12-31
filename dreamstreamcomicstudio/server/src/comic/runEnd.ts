// How a drawing run ends in the chat (docs/features/comic-studio-v4.md § One calm reply): its words, the pages it points
// at and its chips. One story per run: the message that said the run started becomes its result, with the pictures on
// one card, what it cost in one sentence, and one next step. Pure: jobs.ts finishProgress commits what this returns.

import { isPageStale, renderTargetKey, type Card, type ComicDoc, type Msg, type NextStep, type RenderTarget } from '../../../shared/comic/doc.js';
import { FIX_A_PAGE, fixStepOf, isBlockingCard, isOwnNoteStep, KEEP_IT, REVIEW_MY_COMIC } from '../../../shared/comic/chipPolicy.js';
import { DOC_LIMITS } from '../../../shared/comic/limits.js';
import type { PageReason } from '../../../shared/comic/pageStep.js';
import { saysAlready } from '../../../shared/comic/replyShape.js';
import type { CostFormatter } from './costText.js';
import { withoutStudioLine } from './voice/lines/index.js';

type RendersCard = Extract<Card, { type: 'renders' }>;
/** Pages of a run the person should look at (RendersCard.attention). */
export type Attention = NonNullable<RendersCard['attention']>[number];

// ── Words ────────────────────────────────────────────────────────────────────

/** Page ranges as a sentence says them: "pages 1–6" → "pages 1 to 6", "pages 2–3" → "pages 2 and 3" (cards keep the short form). */
export const saidRanges = (s: string): string => s.replace(/(\d+)\s?–\s?(\d+)/g, (_m, a: string, b: string) => `${a} ${Number(b) - Number(a) === 1 ? 'and' : 'to'} ${b}`);

/** What something cost, after it was spent, in this person's own cost words. '' when nothing was. */
export function costSentence(cost: CostFormatter, usd: number): string {
  if (!(Number.isFinite(usd) && usd > 0)) return '';
  const words = cost(usd).trim().replace(/^≈\s*/, 'about ').replace(/^<\s*/, 'less than ');
  return `That ${cost.governed ? 'took' : 'cost'} ${words}.`;
}

const listed = (items: readonly (string | number)[]): string =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** Three or more pages in a row as "1 to 5". */
const inRanges = (pages: readonly number[]): string[] => {
  const out: string[] = [];
  for (let i = 0; i < pages.length; i += 1) {
    let j = i;
    while (pages[j + 1] === pages[j] + 1) j += 1;
    if (j - i < 2) out.push(String(pages[i]));
    else {
      out.push(`${pages[i]} to ${pages[j]}`);
      i = j;
    }
  }
  return out;
};

const ended = (s: string): string => (/[.!?…]$/u.test(s) ? s : `${s}.`);

/** A reason longer than this is read on the page itself, never in the sentence that ends a run. */
const REASON_MAX = 160;

/**
 * Which pages of a run are worth a look, and why ('' for none): "Have a look at page 7: the boat has nobody steering it."
 * The reason is the page's own stored note (chipPolicy.ts pageFault); of several pages the most serious one says its own,
 * except the first of them: the pictures below open on that one, with its reason right under it.
 * Without one the plain sentence stays.
 */
export function lookSentence(ns: readonly number[], reasonOf: (n: number) => Pick<PageReason, 'text' | 'major'> | null = () => null): string {
  const pages = [...new Set(ns)].sort((a, b) => a - b);
  if (!pages.length) return '';
  const why = pages.flatMap((n) => {
    const reason = reasonOf(n);
    return reason?.text && reason.text.length <= REASON_MAX ? [{ n, ...reason }] : [];
  });
  const first = why.find((r) => r.major) ?? why[0];
  if (first && pages.length === 1) return `Have a look at page ${first.n}: ${ended(first.text)}`;
  if (first) return `Have a look at ${pages.length > 6 ? `the ${pages.length} marked pages` : `pages ${listed(pages)}`}.${first.n === pages[0] ? '' : ` Page ${first.n}: ${ended(first.text)}`}`;
  if (pages.length > 6) return `Have a look at the ${pages.length} marked pages: they came out differently from the plan.`;
  return pages.length === 1
    ? `Have a look at page ${pages[0]}: it came out differently from the plan.`
    : `Have a look at pages ${listed(pages)}: they came out differently from the plan.`;
}

/** The pages whose check could not read the drawing ('' for none): nothing is claimed about them, and they are worth a look. */
export function uncheckedSentence(ns: readonly number[]): string {
  const pages = [...new Set(ns)].sort((a, b) => a - b);
  if (!pages.length) return '';
  // Nothing marks them on the pictures, so every one is named: "pages 1 to 5, 8 and 11".
  return `I couldn't check ${pages.length === 1 ? `page ${pages[0]}` : `pages ${listed(inRanges(pages))}`}, so have a look at ${pages.length === 1 ? 'it' : 'them'} yourself.`;
}

/** The line a progress message opens with. True however the run ends, so a restart in the middle never leaves a lie. */
export const startedLine = (label: string, price: string): string => {
  const what = /^[A-Z][a-z]+ing\b/.test(label) ? `I started ${label[0].toLowerCase()}${label.slice(1)}` : label;
  return `${saidRanges(what)} (${price}). You can keep talking.`;
};

/** What the message that started a run says once the result had to go below it. */
export const pointerLine = (drew: boolean): string => (drew ? 'Drawn. The pictures are below.' : 'That run ended. What happened is below.');

// ── The message that becomes the result ──────────────────────────────────────

/**
 * The Director's reply that holds this run's card, turned into the run's result: its own words (without the studio's
 * "Drawing … now", which is over), then what happened, the pictures and the next step. Only while it is the newest
 * message and asks nothing; null means the result needs a message of its own.
 * `onlyIfSaid`: something in the run needs saying (a failure, a notice). It is said here only when the reply says those
 * very words already (the run failed before the reply was written), so nobody reads the same bad news twice.
 */
export function resultInReply(
  doc: ComicDoc,
  cardId: string,
  result: { text: string; card: Card; steps: readonly NextStep[]; now: number; notices?: readonly Card[]; onlyIfSaid?: boolean }
): Msg | null {
  const last = doc.conversation[doc.conversation.length - 1];
  if (!last || last.role !== 'assistant' || !last.cards?.some((c) => c.id === cardId)) return null;
  if (last.cards.some((c) => isBlockingCard(c, doc))) return null;
  const said = saysAlready([last.text, last.more].filter(Boolean).join(' '), result.text);
  if (result.onlyIfSaid && !said) return null;
  const notes = (last.nextSteps ?? []).filter(isOwnNoteStep);
  const steps = [...notes, ...result.steps].slice(0, DOC_LIMITS.nextSteps);
  const { suggestions: _old, nextSteps: _steps, ...rest } = last;
  return {
    ...rest,
    text: [withoutStudioLine('drawing_now', last.text), said ? '' : result.text].filter(Boolean).join('\n\n'),
    at: result.now,
    cards: [...last.cards.map((c) => (c.id === cardId ? result.card : c)), ...(result.notices ?? [])],
    ...(steps.length ? { nextSteps: steps, suggestions: steps.map((s) => s.label) } : {})
  };
}

// ── One approval, one message ────────────────────────────────────────────────

/**
 * The message the same approval already posted (its steps carry the time it was confirmed, Msg.runAt), while it is still
 * the newest one. The next step, and the line that closes the plan, go on in it: a book approved once is told once.
 */
export function runMessage(doc: Pick<ComicDoc, 'conversation'>, runAt: number | undefined): Msg | null {
  const last = doc.conversation[doc.conversation.length - 1];
  return typeof runAt === 'number' && Number.isFinite(runAt) && last?.role === 'assistant' && last.runAt === runAt && !!last.cards?.some((c) => c.type === 'renders') ? last : null;
}

const DRAWN_RE = /^(?!No\b)[^:]*\b(?:is|are) drawn(?: again)?\.$/;
const RUN_COST_RE = /^That (?:took|cost) .+\.$/;
/**
 * A finished book's message, told once: the Director's own words, then the closing line ("Your comic is finished. It cost
 * about $1.30 in all."), then what is worth knowing about the pages (one to look at, one that came back free). What each
 * step along the way said ("All 12 pages are drawn. That cost about $1.10.") gives way to that line.
 */
export function finishedStory(told: string, closing: string): string {
  const words: string[] = [];
  const notes: string[] = [];
  for (const part of told.split(/\n{2,}/)) {
    const said = part.split(/(?<=[.!?])\s+/);
    if (said.some((s) => DRAWN_RE.test(s))) notes.push(said.filter((s) => !DRAWN_RE.test(s) && !RUN_COST_RE.test(s)).join(' '));
    else words.push(part);
  }
  return [...words, closing, ...notes].filter((p) => p.trim()).join('\n\n');
}

/** What a plan's next step takes over from the step before it: its words, and its page and cover pictures. */
export interface CarriedRun {
  id: string;
  text: string;
  targets: RenderTarget[];
  since?: number;
  attention: Attention[];
}
/** A chip that only opens something the comic has: the next step's own chips take its place, and nothing is lost. */
const onlyOpens = (s: NextStep): boolean => !s.action && !s.say && !!s.client && ['open_reader', 'open_tab', 'open_share', 'show_book', 'new_comic'].includes(s.client.type);

/** Only from a step that went well: a failure, a card that asks something, or a chip that does something, keeps its own
 *  message. */
export function carriedRun(doc: Pick<ComicDoc, 'conversation'>, runAt: number | undefined, next: readonly RenderTarget[]): CarriedRun | null {
  const msg = runMessage(doc, runAt);
  if (!msg || !(msg.nextSteps ?? []).every(onlyOpens) || !msg.cards!.every((c) => c.type === 'renders' && (c.attention ?? []).every((a) => a.why === 'layout'))) return null;
  const card = msg.cards![msg.cards!.length - 1] as RendersCard;
  const again = new Set(next.map(renderTargetKey));
  const targets = (card.targets || []).filter((t) => (t.kind === 'page' || t.kind === 'cover') && !again.has(renderTargetKey(t)));
  const attention = (card.attention ?? []).filter((a) => targets.some((t) => t.kind === 'page' && t.id === a.pageId));
  return { id: msg.id, text: msg.text, targets, attention, ...(targets.length && typeof card.since === 'number' ? { since: card.since } : {}) };
}

// ── Chips ────────────────────────────────────────────────────────────────────

const allDrawn = (doc: ComicDoc): boolean =>
  doc.pages.length > 0 &&
  doc.pages.every((p) => {
    if (p.render.status !== 'ready' || !p.render.asset) return false;
    try {
      return !isPageStale(doc, p);
    } catch {
      return true;
    }
  });

const sameLabel = (a: NextStep, b: NextStep): boolean => a.label.toLowerCase() === b.label.toLowerCase();

/**
 * The chips after a run drew pages: once every page is drawn, one next step (the cover, else reading it) and "Fix a
 * page" as the quiet other, or "Review my comic" once the book is finished and its checks noted something; the rest
 * follow behind the cap. While pages are left, the steps stay as they are.
 */
export function afterDrawingSteps(doc: ComicDoc, own: readonly NextStep[]): NextStep[] {
  if (!allDrawn(doc)) return [...own];
  const main = own.find((s) => s.action?.type === 'render_cover') ?? own.find((s) => s.client?.type === 'open_reader') ?? own[0];
  const fix = fixStepOf(doc);
  if (!main) return [fix];
  return [main, fix, ...own.filter((s) => s !== main && !sameLabel(s, FIX_A_PAGE) && !sameLabel(s, REVIEW_MY_COMIC))];
}

/** The chips after one picture was drawn again: keep it (free), or try again (with its price; an edit goes back, free).
 *  The comic's own next steps wait behind them; the chat brings them up once the picture is kept. */
export const afterRedrawSteps = (other: NextStep | null, own: readonly NextStep[]): NextStep[] => [KEEP_IT, ...(other ? [other] : []), ...own];

/** One page, character picture, place picture or cover that already had a picture and was drawn again. */
export const isSingleRedraw = (jobs: readonly { target: RenderTarget; prev: { hasAsset: boolean } }[]): boolean =>
  jobs.length === 1 && jobs[0].prev.hasAsset && jobs[0].target.kind !== 'style_option';
