// Software-first intents (contract §12.8, softwarefirst.md §1.8, director.md §3.10).
//
// routeIntent: read-only requests the stream route answers BEFORE the director, for $0 and with
// no model call — "show me the pages", "how many panels?", "what's left / how much will it
// cost?", "generate all pages" when every page is already drawn and current (the owner's
// real session redrew a ready page for that sentence), and "publish it" / "share it" (the
// Publish card, or the Share card once the link is live; the card never publishes by itself).
// Anything it is not sure about returns null and goes to the director. Narrow, whole-message
// English patterns only. "talk simpler" / "more detail" / "talk normally" (voiceIntent, simple-creation.md § Saying it)
// set this comic's voice, also before any page exists.
//
// parseIntent: phase-2 structural edits (flag COMIC_FAST_INTENTS, wired by the route in wave 2):
// "swap pages 2 and 3", "delete page 4", "make the shouts red" → one FREE tool call with its args.
//
// dialogueFastIntent: the dialogue fast path (agent-editor plan §3 B3, flag COMIC_DIALOGUE_FAST → caps.dialogueFast):
// "make it a whisper" with a balloon selected is applied by the deterministic dialogue engine, with no model call, and
// answered with its own sentence and an Undo chip. Anything less than certain goes to the director.

import { isPageStale, isTargetStale, newId, totalPanels, type Card, type ComicDoc, type LineKind, type NextStep } from '../../../shared/comic/doc.js';
import { dialogueFastOn } from '../../../shared/comic/capabilities.js';
import { dialogueFastPath } from '../../../shared/comic/dialogue/index.js';
import type { StudioFocus } from '../../../shared/comic/events.js';
import { DOC_LIMITS } from '../../../shared/comic/limits.js';
import type { DocOp } from '../../../shared/comic/ops.js';
import { formatUsd } from '../../../shared/comic/models.js';
import { coverNeedsDraw, pageTargets, quoteRenderPages, unitPrice } from '../../../shared/comic/plan.js';
import { costFormatter, type CostFormatter } from './costText.js';
import { drawnBookLine, joinList, nothingNextSteps } from './replies.js';
import { drawnPages } from './publication/snapshot.js';
import { breakdownCardFor } from './tools/breakdown.js';
import { sanitizeLetteringOps } from './tools/lettering.js';
import { andList, leftOutLine, publishCardFor } from './tools/publish.js';
import type { StudioContext } from './types.js';
import { undoLast, undoLastReply, UNDO_REST_RE, UNDO_SAYING_RE } from '../../../shared/comic/structure/undoLast.js';
import { voicePhraseChoice, type Voice } from '../../../shared/comic/voice.js';
import { studioLine, type LineKey } from './voice/lines/index.js';

export interface RoutedIntent {
  kind: 'show_pages' | 'nothing_to_draw' | 'publish_card' | 'voice' | 'undo';
  reply: string;
  cards: Card[];
  nextSteps: NextStep[];
  /** Committed with the reply (voiceIntent: this comic's voice choice, voice undefined = Automatic again; undoIntent). */
  ops?: DocOp[];
}

/** What voiceIntent needs from the turn: the voices on (caps.simple), a young creator, the line seed. */
export interface VoiceIntentOpts {
  on: boolean;
  young?: boolean;
  seed?: string;
  /** The message answers an option or a chip ("Keep it simple" on a question about the background): never a voice. */
  answering?: boolean;
}

const VOICE_LINE: Readonly<Record<'simple' | 'balanced' | 'detailed' | 'auto', LineKey>> = {
  simple: 'voice_simple',
  balanced: 'voice_balanced',
  detailed: 'voice_detailed',
  auto: 'voice_auto'
};

/**
 * "talk simpler", "use easy words", "explain more", "talk like a pro", "talk normally", "talk automatically": this comic's
 * voice choice, free and with no model call, answered with one line in the voice it chose (a young creator keeps the
 * young voice for "simpler"). Null with the voices off, or for anything else.
 */
export function voiceIntent(text: string, opts: VoiceIntentOpts): RoutedIntent | null {
  if (!opts.on || opts.answering) return null;
  const choice = voicePhraseChoice(text);
  if (!choice) return null;
  const voice: Voice = opts.young && (choice === 'simple' || choice === 'auto') ? 'young' : choice === 'auto' ? 'balanced' : choice;
  return {
    kind: 'voice',
    reply: studioLine(VOICE_LINE[choice], voice, {}, opts.seed),
    cards: [],
    nextSteps: [],
    ops: [{ op: 'settings', patch: { voice: choice === 'auto' ? undefined : choice } }]
  };
}

/**
 * "undo", "undo that", "go back": the Director's newest work still in place is taken back from its receipt, free and with
 * no model call. Part of it changed since: it asks before undoing the rest. None of it can be undone (a drawing): it says
 * so by name and changes nothing. Null when there is nothing of the Director's to undo (the Director answers), or for
 * anything else.
 */
export function undoIntent(doc: ComicDoc, text: string): RoutedIntent | null {
  const rest = UNDO_REST_RE.test(text);
  if (!rest && !UNDO_SAYING_RE.test(text)) return null;
  const u = undoLast(doc);
  if (u.status === 'nothing') return null;
  const go = u.status === 'ready' || (u.status === 'part' && rest);
  return {
    kind: 'undo',
    reply: undoLastReply(u, { rest }),
    cards: [],
    nextSteps: !go && u.status === 'part' ? [{ label: 'Undo the rest', say: 'Undo the rest' }] : [],
    ...(go ? { ops: u.ops } : {})
  };
}

// ── Normalization ────────────────────────────────────────────────────────────

/** Lowercase, collapse spaces, drop politeness and trailing punctuation/emoji. */
export const normalizeIntentText = (text: string): string =>
  String(text || '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N}\s'&-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:ok(?:ay)?|hey|hi|so|now|alright|cool|great|thanks|thank you)\s+/, '')
    .replace(/^(?:please|pls|can you|could you|would you|will you|can i|could i|let me|i want to|i'd like to|i wanna)\s+/, '')
    .replace(/^(?:please|pls)\s+/, '')
    .replace(/\s+(?:please|pls|now|for me|thanks|thank you)$/, '')
    .replace(/\s+(?:please|pls|now|for me)$/, '')
    .trim();

// ── Read-only patterns ───────────────────────────────────────────────────────

const SHOW_RE = [
  /^(?:show|see|view|open|list|display)(?: me)?(?: the| my| our| all(?: of)?(?: the)?)? (?:pages?|plan|page plan|breakdown|storyboard|panels?|layout|script|book|comic so far|whole book|whole comic)(?: again| so far| now)?$/,
  /^(?:show|see|view)(?: me)? (?:the |my )?(?:pages?|panels?) (?:and|&) (?:panels?|pages?)$/,
  /^(?:what|which) (?:pages?|panels?) (?:do (?:we|i) have|are there|have we got)$/,
  /^how many (?:pages?|panels?)(?: (?:are there|do (?:we|i) have|is it|have we got|in total|so far))?$/,
  /^(?:page|plan) breakdown$/,
  /^(?:breakdown|storyboard|overview)$/
];
const STATUS_RE = [
  /^(?:what(?:'s| is)|whats) (?:left|done|drawn|the status|the progress|still to (?:draw|do)|missing)(?: so far)?$/,
  /^(?:status|progress)(?: update| check)?$/,
  /^where are we(?: at)?$/,
  /^(?:is|are) (?:it|everything|all (?:the )?pages?|the pages?) (?:done|drawn|ready|finished)(?: yet)?$/
];
const COST_RE = [
  /^how much (?:will|would|does|is) (?:it|this|that|the rest|everything|the comic|the book|the remaining pages|the pages|drawing(?: the)?(?: rest| pages| everything)?) (?:cost|be)(?: to (?:draw|finish|render|make)(?: (?:it|the rest|everything|all|the pages))?)?$/,
  /^how much (?:to|for) (?:draw|finish|render|make) (?:it|the rest|everything|all(?: the)? pages|the pages|the comic)$/,
  /^(?:what(?:'s| is)|whats) (?:the|my) (?:cost|price|quote|estimate|total)(?: so far)?$/,
  /^(?:quote|estimate|price)(?: it| the rest| everything)?$/
];
/** "Draw everything that is missing" — free only when nothing is missing. */
const DRAW_ALL_PAGES_RE = [
  /^(?:generate|draw|render|make|create|do|paint|illustrate) (?:all|every|all of|all the|all of the|the rest of the|the remaining|remaining|the rest|the other|my|the) ?(?:the )?pages?$/,
  /^(?:generate|draw|render|make|create|paint) (?:all|every) (?:the )?(?:remaining |missing |other )?pages?$/,
  /^(?:generate|draw|render|make|create) (?:the )?(?:missing|remaining|rest of the|undrawn) pages?$/,
  /^(?:go ahead and |just )?(?:generate|draw|render) (?:all|them all|all of them|the pages)$/
];
const DRAW_ALL_BOOK_RE = [
  /^(?:generate|draw|render|make|create|finish|complete|do) (?:everything|it all|all of it|the whole (?:thing|book|comic)|the (?:book|comic)|the rest)$/,
  /^(?:finish|complete) (?:it|the comic|the book|my comic|everything)$/,
  /^(?:draw|generate|render) everything(?: that'?s? (?:left|missing))?$/
];

/** "publish it", "share the comic" — these whole messages only; "publish it in Hindi" and longer go to the director. */
const PUBLISH_PHRASE_RE = /^publish(?: (?:it|this|my comic|the comic|the book))?$/;
const SHARE_PHRASE_RE = /^share(?: (?:it|my comic|the comic))?$/;

const anyMatch = (list: RegExp[], t: string) => list.some((re) => re.test(t));

/** The whole message asks what the book costs, or asks for all of it to be drawn: what the Book card says and does. */
export const asksWholeBook = (text: string): boolean => {
  // "Approve and draw all remaining pages and the cover": the yes before it and the cover after it change nothing.
  const t = normalizeIntentText(text)
    .replace(/^(?:i )?approved?(?: (?:it|this|that|all))? (?:and|then|so) (?:then )?/, '')
    .replace(/ (?:and|with|plus|including) (?:the |a |my )?(?:front |back )?covers?(?: too)?$/, '');
  return !!t && t.length <= 90 && (anyMatch(COST_RE, t) || anyMatch(DRAW_ALL_PAGES_RE, t) || anyMatch(DRAW_ALL_BOOK_RE, t));
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "1 page · 3 panels · page 1 drawn · cover not drawn yet." */
export function bookStatusLine(doc: ComicDoc): string {
  const pages = [...doc.pages].sort((a, b) => a.n - b.n);
  const drawn = pages.filter((p) => p.render.status === 'ready' && !isPageStale(doc, p));
  const stale = pages.filter((p) => isPageStale(doc, p));
  const busy = pages.filter((p) => p.render.status === 'queued' || p.render.status === 'rendering');
  const failed = pages.filter((p) => p.render.status === 'failed');
  const parts = [plural(pages.length, 'page'), plural(totalPanels(doc), 'panel')];
  if (drawn.length === pages.length && pages.length) parts.push(pages.length === 1 ? 'page 1 drawn' : 'every page drawn');
  else if (drawn.length) parts.push(`${drawn.length} drawn`);
  else parts.push('nothing drawn yet');
  if (stale.length) parts.push(`${stale.length} out of date`);
  if (busy.length) parts.push(`${busy.length} drawing`);
  if (failed.length) parts.push(`${failed.length} failed`);
  const cover = doc.cover.render;
  // Same cover wording as the breakdown tool (tools/breakdown.ts): out of date / failed / drawing / not drawn.
  parts.push(
    doc.book?.cover === 'none'
      ? 'no cover, as you chose'
      : cover.status === 'ready'
        ? isTargetStale(doc, { kind: 'cover' })
          ? 'cover out of date'
          : 'cover drawn'
        : cover.status === 'queued' || cover.status === 'rendering'
          ? 'cover drawing'
          : cover.status === 'failed'
            ? 'cover failed'
            : 'cover not drawn yet'
  );
  return `${parts.join(' · ')}.`;
}

/** The breakdown card the show_pages tool would show (one builder: cover tile only when it leads). */
const breakdownCard = (doc: ComicDoc, view: 'plan' | 'status' | 'cost'): Card => breakdownCardFor(doc, { view });

/** Chips for a breakdown answer: draw what is missing (quoted), the cover, read it. */
function breakdownNextSteps(doc: ComicDoc, byok: boolean): NextStep[] {
  const steps: NextStep[] = [];
  const quote = quoteRenderPages(doc, { byok, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride });
  if (quote.pageIds.length) {
    steps.push({
      label: quote.pageIds.length === 1 ? `Draw page ${doc.pages.find((p) => p.id === quote.pageIds[0])?.n ?? ''}`.trim() : `Draw ${plural(quote.pageIds.length, 'page')}`,
      action: { type: 'render_pages', pageIds: quote.pageIds, quotedUsd: quote.usd },
      usd: quote.usd
    });
  }
  if (!quote.pageIds.length) return nothingNextSteps(doc, byok);
  if (coverNeedsDraw(doc) && doc.pages.some((p) => p.render.status === 'ready')) {
    const usd = unitPrice(doc, 'cover', { byok }).usd;
    steps.push({ label: 'Make the cover', action: { type: 'render_cover', quotedUsd: usd }, usd });
  }
  if (doc.pages.some((p) => p.render.status === 'ready')) steps.push({ label: 'Read it', client: { type: 'open_reader' } });
  return steps.slice(0, 6);
}

const PUBLISH_CARD_REPLY = "Here's your Publish card. Nothing is published until you tap Publish. Readers can read and download, never edit.";
/** "publish it" on a live link: the Share card carries no Update, so say where edits since publishing go live. */
const LIVE_PUBLISH_REPLY = "Here's your link. Any edits since you published stay private until you tap Update in the Share sheet.";

/** "Pages 2, 3 and the cover are still drawing; tap Publish once they're done." ('' when nothing is drawing): publishing waits for every page. */
function stillDrawingLine(doc: ComicDoc): string {
  const isBusy = (status: string | undefined) => status === 'queued' || status === 'rendering';
  const pages = doc.pages.filter((p) => isBusy(p.render.status)).map((p) => p.n);
  const cover = isBusy(doc.cover?.render?.status);
  if (!pages.length && !cover) return '';
  const items = [...pages.map(String), ...(cover ? ['the cover'] : [])];
  const what = pages.length ? `${pages.length === 1 ? 'Page' : 'Pages'} ${andList(items)}` : 'The cover';
  const many = items.length > 1;
  return `${what} ${many ? 'are' : 'is'} still drawing; tap Publish once ${many ? "they're" : "it's"} done.`;
}

/**
 * "publish it" / "share it" (PUB-5): the card, for free. A live link → the Share card (for "publish…", the reply says
 * edits since publishing go live only through Update in the Share sheet). Not published and at least one
 * page drawn → a pending Publish card, Link only, carrying only finished languages (publishCardFor, the director tool's
 * own builder) and naming any it left out. Paused by moderation, or nothing drawn → null: the director answers, and
 * its publish_comic reads the live moderation hold, which the doc mirror alone cannot decide.
 */
function publishCardIntent(doc: ComicDoc, asked: 'publish' | 'share'): RoutedIntent | null {
  const m = doc.publication;
  if (m?.status === 'suspended') return null;
  if (m?.status === 'live' && m.slug) {
    return { kind: 'publish_card', reply: asked === 'publish' ? LIVE_PUBLISH_REPLY : "Here's your link.", cards: [{ type: 'share', id: newId('card') }], nextSteps: [] };
  }
  if (!drawnPages(doc).length) return null;
  const { card, leftOut } = publishCardFor(doc, 'unlisted');
  const reply = [PUBLISH_CARD_REPLY, leftOutLine(leftOut), stillDrawingLine(doc)].filter(Boolean).join(' ');
  return { kind: 'publish_card', reply, cards: [card], nextSteps: [] };
}

/**
 * Answer a read-only request for $0 (no model call), or null to let the director handle it.
 * Callers skip this when the message has attachments.
 */
export function routeIntent(doc: ComicDoc, text: string, opts: { byok?: boolean; cost?: CostFormatter; voice?: VoiceIntentOpts } = {}): RoutedIntent | null {
  const t = normalizeIntentText(text);
  if (!t || t.length > 90) return null;
  // Before the no-pages return: "talk simpler" works from the first message on.
  const voiced = opts.voice ? voiceIntent(text, opts.voice) : null;
  if (voiced) return voiced;
  // Undo works before there are pages too (a cast change). A tapped answer that happens to say "go back" is an answer.
  const undone = opts.voice?.answering ? null : undoIntent(doc, text);
  if (undone) return undone;
  if (!doc?.pages?.length) return null;
  const byok = !!opts.byok;
  // Prices in the user's terms (governed users: "≈2% of your usage").
  const cost = opts.cost ?? costFormatter();

  if (PUBLISH_PHRASE_RE.test(t)) return publishCardIntent(doc, 'publish');
  if (SHARE_PHRASE_RE.test(t)) return publishCardIntent(doc, 'share');

  if (anyMatch(DRAW_ALL_PAGES_RE, t) || anyMatch(DRAW_ALL_BOOK_RE, t)) {
    const wantsBook = anyMatch(DRAW_ALL_BOOK_RE, t);
    const pages = pageTargets(doc);
    if (pages.length || (wantsBook && coverNeedsDraw(doc))) return null; // real work → the director quotes it
    const busy = doc.pages.some((p) => p.render.status === 'queued' || p.render.status === 'rendering');
    // Never "Everything is drawn" while the cover is missing or out of date (drawnBookLine says which).
    const reply = (!busy && drawnBookLine(doc)) || 'It is all drawn, or being drawn right now.';
    return { kind: 'nothing_to_draw', reply, cards: [breakdownCard(doc, 'status')], nextSteps: nothingNextSteps(doc, byok) };
  }

  if (anyMatch(COST_RE, t)) {
    const quote = quoteRenderPages(doc, { byok, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride, includeCover: true });
    const what = joinList([quote.pageIds.length ? plural(quote.pageIds.length, 'page') : '', quote.sheetIds.length ? `${plural(quote.sheetIds.length, 'picture')} of your characters` : '', quote.cover ? 'the cover' : '']);
    const spent = cost.governed ? '' : ` Spent so far: ${formatUsd(doc.spend.totalUsd)}.`;
    const reply = quote.nothing
      ? `Nothing is left to draw. It's all done, so it costs ${cost.governed ? 'nothing' : '$0'}.${spent}`
      : `Drawing what's left (${what}) is about ${cost.governed ? cost(quote.usd).replace(/^≈/, '') : formatUsd(quote.usd)}.${spent} Text edits, balloons and page order are free.`;
    return { kind: 'show_pages', reply, cards: [breakdownCard(doc, 'cost')], nextSteps: breakdownNextSteps(doc, byok) };
  }

  if (anyMatch(STATUS_RE, t)) {
    return { kind: 'show_pages', reply: bookStatusLine(doc), cards: [breakdownCard(doc, 'status')], nextSteps: breakdownNextSteps(doc, byok) };
  }

  if (anyMatch(SHOW_RE, t)) {
    return { kind: 'show_pages', reply: `Here are the pages: ${bookStatusLine(doc)}`, cards: [breakdownCard(doc, 'plan')], nextSteps: breakdownNextSteps(doc, byok) };
  }
  return null;
}

// ── Phase 2: structural free edits (COMIC_FAST_INTENTS) ──────────────────────

export interface ParsedIntent {
  /** Director tool name (core or a feature group's). */
  tool: string;
  args: Record<string, unknown>;
  /** 0..1 — the route only acts at ≥ 0.95. */
  confidence: number;
}

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, last: -1 };
const numOf = (s: string, doc: ComicDoc): number | undefined => {
  const n = /^\d+$/.test(s) ? Number(s) : NUM[s];
  if (n === -1) return doc.pages.length || undefined;
  return n && n >= 1 && n <= 40 ? n : undefined;
};
const N = '(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|last)';
const KIND_WORDS: Record<string, LineKind> = {
  shout: 'shout', shouts: 'shout', shouting: 'shout', caption: 'caption', captions: 'caption', narration: 'caption', thought: 'thought', thoughts: 'thought',
  whisper: 'whisper', whispers: 'whisper', sfx: 'sfx', 'sound effects': 'sfx', 'sound effect': 'sfx', speech: 'speech', dialogue: 'speech', dialog: 'speech'
};
const COLORS = 'red|blue|green|yellow|orange|purple|pink|black|white|grey|gray|brown|gold|teal|navy|crimson';

/** Narrow grammar → one free tool call (or null). Page numbers are validated against the doc. */
export function parseIntent(text: string, doc: ComicDoc): ParsedIntent | null {
  const t = normalizeIntentText(text);
  if (!t || t.length > 80) return null;
  const page = (s: string) => numOf(s, doc);
  const has = (n?: number) => !!n && doc.pages.some((p) => p.n === n);
  let m: RegExpExecArray | null;

  if ((m = new RegExp(`^(?:swap|switch|flip) (?:pages? )?${N} (?:and|&|with) (?:page )?${N}$`).exec(t))) {
    const a = page(m[1]);
    const b = page(m[2]);
    if (!has(a) || !has(b) || a === b || Math.abs(a! - b!) !== 1) return null; // non-adjacent swaps need two moves → director
    return { tool: 'move_page', args: { page: Math.max(a!, b!), to: Math.min(a!, b!) }, confidence: 0.97 };
  }
  if ((m = new RegExp(`^move page ${N} (?:to|to position|to be page) ${N}$`).exec(t))) {
    const a = page(m[1]);
    const b = page(m[2]);
    if (!has(a) || !has(b) || a === b) return null;
    return { tool: 'move_page', args: { page: a, to: b }, confidence: 0.97 };
  }
  if ((m = new RegExp(`^move page ${N} (?:after|behind) (?:page )?${N}$`).exec(t))) {
    const a = page(m[1]);
    const b = page(m[2]);
    if (!has(a) || !has(b) || a === b) return null;
    return { tool: 'move_page', args: { page: a, to: a! < b! ? b : b! + 1 }, confidence: 0.96 };
  }
  if ((m = new RegExp(`^(?:delete|remove|drop|get rid of) (?:the )?page ${N}$`).exec(t)) || (m = new RegExp(`^(?:delete|remove) the ${N} page$`).exec(t))) {
    const a = page(m[1]);
    return has(a) ? { tool: 'delete_page', args: { page: a }, confidence: 0.97 } : null;
  }
  if ((m = new RegExp(`^(?:duplicate|copy|clone) (?:the )?page ${N}$`).exec(t))) {
    const a = page(m[1]);
    return has(a) ? { tool: 'duplicate_page', args: { page: a }, confidence: 0.97 } : null;
  }
  if ((m = new RegExp(`^(?:add|insert) (?:a |one )?(?:new |blank |empty )?page (?:after|behind) (?:page )?${N}$`).exec(t))) {
    const a = page(m[1]);
    return has(a) ? { tool: 'insert_page', args: { after: a }, confidence: 0.96 } : null;
  }
  if (/^(?:add|insert) (?:a |one )?(?:new |blank |empty )?page (?:at the end|to the end)$/.test(t) && doc.pages.length) {
    return { tool: 'insert_page', args: { after: doc.pages.length }, confidence: 0.96 };
  }
  if (/^(?:add|insert) (?:a |one )?(?:new |blank |empty )?page (?:at the (?:start|beginning)|before page 1|first)$/.test(t)) {
    return { tool: 'insert_page', args: { after: 0 }, confidence: 0.96 };
  }
  if ((m = new RegExp(`^(?:use|go back to|restore|bring back) (?:the )?(earlier|previous|older|last|first|original) (?:version|one|take|drawing) of (?:page ${N}|the (cover))$`).exec(t))) {
    const which = m[1] === 'first' || m[1] === 'original' ? 'original' : 'previous';
    if (m[3] === 'cover') return doc.cover.render.history.length ? { tool: 'use_version', args: { target: 'cover', version: which }, confidence: 0.96 } : null;
    const a = page(m[2]);
    const p = doc.pages.find((x) => x.n === a);
    return p && p.render.history.length ? { tool: 'use_version', args: { target: 'page', page: a, version: which }, confidence: 0.96 } : null;
  }
  if ((m = /^make (?:all )?(?:the )?(text|lettering|letters|words|balloons?|bubbles?|font)(?: a bit| a little)? (bigger|larger|smaller)$/.exec(t))) {
    return { tool: 'set_lettering_style', args: { scope: 'comic', style: { size: m[2] === 'smaller' ? 'smaller' : 'larger' } }, confidence: 0.96 };
  }
  if ((m = new RegExp(`^make (?:all )?(?:the |every )?(shouts?|shouting|captions?|narration|thoughts?|whispers?|sfx|sound effects?|speech|dialogue|dialog)(?: balloons?| bubbles?| text| boxes)? (bigger|larger|smaller|bold|${COLORS})$`).exec(t))) {
    const kind = KIND_WORDS[m[1]] ?? KIND_WORDS[m[1].replace(/s$/, '')];
    if (!kind) return null;
    const v = m[2];
    const style = v === 'bigger' || v === 'larger' ? { size: 'larger' } : v === 'smaller' ? { size: 'smaller' } : v === 'bold' ? { bold: true } : { text_color: v };
    return { tool: 'set_lettering_style', args: { scope: 'kind', kind, style }, confidence: 0.96 };
  }
  if ((m = new RegExp(`^make (?:the |all (?:the )?)?(?:text|lettering|balloon text) (${COLORS})$`).exec(t))) {
    return { tool: 'set_lettering_style', args: { scope: 'comic', style: { text_color: m[1] } }, confidence: 0.95 };
  }
  return null;
}

/** Whether the route may run `parsed` without the director (flag, no attachments, no open gate). */
export const canFastPath = (parsed: ParsedIntent | null, opts: { enabled: boolean; attachments: number; gateOpen: boolean }): parsed is ParsedIntent =>
  !!parsed && opts.enabled && opts.attachments === 0 && !opts.gateOpen && parsed.confidence >= 0.95;

// ── The dialogue fast path (COMIC_DIALOGUE_FAST; agent-editor plan §3 B3) ────

/** What the dialogue fast path did: the edit is committed; the caller commits the user's message and this reply. */
export interface DialogueFastIntent {
  kind: 'dialogue_fast';
  reply: string;
  cards: Card[];
  /** Undo first, then the engine's free follow-up chips ("Make it a shout", "Move it"). */
  nextSteps: NextStep[];
  /** Ops committed as one undoable director step. */
  ops: number;
  label: string;
}

/** A sentence longer than this is never one clear dialogue edit. */
const FAST_DIALOGUE_MAX_CHARS = 300;

/**
 * The free dialogue fast path: with caps.dialogueFast on (COMIC_DIALOGUE_FAST; off by default, admins when on), a
 * sentence the grammar is sure of, whose every intent resolves to exactly one line (an add: one panel) and compiles to
 * free dialogue ops, is applied right here: no model call, $0. `confirmed` is never passed (a big plural always goes to
 * the director, which asks). The ops pass the lettering sanitizers; if anything is uncertain, nothing is committed and it
 * returns null so the director takes the sentence. Never on an open spend gate. Callers skip it for attachments and for
 * messages the screen annotated.
 *
 * No conflict guard here, and none is needed: the edit is compiled from the doc the creator sees right now and committed
 * in the same synchronous step (no await in between, so no edit of theirs can land in the middle), and the stream route
 * refuses a message BUSY while a director turn runs, so no director edit is in flight to collide with either. The guard
 * protects edits made WHILE a turn works; this path never spans one.
 */
export function dialogueFastIntent(ctx: StudioContext, text: string, focus?: StudioFocus): DialogueFastIntent | null {
  if (!dialogueFastOn(ctx.caps)) return null;
  const doc = ctx.session.doc;
  const sentence = String(text || '').trim();
  if (!sentence || sentence.length > FAST_DIALOGUE_MAX_CHARS || !doc?.pages?.length || doc.gate?.status === 'open') return null;
  let ops: DocOp[];
  let run: ReturnType<typeof dialogueFastPath>;
  try {
    run = dialogueFastPath(doc, sentence, {
      ...(focus?.lineIds?.length ? { lineIds: focus.lineIds } : {}),
      ...(focus?.pageId ? { pageId: focus.pageId } : {}),
      ...(typeof focus?.panelN === 'number' ? { panelN: focus.panelN } : {})
    });
    if (!run || run.status !== 'apply' || !run.ops.length) return null;
    ops = sanitizeLetteringOps(doc, run.ops, ctx);
  } catch {
    return null;
  }
  const label = run.label || 'Dialogue';
  ctx.session.commit(ops, { origin: 'director', label });
  const chips = run.followUps.filter((s) => !!s?.label && !s.action && (!!s.say || !!s.client));
  const undo: NextStep = { label: 'Undo', client: { type: 'undo' } };
  const nextSteps: NextStep[] = [undo, ...chips.filter((s) => s.label !== 'Undo')].slice(0, DOC_LIMITS.nextSteps);
  return { kind: 'dialogue_fast', reply: `${run.note || 'Done.'} Free — undo is one tap.`, cards: [], nextSteps, ops: ops.length, label };
}
