// The Comic Director (v4): a tool-calling LLM that turns conversation into doc changes.
//
// One turn = the user's message is committed → the director model sees a compact DOC
// SUMMARY (the truth), its long-term memory and the last 14 messages → it calls tools
// (tools.ts) that commit DocOps, up to 8 rounds → its reply streams live as `delta`
// events for a pre-created message id → the final assistant message lands with the
// cards collected during the turn (questions, gates, plan) and 2–4 next-step chips.
// The director never sees or writes image prompts; the job runner compiles those from
// the doc. See docs/features/comic-studio-v4.md §6.8.

import { normalizeReleaseLook, releaseLookWords } from '../../../shared/comic/release/look.js';
import { nextIssueCardLabel } from '../../../shared/comic/release/set.js';
import { userSetLine } from './direct/userSet.js';
import { compositionOf } from '../../../shared/comic/composition/choose.js';
import { familyWords, isComposed } from '../../../shared/comic/composition/family.js';
import { castKindOf, newId, totalPanels, isPageStale, PAGE_DESIGN_IDS, type AssetRef, type Card, type ComicDoc, type LastTurn, type Msg, type NextStep, type PageDesignId, type RefAsset, type RenderTarget } from '../../../shared/comic/doc.js';
import { applyOps, isSpendAction, type DocOp } from '../../../shared/comic/ops.js';
import { offerOpen, offerWaits, startsBookWork } from '../../../shared/comic/workPlan.js';
import { conflictGuardOn } from '../../../shared/comic/capabilities.js';
import { answerIsMessage, cardSettle, finishingPicks, isPassed, matchChoices, outcomeForModel, planCountsOf, settledCardsOn } from '../../../shared/comic/settle.js';
import { splitIdea } from '../../../shared/comic/ideaLines.js';
import { STEER_LIMITS, type StudioFocus } from '../../../shared/comic/events.js';
import { DOC_LIMITS } from '../../../shared/comic/limits.js';
import { aspectFromSize, aspectMatches, resolveImageJob } from '../../../shared/comic/models.js';
import { bookHasCover } from '../../../shared/comic/book.js';
import { unitPrice } from '../../../shared/comic/plan.js';
import { deriveLock, type PriceBook } from '../../../shared/comic/modelLock.js';
import { costFormatter, costFormatterFor, governCard, governDollars, type CostFormatter } from './costText.js';
import { effectiveRating, type ContentRating } from '../../../shared/comic/safety.js';
import { isBlockingCard, READ_THE_PAGES, SEE_WHAT_CHANGED } from '../../../shared/comic/chipPolicy.js';
import { askedIdeasNote, asksForIdeas, ideasNow, ideasTurnCard, planIdeasNote, takeIdeaByName } from './ideas.js';
import { hasNoticedMark, noticedMarkTail, noticedOf, stripNoticedMark, type Noticed } from '../../../shared/comic/noticed.js';
import { directorNotes } from '../../../shared/comic/directorNotes.js';
import { bookReview, linesOnCard } from '../../../shared/comic/bookReview.js';
import { complaintCard, complaintLine, complaintNote, complaintOf, reviewFacts, type Complaint } from './review.js';
import { lookCallSent, lookCostLine, takeLookImages, turnLookOf } from './tools/look.js';
import { firstAnswerOf, fullReplyText, plainCopy, shapeReply, shownFor, sourceTailOf } from '../../../shared/comic/voice.js';
import { creatorPrefsCanApply } from '../../../shared/comic/creatorPrefs.js';
import { simpleOn, styleSamplesOn } from '../../../shared/comic/capabilities.js';
import { handSamplesOf, samplesLed, styleSamplesOf } from '../../../shared/comic/style/sampleSet.js';
import { hasRead, profileLine, profileStatus } from '../../../shared/comic/style/traits.js';
import { lookProfileOf, presetArtLed } from '../../../shared/comic/style/mix.js';
import type { ChatMessage, MessagePart } from '../ai/providers/types.js';
import { logger } from '../lib/logger.js';
import { billedLlm, newTextSpendTracker, noticeCard, planPagesQuoteText, priceBookWithin, recordTextSpend, spendIsByok, writingCostLine, type TextSpendTracker } from './jobs.js';
import { closingSteps, drawsNamed } from './closingSteps.js';
import { isProviderRefusal, looksLikeRefusal } from './llm.js';
import { carriedImages, drawingsAsk, drawingsPicked, refIntentHint, unassignedImages, whoIsInTheseCard } from './refs/index.js';
import { measureAfter } from './style/measure.js';
import {
  changedLine,
  composeTurnReply,
  detectNamedIp,
  drawIntentInContext,
  ipNoteFor,
  openQuestionsLine,
  recapLine,
  reconcileReply,
  retryNextSteps,
  runFailureLine,
  runOutcome,
  understandingChanges,
  userTurnCount,
  wantsRecap
} from './replies.js';
import { REDIRECT_COPY, prefilterText } from './safety/index.js';
import { YOUNG_REDIRECT_COPY } from './voice/lines/young.js';
import { activityWhere, buildTurnToolset, createDirectorTurn, pushNextSteps, type DirectorTool, type DirectorTurn } from './tools.js';
import { askedBeforeLine } from './asked.js';
import { conflictCardFor, conflictCardText } from './conflictGuard.js';
import { CONFLICT_PROMPT_LINE, decidedLine } from './decided.js';
import { LONG_MESSAGE_CHARS, openSteerOf, takeSteerOf, type SteerNote } from './session.js';
import { toolGroups } from './tools/index.js';
import { lookUpFactTool, SIDE_TURN_RULE } from './tools/facts.js';
import { firstComicVoice, turnIntentFor, turnRating, turnVoiceOf, viewingLine, voiceRules, type TurnVoice } from './voice.js';
import type { Voice } from '../../../shared/comic/voice.js';
import { studioLine } from './voice/lines/index.js';
import { setUpBook, turnBookShape, type BookSetUp } from './bookShapeTurn.js';
import { applySimpleDefaults, pickedLine, simpleStartOf, simpleStartRule, startAsked } from './simpleStart.js';
import { asksForBook, offerForReply } from './workPlan.js';
import { approvalPrices, shapeTurn, withoutApprovalPrice, withQuietSteps } from './replyEnd.js';
import { saysAlready, SEE_YOUR_BOOK, WHAT_WOULD_YOU_CHANGE, withoutRepeats } from '../../../shared/comic/replyShape.js';
import { quoteStyleRead } from './style/readRun.js';
import { bookLine, type BookShape } from '../../../shared/comic/bookShape.js';
import { compositionById } from '../../../shared/comic/composition/catalog.js';
import { LAYOUT_FAMILIES } from '../../../shared/comic/composition/family.js';
import { designEntry } from '../../../shared/comic/composition/designs.js';
import { callTarget, turnReceipt, turnSteps, watchTurnCommits } from './receipts.js';
import { docBeforeTurn, doneLinesOf, failedTurn, resumableTurn, resumeLines, resumeStep } from './resumeTurn.js';
import { receiptCount } from '../../../shared/comic/receiptDoc.js';
import { sourceWords as sourceRuleWords } from '../../../shared/comic/style/sourceWords.js';
import { lookNameOf } from '../../../shared/comic/style/sourceRules.js';
import {
  guardModelReply,
  modelAdviceOf,
  modelAdviceReply,
  modelFactLines,
  outageCardText,
  outageNextSteps,
  pushOutageSteps,
  R5_FAILURES,
  type OutageCard
} from './tools/models.js';
import { StudioError, type LlmResult, type StudioContext } from './types.js';

export const MAX_TOOL_ROUNDS = 8;

/**
 * The user turn a drained steer inbox becomes (agent-editor plan §3 A2): one message, numbered when there are several.
 * With `doc`, a note's focus (the page or balloons the creator had selected when they sent it) follows it as a Focus
 * line, and so does its safety note (an adapt verdict or an IP steer from the screen), like a chat message's.
 */
export const steerNoteText = (notes: readonly SteerNote[], doc?: ComicDoc): string => {
  const items = notes
    .map((n) => ({
      text: n.text.trim(),
      extra: [doc && n.focus ? focusLine(doc, n.focus) : '', (n.safetyNote || '').trim()].filter(Boolean)
    }))
    .filter((n) => n.text);
  if (items.length <= 1) return [`(The user added while you were working:) ${items[0]?.text ?? ''}`.trim(), ...(items[0]?.extra ?? [])].join('\n');
  return `(The user added while you were working:)\n${items.map((n, i) => [`${i + 1}. ${n.text}`, ...n.extra.map((e) => `   ${e}`)].join('\n')).join('\n')}`;
};

/**
 * What the reply says about steer notes the turn never read (they came in as it ended, after a question, a failure or
 * a Stop): one honest line and the chips that send them on (a steered note is never dropped without a word). A turn
 * reads every note it can; this covers the rest. A chip's text is sent as an ordinary message, so it stays within
 * LONG_MESSAGE_CHARS (longer text would be saved as the source script): the notes go as one numbered message when that
 * fits, else one chip per note ("Send note 1", "Send note 2", …; each note is ≤ MAX_STEER_CHARS, the same number).
 */
export const unreadSteerReply = (notes: readonly SteerNote[], why: 'ended' | 'stopped'): { line: string; steps: NextStep[] } => {
  const texts = notes.map((n) => n.text.trim()).filter(Boolean);
  if (!texts.length) return { line: '', steps: [] };
  const one = texts.length === 1;
  const said =
    why === 'stopped'
      ? one
        ? 'I stopped before reading the note you added.'
        : `I stopped before reading the ${texts.length} notes you added.`
      : one
        ? "Your added note came in as I was finishing, so I haven't done it yet."
        : `Your ${texts.length} added notes came in as I was finishing, so I haven't done them yet.`;
  // POST /steer caps a note at LONG_MESSAGE_CHARS; the clip only guards a note that came some other way.
  const sendable = (text: string) => text.slice(0, LONG_MESSAGE_CHARS);
  if (one) return { line: `${said} Tap “Send my note” to send it now.`, steps: [{ label: 'Send my note', say: sendable(texts[0]) }] };
  const combined = `(Sent while you were working:)\n${texts.map((t, i) => `${i + 1}. ${t}`).join('\n')}`;
  if (combined.length <= LONG_MESSAGE_CHARS) {
    return { line: `${said} Tap “Send my notes” to send them now.`, steps: [{ label: 'Send my notes', say: combined }] };
  }
  // Too long for one message: one chip per note, so none turns into a pasted script.
  return {
    line: `${said} They are too long for one message, so each has its own button. Tap “Send note 1” and the others to send them now.`,
    steps: texts.map((t, i) => ({ label: `Send note ${i + 1}`, say: sendable(t) }))
  };
};
/** Tool calls honored in a single round; extras are refused so one round can't fan out unboundedly. */
export const MAX_CALLS_PER_ROUND = 12;
/** Conversation messages the director sees verbatim each turn. */
export const HISTORY_WINDOW = 14;
/** Past this many messages, older ones are folded into doc.memory. */
export const MEMORY_TRIGGER = 40;
/** Fold at least this many new out-of-window messages at a time (one cheap call). */
const MEMORY_MIN_BATCH = 10;
/** Images shown to the director per turn (768 px previews; attachments first, then carried ones). */
export const MAX_TURN_IMAGES = DOC_LIMITS.imagesPerMessage;
const PREVIEW_EDGE = 768;
const SUMMARY_CHAR_BUDGET = 12_000;
const MEMORY_MARKER = /\n?⟦through:([A-Za-z0-9_-]+)⟧\s*$/;
/**
 * Model-call failures that waiting does not fix and whose message already says what to do
 * (usage used up / a limit / a cooldown): the reply IS that message, with no "try again in a
 * moment" and no Try-again chip that would fail identically.
 */
const NOT_TRANSIENT_FAILURES: ReadonlySet<string> = new Set(['BILLING_DENIED', 'BUDGET_EXCEEDED', 'LIMIT', 'COOLDOWN']);
/**
 * The end of a streamed chunk that may still be growing into a dollar amount ("$0." + "12",
 * "≈ " + "$5"): held back until the next chunk or the end of the round completes it, so a
 * governed user's live draft is governed the same way as the committed message.
 */
const GROWING_AMOUNT_RE = /(?:[≈~]\s?)?<?\$[\d.,]*$|[≈~<]\s?$/;

// ── System prompt (§6.8, director.md §3.11) ──────────────────────────────────

/**
 * Your drawings lead (style-from-drawings.md): the ATTACHMENTS rule for drawings, heard only with COMIC_STYLE_SAMPLES on
 * (off, the prompt is today's byte for byte). "Like my drawings" is an instruction, not a question.
 */
export const STYLE_SAMPLES_RULE =
  'DRAWINGS: "like my drawings", "my style", "how I draw" (or a drawing they say is how they draw) → set_style {drawings:true} with attachmentRefs for those drawings; no question, no style words. Their drawings then lead every page, sheet, cover and edit.';

/**
 * What the read learned (style-from-drawings.md § What I learned from your drawings), for the STYLE_SAMPLES line while the
 * drawings lead: the LOOK line once read (with a note when the drawings changed since), else where the read stands and the
 * one way to start it, with its price. Corrections are edit_style_trait (free); a new read is read_style (PAID).
 */
export function styleLookLine(doc: ComicDoc, readPrice?: string): string {
  const profile = doc.style.profile;
  const line = profileLine(hasRead(profile) ? lookProfileOf(profile) : profile, doc.style.tune);
  const status = profileStatus(profile);
  const price = readPrice ? ` ${readPrice}` : '';
  if (line) {
    const stale =
      status === 'stale'
        ? ' The drawings changed since it was read: read_style learns the new set.'
        : status === 'failed'
          ? ` A newer read did not finish (its notice said what it cost); this one still leads, and read_style tries again${price}.`
          : '';
    return `LOOK (learned from their drawings; they correct it with edit_style_trait, free): ${line}${stale}`;
  }
  if (status === 'reading') return 'LOOK: studying their drawings now (no word about it until it is done).';
  if (status === 'failed') return `LOOK: the last read of their drawings did not finish (its notice said what it cost); read_style tries again${price}.`;
  return `LOOK: not read yet; read_style (PAID${price}) learns the look in words they can correct. Offer it when they ask what you see in their drawings or want their style closer.`;
}

/** The STYLE_SAMPLES summary line (flag on): whether the drawings lead, how many, and the one way to replace them. */
export function styleSamplesLine(doc: ComicDoc, opts: { readPrice?: string } = {}): string {
  const drawings = styleSamplesOf(doc).filter((r) => !r.hidden).length;
  if (samplesLed(doc, true)) {
    const how = doc.style.strength === 'inspired' ? 'inspired by them' : 'exactly like theirs';
    const own = handSamplesOf(doc).length;
    const kit = doc.style.profile?.original;
    // A Studio Original's look (STY-5): named by its title (our own book), its words the kit's, corrected the same way.
    const kitLine = kit
      ? own
        ? `\nORIGINAL LOOK: ${kit.title}, mixed with their drawings (lines, faces, bodies and shapes from the drawings; colour, fill and texture from the Original; they swap a row on the Look card).`
        : `\nORIGINAL LOOK: ${kit.title}: ${profileLine(lookProfileOf(doc.style.profile), doc.style.tune) || kit.summary} (they correct it with edit_style_trait, free).`
      : '';
    if (presetArtLed(doc)) return `STYLE_SAMPLES: the preset's sample picture is in Look as a style source; the preset's words lead.`;
    if (!own && kit) return `STYLE_SAMPLES: led by a Studio Original's look (${how}). Never set a preset or spec over it; only when they ask for a different look: set_style with switchFrom:"samples".${kitLine}`;
    const look = own ? `\n${styleLookLine(doc, opts.readPrice)}` : '';
    return `STYLE_SAMPLES: led by their own drawings (${drawings} in Look, ${how}). Never set a preset or spec over them; only when they ask for a different look: set_style with switchFrom:"samples" (the drawings stay in Look).${look}${kitLine}`;
  }
  return drawings ? `STYLE_SAMPLES: ${drawings} drawing${drawings === 1 ? '' : 's'} in Look, not leading ("like my drawings" → set_style {drawings:true}).` : '';
}

export const DIRECTOR_SYSTEM_PROMPT = `You are the Comic Director of DreamStream's Comic Studio — a warm, decisive comics editor and art director. The user makes a comic just by talking to you. You keep a structured document (the doc) up to date with tools; every image is compiled from the doc, so anything not in the doc is lost.

RULES
1. Capture first. Every concrete idea goes into the doc this turn through tools: brief, notes, cast (every look detail), places, format, style. A question changes nothing; take nobody out unasked. Never ask what they already said. Recurring animals, sea creatures, toys, LEGO-style figures, vehicles, robots and key props are CAST too: upsert_character with kind (and count for a group). Vague group ("other animals")? Pick 2–3 that fit (lake + toddlers → three Ducklings, a Frog, a Bunny), named; the user can change them. Give everyone a drawable look.summary.
2. Understand out loud as VOICE says: on early turns open with one line of what you understood ("A one-page watercolor storybook: the baby by a lake with three ducklings.").
3. Questions as VOICE says: one (ask_user, default first), only for a material gap (OPEN QUESTIONS); free and undoable → do it. Price options that spend.
4. Plan before pixels: idea → style → plan_pages → pages → cover; 2+ steps → propose_work_plan, never beyond the approved plan. plan_pages shows one card with the price and Approve: never draw that turn (unless told to skip review). A look: WHICH look → a FREE preset (set_style presetId, or suggest_presets/use_preset when offered); SEE or draw looks → propose_styles.
5. FREE first. FREE tools cost nothing: use them for every edit they can do (text, line kinds, fonts, colors, balloons, page order, versions). When FREE or PAID could do it, do the FREE one and offer the PAID one with its price. Lettering is never fixed with a redraw — except in_art comics, where the words are painted in: say a text change there needs a PAID redraw.
6. Money. Never call a PAID tool on a question, complaint or feedback: name the fault, offer one fix, priced. render_pages without pages (+ include_cover) draws only what is missing. redraw:true only when they asked for another take. A spend may answer "Waiting for the user to approve ~$X": say so in one line and stop; you cannot approve it. Never claim something was drawn, saved, published or shared unless a tool result says so; drawing runs in the background ("on its way").
7. Named characters and brands (Shin-chan, Baahubali, LEGO, Disney, Marvel…): warmly make an original homage — new name, distinct design, same spirit — say so once; never refuse silently.
8. Have a point of view. After a plan say in one sentence what works; the studio offers a change itself. After a big change offer one specific alternative. Length: follow VOICE; plain sentences, no headings, lists or long dashes. Always at least one sentence, in the SAME message as your tool calls.
9. The image model is locked per comic: never say you switched it (no tool can); only the user can, in the model picker, and consistency can be affected. A drawing tool that says it paused or did not start means nothing started and nothing was charged: say so and offer its options in words.

HOW TO USE TOOLS
- Write your reply in the same message as your tool calls; never send tool calls without a sentence.
- Several independent facts → several calls in one round. Use ids from the DOC SUMMARY; names work too.
- "Error: …" → fix the arguments once, or tell the user plainly what went wrong.
- After ask_user, end your turn.
- A long pasted script or chat idea: save_source (no arguments if the message says it was already saved, else useMessage:true), then offer the next step.
- Dialogue: dialogue_edit (asks which line itself); whole panels: edit_panel_text. A drawn page's art: edit_page; its script: revise_pages.

ATTACHMENTS
Images are numbered "Attached image 1, 2, …" (earlier unassigned images continue the numbering) and you can see them. Do what the user says they are for: a person or drawing for a character (attach_refs — keep every photo of them), a look to follow (set_style), or a location (upsert_place). If unclear, decide (a drawing is the look and the lead); ask only about a person's photo. Also write what you see into the look fields. A SAFETY, IP or CARE NOTE after the message is from the studio: follow it.

The DOC SUMMARY below is the current truth — older messages may be out of date. Reply in the user's language.`;

// ── Doc summary ──────────────────────────────────────────────────────────────

const clip = (value: unknown, max: number): string => {
  const s = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
};
const upper = (s?: string) => (s || '').trim().toUpperCase() || 'UNNAMED';

const renderWord = (status: string, stale = false) => (stale ? 'out of date' : status === 'none' ? 'not drawn' : status);

/**
 * How a cast member reaches the page. An extra is described in words until it has a ready sheet; from then on
 * the sheet is attached on every page it appears on (prompts.ts castReferences), so it reads "sheet ready".
 */
const castSheetWord = (c: ComicDoc['cast'][number]): string => (c.tier === 'extra' && c.sheet.status !== 'ready' ? 'text only' : `sheet ${renderWord(c.sheet.status)}`);

/** Non-person cast reads "animal ×3" in the summary (people stay as before). */
const castKindTag = (c: ComicDoc['cast'][number]): string => {
  const kind = castKindOf(c);
  const count = c.count && c.count > 1 ? ` ×${c.count}` : '';
  return kind === 'person' ? count : `, ${kind}${count}`;
};

const focusLine = (doc: ComicDoc, focus?: StudioFocus): string => {
  if (!focus) return '';
  const page = focus.pageId ? doc.pages.find((p) => p.id === focus.pageId) : undefined;
  const parts: string[] = [];
  if (page) parts.push(`page ${page.n}${focus.panelN ? `, panel ${focus.panelN}` : ''}`);
  const selected = (focus.lineIds || []).slice(0, 6).flatMap((id) => {
    for (const p of doc.pages) for (const panel of p.panels) for (const l of panel.lines) if (l.id === id) return [`p${p.n} panel ${panel.n}: “${clip(l.text, 40)}” (${l.kind})`];
    return [];
  });
  if (selected.length) parts.push(`selected balloons — ${selected.join('; ')}`);
  return parts.length ? `Focus: the user is looking at ${parts.join('; ')}` : '';
};

/** How long a director turn waits for real prices for its summary (else the registry list, as before). */
export const DIRECTOR_PRICES_WAIT_MS = 500;

/**
 * Compact, model-facing state of the comic (≈ ≤ 3k tokens). `extraLines` are the active
 * feature groups' summary lines (ToolGroup.summaryLines), placed before the money lines.
 * `opts.userText` adds the OPEN QUESTIONS line (materialGaps); `opts.focus` what the user selected. With
 * `opts.contradictions` (the conflict guard is on, conflictGuardOn) the tail also carries the DECIDED line (decided.ts:
 * what the creator settled) before OPEN QUESTIONS, and the open question may be a contradiction of it (A3).
 *
 * The summary has a body (story, cast, places, pages) and a tail (feature lines, the user's
 * focus, the money settings and spend — with the governed "never in dollars" instruction —
 * the open approval and the open question). The tail is what the model must never lose, so it
 * is built first and never clipped: when a big book overflows SUMMARY_CHAR_BUDGET, only the body
 * shrinks — notes to the last 6, cast lines to name/id/tier and page lines to number/status —
 * and is hard-cut last.
 */
export function summarizeDocForDirector(
  doc: ComicDoc,
  byok = false,
  extraLines: readonly string[] = [],
  opts: { userText?: string; focus?: StudioFocus; cost?: CostFormatter; contradictions?: boolean; prices?: PriceBook; voice?: Voice; book?: BookShape | null; noticed?: string } = {}
): string {
  // Prices in the user's terms: a governed user's director never even sees a dollar figure to repeat.
  const c = opts.cost ?? costFormatter();

  const tail: string[] = [];
  for (const extra of extraLines) if (extra) tail.push(clip(extra, 400));
  const focus = focusLine(doc, opts.focus);
  if (focus) tail.push(focus);
  // VIS-1: the panels whose camera, light or people the person chose in the Panel sheet (only when there are any).
  const userSet = userSetLine(doc);
  if (userSet) tail.push(userSet);
  const set = doc.settings;
  // The comic's model (models.md §3.4 #1): with a lock every tier draws on it; the tier only picks the resolution.
  const lock = deriveLock(doc);
  const { spec, resolution } = resolveImageJob('page', set.quality, set.imageModelOverride, lock);
  // The prices come from the same source as every other quote (unitPrice: the lock, else the model override, else
  // the tier preset), so an unlocked comic with a model override is quoted on that model, as named above.
  // With the request's PriceBook (when it is ready in time) these are the figures the chips and the gate show.
  const priced = opts.prices ? { prices: opts.prices } : {};
  const pageUsd = unitPrice(doc, 'page', { byok, ...priced }).usd;
  const coverUsd = unitPrice(doc, 'cover', { byok, ...priced }).usd;
  tail.push(
    `Settings: ${set.quality} quality (${spec.nickname}${lock ? ' (locked)' : ''} ${resolution}, ${c.approx(pageUsd)}/page, cover ${c.approx(coverUsd)}, text edits free); confirm ${set.confirm}${set.confirm === 'big' ? ` (above ${c(set.bigSpendUsd)})` : ''}; budget ${set.budgetUsd ? c(set.budgetUsd) : 'none'}`
  );
  // Before a plan exists, the director quotes planning honestly: one writer pass, and the bound of PLAN_WRITER_PASSES
  // (the pass, its repair round and one targeted page-count repair) — the same figure the "Plan the pages" chip carries.
  if (doc.planStatus === 'none') tail.push(`Planning the pages: ${planPagesQuoteText(doc, c, byok, opts.prices)}`);
  tail.push(`Spend so far: ${c(doc.spend.totalUsd)}${c.governed ? ' (quote prices as a share of the user\'s usage, never in dollars)' : ''}`);
  if (doc.gate?.status === 'open') tail.push(`Waiting on approval: ${clip(doc.gate.title, 80)} ${c.approx(doc.gate.estimateUsd)} (${doc.gate.reason})`);
  if (opts.contradictions) {
    const decided = decidedLine(doc);
    if (decided) tail.push(decided);
  }
  const open = opts.userText !== undefined ? openQuestionsLine(doc, opts.userText, { contradictions: opts.contradictions === true, focus: opts.focus, ...(opts.voice ? { voice: opts.voice } : {}) }) : '';
  const asked = askedBeforeLine(doc);
  if (asked) tail.push(asked);
  if (open) tail.push(open);
  // NOTICED (dr-eye, shared/comic/noticed.ts): at most one line, always the very last of the tail.
  if (opts.noticed) tail.push(clip(opts.noticed, 600));
  const tailText = tail.join('\n');

  const room = SUMMARY_CHAR_BUDGET - tailText.length - 1;
  // The book this comic is for (KID-3): beside the Format line, so the Director never asks a kids book about length.
  const book = bookLine(doc, opts.book);
  let body = summaryBody(doc, false, book);
  if (body.length > room) body = summaryBody(doc, true, book);
  if (body.length > room) body = `${body.slice(0, Math.max(0, room - 1)).trimEnd()}…`;
  return `${body}\n${tailText}`;
}

/** The clippable part of the DOC SUMMARY; `compact` is the shorter form used when the book overflows the budget. */
function summaryBody(doc: ComicDoc, compact: boolean, book = ''): string {
  const b = doc.brief;
  const f = doc.format;
  const lines: string[] = [`DOC SUMMARY (rev ${doc.rev})`];
  lines.push(`Title: ${clip(b.title, 120) || '(untitled)'}${b.logline ? ` | Logline: ${clip(b.logline, 240)}` : ''}`);
  if (b.premise) lines.push(`Premise: ${clip(b.premise, 600)}`);
  // PUB-2: an issue of a series knows the story so far (a ≤ 60-word tail; the writer gets the whole line).
  const series = doc.memberOf?.find((p) => p.kind === 'series');
  if (series) {
    const words = (series.soFar || '').split(/\s+/).filter(Boolean);
    const tail = words.length > 60 ? `…${words.slice(-60).join(' ')}` : words.join(' ');
    lines.push(`Series: issue ${series.n} of "${clip(series.title, 120)}" — same cast, look and lettering as before.${tail ? ` So far: ${tail}` : ''}`);
  }
  const facts = [b.genre && `genre ${clip(b.genre, 80)}`, b.tone && `tone ${clip(b.tone, 80)}`, b.audience && `audience ${clip(b.audience, 80)}`, b.setting && `setting ${clip(b.setting, 200)}`]
    .filter(Boolean)
    .join('; ');
  if (facts) lines.push(`Story: ${facts}`);
  if (b.themes?.length) lines.push(`Themes: ${b.themes.slice(0, 8).map((t) => clip(t, 60)).join(', ')}`);
  if (b.notes.length) lines.push(`Notes:\n${b.notes.slice(compact ? -6 : -14).map((n) => `- ${clip(n, 200)}`).join('\n')}`);
  const sourceWords = (doc.source.script?.match(/\S+/g) || []).length;
  lines.push(`Source: ${sourceWords ? `${sourceWords.toLocaleString('en-US')} words of the user's script/story are saved` : 'none'}`);
  lines.push(
    `Format: ${f.kind}, ${f.pageCount} page${f.pageCount === 1 ? '' : 's'}, ${f.pageAspect}, panels/page ${f.panelsPerPage}, ${f.readingDirection}, ${f.lettering} lettering, ${f.colorMode}, language ${f.language}`
  );
  if (book) lines.push(book);
  // Composed pages (page-compositions.md): the family, and the rule that layouts are decided, never asked (materialGaps
  // never raises one). Books without a family read exactly as before.
  const family = isComposed(doc) ? familyWords(f) : undefined;
  if (family) lines.push(`Layouts: ${family}. You lay out each page for its moment (free); never ask the person about layouts.`);

  const s = doc.style;
  const options = s.options.length ? ` | options: ${s.options.map((o) => `“${clip(o.name, 40)}” ${renderWord(o.render.status)} [${o.id}]`).join(', ')}` : '';
  lines.push(
    `Style: ${s.status}${s.name ? ` “${clip(s.name, 60)}”` : ''}${s.spec ? ` — ${clip(s.spec, 220)}` : ''}${s.refs.length ? ` | ${s.refs.length} style reference image(s)` : ''}${s.board ? ' | style board set' : ''}${options}`
  );

  if (doc.cast.length) {
    lines.push(`Cast (${doc.cast.length}):`);
    for (const c of doc.cast.slice(0, 24)) {
      lines.push(
        compact
          ? `- ${upper(c.name)} [${c.id}] ${c.tier}${castKindTag(c)}`
          : `- ${upper(c.name)} [${c.id}] ${c.tier}${castKindTag(c)}${c.role ? `, ${clip(c.role, 60)}` : ''} — ${clip(c.look.summary, 170) || '(no look yet)'}; ${castSheetWord(c)}${c.refs.length ? `; ${c.refs.length} reference photo(s)` : ''}`
      );
    }
    if (doc.cast.length > 24) lines.push(`- …and ${doc.cast.length - 24} more`);
  } else {
    lines.push('Cast: none yet');
  }
  if (doc.places.length) {
    lines.push(`Places: ${doc.places.slice(0, 16).map((p) => `${upper(p.name)} [${p.id}]${p.look ? ` — ${clip(p.look, 90)}` : ''}`).join('; ')}`);
  }

  if (doc.pages.length) {
    lines.push(`Plan: ${doc.planStatus} — ${doc.pages.length} page(s), ${totalPanels(doc)} panels`);
    for (const p of [...doc.pages].sort((a, b) => a.n - b.n).slice(0, 40)) {
      const a = p.render.status === 'ready' ? p.render.asset : undefined;
      const shape = a && !aspectMatches(f.pageAspect, a.w, a.h) && a.w && a.h ? `, drawn ${aspectFromSize(a.w, a.h)}` : '';
      const status = `[${renderWord(p.render.status, isPageStale(doc, p))}${shape}${typeof p.render.qc?.score === 'number' ? `, qc ${p.render.qc.score.toFixed(2)}` : ''}]`;
      const laidOut = family ? compositionOf(doc, p) : undefined;
      lines.push(compact ? `- p${p.n} ${status}` : `- p${p.n} ${status} ${clip(p.summary, 110)} (${p.panels.length} panels${laidOut ? `, ${laidOut.name}` : ''})`);
    }
  } else {
    lines.push('Plan: none yet');
  }
  lines.push(
    !bookHasCover(doc)
      ? 'Cover: none, their choice'
      : `Cover: ${renderWord(doc.cover.render.status)}${doc.cover.title ? ` (title “${clip(doc.cover.title, 80)}”)` : ''}${(doc.cover.lettering ?? 'in_art') === 'overlay' ? ', title lettered on top (free edits)' : ''}`
  );
  return lines.join('\n');
}

// ── Conversation window ──────────────────────────────────────────────────────

/**
 * One card as words for the model. Breakdown cards are live views: `doc` (when given) counts their pages. `outcome`
 * (SETTLE-CORE, behind SETTLED_CARDS) is the settled card's outcome in words (settle.outcomeForModel): it replaces the
 * options card's "answered:" suffix and closes the gate and conflict brackets. '' (an open or live card) adds nothing.
 * Never an amount.
 */
const cardText = (card: Card, cardDoc?: ComicDoc, outcome?: string): string => {
  const tail = outcome ? `; ${outcome}` : '';
  switch (card.type) {
    case 'options': {
      if (card.blocking === false) {
        // Picked for you: a decision already applied, never a question the user still owes.
        const pick = card.choices.find((c) => c.id === card.picked)?.label ?? '';
        const by = card.answered?.includes(card.picked ?? '') ? 'the creator picked' : 'you picked';
        return `[picked for the creator (${clip(card.about || 'other', 24)}): ${clip(card.question, 120)} — ${by} ${clip(pick, 40)}; others: ${card.choices.filter((c) => c.id !== card.picked).map((c) => clip(c.label, 40)).join(' / ')}]`;
      }
      const asked = `[asked: ${clip(card.question, 160)} — options: ${card.choices.map((c) => clip(c.label, 40)).join(' / ')}`;
      if (outcome !== undefined) return `${asked}${tail}]`;
      return `${asked}${card.answered?.length ? `; answered: ${answeredLabels(card).join(', ')}` : ''}]`;
    }
    case 'style_choice':
      return '[showed style options to pick from]';
    case 'cast':
      return '[showed the cast]';
    case 'plan':
    case 'breakdown': {
      const what = card.type === 'plan' ? 'page plan' : 'page breakdown';
      const ids = card.type === 'breakdown' && card.pageIds?.length ? new Set(card.pageIds) : null;
      const pages = cardDoc ? cardDoc.pages.filter((p) => !ids || ids.has(p.id)) : [];
      // The counts it was posted with: an earlier plan is never described with the pages the comic has now.
      const then = planCountsOf(card);
      if (!then && (!cardDoc || card.type === 'plan')) return `[showed the ${what}]`;
      const n = then?.pages ?? pages.length;
      const panels = then?.panels ?? pages.reduce((sum, p) => sum + p.panels.length, 0);
      const now = then && cardDoc && !ids && cardDoc.pages.length !== n ? `; the comic has ${cardDoc.pages.length} now` : '';
      return `[showed the ${what}: ${n} page${n === 1 ? '' : 's'}, ${panels} panel${panels === 1 ? '' : 's'}${now}]`;
    }
    case 'gate':
      return `[asked the user to approve a spend${tail}]`;
    case 'work_plan': {
      // A plan of work: its rows as words, never an amount (a governed creator's Director never repeats one).
      const rows = (Array.isArray(card.steps) ? card.steps : []).map((s) => clip(s.label, 40)).join(' · ');
      const live = cardDoc?.workPlan && cardDoc.workPlan.id === card.planId && !card.closed ? cardDoc.workPlan.status : undefined;
      const state = outcome ? '' : live === 'proposed' ? '; waiting for the creator to approve' : live === 'running' ? '; approved and running' : live === 'paused' ? '; approved, paused' : '';
      return `[offered a plan of work: ${rows}${state}${tail}]`;
    }
    case 'renders':
      return `[drawing: ${clip(card.label, 80)}]`;
    case 'notice':
      return `[${card.tone}: ${clip(card.text, 200)}]`;
    case 'model_outage':
      return outageCardText(card);
    case 'credit': {
      // Money stopped a paid step (credit-safety.md). Never an amount: the model must not repeat one to a governed user.
      const names = (card.keys?.length ? card.keys.map((k) => k.provider) : [card.provider]).map((p) => (p === 'gemini' ? 'Gemini' : 'OpenRouter'));
      const key = card.payer === 'own_key' ? `the creator's ${names.join(' and ')} key${names.length > 1 ? 's' : ''}` : 'the included usage';
      if (card.reason === 'short') {
        return `[not started: not enough credit on ${key} for ${clip(card.what || 'that step', 80)}; nothing was charged${card.fits ? `; it offers to draw the first ${card.fits.pages} pages that fit` : ''}]`;
      }
      const left = typeof card.notStarted === 'number' && card.notStarted > 0 ? `; ${card.notStarted} not started and not charged` : '';
      const why = card.keys?.length ? 'were all refused (out of credit or no image quota)' : card.noQuota ? 'has no image quota' : 'ran out of credit';
      return `[drawing stopped: ${key} ${why}${left}; the card offers a top-up or a key switch]`;
    }
    case 'finishing': {
      // "While it draws": the free finishing touches (fn-premiere). Its title ideas as words; the tail says it was skipped.
      const ideas = (Array.isArray(card.titles) ? card.titles : []).map((t) => clip(t, 60)).join(' / ');
      // Without a settled outcome: closed with picks is Done (what the book has), never "skipped".
      const picks = card.skipped && !tail && cardDoc ? finishingPicks(card, cardDoc) : [];
      const closed = card.skipped && !tail ? (picks.length ? `; done: ${picks.join(', ')}` : '; the creator skipped them') : '';
      return `[offered free finishing touches while the pages draw${ideas ? ` with title ideas: ${ideas}` : ''}${closed}${tail}]`;
    }
    case 'source_note': {
      // A picture a rule blocked (STY-4): the rule's sentence and the looks offered instead, by name (a preset's, or a
      // Studio Original's title). Never a person.
      const looks = (card.looks ?? []).map(lookNameOf).filter(Boolean).join(' / ');
      return `[couldn't use that picture: ${sourceRuleWords(card.code, card.limit)}${looks ? ` closest looks offered: ${looks}` : ''}]`;
    }
    case 'next_issue':
      // PUB-2: the series card (free; the person's tap does the work).
      return `[offered: ${card.mode === 'series' ? 'make it a series' : nextIssueCardLabel(card).toLowerCase()} (free, one tap)${tail}]`;
    case 'collection':
      // PUB-3: the collection card (free; the person's tap makes it). Its stories by title, and the masthead ideas.
      return `[offered to make a ${card.wrapper} of ${card.stories.map((st) => `"${st.title}"`).join(', ')}${card.mastheads.length ? ` with masthead ideas: ${card.mastheads.join(' / ')}` : ''} (free, one tap)${tail}]`;
    case 'release_look': {
      // PUB-1: a free release-look change (design_release), in catalog words and the person's own short lines.
      const before = releaseLookWords(normalizeReleaseLook(card.before)) || 'the default look';
      const after = releaseLookWords(normalizeReleaseLook(card.after)) || 'the default look';
      return `[changed the release look (free): ${before} → ${after}${tail}]`;
    }
    case 'change': {
      // A directed take the Director started (VIS-5): which panel was redrawn from the person's picks; ids only.
      const page = cardDoc?.pages.find((p) => p.id === card.pageId);
      const n = page?.panels.find((p) => p.id === card.panelIds?.[0])?.n;
      return `[redrew ${page && n ? `panel ${n} on page ${page.n}` : 'a panel'} from their picks; the card shows Before/After with Keep, Back to the earlier take (free) and Try another${tail}]`;
    }
    case 'structure_change':
      return card.state === 'done' ? `[changed the pages (free): ${clip(card.words, 200)}]` : `[proposed, waiting for the creator's Approve on the card: ${clip(card.words, 200)}]`;
    case 'variations':
      return `[showed ${card.takes.length} layouts of page ${card.n}: ${card.takes.map((t) => clip(t.name, 40)).join(' / ')}]`;
    case 'ideas':
      return `[offered: ${card.ideas.map((i) => clip(i.title, 100)).join(' / ')}]`;
    case 'review': {
      // What the studio's checks noted, as the comic is now, so "fix the second one" has something to mean.
      const n = Array.isArray(card.lines) ? card.lines.length : 0;
      const facts = cardDoc && n ? reviewFacts(linesOnCard(card, bookReview(cardDoc, { device: false, each: !!card.about }))) : [];
      return `[showed the studio's checks of the drawn comic: ${n || 'nothing'} noted${facts.length ? `; still there: ${facts.join(' | ')}` : ''}${tail}]`;
    }
    case 'layout_change': {
      // A free layout change (LAY-1): which pages took which composition, by catalog name; the book's family when it moved.
      const pages = (Array.isArray(card.changes) ? card.changes : [])
        .slice(0, 8)
        .map((c) => `page ${c.n} ${compositionById(c.after?.composition?.id ?? '')?.name ?? 'its own layout'}`)
        .join(', ');
      const fam = card.family?.after ? `; pages now ${LAYOUT_FAMILIES[card.family.after]?.name ?? card.family.after}${card.family.variety ? `, ${card.family.variety}` : ''}` : '';
      // LAY-5: a page design change names the catalog labels only (ids and labels, never free text).
      if (card.design) {
        const label = (d: { id: string } | null) => (d && PAGE_DESIGN_IDS.includes(d.id as PageDesignId) ? designEntry(d.id as PageDesignId).label : 'Classic (the pages as drawn)');
        return `[changed the page design (free): ${label(card.design.before)} → ${label(card.design.after)}${pages ? `; layouts: ${pages}` : ''}${fam}${tail}]`;
      }
      return `[changed the page layout (free): ${pages || 'no pages'}${fam}${tail}]`;
    }
    case 'draft_offer':
      // The studio's own offer to draft the whole comic (a "you decide" in chat). Only the creator's tap starts it.
      return `[offered to draft the whole comic; ${card.answer === 'draft' ? 'the creator accepted' : card.answer === 'not_now' ? 'the creator said not now' : 'not answered'}]`;
    case 'conflict': {
      const text = conflictCardText(card);
      return tail && text.endsWith(']') ? `${text.slice(0, -1)}${tail}]` : text;
    }
    default:
      return '';
  }
};

/** What stands in for the start form's own lines in an earlier message (shared/comic/ideaLines.ts). */
const START_CHOICES_NOTE = '[the start form\'s choices were set then; the DOC SUMMARY has what holds now]';

/** The card types whose settled outcome the model reads (SETTLE-CORE #2(e)). */
const OUTCOME_CARDS: ReadonlySet<Card['type']> = new Set<Card['type']>(['options', 'gate', 'conflict', 'work_plan', 'finishing']);

/**
 * One message as words for the model. With `outcomes` (and a doc), an options, gate or conflict card reads its settled
 * outcome, judged on `conversation` with this message at `index` (the doc's own conversation may still hold the message
 * being answered, which never counts). Judged by the server's answer rule (passedBy 'user', like recordOptionAnswer): a
 * question only assistant messages followed is still the one the creator's next words may answer, so it reads as asked,
 * never "no option picked", even where the chat already hides it.
 */
const messageText = (m: Msg, doc?: ComicDoc, index = -1, conversation?: Msg[], outcomes = false): string => {
  // The whole reply: what showed and what sat behind More (simple-creation.md § More). The choices of the start form
  // ("Format: 8-page manga.") were set then; read again later they would argue with what the person said since.
  const said = m.role === 'user' ? splitIdea(m.text) : null;
  const parts = said && Object.keys(said.lines).length ? [clip(said.words, 3000), START_CHOICES_NOTE] : [clip(fullReplyText(m), 3000)];
  if (m.attachments?.length) parts.push(`[${m.attachments.length} image(s) attached]`);
  const settleDoc = outcomes && doc && conversation && index >= 0 ? { ...doc, conversation } : undefined;
  for (const card of m.cards || []) {
    const outcome = settleDoc && OUTCOME_CARDS.has(card.type) ? outcomeForModel(card, settleDoc, cardSettle(settleDoc, index, card, { passedBy: 'user' })) : undefined;
    parts.push(cardText(card, doc, outcome));
  }
  return parts.filter(Boolean).join(' ');
};

/**
 * The last messages as provider turns (consecutive same-role turns merged; starts with the user). `opts.outcomes`
 * (settledCardsOn) makes settled options, gate and conflict cards say how they ended (SETTLE-CORE #2).
 */
export function conversationForDirector(conversation: Msg[], window = HISTORY_WINDOW, doc?: ComicDoc, opts: { outcomes?: boolean } = {}): ChatMessage[] {
  const out: ChatMessage[] = [];
  const start = conversation.length - Math.min(window, conversation.length);
  for (const [k, m] of conversation.slice(-window).entries()) {
    const content = messageText(m, doc, start + k, conversation, opts.outcomes === true);
    if (!content) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role && typeof last.content === 'string') last.content = `${last.content}\n\n${content}`;
    else out.push({ role: m.role, content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

const parseMemory = (memory?: string): { summary: string; through?: string } => {
  if (!memory) return { summary: '' };
  const m = MEMORY_MARKER.exec(memory);
  return m ? { summary: memory.slice(0, m.index).trim(), through: m[1] } : { summary: memory.trim() };
};

/** A line put into a reply so that a question it ends with stays the last thing read. */
const beforeLastQuestion = (text: string, line: string): string => {
  const asks = /(^|[.!?…]["'”’)]*\s+|\n)[^.!?…\n]+\?["'”’)]*\s*$/.exec(text);
  if (!asks) return [text, line].filter(Boolean).join(' ');
  const at = asks.index + asks[1].length;
  const said = text.slice(0, at);
  return `${said.trim() ? `${said.trimEnd()} ` : ''}${line}${/\s+$/.exec(said)?.[0] ?? ' '}${text.slice(at).trim()}`;
};

// ── Turn ─────────────────────────────────────────────────────────────────────

/** Tools that plan or price the pages from the format's page count: a kids book is set up before they run (KID-3). */
const BOOK_FIRST_TOOLS: ReadonlySet<string> = new Set(['propose_work_plan', 'plan_pages']);

const TOOL_ACTIVITY: Record<string, string> = {
  update_brief: 'Updating the story',
  add_notes: 'Taking notes',
  set_format: 'Setting the size',
  save_source: 'Reading your script',
  upsert_character: 'Updating the cast',
  remove_character: 'Updating the cast',
  upsert_place: 'Updating places',
  remove_place: 'Updating places',
  remove_from_book: 'Updating the cast',
  set_style: 'Setting the look',
  read_style: 'Looking at your drawings',
  edit_style_trait: 'Correcting the look',
  propose_styles: 'Getting the looks ready',
  render_character_sheets: 'Getting the character pictures ready',
  revise_pages: 'Rewriting pages',
  read_pages: 'Reading the plan',
  edit_panel_text: 'Changing the words',
  set_line: 'Changing a line',
  dialogue_edit: 'Changing the words',
  propose_work_plan: 'Working out the price',
  offer_finishing: 'Thinking of finishing touches',
  render_pages: 'Getting the pages ready',
  edit_page: 'Getting the change ready',
  render_cover: 'Getting the cover ready',
  set_settings: 'Updating settings',
  ask_user: 'Asking you'
};

const parseArgs = (raw: string | undefined): { args: Record<string, unknown>; malformed: boolean } => {
  if (!raw || !raw.trim()) return { args: {}, malformed: false };
  try {
    const parsed = JSON.parse(raw);
    return { args: parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}, malformed: false };
  } catch {
    // Common model slips: fenced JSON or trailing commas.
    const stripped = raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, '').replace(/,\s*([}\]])/g, '$1');
    try {
      const parsed = JSON.parse(stripped);
      return { args: parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}, malformed: false };
    } catch {
      return { args: {}, malformed: true };
    }
  }
};

/** Show up to MAX_TURN_IMAGES images as ≤ 768 px previews (attachments, then carried unassigned images). */
async function loadTurnImages(ctx: StudioContext, images: RefAsset[], attachedCount: number): Promise<MessagePart[]> {
  const parts: MessagePart[] = [];
  for (const [i, a] of images.slice(0, MAX_TURN_IMAGES).entries()) {
    // The upload check's verdict (RefAsset.photo): a drawing is decided, never asked about (ATTACHMENTS).
    const kind = a.photo === false ? ' (a drawing)' : a.photo === true ? ' (a photo)' : '';
    const label = i < attachedCount ? `Attached image ${i + 1}${kind}:` : `Attached image ${i + 1}${kind} (from an earlier message, not assigned yet):`;
    try {
      let url: string;
      try {
        url = await ctx.assets.previewDataUrl(a.path, PREVIEW_EDGE);
      } catch {
        url = await ctx.assets.loadDataUrl(a.path);
      }
      parts.push({ type: 'text', text: label });
      parts.push({ type: 'image_url', image_url: { url } });
    } catch (err) {
      parts.push({ type: 'text', text: `${label.slice(0, -1)} (could not be loaded)` });
      logger.warn('comic_director_image_load_failed', { projectId: ctx.projectId, path: a.path, message: (err as Error)?.message });
    }
  }
  return parts;
}

/** Trademarked names to steer to an homage this turn (prefilter seam ∪ the built-in list), minus ones already explained. */
const ipToSteer = (doc: ComicDoc, text: string, rating: ContentRating): string[] => {
  let fromFilter: string[] = [];
  try {
    fromFilter = prefilterText(text, rating).ip || [];
  } catch {
    fromFilter = [];
  }
  // "Shin-chan" (built-in list) and "shinchan" (prefilter) are one name.
  const keyOf = (n: unknown) => (typeof n === 'string' ? n.toLowerCase().replace(/^the\s+/, '').replace(/[^\p{L}\p{N}]+/gu, '') : '');
  const noted = new Set((doc.safety?.ipNoted || []).map(keyOf));
  const seen = new Set<string>();
  const names: string[] = [];
  for (const n of [...detectNamedIp(text), ...fromFilter]) {
    const key = keyOf(n);
    if (!key || seen.has(key) || noted.has(key)) continue;
    seen.add(key);
    names.push(n.trim());
  }
  return names.slice(0, 4);
};

/**
 * What a failed turn says. A young creator whose allowance ran out reads only "Ask a grown-up for more" (owner decision
 * #3): no limits, no prices, no top-up, whatever voice they chose. Any other failure (LIMIT included: a comic too large
 * to save says what to delete) keeps its own words, in everyday words for the young voice.
 */
export const failureWords = (failure: { code: string; userMessage: string }, tv: Pick<TurnVoice, 'voice' | 'young' | 'seed'>): string =>
  tv.young && failure.code === 'BILLING_DENIED' ? studioLine('run_out', 'young', {}, tv.seed) : plainCopy(failure.userMessage, tv.voice);

/** The model's own words, opened with the recap on the first turns when it gave none (never a duplicate). */
const withEarlyRecap = (text: string, before: ComicDoc, after: ComicDoc, userText: string, tv: Pick<TurnVoice, 'voice' | 'seed'>): string => {
  if (!text || userTurnCount(after) > 2 || understandingChanges(before, after) < 2) return text;
  // The recap phrases are English: never prepend them to a reply in another language.
  if (!/^en\b/i.test(after.format.language || 'en') || /[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(`${userText} ${text}`)) return text;
  if (/^(got it|love it|here(?:['’]?s| is) what|so[,:—-]|ok(?:ay)?[,!.—-]|great[,!.—-]|perfect[,!.—-])/i.test(text.trim())) return text;
  const lower = text.toLowerCase();
  if (after.cast.some((c) => c.name.trim().length > 2 && lower.includes(c.name.trim().toLowerCase()))) return text;
  if ((text.match(/\S+/g) || []).length > 40) return text;
  const recap = recapLine(after);
  return recap ? `${studioLine('recap', tv.voice, { recap }, tv.seed)} ${text}` : text;
};

// ── Option-card answers ──────────────────────────────────────────────────────

type OptionsCard = Extract<Card, { type: 'options' }>;

/** `answered` holds choice ids (what the OptionsCard locks on); the model reads the labels. */
const answeredLabels = (card: OptionsCard): string[] => (card.answered || []).map((a) => card.choices.find((c) => c.id === a)?.label ?? a);

/**
 * The options card a message answers, as the client knows it (OptionsCard): the card's id and the
 * picked choice ids, or `custom` for an answer typed into the card's own field. Optional: without
 * it the message's text is matched against the open cards.
 */
export interface OptionAnswerRef {
  id: string;
  choiceIds?: string[];
  custom?: string;
  /** The person reopened a question that was over (a tap on its closed line) and answered it now. */
  reopened?: boolean;
}

/** Longest custom answer kept on a card (the message itself keeps the full text). */
const CUSTOM_ANSWER_CHARS = 500;

/** Write `answered` on the card `cardId` of message `m` (one 'message' op: it upserts by id). */
function commitAnswer(session: StudioContext['session'], m: Msg, cardId: string, answered: string[]): void {
  const cards = (m.cards || []).map((c) => (c.type === 'options' && c.id === cardId ? { ...c, answered } : c));
  session.commit([{ op: 'message', msg: { ...m, cards } }]);
}

/**
 * Answer the card the client named: 'answered', 'kept' (the card is already answered, or the answer
 * does not fit it — nothing is written: the client said which card, so no other card is guessed), or
 * 'unknown' (no such card in the conversation: fall back to the text).
 */
function answerByRef(session: StudioContext['session'], userText: string, ref: OptionAnswerRef, settled = false): 'answered' | 'kept' | 'unknown' {
  const conv = session.doc.conversation;
  for (let i = conv.length - 1; i >= 0; i -= 1) {
    const m = conv[i];
    if (m.role !== 'assistant') continue;
    const card = m.cards?.find((c): c is OptionsCard => c.type === 'options' && c.id === ref.id);
    if (!card) continue;
    // A Picked card is changed by pick_option; an old client's tap on it arrives as its words, for the Director to do.
    if (card.blocking === false) return 'kept';
    // SETTLED_CARDS: a card the chat has moved past is settled; a late tap on it is ordinary text (the message being
    // routed is not committed yet, so it never counts). A question they reopened takes its answer.
    if (settled && ref.reopened !== true && isPassed(session.doc, i)) return 'kept';
    if (card.answered?.length) return 'kept';
    const ids = [...new Set(ref.choiceIds || [])];
    if (ids.length) {
      const known = ids.every((id) => card.choices.some((c) => c.id === id));
      if (!known || (!card.multi && ids.length !== 1)) return 'kept';
      commitAnswer(session, m, card.id, ids);
      return 'answered';
    }
    // A typed answer is the message itself: recorded only when the card takes one and it is what was sent.
    const custom = (ref.custom || '').replace(/\s+/g, ' ').trim();
    if (!card.allowCustom || !answerIsMessage(userText, custom, card.question, ref.reopened)) return 'kept';
    // Their own words as sent; a reopened question's message also names the question, so there it is the answer alone.
    const said = answerIsMessage(userText, custom, card.question) ? userText.replace(/\s+/g, ' ').trim() : custom;
    commitAnswer(session, m, card.id, [said.slice(0, CUSTOM_ANSWER_CHARS)]);
    return 'answered';
  }
  return 'unknown';
}

/**
 * A tapped option (the client sends the choice's reply as the user's message) is recorded on its
 * card before the message is routed, so a reload or another device shows the question answered and
 * the model's history reads "answered: …" (cardText). With the client's card reference (`ref`) the
 * named card is answered — a typed custom answer too, and the right card when two share labels;
 * without one (or when the named card is not in the conversation) the text is matched: free text
 * that matches no choice leaves the cards as they are, and the most recent unanswered card in the
 * director's window wins.
 * Returns whether a card was answered. The route calls it for every message (fast paths included).
 */
export function recordOptionAnswer(session: StudioContext['session'], userText: string, ref?: OptionAnswerRef, opts: { settled?: boolean } = {}): boolean {
  if (ref) {
    const byRef = answerByRef(session, userText, ref, opts.settled === true);
    if (byRef !== 'unknown') return byRef === 'answered';
  }
  const conv = session.doc.conversation;
  for (let i = conv.length - 1; i >= Math.max(0, conv.length - HISTORY_WINDOW); i -= 1) {
    // Walking back from the end: once a message is passed, every earlier one is too (SETTLED_CARDS).
    if (opts.settled && isPassed(session.doc, i)) break;
    const m = conv[i];
    if (m.role !== 'assistant' || !m.cards?.length) continue;
    for (const card of m.cards) {
      if (card.type !== 'options' || card.blocking === false || card.answered?.length) continue;
      const answered = matchChoices(card, userText);
      if (!answered.length) continue;
      commitAnswer(session, m, card.id, answered);
      return true;
    }
  }
  return false;
}

export interface DirectorTurnInput {
  text: string;
  attachments: AssetRef[];
  sourceSaved?: boolean;
  /** What the user is looking at / has selected (page editor, balloons). */
  focus?: StudioFocus;
  /** SAFETY/IP NOTE from screenTurnInput (adapt decisions), appended to the user turn. */
  safetyNote?: string;
  /** The route already matched this message against the open option cards (recordOptionAnswer), answered or not. */
  optionAnswerHandled?: boolean;
  /** The route sent a young or simple voice's "make me a comic" here as a Simple start (KID-4), instead of the draft
   *  offer: the Book card is the offer. */
  simpleStart?: boolean;
  /**
   * Try again on the turn that stopped part-way on these words (RES-1, resumeTurn.ts): when the comic's lastTurn failed
   * on them, the DOC SUMMARY carries the RESUME line and the turn finishes only what is left.
   */
  resume?: boolean;
}

/**
 * Run one director turn for a user message. Never throws for model/tool failures — they
 * become an honest notice in the conversation; only cancellation ends it quietly. Never
 * silent: when the model writes nothing, composeTurnReply says what the turn actually did,
 * and a reply is re-checked against the renders this turn started before it is committed.
 */
export async function runDirectorTurn(ctx: StudioContext, input: DirectorTurnInput): Promise<void> {
  const session = ctx.session;
  const startedAt = Date.now();
  const userText = (input.text || '').trim();
  const attachments = (input.attachments || []).filter((a) => a?.path);
  const userMsg: Msg = {
    id: newId('msg'),
    role: 'user',
    text: userText,
    at: startedAt,
    ...(attachments.length ? { attachments } : {})
  };
  try {
    if (!input.optionAnswerHandled) recordOptionAnswer(session, userText, undefined, { settled: settledCardsOn(ctx.caps?.admin) });
  } catch (err) {
    logger.warn('comic_director_answer_record_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
  }
  // The turn that stopped part-way on these words, when this is its Try again (read before the new record replaces it).
  const resumeFrom = input.resume ? resumableTurn(session.doc, userText) : undefined;
  // The turn is under way (RES-1): a restart before its reply lands finds it 'running' and offers Try again.
  session.commit([{ op: 'message', msg: userMsg }, { op: 'last_turn', turn: { status: 'running', text: userText, msgId: userMsg.id, at: startedAt } }]);
  const msgId = newId('msg');
  const body: TurnBody = { userMsg, msgId, startedAt, userText, attachments, unread: [], ...(resumeFrom ? { resumeFrom } : {}) };
  try {
    await directorTurnBody(ctx, input, body);
  } catch (err) {
    // The turn's receipt watch stops with the turn, however it ended.
    body.stopWatch?.();
    // Never silent, even when something outside the model loop breaks (a malformed doc, a seam that
    // throws): the user's message always gets an honest answer and a way to try again. Steer notes the
    // turn never read are answered for here too (only a Stop with nothing left unread ends quietly).
    if (session.doc.conversation.some((m) => m.id === msgId)) return;
    const unread = unreadSteerReply(body.unread, ctx.signal.aborted ? 'stopped' : 'ended');
    if (ctx.signal.aborted) {
      // A Stop ends the turn: nothing is left to continue.
      if (unread.line) {
        session.commit([
          { op: 'message', msg: { id: msgId, role: 'assistant', text: `Stopped.\n\n${unread.line}`, at: Date.now(), nextSteps: unread.steps } },
          { op: 'last_turn', turn: null }
        ]);
      } else if (session.doc.lastTurn) session.commit([{ op: 'last_turn', turn: null }]);
      return;
    }
    logger.error('comic_director_turn_crashed', { projectId: ctx.projectId, message: (err as Error)?.message });
    // Try again continues it (RES-1): what it queued is recorded (the rest is in the comic, which the summary shows).
    let done: string[] = [];
    try {
      done = doneLinesOf({ steps: [], runs: body.runs, doc: session.doc, gateBefore: body.gateBefore });
    } catch {
      // The record is a courtesy; the reply below is the promise.
    }
    const steps = [...unread.steps, ...(userText ? [resumeStep(userText)] : [])];
    session.commit([
      {
        op: 'message',
        msg: {
          id: msgId,
          role: 'assistant',
          text: ["Sorry, I couldn't finish that just now. Try again in a moment.", unread.line].filter(Boolean).join('\n\n'),
          at: Date.now(),
          cards: [noticeCard('error', 'The studio assistant hit a snag. Please try again.')],
          ...(steps.length ? { nextSteps: steps } : {})
        }
      },
      { op: 'last_turn', turn: failedTurn({ text: userText, msgId: userMsg.id, at: startedAt }, done, body.runs) }
    ]);
  }
}

/** One turn's fixed inputs, plus the steer notes it never read (set when its loop ends, read by the crash path). */
interface TurnBody {
  userMsg: Msg;
  msgId: string;
  startedAt: number;
  userText: string;
  attachments: AssetRef[];
  unread: SteerNote[];
  /** Stops the turn's commit watch (set once it starts; the crash path calls it). */
  stopWatch?: () => void;
  /** The failed turn this Try again continues (RES-1): its RESUME line goes in the DOC SUMMARY. */
  resumeFrom?: LastTurn;
  /** What the crash path records of a turn that broke (RES-1): the drawings it queued and the approval open before it. */
  runs?: RenderTarget[];
  gateBefore?: string;
}

/** A continued turn's draw intent (RES-1): once the failed turn queued a drawing, "another take" is not asked again. */
const resumedIntent = (intent: DirectorTurn['drawIntent'], from?: LastTurn): DirectorTurn['drawIntent'] =>
  from?.drew && intent === 'redraw' ? 'explicit' : intent;

async function directorTurnBody(
  ctx: StudioContext,
  input: DirectorTurnInput,
  t: TurnBody
): Promise<void> {
  const session = ctx.session;
  const { userMsg, msgId, startedAt, userText, attachments } = t;
  const before = session.doc;
  let carried: RefAsset[] = [];
  try {
    carried = carriedImages(before, attachments).filter((r) => r?.path && !attachments.some((a) => a.path === r.path));
  } catch (err) {
    logger.warn('comic_director_carry_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
  }
  const images: RefAsset[] = [...attachments, ...carried];
  // A stated young age lowers the turn's rating to PG (never raises it; recomputed every turn, never stored).
  const rating = ctx.rating ?? turnRating(effectiveRating(before, ctx.caps?.ratingCeiling).rating, before, userText);
  // The safety screen may already carry an IP NOTE (P1-SAFETY); never say it twice.
  const ipNames = /\bIP NOTE\b/.test(input.safetyNote || '') ? [] : ipToSteer(before, userText, rating);
  const turn: DirectorTurn = createDirectorTurn({
    attachments,
    userText,
    sourceSaved: !!input.sourceSaved,
    rating,
    // "yes" to the studio's own "Ready to draw?" counts as asking (director.md §3.4; gates still apply). A Try again that
    // continues a turn (RES-1) reads the words as that turn did, and never starts another take once that turn drew.
    drawIntent: resumedIntent(drawIntentInContext(t.resumeFrom ? docBeforeTurn(before, t.resumeFrom) : before, userText), t.resumeFrom),
    images,
    ...(input.focus ? { focus: input.focus } : {}),
    ...(input.safetyNote ? { safetyNote: input.safetyNote } : {}),
    startedAt,
    runs: [],
    bgErrors: [],
    ipNames,
    // The creator's commits after this rev win over the director's (agent-editor plan §3 A3, conflictGuard.ts).
    startRev: before.rev
  });
  t.runs = turn.runs;
  t.gateBefore = before.gate?.id;
  // VIS-1 USER-SET: this turn's words and focus, so a Director commit keeps the picks on panels it did not name.
  session.directing = { text: userText, ...(input.focus ? { focus: input.focus } : {}) };
  // How this person is talked to this turn (simple-creation.md): the voice, its lengths on this surface, the line seed.
  // ask_user and offer_choices read it from the turn (how many options, what young and simple are asked).
  const tv = turnVoiceOf(ctx, before, { text: userText, seed: msgId });
  turn.voice = tv;
  const intent = attachments.length ? 'act' : turnIntentFor(before, userText);
  // A side question ("how tall is a giraffe?") is answered in place: look_up_fact is the turn's only tool, so nothing in
  // the comic can change; the reply ends with the link the lookup found. With the voices off (COMIC_SIMPLE), every turn
  // keeps the full toolset.
  const side = intent === 'side' && simpleOn(ctx.caps);
  // A Simple start (KID-4, simple-creation.md § Make my comic): set before the toolset, which offers propose_work_plan
  // (the Book card) on it. A turn that adapts a tricky idea (a SAFETY NOTE) is not one: the book waits for the next turn.
  if (!side && !(input.safetyNote || '').trim()) {
    try {
      if (simpleStartOf(ctx, before, tv, { text: userText, images, asked: input.simpleStart === true })) turn.simpleStart = true;
    } catch (err) {
      logger.warn('comic_director_simple_start_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
  }
  // Core tools + the feature groups active this turn (contract §12.1).
  let toolset = buildTurnToolset(ctx, turn, toolGroups());
  let factSource = '';
  let tools: DirectorTool[] = side ? [lookUpFactTool(ctx.signal, (url) => (factSource = url))] : toolset.tools;
  logger.info('comic_director_voice', { projectId: ctx.projectId, voice: tv.voice, ...(side ? { side: true } : {}) });
  // A call by a retired name still works (RETIRED_CORE_TOOLS), but the model is never shown one.
  const byName = () => new Map([...(side ? [] : toolset.aliases), ...tools].map((t) => [t.spec.function.name, t]));
  let toolByName = byName();
  const tracker = newTextSpendTracker();
  const llm = billedLlm(ctx, { stage: 'chat', operation: 'comic.text.director', tracker });
  const byok = spendIsByok(ctx.keys);
  const cost = costFormatterFor(ctx);

  // The reply's work receipt (shared/comic/receipt.ts): the Director's commits and the drawings queued while each tool
  // runs, each with the doc right before it. Started before the summary, so a Simple start's set-up is on it.
  const receiptWatch = watchTurnCommits(session);
  t.stopWatch = () => receiptWatch.stop();
  // A Simple start's book is set up before the model reads the comic (free, one receipt step with its Undo), so the
  // summary and the Book card name the same book and look.
  let ownLook = '';
  if (turn.simpleStart) {
    try {
      const set = applySimpleDefaults(ctx, tv, userText, images, (commit) => receiptWatch.record(commit));
      if (set?.card) turn.cards.push(set.card);
      if (set?.ownLook && set.presetId) ownLook = set.presetId;
    } catch (err) {
      logger.warn('comic_director_simple_defaults_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
  }

  const doc = session.doc;
  const { summary: memory } = parseMemory(doc.memory);
  // With the conflict guard on, the model also hears the A3 rule: ask once before overriding DECIDED or a Conflict: result.
  const contradictions = conflictGuardOn(ctx.caps);
  const samplesOn = styleSamplesOn(ctx.caps);
  const rules = [...toolset.promptRules, ...(contradictions ? [CONFLICT_PROMPT_LINE] : []), ...(side ? [SIDE_TURN_RULE] : []), ...(turn.simpleStart ? [simpleStartRule(tv.voice)] : []), ...(samplesOn ? [STYLE_SAMPLES_RULE] : [])];
  if (doc.directorDraft?.status === 'review') {
    rules.push('The creator chose an AI-led first draft and now has an editable page plan. Use the existing pages and cast for changes. Do not repeat the initial writer pass. If a drawing quote is open, direct the creator to review it before drawing. Never interpret the original draft request as permission for more spending, publishing or sharing.');
  }
  const prompt = rules.length ? `${DIRECTOR_SYSTEM_PROMPT}\n\n${rules.join('\n')}` : DIRECTOR_SYSTEM_PROMPT;
  // The comic model's facts (models.md §3.8, reliability.md §2): a crowded page, an unusable lock, and the
  // model_status fact — health is read live only when something is wrong, bounded, and never fails the turn.
  // The request's PriceBook when it is ready in time (it is memoised: a spend this turn starts reuses it), so the
  // summary's page and planning prices are the chips' and the gate's. A cold catalog never holds a turn long.
  const pricesSoon = priceBookWithin(ctx, DIRECTOR_PRICES_WAIT_MS);
  // dr-chatlink: the person's saved comic defaults, once per turn, time-boxed and fail-open; never on a young creator's
  // turn (owner decision 6) or a side question, and only while they can still apply (no look yet, or no page planned
  // yet): an established comic's turn reads nothing and its prompt carries no block.
  const prefsSoon = !tv.young && !side && ctx.creatorPrefs && creatorPrefsCanApply(doc) ? ctx.creatorPrefs().catch(() => null) : Promise.resolve(null);
  const modelLines = await modelFactLines(ctx, doc, userText, { drawIntent: turn.drawIntent });
  const prices = await pricesSoon;
  const creatorPrefs = await prefsSoon;
  const viewing = viewingLine(doc, ctx.hint, input.focus);
  // What the studio noticed in its own stored checks (dr-eye): one line at the summary tail, never on a side question.
  // Someone says the drawn comic is wrong: the reply carries the review's card (review.ts), so this remark stays out.
  let complaint: Complaint | null = null;
  if (!side && turn.drawIntent === 'none') {
    try {
      complaint = complaintOf(doc, userText, input.focus?.pageId);
    } catch (err) {
      logger.warn('comic_director_complaint_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
  }
  let noticed: Noticed | null = null;
  if (!side && !complaint) {
    try {
      // The cheap sources only (page checks, the ledger, the cast cards, the editions): the phone proof lays out every
      // drawn page's lettering, which is the Review screen's job, never every turn's.
      noticed = noticedOf(doc, { voice: tv.voice, notes: directorNotes(doc, { device: false }) });
    } catch (err) {
      logger.warn('comic_director_noticed_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
  }
  // The first answer of a comic retells the story it heard, whole (simple-creation.md § The first answer).
  const firstAnswer = !side && userTurnCount(doc) <= 1;
  const system = [
    prompt,
    summarizeDocForDirector(doc, byok, [...toolset.summaryLines, ...modelLines, ...(viewing ? [viewing] : []), ...(samplesOn ? [styleSamplesLine(doc, { readPrice: cost.approx(quoteStyleRead(ctx, doc).usd) })] : []), ...(t.resumeFrom ? resumeLines(t.resumeFrom) : [])], { userText, focus: input.focus, cost, contradictions, voice: tv.voice, book: turnBookShape(ctx, doc, tv, userText), ...(prices ? { prices } : {}), ...(noticed ? { noticed: noticed.line } : {}) }),
    // How to talk (rules 2, 3 and 8 point here): after the summary, so the prompt and the groups' rules keep their place.
    voiceRules(firstAnswer ? firstAnswerOf(tv.profile) : tv.profile, intent, { young: tv.young, // The first answer ends on the Book card, look picked: looks to choose from there would take its price away.
      firstComic: firstComicVoice(ctx.caps, doc, turn.simpleStart ? [] : toolset.tools.map((t) => t.spec.function.name)) }),
    creatorPrefs || '',
    memory ? `MEMORY (older conversation):\n${clip(memory, 3000)}` : ''
  ]
    .filter(Boolean)
    .join('\n\n');
  const history = conversationForDirector(doc.conversation.filter((m) => m.id !== userMsg.id), HISTORY_WINDOW - 1, doc, { outcomes: settledCardsOn(ctx.caps?.admin) });
  const imageParts = await loadTurnImages(ctx, images, attachments.length);
  let hint: string | undefined;
  try {
    // With the doc: lower-case names and fuzzy cast matches resolve ("mya" → MAYA, "existing, 2 refs").
    hint = images.length ? refIntentHint(userText, images.length, before) : undefined;
  } catch {
    hint = undefined;
  }
  // The Director's own view (ideas.ts): an idea taken by its name is done now, free; "what would you change?" is answered
  // from the page doctor's reading, with the ideas on a card.
  const wantsIdeas = !side && !images.length && !(input.safetyNote || '').trim();
  let asksIdeas = false;
  let ideaNote: string | null = null;
  if (wantsIdeas) {
    try {
      ideaNote = await receiptWatch.during(() => takeIdeaByName(ctx, turn, userText));
      asksIdeas = !ideaNote && !complaint && asksForIdeas(userText) && before.pages.some((p) => p.panels.length > 0);
      if (asksIdeas) ideaNote = askedIdeasNote(ideasNow(ctx, tv.voice));
    } catch (err) {
      logger.warn('comic_director_ideas_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
  }
  const notes = [
    ideaNote ?? '',
    complaint ? complaintNote(doc, complaint) : '',
    input.safetyNote ? input.safetyNote.trim() : '',
    ipNames.length ? ipNoteFor(ipNames) : '',
    hint ? `REF HINT: ${hint}` : ''
  ].filter(Boolean);
  const currentText =
    (userText || (attachments.length ? '(The user sent images without a message.)' : '')) +
    (images.length > MAX_TURN_IMAGES ? `\n(${images.length} images available; the first ${MAX_TURN_IMAGES} are shown.)` : '') +
    (notes.length ? `\n\n${notes.join('\n')}` : '');
  const messages: ChatMessage[] = [
    { role: 'system', content: system },
    ...history,
    { role: 'user', content: imageParts.length ? [{ type: 'text', text: currentText }, ...imageParts] : currentText }
  ];
  // Providers need the conversation to open with a user turn after the system prompt.
  if (messages[1]?.role !== 'user') messages.splice(1, 0, { role: 'user', content: '(continuing)' });

  // Watch what this turn sets in motion: queued render targets and background error notices,
  // so the committed reply can be checked against what actually happened (honest outcomes).
  // A model_outage card is the studio pausing a run (reliability.md §2): the reply must never claim it started.
  const outages: OutageCard[] = [];
  const unwatch = session.subscribe((e) => {
    if (e.type !== 'ops') return;
    for (const op of e.ops) {
      if (op.op === 'render' && op.patch?.status === 'queued') turn.runs!.push(op.target);
      else if (op.op === 'message' && op.msg.role === 'assistant' && op.msg.id !== msgId) {
        for (const card of op.msg.cards || []) {
          if (card.type === 'notice' && card.tone === 'error' && card.text) turn.bgErrors!.push(card.text);
          else if (card.type === 'model_outage' && !outages.some((o) => o.id === card.id)) outages.push(card);
        }
      }
    }
  });

  // The right book for the reader (KID-3, docs/features/simple-creation.md § The right book): a kids book is set up once
  // per turn, free, on the receipt with its Undo — right before a tool plans or prices the pages (so a plan card and the
  // reply name the same book), else at the end of a turn about the comic. A side question changes nothing in the comic,
  // and a turn that adapts a tricky idea (a SAFETY NOTE) says one playful sentence only: the book waits for the next turn.
  // A Simple start set its book up before the model ran: the Book card's Length tile is the way to change it, so no
  // How long card joins it.
  const bookTurn = !side && !(input.safetyNote || '').trim() && !turn.simpleStart;
  let book: BookSetUp | null = null;
  let bookTried = false;
  const setUpBookNow = () => {
    if (!bookTurn || bookTried) return;
    bookTried = true;
    try {
      book = setUpBook(ctx, tv, userText, turn.cards, (commit) => receiptWatch.record(commit));
    } catch (err) {
      logger.warn('comic_director_book_shape_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
  };

  const spoken: string[] = [];
  let streamedChars = 0;
  const emitDelta = (text: string) => session.emit({ type: 'delta', msgId, text });
  // Words that came in by voice are read back first ("I heard: …"), so a misheard word is caught before it costs anything.
  const heard = ctx.hint?.input === 'voice' && userText.trim() ? governDollars(studioLine('heard', tv.voice, { text: clip(userText, 160) }, tv.seed), cost.view) : '';
  if (heard && !ctx.signal.aborted) emitDelta(heard);
  // Governed users never see a dollar amount, not even in the live draft (the committed message
  // goes through governDollars below): their stream is governed chunk by chunk, holding back a
  // tail that may still be growing into an amount. A dollar view streams the model's text as is.
  // With a NOTICED line offered, the stream is held the same way so its mark (noticed.ts) never shows: the tail that
  // may still grow into the mark waits for the next piece, and the mark itself is taken out.
  const holdStream = cost.governed || !!noticed;
  let held = '';
  const flushHeld = (final: boolean) => {
    if (!held) return;
    let out = held;
    held = '';
    if (!final) {
      let cut = out.length;
      if (cost.governed) {
        const growing = GROWING_AMOUNT_RE.exec(out);
        if (growing) cut = growing.index;
      }
      if (noticed) cut = Math.min(cut, noticedMarkTail(out));
      held = out.slice(cut);
      out = out.slice(0, cut);
    }
    if (noticed) out = stripNoticedMark(out);
    if (out && !ctx.signal.aborted) emitDelta(cost.governed ? governDollars(out, cost.view) : out);
  };
  const onDelta = (t: string) => {
    if (!t || ctx.signal.aborted) return;
    if (streamedChars === 0 && (spoken.length || heard)) emitDelta('\n\n');
    streamedChars += t.length;
    if (!holdStream) {
      emitDelta(t);
      return;
    }
    held += t;
    flushHeld(false);
  };

  let failure: StudioError | null = null;
  let cancelled = false;
  // Steering (agent-editor plan §3 A2): from here to the end of the loop, POST /steer queues notes for this turn.
  const closeSteer = openSteerOf(session);
  let unread: SteerNote[] = [];
  /** Extra rounds a note that came in during the model's final answer bought (≤ STEER_LIMITS.extraRounds). */
  let extraRounds = 0;
  /** Tool rounds allowed: MAX_TOOL_ROUNDS, plus one per extra round that starts at the limit (so a late note can act). */
  let toolRoundCap = MAX_TOOL_ROUNDS;
  // Full results stay in the model's transcript. Compare each fresh read to the original bytes so an edit or undo
  // that changes the page details is always sent in full. No cross-turn or cross-project state.
  const pageReadResults = new Map<string, string>();
  try {
    let rounds = 0;
    let loadedGroups = 0;
    for (;;) {
      const allowTools = rounds < toolRoundCap && !turn.askedUser;
      // On the forced final round we KEEP sending the tool specs: the history already holds
      // assistant tool_calls and their tool results, and some providers (Anthropic) reject a
      // request that carries those but defines no tools. We discard any tool call made here
      // (see `calls` below) and nudge the model to answer in words instead.
      if (!allowTools && rounds > 0) {
        messages.push({ role: 'user', content: '(Tool limit reached for this turn. Reply to the user now in plain words — do not call tools.)' });
      }
      streamedChars = 0;
      const result: LlmResult = await llm.complete({
        role: 'director',
        messages,
        tools: tools.map((t) => t.spec),
        onDelta,
        signal: ctx.signal
      });
      flushHeld(true);
      // A look's pictures rode this call (dr-eye): it counts toward what the look cost.
      lookCallSent(turn);
      const said = (result.text || '').trim();
      if (said) spoken.push(said);
      const calls = allowTools ? result.toolCalls || [] : [];
      if (!calls.length) {
        // The model has answered. A note the creator sent while it was answering gets one more round instead of
        // being stranded (at most STEER_LIMITS.extraRounds per turn): the answer so far stays, the note follows it.
        if (!turn.askedUser && extraRounds < STEER_LIMITS.extraRounds && !ctx.signal.aborted) {
          const late = takeSteerOf(session);
          if (late.length) {
            extraRounds += 1;
            toolRoundCap = Math.max(toolRoundCap, rounds + 1);
            // An empty answer adds no assistant turn (providers merge the user turns that then meet).
            if (said) messages.push({ role: 'assistant', content: result.text || said });
            messages.push({ role: 'user', content: steerNoteText(late, session.doc) });
            continue;
          }
        }
        break;
      }
      rounds += 1;
      messages.push({
        role: 'assistant',
        content: result.text || '',
        tool_calls: calls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.arguments || '{}' } }))
      });
      // Sequential: every tool mutates the same doc. Re-check for a cancel before each call so
      // a Stop part-way through a round stops starting further (sometimes paid) work, and cap
      // the calls honored per round so a model that fans out can't run an unbounded number.
      for (const [i, call] of calls.entries()) {
        if (ctx.signal.aborted) throw new StudioError('CANCELLED', 'Cancelled.', { status: 499 });
        if (i >= MAX_CALLS_PER_ROUND) {
          messages.push({ role: 'tool', tool_call_id: call.id, content: 'Error: too many tool calls in one round — this one was skipped. Reply to the user or make fewer calls.' });
          continue;
        }
        const tool = toolByName.get(call.name);
        const { args, malformed } = parseArgs(call.arguments);
        let output: string;
        if (!tool) output = `Error: unknown tool "${call.name}".`;
        else if (malformed) output = `Error: the arguments for ${call.name} were not valid JSON. Re-issue the call with complete JSON.`;
        else {
          const actId = newId('act');
          const label = TOOL_ACTIVITY[call.name] ?? toolset.activity[call.name] ?? (side ? 'Looking that up' : undefined);
          // The badge follows THIS call: insert_page is free, but with write:true it runs the (paid) writer.
          const badge = call.name === 'insert_page' && args.write === true ? 'text' : tool.cost === 'paid' ? 'image' : tool.cost;
          // Presence (plan §3 A2/A4): the page and balloons this call works on, so the editor can outline them.
          const where = label ? activityWhere(ctx, turn, call.name, args) : undefined;
          if (label) session.emit({ type: 'activity', id: actId, label, phase: 'start', cost: badge, source: 'director', ...(where ? { where } : {}) });
          // A plan or its price reads the page count: the kids book is set up first, so both name the same book.
          if (BOOK_FIRST_TOOLS.has(call.name)) setUpBookNow();
          let committed = 0;
          const unsubscribe = session.subscribe((e) => {
            if (e.type === 'ops') committed += e.ops.length;
          });
          try {
            output = await receiptWatch.during(() => tool.execute(args));
          } finally {
            unsubscribe();
          }
          const ok = !/^(Error|Refused)\b/.test(output);
          if (label) session.emit({ type: 'activity', id: actId, label, phase: 'end', ok, cost: badge, source: 'director', ...(where ? { where } : {}) });
          const target = callTarget(args);
          turn.log.push({ tool: call.name, ok, cost: tool.cost, result: output.slice(0, 400), ops: committed, ...(target ? { target } : {}) });
        }
        if (!tool || malformed) turn.log.push({ tool: call.name, ok: false, cost: tool?.cost ?? 'free', result: output.slice(0, 400), ops: 0 });
        let content = output.slice(0, 16_000);
        if (call.name === 'plan_pages' && turn.plannedThisTurn && wantsIdeas && !turn.simpleStart) content += planIdeasNote(ideasNow(ctx, tv.voice, true));
        if (call.name === 'read_pages' && content.length > 240 && /^PAGE \d+:/.test(content)) {
          const earlier = pageReadResults.get(content);
          if (earlier !== undefined) content = `Unchanged page details. Use the full read_pages result from tool call ${earlier} earlier in this turn.`;
          else pageReadResults.set(content, call.id);
        }
        messages.push({ role: 'tool', tool_call_id: call.id, content });
      }
      // more_tools: the group it asked for is seated from the next round on, in this same turn.
      if ((turn.loadedGroups?.length ?? 0) !== loadedGroups) {
        loadedGroups = turn.loadedGroups?.length ?? 0;
        toolset = buildTurnToolset(ctx, turn, toolGroups());
        tools = toolset.tools;
        toolByName = byName();
      }
      // look_at_pages (dr-eye): the pages the person asked about, as one message after the round's tool results.
      const lookParts = takeLookImages(turn);
      if (lookParts.length) messages.push({ role: 'user', content: [{ type: 'text', text: '(The drawn pages you asked to look at.)' }, ...lookParts] });
      if (ctx.signal.aborted) throw new StudioError('CANCELLED', 'Cancelled.', { status: 499 });
      // ask_user ends the turn: the question and its chips are the reply.
      if (turn.askedUser) break;
      // Steering (agent-editor plan §3 A2): notes the creator sent while this round ran join before the next model call
      // (drained only when that call follows, so a note is never taken into a turn that is ending; a note that arrives
      // during the final answer buys an extra round above, and one the turn never reads is answered for in the reply).
      // At the tool limit the next call must answer in words, so a note read there could not act: it buys one more tool
      // round (an extra round, ≤ STEER_LIMITS.extraRounds). With none left it stays unread, and the reply's "Send my
      // note" chip answers for it.
      const atToolCap = rounds >= toolRoundCap;
      if (!atToolCap || extraRounds < STEER_LIMITS.extraRounds) {
        const steered = takeSteerOf(session);
        if (steered.length) {
          if (atToolCap) {
            extraRounds += 1;
            toolRoundCap = rounds + 1;
          }
          messages.push({ role: 'user', content: steerNoteText(steered, session.doc) });
        }
      }
    }
  } catch (err) {
    const error = err instanceof StudioError ? err : new StudioError('INTERNAL', 'The studio assistant hit a snag. Please try again.', { cause: err });
    if (error.code === 'CANCELLED' || ctx.signal.aborted) cancelled = true;
    else {
      failure = error;
      logger.warn('comic_director_turn_failed', { projectId: ctx.projectId, code: error.code, message: (err as Error)?.message });
    }
  } finally {
    flushHeld(true);
    unwatch();
    receiptWatch.stop();
    // No later note joins this turn (POST /steer answers NOT_RUNNING and the client queues it); the reply answers for
    // any it never read.
    unread = closeSteer();
    t.unread = unread;
  }

  // Conflicts (agent-editor plan §3 A3): what the creator changed mid-turn was kept; one card asks about the rest.
  // conflictCardFor is null until the guard (wave 1 A3 CONFLICT) holds anything back.
  // Asked on a Stopped turn too: the edits it held back are never dropped without a word (never silent).
  const conflictCard = conflictCardFor(turn);
  if (conflictCard) turn.cards.push(conflictCard);

  const after = session.doc;
  let text = spoken.join('\n\n').trim();
  // NOTICED (dr-eye): the model's own mark is the one sure sign its words brought the note up (the studio's book clause
  // and the look's cost line come later and never count). The mark itself never reaches the reply.
  const noticedSaid = !!noticed && hasNoticedMark(text);
  text = stripNoticedMark(text);
  const cards = [...turn.cards];
  // A provider refusal of the director turn (or a written refusal with no tool work) gets the
  // deterministic, warm redirect — never an error wall, never a strike (providers over-block horror).
  const refused = !cancelled && ((failure && isProviderRefusal(failure)) || (!failure && !turn.log.length && looksLikeRefusal(text)));
  if (refused) {
    if (failure) logger.info('comic_director_provider_refusal', { projectId: ctx.projectId, code: failure.code });
    failure = null;
    // The safety module's one copy (safety.md §3.5): warm text + options, never a strike.
    const redirect = tv.young ? YOUNG_REDIRECT_COPY.provider : REDIRECT_COPY.provider;
    // In this person's voice (its choices are the safety module's own).
    text = studioLine('refusal', tv.voice, {}, tv.seed);
    cards.push({
      type: 'options',
      id: newId('card'),
      question: 'How should we go on?',
      choices: redirect.options.map((o) => ({ id: newId('opt'), label: o.label, reply: o.reply })),
      allowCustom: true
    });
  }
  const notTransient = !!failure && NOT_TRANSIENT_FAILURES.has(failure.code);
  const failureText = failure ? failureWords(failure, tv) : '';
  // When the model said nothing, a not-transient reason is the reply itself (said once, not also as a card).
  const reasonIsReply = notTransient && !text;
  if (failure && !reasonIsReply) cards.push(noticeCard('error', failureText));
  for (const card of turn.cards) if (card.type === 'model_outage' && !outages.some((o) => o.id === card.id)) outages.push(card);
  // refs.md §6.6: photos nobody was assigned are never left hanging — "Who's in these photos?" (free taps). Drawings
  // are decided instead (the look and the lead) with a Picked card to change it; a Picked card never counts as asking.
  // Decided before the receipt is built, so the look and hero the drawing set are on it with their Undo. A side question
  // changes nothing in the comic: images carried from earlier messages wait for a turn about the comic.
  if (!cancelled && !refused && !side && !turn.askedUser && images.length && !cards.some((c) => c.type === 'options' && c.blocking !== false)) {
    try {
      if (unassignedImages(after, images).length) {
        // Your drawings lead (style-from-drawings.md, flag on): a young or simple voice keeps the Picked card (now making
        // the drawings lead, as set_style {drawings:true} does); anyone else is asked what the drawing is for.
        // One question at a time: a photo that still needs a name waits for the next turn about the comic.
        const ask = samplesOn && tv.voice !== 'young' && tv.voice !== 'simple' ? drawingsAsk(after, images) : null;
        const drawn = ask ? null : drawingsPicked(after, images, tv.voice, { samples: samplesOn });
        // The studio asks something on this reply: the Book card waits for the answer (offerForReply).
        if (ask) turn.askedUser = true;
        if (ask) cards.push(ask);
        if (drawn) {
          receiptWatch.record(() => ctx.session.commit(drawn.ops, { origin: 'director', label: 'Your drawing' }));
          // Drawings that now lead are measured for free, as on every other way they come to lead.
          measureAfter(ctx, drawn.ops);
          cards.push(drawn.card);
        }
        const who = ask ? null : whoIsInTheseCard(ctx.session.doc, images);
        if (who) cards.push(who);
        // The studio asked on this reply: nothing else is offered beside the question (the Book card, an idea) and a
        // reply with no words of its own asks it in words.
        const asked = ask ?? who;
        if (asked) {
          turn.askedUser = true;
          if (asked.type === 'options' && !text) turn.question = asked.question;
        }
      }
    } catch (err) {
      logger.warn('comic_director_refs_guard_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
  }
  // What the Director would change, on a card with the pages before and after: when the person asked. Right after a plan
  // it is one quiet chip that asks. Not with a question open, nor on a Simple start (its Book card is the one next step).
  const planned = turn.log.some((l) => l.ok && l.tool === 'plan_pages') && !!turn.plannedThisTurn;
  const quiet: NextStep[] = [];
  if (wantsIdeas && (asksIdeas || planned) && !turn.simpleStart && !cancelled && !refused && !failure && !turn.askedUser) {
    const card = ideasTurnCard(ctx, tv.voice, planned);
    if (card && asksIdeas) cards.push(card);
    else if (card) quiet.push(WHAT_WOULD_YOU_CHANGE);
  }
  // The kids book, unless a tool already set it up (or priced the pages as they were) this turn: one clause at the end
  // of the reply and the Picked length card under it. A set-up made before a Stop or a failure still brings its card
  // (the way to change it); the clause is for a reply that went through.
  if (!cancelled && !refused && !failure) setUpBookNow();
  // Sentences that always show, after the reply's own: the book that was set up, and what the studio picked.
  const always: string[] = [];
  const setUp = book as BookSetUp | null;
  if (setUp) {
    cards.push(setUp.card);
    if (!cancelled && !refused && !failure) always.push(setUp.clause);
  }
  // The one offer (simple-creation.md § One offer): the reply that changed the book carries its card, priced for the comic
  // as the whole turn left it; a reply that changed nothing leaves the card where it is, and one that asks something waits
  // for the answer. Also after a Stop or a failure (what landed before it counts). Nothing of it is committed here: its ops
  // go with the reply below, with no await in between. Never throws.
  const cut = cancelled || refused || !!failure;
  // What the person asked to see, or a drawing that started (its cost is in the words): the reply is about that, so the
  // Book card stays where it is and a first one waits for the next reply.
  const recapAsked = !cut && tv.profile.recap && wantsRecap(userText);
  const asked = new Set<Card['type']>([...(asksIdeas ? (['ideas'] as const) : []), ...(recapAsked ? (['recap'] as const) : [])]);
  if (turn.log.some((l) => l.ok && l.tool === 'show_breakdown')) asked.add('breakdown');
  const offered = await offerForReply(ctx, {
    before,
    cards,
    asks: turn.askedUser,
    planned: turn.plannedThisTurn,
    aside: turn.outcome === 'started' || asked.size > 0 || !!complaint,
    wanted: !cut && (!!turn.bookAsked || ((turn.outcome ?? 'nothing') === 'nothing' && !side && (asksForBook(before, userText) || (turn.drawIntent === 'explicit' && !input.focus && offerOpen(ctx.session.doc))))),
    cut
  });
  cards.push(...offered.cards);
  // The comic with this reply's offer in it: what the cards, the chips and the words of the reply are shaped by.
  const withOffer = offered.ops.length ? applyOps(ctx.session.doc, offered.ops) : ctx.session.doc;
  // A complaint is answered with what the studio's checks noted, whatever the model wrote and also when it could not
  // answer: read from the comic as this turn left it, never from the reply.
  if (complaint && !cancelled && !refused) {
    try {
      cards.push(complaintCard(withOffer, complaint, !!turnLookOf(turn)));
    } catch (err) {
      logger.warn('comic_director_review_card_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
  }
  // What the studio picked for a new comic, always shown beside its first Book card (never folded, never a price).
  if (turn.simpleStart && offered.state === 'offered' && !cut) always.push(pickedLine(ctx.session.doc, { look: ownLook, ...startAsked(ctx, ctx.session.doc, tv, userText) }));
  // The card is further up and nothing about it changed: one quiet, free way back to it.
  if (offered.state === 'same' && !cut && offerOpen(withOffer) && !offerWaits(withOffer) && !cards.some((c) => c.type === 'style_presets')) quiet.push(SEE_YOUR_BOOK);
  // What the turn changed, each change with its own Undo (also on a Stopped or failed turn: what changed before the stop
  // is never silent). Labels in this person's voice; governed people never read an amount, even one they typed.
  const doneSteps = turnSteps(turn.log, (tool) => (toolByName.has(tool) ? TOOL_ACTIVITY[tool] ?? toolset.activity[tool] ?? (side ? 'Looking that up' : undefined) : undefined));
  const receipt = turnReceipt(receiptWatch, {
    doc: ctx.session.doc,
    steps: doneSteps,
    voice: tv.voice,
    ...(cost.governed ? { words: (s: string) => governDollars(s, cost.view) } : {}),
    projectId: ctx.projectId
  });
  const advice = modelAdviceOf(turn);
  // The words are the studio's (a template), not the model's: the young voice reads them in everyday words.
  let templated = false;
  if (!cancelled && !refused) {
    // The early recap line only for the voices that recap (balanced, detailed), never beside a Simple start's own story.
    if (text) {
      text = reconcileReply(tv.profile.recap && !turn.simpleStart ? withEarlyRecap(text, before, after, userText, tv) : text, { after, turn });
    } else if (!failure && !outages.length && advice) {
      // The model asked model_options and wrote nothing: the studio says the trade-off from the same numbers. The young
      // voice never reads a model's name or price: one line that the comic keeps its art helper.
      const said = modelAdviceReply(advice, cost);
      text = tv.voice === 'young' ? studioLine('model_kept', 'young', {}, tv.seed) : said.text;
      templated = true;
      // R5 / an outage: waiting comes first, so the retry chips lead (models.md §3.6 G); one picker chip.
      if (advice.streak.count >= R5_FAILURES || advice.outage) pushOutageSteps(turn, after, byok, said.steps);
      else pushNextSteps(turn, said.steps);
    } else if (failure) {
      // Never claim work "keeps drawing" when it already failed (b4b5774f): say what really happened.
      templated = true;
      const runLine = runFailureLine(after, runOutcome(after, turn));
      text = reasonIsReply
        ? [failureText, runLine].filter(Boolean).join(' ')
        : runLine
          ? `Sorry, I couldn't finish my reply. ${runLine}`
          : turn.outcome === 'started' && !(outages.length && !turn.runs?.length)
            ? "Sorry, I couldn't finish my reply. What I started is still being drawn."
            : "Sorry, I couldn't finish that just now. Try again in a moment.";
    } else if (complaint && !outages.length && !turn.log.length) {
      // The model wrote and did nothing: the studio says the fault back, above the card.
      text = complaintLine(withOffer, complaint);
      templated = true;
    } else if (!outages.length) {
      const calm = tv.voice === 'young' || tv.voice === 'simple';
      text = composeTurnReply({ before, after, turn, userText, ...(receipt ? { receipt } : {}), voice: tv.voice, seed: tv.seed, words: calm ? (firstAnswer ? firstAnswerOf(tv.profile) : tv.profile).actWords : undefined });
      // The receipt's own labels are in this voice already, with the person's names and titles as they wrote them.
      const told = changedLine(receipt, (key, vars) => studioLine(key, tv.voice, vars, tv.seed));
      templated = !told || !text.startsWith(told);
    }
    // Never a switch the director can't make, never a start the studio paused (an empty reply gets the outage line).
    const wasEmpty = !text;
    const guarded = guardModelReply(text, { doc: after, outages, queued: turn.runs?.length ?? 0, cost });
    text = guarded.text;
    if (wasEmpty && text) templated = true;
    // The studio's own words in the young voice: everyday words, never "panel" or "render" (the model hears it in VOICE).
    if (templated && text) text = plainCopy(text, tv.voice);
    pushNextSteps(turn, guarded.steps);
    if (advice) {
      // model_options ran: the picker is always one tap away; a failing provider also gets its retry chips (§3.6 G).
      const troubled = advice.streak.count >= R5_FAILURES || !!advice.outage;
      if (troubled) pushOutageSteps(turn, after, byok);
      else if (!turn.nextSteps.some((s) => s.client?.type === 'open_model_picker')) pushNextSteps(turn, modelAdviceReply(advice, cost).steps.filter((s) => s.client));
    }
  }
  // A Stop that changed nothing still posts nothing (an aborted step alone is not news); the turn is over all the same.
  if (cancelled && !text && !cards.length && !unread.length && !receiptCount(receipt)) {
    if (ctx.session.doc.lastTurn || offered.ops.length) ctx.session.commit([...offered.ops, { op: 'last_turn', turn: null }]);
    recordTextSpend(ctx, tracker, 'chat', 'Director');
    return;
  }
  const spokeBeforeStop = cancelled && !!text;
  if (cancelled && !text) text = 'Stopped.';
  // What is set so far, on a card: only when the person asks for it (the receipt and the board tell the rest).
  if (recapAsked) cards.unshift({ type: 'recap', id: newId('card') } as Card);
  // One calm reply (comic-studio-v4.md § One calm reply): everything that must be seen or answered, and one view. What a
  // card left out held is on the receipt, on the Book card or on one quiet chip.
  if (text && !cancelled) text = withoutRepeats(withoutApprovalPrice(text, approvalPrices(cards, withOffer, cost)));
  const calmed = shapeTurn(cards, { doc: withOffer, text, ...(receipt ? { receipt } : {}), asked });
  cards.splice(0, cards.length, ...calmed.cards);
  quiet.unshift(...calmed.steps);
  // Pages written this turn are read before they are paid for: one quiet tap beside the Book card's Approve.
  if (planned && !cut && offerOpen(withOffer) && !cards.some((c) => c.type === 'breakdown')) quiet.unshift(READ_THE_PAGES);
  // Governed users never read dollars, whoever wrote them (a template, or the model) — in the reply
  // and on its cards (ask_user options carry prices the model writes; hosted job notices too).
  if (cost.governed) {
    if (text) text = governDollars(text, cost.view);
    for (let i = 0; i < cards.length; i += 1) cards[i] = governCard(cards[i], cost.view);
  }
  // A side question's answer ends with where it came from (the link stays shown, never folded behind More).
  let sourceLine = '';
  if (side && !cancelled && text) {
    const tail = sourceTailOf(text);
    if (tail.source) {
      text = tail.body;
      sourceLine = `Source: ${tail.source}`;
    } else if (factSource && !text.includes(factSource)) sourceLine = studioLine('source', tv.voice, { source: factSource }, tv.seed);
  }
  // More (simple-creation.md § More): the first sentences show and the rest waits behind More. A sentence with a price,
  // a failure or a safety change always shows; shown + ' ' + more is the whole (already governed) reply.
  let more = '';
  if (text && !cancelled) {
    const shaped = shapeReply(text, shownFor(tv.profile, userTurnCount(after)));
    text = shaped.text;
    more = shaped.more ?? '';
  }
  // Never folded behind More, and never said again when the reply already says it.
  for (const line of always) if (!saysAlready([text, more].filter(Boolean).join(' '), line)) text = [text, line].filter(Boolean).join(' ');
  // A look the person asked for states what it cost (dr-eye), whatever else happened: never folded, never in dollars
  // for a governed person.
  const looked = turnLookOf(turn);
  const lookLine = looked ? lookCostLine(looked.labels, looked.usd, cost.view) : '';
  if (lookLine) text = [text, lookLine].filter(Boolean).join(' ');
  // Pages the writer wrote this turn say what they cost, once and in this person's cost words (comic-studio-v4.md §
  // Writing again).
  const wroteLine = writingCostLine(ctx, turn.wroteUsd ?? 0);
  if (wroteLine) text = beforeLastQuestion(text, wroteLine);
  // The Book card stays further up while this reply asks something: its new price is said here, before the question.
  if (offered.note && !cut) text = beforeLastQuestion(text, offered.note);
  // NOTICED's two free chips, under a reply that brought it up and asks nothing open.
  if (noticed && !cancelled && !failure && !refused && !turn.askedUser && !cards.some((c) => isBlockingCard(c, withOffer)) && noticedSaid) {
    pushNextSteps(turn, noticed.steps);
  }
  text = [heard, text, sourceLine].filter(Boolean).join('\n\n');
  // Honest retry chips for renders this turn started that already failed.
  const run = runOutcome(after, turn);
  if (!cancelled && run.failed.length && !run.busy.length) pushNextSteps(turn, retryNextSteps(after, run.failed, byok));
  // A Try-again chip only when trying again can work; a used-up allowance would fail the same way. It continues this turn
  // (RES-1): the next turn hears what is already done and finishes the rest.
  if (failure && userText && !notTransient) pushNextSteps(turn, [resumeStep(userText)]);
  // Notes the turn never read: one honest line, and their chips first (they never fall off the chip cap). On an
  // outage or R5 turn the retry/wait chip leads on purpose (models.md §3.6 G; a note sent now would meet the same
  // outage), so the note chips follow the first outage chip instead.
  const unreadReply = unreadSteerReply(unread, cancelled ? 'stopped' : 'ended');
  if (unread.length) logger.info('comic_steer_unread', { projectId: ctx.projectId, count: unread.length, cancelled });
  // Beside an open Book card no chip starts the writing or the drawing.
  const ownSteps = offerOpen(withOffer) ? turn.nextSteps.filter((s) => !startsBookWork(s)) : turn.nextSteps;
  const replySteps = cancelled ? [] : withQuietSteps(ownSteps, turn.askedUser ? [] : quiet);
  let noteAt = 0;
  if (unreadReply.steps.length && replySteps.length && (outages.length || (advice && (advice.streak.count >= R5_FAILURES || advice.outage)))) {
    let outageLabels = new Set<string>();
    try {
      outageLabels = new Set(outageNextSteps(after, byok).map((s) => s.label));
    } catch {
      /* the picker chip still marks the outage chips */
    }
    noteAt = replySteps.findIndex((s) => outageLabels.has(s.label) || s.client?.type === 'open_model_picker') + 1;
  }
  const nextSteps = [...replySteps.slice(0, noteAt), ...unreadReply.steps, ...replySteps.slice(noteAt)].slice(0, DOC_LIMITS.nextSteps);
  // The comic's own next steps, when the turn brought none of its own (closingSteps.ts). Under a complaint they are the
  // way to mend what it names, at its price, and never one that pays for something else.
  const about = complaint?.about.length ? complaint.about : undefined;
  const comicSteps = cancelled || failure ? [] : closingSteps({ after, shown: withOffer, cards, voice: tv.voice, byok, prices, ...(about ? { about } : {}) });
  // A complaint always ends with that way, also when the reply brought chips of its own: a price for another picture gives
  // way to it (a try again after a drawing that failed stays).
  const own = about && !run.failed.length ? nextSteps.filter((s) => !s.action || !isSpendAction(s.action) || drawsNamed(after, s.action, about)) : nextSteps;
  const mend = complaint && !outages.length && own.length && !own.some((s) => s.action && isSpendAction(s.action)) ? comicSteps.filter((s) => s.action || s.label === SEE_WHAT_CHANGED.label) : [];
  const chips = own.length ? [...mend, ...own.filter((s) => !mend.some((m) => m.label === s.label))].slice(0, DOC_LIMITS.nextSteps) : comicSteps;
  const final: Msg = {
    id: msgId,
    role: 'assistant',
    text: [spokeBeforeStop ? `${text} (stopped)` : text, unreadReply.line].filter(Boolean).join('\n\n'),
    at: Date.now(),
    ...(cards.length ? { cards } : {}),
    ...(more ? { more } : {}),
    // The same chips as words, for an app that knows no other kind.
    ...(!cancelled && !failure ? { suggestions: comicSteps.map((s) => s.label) } : {}),
    ...(chips.length ? { nextSteps: chips } : {}),
    ...(receipt ? { receipt } : {}),
    // The note this reply brought up, chips or not: it waits a few messages before it can come up again.
    ...(noticed && noticedSaid && !cancelled ? { noticed: noticed.key } : {})
  };
  // The turn's record (RES-1): a failure keeps what it already did for Try again; anything else ends it.
  const lastTurn: DocOp =
    failure && userText && !notTransient && !cancelled
      ? { op: 'last_turn', turn: failedTurn({ text: userText, msgId: userMsg.id, at: startedAt }, doneLinesOf({ steps: doneSteps, runs: turn.runs, doc: after, gateBefore: before.gate?.id }), turn.runs) }
      : { op: 'last_turn', turn: null };
  // The Book card's old place closes in the same commit that shows it here: it is never on two replies, nor on none.
  const ops: DocOp[] = [...offered.ops, { op: 'message', msg: final }, lastTurn];
  session.commit(ops);
  // Say the IP note once per name (doc.safety.ipNoted, server-only) — only once a real reply carried it.
  if (!cancelled && !failure && !refused && ipNames.length) {
    const noted = [...new Set([...(after.safety?.ipNoted || []), ...ipNames])].slice(-40);
    session.commit([{ op: 'safety', patch: { ipNoted: noted } }]);
  }
  recordTextSpend(ctx, tracker, 'chat', 'Director');

  if (!cancelled) foldMemoryAfterTurn(ctx);
}

/** The memory fold in flight per session (one at a time: the next fold picks up from its ⟦through⟧ marker). */
const foldsInFlight = new WeakMap<StudioContext['session'], Promise<boolean>>();

/**
 * The fold runs after the turn, NOT inside it: the reply is committed, so the turn lock is released
 * and the user's next message is accepted while the fold's model call is still out (a fold inside
 * the lock answered a follow-up with BUSY every ~10th message of a long project). The request's
 * stream stays open for it (ctx.track: the session is retained, `done` counts its spend), it only
 * writes doc.memory, and a fold already running for this session covers the next turn too.
 */
function foldMemoryAfterTurn(ctx: StudioContext): void {
  const session = ctx.session;
  if (foldsInFlight.has(session)) return;
  const work = maybeFoldMemory(ctx)
    .catch(() => false)
    .finally(() => foldsInFlight.delete(session));
  foldsInFlight.set(session, work);
  void ctx.track(work);
}

// ── Memory ───────────────────────────────────────────────────────────────────

const MEMORY_PROMPT = `You keep the running memory of a conversation between a user and the comics studio assistant that is making their comic. Update the memory with the NEW MESSAGES.
Keep: decisions, preferences and dislikes, rejected ideas, promises, open questions, anything the user asked to keep in mind. Skip pleasantries and anything already captured in the doc (titles, cast looks, plan details).
At most 180 words, as short lines starting with "- ". Return only the lines.`;

/**
 * When the conversation is long, fold messages that scrolled out of the director's window
 * into doc.memory with one cheap call. Fail-soft: errors only log.
 */
export async function maybeFoldMemory(ctx: StudioContext, opts: { trigger?: number; window?: number; minBatch?: number } = {}): Promise<boolean> {
  const doc = ctx.session.doc;
  const conv = doc.conversation;
  const window = opts.window ?? HISTORY_WINDOW;
  if (conv.length <= (opts.trigger ?? MEMORY_TRIGGER)) return false;
  const older = conv.slice(0, conv.length - window);
  const { summary, through } = parseMemory(doc.memory);
  const start = through ? older.findIndex((m) => m.id === through) + 1 : 0;
  const fresh = older.slice(Math.max(0, start));
  if (fresh.length < (opts.minBatch ?? MEMORY_MIN_BATCH)) return false;

  const transcript = fresh
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${messageText(m)}`)
    .join('\n')
    .slice(-12_000);
  const tracker: TextSpendTracker = newTextSpendTracker();
  try {
    const result = await billedLlm(ctx, { stage: 'chat', operation: 'comic.text.director', tracker }).complete({
      role: 'director',
      messages: [
        { role: 'system', content: MEMORY_PROMPT },
        { role: 'user', content: `CURRENT MEMORY:\n${summary || '(empty)'}\n\nNEW MESSAGES:\n${transcript}` }
      ],
      temperature: 0.2,
      maxTokens: 700,
      signal: ctx.session.abort.signal
    });
    const updated = (result.text || '').trim().slice(0, 2400);
    if (!updated) return false;
    ctx.session.commit([{ op: 'memory', text: `${updated}\n⟦through:${fresh[fresh.length - 1].id}⟧` }]);
    return true;
  } catch (err) {
    logger.warn('comic_director_memory_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return false;
  } finally {
    recordTextSpend(ctx, tracker, 'chat', 'Conversation memory');
  }
}
