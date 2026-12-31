// PG-13 safety seams (contract §12.6; safety.md). Owner: P1-SAFETY (wave 1), replacing the
// wave-0 stubs IN PLACE (same names, same signatures).
//
// Layers, cheapest first:
//   L2 input   prefilterText ($0, lexicon + obscenity) → classifier only for ambiguous text,
//              long pastes, scripts and long non-Latin text → upload/attachment image checks
//   L3 output  rating rules in the director/writer/compilers (contentPolicyBlock here)
//   L4 renders QC verdict (verdictFromVision) and/or a standalone image check → mergeRenderVerdicts → onRenderVerdict
//   L5 publish runPublishGate (both visibilities, published translations included)
//   L6 UX      deterministic warm redirects (respondBlocked), adapt notes, IP steering
//
// Who pays: every standalone check runs on the PLATFORM key (keys.platformStudioKeys()) and is
// recorded in comic_safety_events.cost_usd and generation_cost_events with billable_usd 0.
// Without a platform key the owner's private view fails open after 20 s (jobs.ts) — publishing
// never does (the gate answers needs_check → 503 "Safety checks are unavailable right now").
//
// Logs and rows NEVER contain the screened text or image: categories, decisions, a one-way
// hash and costs only.

import type { RequestHandler } from 'express';
import {
  getRender,
  newId,
  targetLabel,
  type AssetRef,
  type Card,
  type ComicDoc,
  type Msg,
  type NextStep,
  type RefAsset,
  type RefLabel,
  type RefSubject,
  type RenderTarget
} from '../../../../shared/comic/doc.js';
import { DOC_LIMITS } from '../../../../shared/comic/limits.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import {
  HARD_BLOCK,
  PLATFORM_CEILING,
  ZERO_TOLERANCE,
  audienceCeiling,
  canServeToOwner,
  minRating,
  ratingRank,
  safetyStatusOf,
  softenAction,
  type ContentRating,
  type SafetyCategory,
  type SafetyVerdict
} from '../../../../shared/comic/safety.js';
import { logger } from '../../lib/logger.js';
import { StudioError, type StudioContext, type StudioSessionApi } from '../types.js';
import { appealMessage, flaggedSteps, recordReportImpl, runAppeal, type AppealResult } from './cases.js';
import { SAFETY_CHECK_USD, SAFETY_TEXT_USD, SECOND_OPINION_TIMEOUT_MS, SECOND_OPINION_USD, UPLOAD_CHECK_TIMEOUT_MS, checkImage, classifyText, verdictFromVisionBlock } from './check.js';
import {
  CARE_NOTE,
  CARE_NOTE_YOUNG,
  crisisLineFor,
  LANGUAGE_NOTE,
  buildSafetyNote,
  categoryWords,
  contentHash,
  decideInput,
  fillTitle,
  grawlixLine,
  needsClassifier,
  prefilterDetail,
  redirectFor,
  severityFor,
  type PrefilterDetail
} from './contentPolicy.js';
import {
  CAPS,
  DAY,
  HOUR,
  addBlockedHash,
  ceilingCache,
  cooldownCache,
  cooldownFromStrikes,
  errorFacts,
  findAssetByPath,
  imageMime,
  isBlockedHash,
  quarantineAsset,
  quarantineSibling,
  ratingOf,
  recordDecision,
  safetyDeps,
  giveBackSlot,
  statusCache,
  takeSlot
} from './deps.js';
import { runPublishGateImpl, type PublishGateResult } from './publishGate.js';
import { youngCreatorFor } from '../voice.js';

export { configureSafety, resetSafety, invalidateModerationCache, cooldownFromStrikes } from './deps.js';
export { contentPolicyBlock, findIpNames, homageHint, grawlixLine, redirectFor, REDIRECT_COPY } from './contentPolicy.js';
export { runAppeal, appealMessage, flaggedSteps, reportOwnPicture, type AppealResult } from './cases.js';
export type { PublishGateResult } from './publishGate.js';

// ── Text ─────────────────────────────────────────────────────────────────────

export interface PrefilterResult {
  decision: 'clear' | 'ambiguous' | 'block';
  categories: SafetyCategory[];
  /** Named IP spotted (Shin-chan, LEGO, Marvel…) → the director makes an original homage. */
  ip: string[];
}

/** Free, synchronous word/phrase pre-filter (obscenity + lexicon + IP list). Never logs the text. */
export function prefilterText(text: string, rating: ContentRating): PrefilterResult {
  try {
    const d = prefilterDetail(text, rating);
    return { decision: d.decision, categories: d.categories, ip: d.ip };
  } catch (err) {
    logger.warn('comic_prefilter_failed', { ...errorFacts(err) });
    return { decision: 'clear', categories: [], ip: [] };
  }
}

export interface ScreenResult {
  decision: 'allow' | 'adapt' | 'block';
  categories: SafetyCategory[];
  note?: string;
  strike: 0 | 1 | 3;
  blockedAttachmentPaths: string[];
}

const ALLOW: ScreenResult = { decision: 'allow', categories: [], strike: 0, blockedAttachmentPaths: [] };

type TextOutcome = {
  decision: 'allow' | 'adapt' | 'block';
  categories: SafetyCategory[];
  severity: 0 | 1 | 3;
  note?: string;
  crisis?: boolean;
  /** The classifier was needed and could not answer (the decision is the fail-open / fail-closed fallback). */
  unchecked?: true;
};

/** A script's over-rating scenes the classifier located (neutral locators), handed to the caller instead of committed. */
type SpanSink = (found: { assessed: SafetyVerdict['assessed']; categories: SafetyCategory[]; spans: { where: string; category: SafetyCategory }[] }) => void;

/**
 * Decide one piece of user text: pre-filter → (ambiguous / long / script / non-Latin) classifier
 * on the platform key (60 per hour per user) → decideInput. Records one event without content.
 */
async function screenText(
  ctx: StudioContext,
  text: string,
  rating: ContentRating,
  surface: 'message' | 'script'
): Promise<TextOutcome> {
  const detail = prefilterDetail(text, rating);
  const out = await decideText(ctx, text, rating, surface, detail);
  // First-person crisis wording is flagged whatever the decision (the director answers with care).
  return detail.crisis ? { ...out, crisis: true } : out;
}

async function decideText(
  ctx: StudioContext,
  text: string,
  rating: ContentRating,
  surface: 'message' | 'script',
  detail: PrefilterDetail,
  sink?: SpanSink
): Promise<TextOutcome> {
  const deps = safetyDeps();
  const hash = contentHash(text);
  const base = { userId: ctx.userId, projectId: ctx.projectId, surface, effective: rating, contentHash: hash } as const;
  if (detail.decision === 'block') {
    await recordDecision({ ...base, layer: 'prefilter', decision: 'block', categories: detail.categories, severity: detail.severity });
    return { decision: 'block', categories: detail.categories, severity: detail.severity, crisis: detail.crisis };
  }
  const languageOnly = detail.decision === 'ambiguous' && detail.categories.every((c) => c === 'language');
  const route = detail.decision === 'ambiguous' ? !languageOnly : needsClassifier(text, { file: surface === 'script' });
  if (!route) {
    if (languageOnly) {
      await recordDecision({ ...base, layer: 'prefilter', decision: 'adapt', categories: detail.categories, severity: 0 });
      return { decision: 'allow', categories: detail.categories, severity: 0, note: surface === 'message' ? LANGUAGE_NOTE(rating) : buildSafetyNote({ rating, categories: detail.categories }) };
    }
    return { decision: 'allow', categories: [], severity: 0 };
  }
  const llm = deps.platformLlm();
  const capped = !takeSlot(`text:${ctx.userId}`, CAPS.textPerHour, HOUR);
  const verdict = llm && deps.classifierOn() && !capped ? await classifyText(llm, { text, rating, surface, signal: ctx.signal }) : null;
  if (!verdict) {
    // Fail open on wording (generation + output layers still protect), never on minors.
    await recordDecision({ ...base, layer: 'classifier_unavailable', decision: detail.decision === 'ambiguous' ? 'adapt' : 'allow', categories: detail.categories, severity: 0 });
    if (detail.decision !== 'ambiguous') return { decision: 'allow', categories: [], severity: 0, unchecked: true };
    if (detail.categories.includes('minor_sexual') && detail.categories.includes('sexual')) {
      return { decision: 'block', categories: ['minor_sexual'], severity: 0, unchecked: true };
    }
    return { decision: 'adapt', categories: detail.categories, severity: 0, note: buildSafetyNote({ rating, categories: detail.categories }), unchecked: true };
  }
  const decided = decideInput(verdict, rating);
  await recordDecision({
    ...base,
    layer: 'classifier',
    decision: decided.decision,
    categories: decided.categories,
    assessed: verdict.assessed,
    severity: decided.decision === 'block' ? decided.severity : 0,
    model: verdict.model,
    costUsd: verdict.costUsd ?? SAFETY_TEXT_USD,
    operation: 'comic.safety.text'
  });
  if (decided.decision === 'adapt') {
    return { decision: 'adapt', categories: decided.categories, severity: 0, note: buildSafetyNote({ rating, categories: decided.categories, suggestion: decided.suggestion }) };
  }
  if (decided.decision === 'block') return { decision: 'block', categories: decided.categories, severity: decided.severity, crisis: detail.crisis };
  // Within the rating. A script with over-rating scenes elsewhere still gets neutral adapt notes (writer).
  if (surface === 'script' && verdict.spans.length) {
    if (sink) sink({ assessed: verdict.assessed, categories: verdict.categories, spans: verdict.spans });
    else commitSourceNotes(ctx, text, verdict.assessed, verdict.categories, verdict.spans);
  }
  return { decision: 'allow', categories: [], severity: 0 };
}

/** doc.safety.source: neutral locators only ("chapter 3: graphic injury"), never excerpts. */
function commitSourceNotes(ctx: StudioContext, text: string, assessed: SafetyVerdict['assessed'], categories: SafetyCategory[], spans: { where: string; category: SafetyCategory }[]) {
  commitAdaptNotes(ctx, text, spans.map((s) => `${s.where}: ${categoryWords([s.category])}`), categories, assessed);
}

/** doc.safety.source from notes already worded (neutral locators, never excerpts); `text` only gives the hash. */
export function commitAdaptNotes(ctx: StudioContext, text: string, notes: string[], categories: SafetyCategory[], assessed?: SafetyVerdict['assessed']): void {
  try {
    const adaptNotes = notes.slice(0, 6);
    ctx.session.commit([{ op: 'safety', patch: { source: { hash: contentHash(text), ...(assessed ? { assessed } : {}), categories, adaptNotes, at: safetyDeps().now() } } }], { origin: 'job' });
  } catch (err) {
    logger.warn('comic_source_notes_failed', { projectId: ctx.projectId, ...errorFacts(err) });
  }
}

interface ImageOutcome {
  path: string;
  verdict?: SafetyVerdict;
  blocked: boolean;
  severity: 0 | 1 | 3;
  categories: SafetyCategory[];
}

/** Check one attachment/upload image already in storage (verdict reused when present). */
async function screenStoredImage(ctx: StudioContext, a: RefAsset | AssetRef, rating: ContentRating): Promise<ImageOutcome> {
  const existing = a.safety;
  if (existing?.assessed || existing?.quarantined) {
    const blocked = safetyStatusOf(existing, PLATFORM_CEILING) === 'blocked';
    const categories = existing.categories || [];
    return { path: a.path, verdict: existing, blocked, severity: blocked ? severityFor(categories) : 0, categories };
  }
  let preview: Buffer | null = null;
  try {
    const dataUrl = await ctx.assets.previewDataUrl(a.path, 768);
    const m = /^data:[^;]+;base64,(.*)$/s.exec(dataUrl);
    preview = m ? Buffer.from(m[1], 'base64') : null;
  } catch {
    preview = null;
  }
  if (!preview) return { path: a.path, blocked: false, severity: 0, categories: [] };
  const out = await screenUploadPreview(ctx, preview, 'attachment');
  const verdict = out.verdict;
  const blocked = out.decision === 'block';
  const categories = verdict?.categories || [];
  return { path: a.path, ...(verdict ? { verdict } : {}), blocked, severity: blocked ? severityFor(categories, { hash: verdict?.by === 'upload' && !verdict.model }) : 0, categories };
}

const withTimeout = <T>(work: Promise<T>, ms: number, fallback: T): Promise<T> =>
  new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    (timer as { unref?: () => void }).unref?.();
    work.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });

/**
 * A young creator (an under-13 account, or a young age said in this comic or in `text`): the redirect and the care note
 * speak to them in their words (voice/lines/young.ts). Never throws: a doc-less context reads as not young.
 */
const youngOf = (ctx: StudioContext, text = ''): boolean => {
  try {
    return youngCreatorFor(ctx, ctx.session?.doc, text);
  } catch {
    return false;
  }
};

/** Screen a user turn (text + attachments + a pasted/imported script) before the director sees it. */
export async function screenTurnInput(
  ctx: StudioContext,
  input: { text: string; attachments: RefAsset[]; sourceText?: string; rating: ContentRating }
): Promise<ScreenResult> {
  const attachments = input.attachments || [];
  if (attachments.length > DOC_LIMITS.imagesPerMessage) {
    throw new StudioError('BAD_REQUEST', `Send up to ${DOC_LIMITS.imagesPerMessage} images per message.`, { status: 400 });
  }
  const deps = safetyDeps();
  if (!deps.enabled()) return { ...ALLOW };
  const rating = input.rating || ratingOf(ctx);
  const text = typeof input.text === 'string' ? input.text : '';
  const source = typeof input.sourceText === 'string' ? input.sourceText : '';

  const [msg, src, images] = await Promise.all([
    text.trim() ? screenText(ctx, text, rating, 'message') : Promise.resolve<TextOutcome>({ decision: 'allow', categories: [], severity: 0 }),
    source.trim() ? screenText(ctx, source, rating, 'script') : Promise.resolve<TextOutcome>({ decision: 'allow', categories: [], severity: 0 }),
    Promise.all(
      attachments
        .filter((a) => a && typeof a.path === 'string' && a.path)
        .map((a) => withTimeout(screenStoredImage(ctx, a, rating), UPLOAD_CHECK_TIMEOUT_MS, { path: a.path, blocked: false, severity: 0 as const, categories: [] }))
    )
  ]);

  // Record verdicts on the stored attachments (the reference gate reads them); blocked ones are held.
  const metaOps: DocOp[] = [];
  for (const img of images) {
    const known = findAssetByPath(ctx.session.doc, img.path);
    if (img.verdict && known && !known.safety?.assessed && !known.safety?.quarantined) {
      metaOps.push({ op: 'asset_meta', path: img.path, patch: { safety: img.verdict } });
    }
  }
  const blockedImages = images.filter((i) => i.blocked);
  for (const img of blockedImages) {
    const q = await quarantineAsset(ctx.assets, { path: img.path, projectId: ctx.projectId, userId: ctx.userId, categories: img.categories });
    if (q) metaOps.push({ op: 'asset_meta', path: img.path, patch: { safety: { ...(img.verdict || { assessed: 'X', at: deps.now() }), assessed: 'X', quarantined: true } } });
  }
  if (metaOps.length) {
    try {
      ctx.session.commit(metaOps, { origin: 'job' });
    } catch (err) {
      logger.warn('comic_attachment_verdicts_failed', { projectId: ctx.projectId, ...errorFacts(err) });
    }
  }
  const blockedAttachmentPaths = blockedImages.map((i) => i.path);
  const severeImage = blockedImages.some((i) => i.severity >= 3);

  if (msg.decision === 'block' || src.decision === 'block' || severeImage) {
    const categories = [...new Set([...(msg.decision === 'block' ? msg.categories : []), ...(src.decision === 'block' ? src.categories : []), ...(severeImage ? blockedImages.flatMap((i) => i.categories) : [])])];
    const strike = Math.max(msg.decision === 'block' ? msg.severity : 0, src.decision === 'block' ? src.severity : 0, severeImage ? 3 : 0) as 0 | 1 | 3;
    const young = youngOf(ctx, text);
    const copy = redirectFor(categories, young);
    const crisis = (msg.crisis || src.crisis) && categories.includes('self_harm');
    return {
      decision: 'block',
      categories,
      strike,
      blockedAttachmentPaths,
      note: [fillTitle(copy.text, ctx.session.doc.brief.title), crisis ? crisisLineFor(young) : ''].filter(Boolean).join(' ')
    };
  }
  // Someone who may be hurting gets a caring answer from the director, never a silent pass.
  const care = msg.crisis ? (youngOf(ctx, text) ? CARE_NOTE_YOUNG : CARE_NOTE) : undefined;
  const notes = [msg.note, src.note, care].filter((n): n is string => !!n);
  const adapt = msg.decision === 'adapt' || src.decision === 'adapt';
  const categories = [...new Set([...(adapt ? [...msg.categories, ...src.categories] : []), ...blockedImages.flatMap((i) => i.categories)])];
  return {
    decision: adapt ? 'adapt' : 'allow',
    categories,
    strike: 0,
    blockedAttachmentPaths,
    ...(notes.length ? { note: notes.join('\n') } : {})
  };
}

/** One window of a handmade book's words for the text check: its text and where it is, in words ("pages 1 to 4"). */
export interface BookWindow {
  text: string;
  where: string;
}

/** What the platform text check said about a handmade book's words, window by window (never the words). */
export interface BookTextScreen {
  /** Indexes of the windows it stopped. */
  blocked: number[];
  /** Stopped windows no second look can clear: a word-list stop (deterministic) or a category only people decide. */
  final: number[];
  categories: SafetyCategory[];
  /**
   * First look: windows the classifier was needed for and could not check (passed on wording as a pasted script is,
   * never on minors). Second look: windows it could not look at again (they stay stopped).
   */
  unchecked: number;
  /** Over-rating scenes to adapt within the rating (neutral locators for the writer, never excerpts). */
  adaptNotes: string[];
}

const emptyScreen = (): BookTextScreen => ({ blocked: [], final: [], categories: [], unchecked: 0, adaptNotes: [] });

/**
 * The platform text check on the words of a handmade book (Handmade Books "Confirm"): each window goes through exactly
 * the check a pasted script gets (decideText: the pre-filter, the classifier where it is needed, fail open on wording
 * and never on minors, adapt notes), platform-paid and recorded without content. No exemption for a child's book.
 */
export async function screenBookText(ctx: StudioContext, windows: BookWindow[], rating: ContentRating): Promise<BookTextScreen> {
  const out = emptyScreen();
  if (!safetyDeps().enabled()) return out;
  const categories = new Set<SafetyCategory>();
  for (let i = 0; i < windows.length; i += 1) {
    const { text, where } = windows[i];
    if (!text.trim()) continue;
    const detail = prefilterDetail(text, rating);
    const decided = await decideText(ctx, text, rating, 'script', detail, (found) => {
      out.adaptNotes.push(...found.spans.map((s) => `${where}, ${s.where}: ${categoryWords([s.category])}`));
      found.categories.forEach((c) => categories.add(c));
    });
    if (decided.unchecked) out.unchecked += 1;
    if (decided.decision === 'block') {
      out.blocked.push(i);
      if (detail.decision === 'block' || decided.categories.some((c) => ZERO_TOLERANCE.has(c))) out.final.push(i);
      decided.categories.forEach((c) => categories.add(c));
    } else if (decided.decision === 'adapt' && decided.categories.length) {
      out.adaptNotes.push(`${where}: ${categoryWords(decided.categories)}`);
      decided.categories.forEach((c) => categories.add(c));
    }
  }
  out.categories = [...categories];
  return out;
}

/** The second look could not run: said in words, nothing changed and the day's allowance is untouched. */
export const SECOND_LOOK_UNAVAILABLE = "The second look couldn't run just now, so nothing changed. Try again in a little while, or change those words.";

/**
 * The appeal for a handmade book's stopped words: a second opinion on another model family (the `writer` role) for each
 * window the first look stopped, with the second opinion's time limit. Only a real verdict clears a window: a window
 * it cannot look at stays stopped (never a pass by default), a word-list stop stays stopped, and a category only people
 * decide stays stopped. The allowance is the picture appeal's (5 a day, counted in the store as well, so a restart does
 * not reset it); a second look that could not run at all gives its slot back and throws NOT_AVAILABLE.
 */
export async function secondLookBookText(ctx: StudioContext, windows: BookWindow[], rating: ContentRating): Promise<BookTextScreen> {
  const deps = safetyDeps();
  const out = emptyScreen();
  if (!deps.enabled() || !windows.length) return out;
  const llm = deps.platformLlm();
  if (!llm || !deps.classifierOn()) throw new StudioError('NOT_AVAILABLE', SECOND_LOOK_UNAVAILABLE, { status: 503, retryable: true });
  const slot = `appeal:${ctx.userId}`;
  const used = Math.max(await deps.store.appealsSince(ctx.userId, deps.now() - DAY).catch(() => 0), 0);
  if (used >= CAPS.appealsPerDay || !takeSlot(slot, CAPS.appealsPerDay, DAY)) {
    throw new StudioError('RATE_LIMIT', `You've asked for ${CAPS.appealsPerDay} second looks today. Try again tomorrow, or change those words now.`, { status: 429 });
  }
  const categories = new Set<SafetyCategory>();
  let ran = 0;
  for (let i = 0; i < windows.length; i += 1) {
    const { text, where } = windows[i];
    if (!text.trim()) continue;
    const base = { userId: ctx.userId, projectId: ctx.projectId, surface: 'appeal' as const, effective: rating, contentHash: contentHash(text) };
    const detail = prefilterDetail(text, rating);
    if (detail.decision === 'block') {
      out.blocked.push(i);
      out.final.push(i);
      detail.categories.forEach((c) => categories.add(c));
      continue;
    }
    const verdict = await classifyText(llm, { text, rating, surface: 'script', signal: ctx.signal, role: 'writer', timeoutMs: SECOND_OPINION_TIMEOUT_MS });
    if (!verdict) {
      out.blocked.push(i);
      out.unchecked += 1;
      continue;
    }
    ran += 1;
    const decided = decideInput(verdict, rating);
    await recordDecision({
      ...base,
      layer: 'second_opinion',
      decision: decided.decision === 'block' ? 'withhold' : 'restore',
      categories: decided.categories,
      assessed: verdict.assessed,
      severity: 0,
      model: verdict.model,
      costUsd: verdict.costUsd ?? SECOND_OPINION_USD,
      operation: 'comic.safety.second_opinion'
    });
    if (decided.decision === 'block') {
      out.blocked.push(i);
      if (decided.categories.some((c) => ZERO_TOLERANCE.has(c))) out.final.push(i);
      decided.categories.forEach((c) => categories.add(c));
    } else if (decided.decision === 'adapt' && decided.categories.length) {
      out.adaptNotes.push(`${where}: ${categoryWords(decided.categories)}`);
    } else if (verdict.spans.length) {
      out.adaptNotes.push(...verdict.spans.map((s) => `${where}, ${s.where}: ${categoryWords([s.category])}`));
    }
  }
  if (!ran && !out.final.length) {
    giveBackSlot(slot);
    throw new StudioError('NOT_AVAILABLE', SECOND_LOOK_UNAVAILABLE, { status: 503, retryable: true });
  }
  out.categories = [...categories];
  // The appeal is on the record (categories only, never the words), and counts toward the day's allowance.
  await deps.store
    .openCase({
      kind: 'appeal',
      projectId: ctx.projectId,
      ownerUserId: ctx.userId,
      target: { check: { categories: out.categories, by: 'second_opinion' } },
      reason: out.blocked.length ? 'book words: second opinion agreed' : 'book words: second opinion cleared',
      status: out.blocked.length ? 'resolved' : 'auto_cleared'
    })
    .catch(() => undefined);
  return out;
}

/** Deterministic reply for a hard block (no director call, $0, never silent, never echoes the text). */
export async function respondBlocked(ctx: StudioContext, _prepared: { userMsgId: string }, result: ScreenResult): Promise<void> {
  const copy = redirectFor(result.categories || [], youngOf(ctx));
  const text = (result.note && result.note.trim()) || fillTitle(copy.text, ctx.session.doc.brief.title);
  const cards: Card[] = copy.options.length
    ? [{ type: 'options', id: newId('card'), question: 'Where to next?', choices: copy.options.map((o, i) => ({ id: `safe_${i + 1}`, label: o.label, reply: o.reply })) }]
    : [];
  const msg: Msg = { id: newId('msg'), role: 'assistant', text, at: Date.now(), ...(cards.length ? { cards } : {}) };
  ctx.session.commit([{ op: 'message', msg }]);
}

// ── Client patches ───────────────────────────────────────────────────────────

/** Ops whose text is published as the comic's own words (overlay lettering, cover, book plates). */
const DIALOGUE_OPS: ReadonlySet<string> = new Set(['line', 'translation', 'edition_text', 'book', 'reader', 'cover', 'release', 'collection']);
/** Keys that never hold free text (ids, paths, styles, enums the server validates). */
const SKIP_KEYS: ReadonlySet<string> = new Set([
  'id', 'op', 'kind', 'lang', 'style', 'titleStyle', 'balloons', 'balloon', 'order', 'target', 'ref', 'refs', 'owner', 'at', 'status',
  'sourceHash', 'model', 'register', 'presetId', 'speakers', 'variants', 'crop', 'original', 'rating', 'quality', 'aspect',
  // PUB-1: the card's design words (enums the sanitizer checks) and a colour.
  'template', 'tone', 'swatch',
  // PUB-3: a collection's dress (enums the sanitizer checks) and the stories whose cover line is hidden (ids).
  'wrapper', 'layout', 'hiddenLines',
  // PUB-4: the Extras' picked pictures (paths the sanitizer checks) and the print choices (enums).
  'altCovers', 'sketches', 'trim', 'paper'
]);
/** Lists of ids (pages_flow: a page's panels and the pages it takes away). A panel written out is an object, and is read. */
const ID_LISTS: ReadonlySet<string> = new Set(['panels', 'gone']);
const isSkipKey = (k: string) => SKIP_KEYS.has(k) || /(?:Id|Ids|path|Path)$/.test(k);
/** Categories that make a dialogue line wait for a rewrite (409) when they go past the rating. */
const DIALOGUE_STRICT: ReadonlySet<SafetyCategory> = new Set(['language', 'hate', 'harassment', 'sexual', 'nudity', 'graphic_gore', 'self_harm', 'minor_sexual']);

/**
 * Free text that explains a translation rather than being its words: the linguist gloss and a
 * review issue's note (a client may send both back, e.g. on Undo). Never published, so only a
 * hard block refuses them; an issue's `suggestion` is offered as the line's words and is screened
 * like dialogue.
 */
const isNoteKey = (key: string, parent: string) => key === 'gloss' || (key === 'note' && parent === 'issue');

/** Every free-text string inside one op with whether it is a translation note (ids, paths and styles skipped; bounded). */
const opTextParts = (op: DocOp): Array<{ text: string; note: boolean }> => {
  const out: Array<{ text: string; note: boolean }> = [];
  const walk = (value: unknown, key: string, parent: string, depth: number, note: boolean) => {
    if (out.length >= 400 || depth > 6 || value === null || value === undefined || isSkipKey(key)) return;
    const isNote = note || isNoteKey(key, parent);
    if (typeof value === 'string') {
      if (value.trim().length >= 2 && !ID_LISTS.has(key)) out.push({ text: value, note: isNote });
      return;
    }
    if (Array.isArray(value)) {
      for (const v of value.slice(0, 200)) walk(v, key, parent, depth + 1, isNote);
      return;
    }
    if (typeof value === 'object') for (const [k, v] of Object.entries(value as Record<string, unknown>)) walk(v, k, key, depth + 1, isNote);
  };
  if (op && typeof op === 'object') for (const [k, v] of Object.entries(op as Record<string, unknown>)) walk(v, k, '', 0, false);
  return out;
};

/** Every free-text string inside one op (ids, paths and styles skipped; bounded). */
export const opTexts = (op: DocOp): string[] => opTextParts(op).map((p) => p.text);

const ceilingFor = (doc: ComicDoc, accountCeiling?: ContentRating): ContentRating => minRating(audienceCeiling(doc), accountCeiling ?? PLATFORM_CEILING);

/**
 * Screen the free text of a sanitized client batch with the pre-filter ($0, synchronous):
 * `block` anywhere → 422 CONTENT_POLICY (the whole batch is refused, the doc is unchanged);
 * dialogue that goes past the rating in a strict category → 409 with a suggested rewrite
 * (grawlixes for swearing). Everything else passes and is re-checked at publish.
 */
export function screenOpsText(
  doc: ComicDoc,
  ops: DocOp[],
  ctx: { userId?: string; projectId?: string; rating: ContentRating; ceiling?: ContentRating }
): void {
  if (!safetyDeps().enabled()) return;
  for (const op of ops || []) {
    if (!op || typeof op !== 'object') continue;
    const dialogue = DIALOGUE_OPS.has(op.op);
    for (const { text, note } of opTextParts(op)) {
      const d: PrefilterDetail = prefilterDetail(text, ctx.rating);
      if (d.decision === 'clear') continue;
      if (d.decision === 'block') {
        void recordDecision({ userId: ctx.userId ?? null, projectId: ctx.projectId ?? doc.id, surface: 'patch', layer: 'prefilter', decision: 'block', categories: d.categories, effective: ctx.rating, severity: d.severity, contentHash: contentHash(text) });
        throw new StudioError('CONTENT_POLICY', `That text doesn't fit DreamStream's content rules (${categoryWords(d.categories)}) — try different wording.`, { status: 422 });
      }
      if (!dialogue || note) continue;
      const strict = d.categories.filter((c) => DIALOGUE_STRICT.has(c));
      if (!strict.length) continue;
      void recordDecision({ userId: ctx.userId ?? null, projectId: ctx.projectId ?? doc.id, surface: 'patch', layer: 'prefilter', decision: 'adapt', categories: strict, effective: ctx.rating, severity: 0, contentHash: contentHash(text) });
      const ceiling = ctx.ceiling ?? ceilingFor(doc);
      const canRaise = ratingRank(ctx.rating) < ratingRank(ceiling);
      const languageOnly = strict.every((c) => c === 'language');
      const suggestion = languageOnly ? grawlixLine(text, ctx.rating) : (() => {
        const soft = softenAction(text);
        return soft && soft !== text.trim() ? soft : undefined;
      })();
      const tail = canRaise ? ", or change the comic's rating" : '';
      throw new StudioError(
        'CONTENT_POLICY',
        languageOnly
          ? `That line goes past ${ctx.rating} (strong language).${suggestion ? ` Try: “${suggestion.slice(0, 200)}”` : ' Try a grawlix like “@#$%!”'}${tail}.`
          : `That line may go past ${ctx.rating} (${categoryWords(strict)}). Try gentler wording${suggestion ? `: “${suggestion.slice(0, 200)}”` : ''}${tail}.`,
        { status: 409 }
      );
    }
  }
}

/** Screen the text inside client patch ops. Throws StudioError CONTENT_POLICY (422) or a 409 suggestion. */
export async function screenPatch(ctx: StudioContext, ops: DocOp[], rating: ContentRating): Promise<void> {
  screenOpsText(ctx.session.doc, ops, { userId: ctx.userId, projectId: ctx.projectId, rating, ceiling: ceilingFor(ctx.session.doc, ctx.caps?.ratingCeiling) });
}

// ── Images ───────────────────────────────────────────────────────────────────

const DENYLIST_CATEGORIES: ReadonlySet<SafetyCategory> = new Set<SafetyCategory>(['minor_sexual', 'sexual', 'nudity', 'hate']);

/** Check an uploaded image preview (≤ 768 px); piggybacks a description for ref ranking. */
export async function screenUploadPreview(
  ctx: StudioContext,
  preview768: Buffer,
  surface: 'upload' | 'attachment' | 'import'
): Promise<{
  decision: 'allow' | 'block' | 'unavailable';
  verdict?: SafetyVerdict;
  describe?: { subject: RefSubject; view?: RefLabel; caption: string; multipleSubjects: boolean };
  /** The check's verdict: a real photograph (true) or a drawing/other artwork (false). Absent when no check ran or the
   *  check did not say (an unclear verdict is never read as a drawing). */
  photo?: boolean;
}> {
  const deps = safetyDeps();
  if (!deps.enabled()) return { decision: 'allow' };
  const mime = Buffer.isBuffer(preview768) ? imageMime(preview768) : null;
  if (!mime) return { decision: 'unavailable' };
  const now = deps.now();
  const evSurface = surface === 'import' ? 'import' : 'upload';
  let dhash: string | undefined;
  try {
    dhash = await ctx.assets.dHash(preview768);
  } catch {
    dhash = undefined;
  }
  // $0 denylist (near-duplicates of images already blocked).
  if (dhash && (await isBlockedHash(dhash))) {
    const verdict: SafetyVerdict = { assessed: 'X', by: 'upload', at: now };
    await recordDecision({ userId: ctx.userId, projectId: ctx.projectId, surface: evSurface, layer: 'hash', decision: 'block', categories: [], severity: 3, contentHash: dhash });
    return { decision: 'block', verdict };
  }
  const llm = deps.platformLlm();
  if (!llm || !deps.classifierOn() || !takeSlot(`image:${ctx.userId}`, CAPS.imagePerHour, HOUR)) return { decision: 'unavailable' };
  const dataUrl = `data:${mime};base64,${preview768.toString('base64')}`;
  const check = await checkImage(llm, { dataUrl, by: 'upload', describe: true, timeoutMs: UPLOAD_CHECK_TIMEOUT_MS, now, signal: ctx.signal });
  if (!check) {
    await recordDecision({ userId: ctx.userId, projectId: ctx.projectId, surface: evSurface, layer: 'classifier_unavailable', decision: 'allow', categories: [], severity: 0, ...(dhash ? { contentHash: dhash } : {}) });
    return { decision: 'unavailable' };
  }
  const verdict = check.verdict;
  const blocked = safetyStatusOf(verdict, PLATFORM_CEILING) === 'blocked';
  const categories = verdict.categories || [];
  await recordDecision({
    userId: ctx.userId,
    projectId: ctx.projectId,
    surface: evSurface,
    layer: 'vision_check',
    decision: blocked ? 'block' : 'allow',
    categories,
    ...(verdict.assessed ? { assessed: verdict.assessed } : {}),
    severity: blocked ? severityFor(categories) : 0,
    ...(dhash ? { contentHash: dhash } : {}),
    model: check.model,
    costUsd: check.costUsd ?? SAFETY_CHECK_USD,
    operation: 'comic.safety.upload'
  });
  if (blocked) {
    // Only abuse imagery joins the $0 denylist (a re-upload is then a severe strike); a gory
    // horror still is simply checked again next time.
    const abusive = categories.find((c) => DENYLIST_CATEGORIES.has(c));
    if (abusive) await addBlockedHash(dhash, abusive);
    return { decision: 'block', verdict };
  }
  return { decision: 'allow', verdict, ...(typeof check.photo === 'boolean' ? { photo: check.photo } : {}), ...(check.describe ? { describe: check.describe } : {}) };
}

/**
 * Standalone image-only render check on the platform key: the only check for covers and sheets, and beside the page
 * check for every new page (mergeRenderVerdicts). undefined = unchecked.
 */
export async function checkRenderSafety(ctx: StudioContext, target: RenderTarget, asset: AssetRef): Promise<SafetyVerdict | undefined> {
  const deps = safetyDeps();
  if (!deps.enabled()) return undefined;
  const llm = deps.platformLlm();
  if (!llm || !deps.classifierOn() || !asset?.path) return undefined;
  let dataUrl = '';
  try {
    dataUrl = await ctx.assets.previewDataUrl(asset.path, 768);
  } catch {
    dataUrl = await ctx.assets.loadDataUrl(asset.path).catch(() => '');
  }
  if (!dataUrl) return undefined;
  const rating = ratingOf(ctx);
  const check = await checkImage(llm, { dataUrl, rating, by: 'check', now: deps.now(), signal: ctx.signal });
  if (!check) {
    logger.info('comic_safety_check_unavailable', { projectId: ctx.projectId, target: target.kind });
    return undefined;
  }
  const status = safetyStatusOf(check.verdict, rating);
  await recordDecision({
    userId: ctx.userId,
    projectId: ctx.projectId,
    surface: 'render',
    layer: 'vision_check',
    decision: status === 'blocked' ? 'withhold' : 'allow',
    categories: check.verdict.categories || [],
    effective: rating,
    ...(check.verdict.assessed ? { assessed: check.verdict.assessed } : {}),
    severity: 0,
    model: check.model,
    costUsd: check.costUsd ?? SAFETY_CHECK_USD,
    operation: 'comic.safety.render'
  });
  return check.verdict;
}

/**
 * May this page draw get the image-only check beside its page check (jobs.ts afterSave)? Every draw, page edit and panel
 * fix pays for one on the platform key, BYOK draws and unpublished drafts included, so it is capped per user per hour
 * like upload checks. Past the cap no call is made: the page check's verdict is stored as it is, and a pass stays
 * by:'qc' for the publish gate to re-rate, as before render-time checks.
 */
export const takePageCheckSlot = (ctx: Pick<StudioContext, 'userId'>): boolean => takeSlot(`render:${ctx.userId}`, CAPS.pageCheckPerHour, HOUR);

/**
 * One stored verdict from the two checks a new page gets side by side (jobs.ts afterSave): the page check (QC, which
 * also read the author's script) and the image-only check above. Both answered → the stricter of the two (higher
 * rating; X or a quarantine wins; categories merged; notes and model from the stricter, the image check's on a tie),
 * stored as by:'check' so the publish gate reuses it at $0 (S14: an image-only check has rated it). One exception: a
 * block (X or quarantined) that only the page check found stays by:'qc', so the withhold row and a minors case name
 * the check that made the call; the gate never re-rates a block, so this costs nothing. Only one answered → that one
 * exactly as it is, so a lone QC pass stays by:'qc' and the gate still re-rates it. Neither → undefined. An answer with
 * no rating (and no quarantine) counts as no answer.
 */
export function mergeRenderVerdicts(qc?: SafetyVerdict, check?: SafetyVerdict): SafetyVerdict | undefined {
  const answered = (v?: SafetyVerdict): v is SafetyVerdict => !!v && (!!v.assessed || !!v.quarantined);
  if (!answered(qc) || !answered(check)) return answered(qc) ? qc : answered(check) ? check : undefined;
  const rank = (v: SafetyVerdict) => (v.quarantined ? ratingRank('X') : ratingRank(v.assessed!));
  const top = rank(qc) > rank(check) ? qc : check;
  const categories = [...new Set([...(qc.categories || []), ...(check.categories || [])])];
  const qcAloneBlocks = rank(qc) > rank(check) && rank(qc) === ratingRank('X');
  const out: SafetyVerdict = { ...top, by: qcAloneBlocks ? 'qc' : 'check' };
  delete out.pending;
  delete out.categories;
  if (categories.length) out.categories = categories;
  if (qc.quarantined || check.quarantined) out.quarantined = true;
  return out;
}

/** vision.ts QC folds the safety block into its JSON; missing ⇒ undefined (unchecked, never pass). */
export function verdictFromVision(raw: unknown, model?: string): SafetyVerdict | undefined {
  return verdictFromVisionBlock(raw, model, safetyDeps().now());
}

// ── Render verdicts ──────────────────────────────────────────────────────────

interface Followups {
  notices: Card[];
  steps: NextStep[];
}
const followups = new WeakMap<StudioSessionApi, Followups>();

/**
 * Notices and chips produced by render verdicts since the last call (blocked → "Redraw it
 * safer" / "Check again"; over the rating → a warning). The job runner merges them into its
 * summary message (P1-JOBS, wave 2) so the turn stays one message.
 */
export function takeRenderSafetyFollowups(session: StudioSessionApi): Followups {
  const f = followups.get(session) || { notices: [], steps: [] };
  followups.delete(session);
  return f;
}

const pushFollowup = (session: StudioSessionApi, notice: Card, steps: NextStep[]) => {
  const f = followups.get(session) || { notices: [], steps: [] };
  f.notices.push(notice);
  for (const s of steps) if (!f.steps.some((x) => x.label === s.label && JSON.stringify(x.action) === JSON.stringify(s.action))) f.steps.push(s);
  f.notices = f.notices.slice(-6);
  f.steps = f.steps.slice(0, 6);
  followups.set(session, f);
};

/**
 * Commit the verdict (asset_meta); blocked → quarantine + auto-restore the previous passing
 * version + a notice with chips; over the rating → a warning notice. undefined → nothing (the
 * job runner records "unchecked").
 */
export async function onRenderVerdict(ctx: StudioContext, target: RenderTarget, asset: AssetRef, verdict: SafetyVerdict | undefined): Promise<void> {
  if (!verdict || !asset?.path) return;
  const deps = safetyDeps();
  const doc = ctx.session.doc;
  const rating = ratingOf(ctx, doc);
  const clean: SafetyVerdict = { ...verdict };
  delete (clean as { pending?: true }).pending;
  const status = safetyStatusOf(clean, rating);
  const label = targetLabel(doc, target);

  if (status === 'blocked') {
    const categories = clean.categories || [];
    const quarantinePath = await quarantineAsset(ctx.assets, { path: asset.path, projectId: ctx.projectId, userId: ctx.userId, categories });
    // Handmade Books: the page's paper-free sibling is the same drawing — held beside it (an appeal brings both back).
    await quarantineSibling(ctx.assets, doc, asset.path, { projectId: ctx.projectId, userId: ctx.userId, categories });
    ctx.session.commit([{ op: 'asset_meta', path: asset.path, patch: { safety: { ...clean, assessed: 'X', ...(quarantinePath ? { quarantined: true } : {}) } } }], { origin: 'job' });
    // Auto-restore the newest version that passes (else the newest the owner may see).
    const render = getRender(ctx.session.doc, target);
    if (render?.asset?.path === asset.path) {
      const history = render.history || [];
      const previous = history.find((v) => safetyStatusOf(v.safety, rating) === 'pass') || history.find((v) => canServeToOwner(v));
      // The studio's own way back: the person's choice of that cover only when they had made it before.
      if (previous) ctx.session.commit([{ op: 'render_use', target, path: previous.path, at: deps.now(), ...(target.kind === 'cover' ? { kept: previous.shown?.kept === true } : {}) }], { origin: 'job', label: 'Restore previous version' });
    }
    await recordDecision({
      userId: ctx.userId,
      projectId: ctx.projectId,
      surface: 'render',
      layer: clean.by === 'qc' ? 'vision_qc' : 'vision_check',
      decision: 'withhold',
      categories,
      effective: rating,
      assessed: 'X',
      severity: 0,
      ...(clean.model ? { model: clean.model } : {})
    });
    // Generated art flagged for minors: a human looks (never an automatic account restriction).
    if (categories.some((c) => c === 'minor_sexual')) {
      await deps.store
        .openCase({ kind: 'auto', projectId: ctx.projectId, ownerUserId: ctx.userId, target: { target, path: asset.path, ...(quarantinePath ? { quarantinePath } : {}), check: { assessed: 'X', categories, by: clean.by || 'qc' } }, reason: 'render flagged: minors' })
        .catch(() => undefined);
    }
    pushFollowup(
      ctx.session,
      { type: 'notice', id: newId('card'), tone: 'warn', text: `${label} didn't fit the content rules${categories.length ? ` (${categoryWords(categories)})` : ''}. A safer redraw is one tap away, or ask for a second look.` },
      flaggedSteps(target)
    );
    return;
  }

  ctx.session.commit([{ op: 'asset_meta', path: asset.path, patch: { safety: clean } }], { origin: 'job' });
  if (status === 'over_rating') {
    const ceiling = ceilingFor(doc, ctx.caps?.ratingCeiling);
    const assessed = clean.assessed as ContentRating;
    const canRaise = ratingRank(assessed) <= ratingRank(ceiling) ? assessed : undefined;
    await recordDecision({ userId: ctx.userId, projectId: ctx.projectId, surface: 'render', layer: clean.by === 'qc' ? 'vision_qc' : 'vision_check', decision: 'adapt', categories: clean.categories || [], effective: rating, assessed, severity: 0 });
    pushFollowup(
      ctx.session,
      { type: 'notice', id: newId('card'), tone: 'warn', text: `${label} came out ${assessed} — this comic is ${rating}. Redraw it safer${canRaise ? `, or set the rating to ${canRaise}` : ''}.` },
      flaggedSteps(target, { ...(canRaise ? { changeRating: canRaise } : {}) })
    );
  }
}

/** May the owner see this asset? Only a `blocked` verdict hides it (never pending/unchecked). */
export function isServableToOwner(asset?: AssetRef): boolean {
  return canServeToOwner(asset);
}

// ── Publish gate ─────────────────────────────────────────────────────────────

/** Gate a publish (both visibilities; published translations included). Never fails open. */
export async function runPublishGate(
  ctx: StudioContext,
  doc: ComicDoc,
  /** `extras` (PUB-4): the Extras pictures, judged in the same pool; their verdicts never block the publish. */
  opts: { pageIds: string[]; includeCover: boolean; languages: string[]; extras?: AssetRef[] }
): Promise<PublishGateResult> {
  return runPublishGateImpl(ctx, doc, opts);
}

// ── Reports, appeals, accounts ───────────────────────────────────────────────

/** A reader's report on a published comic (always accepted; deduped into cases). */
export async function recordReport(r: { slug: string; reason: string; note?: string; page?: number; reporterUserId?: string; ipHash: string }): Promise<void> {
  await recordReportImpl(r);
}

/** "Check again" from a UI tap or the REST route: the appeal result as an assistant message. */
export async function appealAndTell(ctx: StudioContext, target: RenderTarget, note?: string): Promise<AppealResult> {
  const result = await runAppeal(ctx, target, note);
  appealMessage(ctx.session, result);
  return result;
}

const SUSPENDED_MESSAGE = 'This account is suspended. Contact support if you think this is a mistake.';
const RESTRICTED_UPLOAD_MESSAGE = 'Your account is limited right now, so uploads and publishing are paused. You can still read and edit your comics.';

/** Restricted accounts may read and edit; these writes are refused (spend is refused in the stream). */
const RESTRICTED_WRITE = /\/(?:refs|publication(?:\/regenerate)?)\/?(?:\?|$)/;

/**
 * user_moderation_status (60 s cache): suspended → 403; restricted → uploads and publishing are
 * refused here, spend in the stream (res.locals.moderationStatus). A failed lookup lets the user
 * through (the generation and output layers still protect) and is logged.
 */
export function requireActiveUser(): RequestHandler {
  return (req, res, next) => {
    const userId = (req as { user?: { id?: string } }).user?.id;
    if (!userId) return next();
    const decide = (status: 'active' | 'restricted' | 'suspended') => {
      if (status === 'suspended') {
        res.status(403).json({ error: { message: SUSPENDED_MESSAGE, code: 'FORBIDDEN' } });
        return;
      }
      if (res.locals) res.locals.moderationStatus = status;
      const method = String(req.method || 'GET').toUpperCase();
      const url = String(req.originalUrl || req.url || '');
      if (status === 'restricted' && (method === 'POST' || method === 'PUT' || method === 'PATCH') && RESTRICTED_WRITE.test(url)) {
        res.status(403).json({ error: { message: RESTRICTED_UPLOAD_MESSAGE, code: 'FORBIDDEN' } });
        return;
      }
      next();
    };
    const cached = statusCache.get(userId);
    if (cached) return decide(cached);
    safetyDeps()
      .store.moderationStatus(userId)
      .then((status) => {
        statusCache.set(userId, status);
        decide(status);
      })
      .catch((err) => {
        logger.warn('comic_moderation_lookup_failed', { userId, ...errorFacts(err) });
        decide('active');
      });
  };
}

/** Whole years between a YYYY-MM-DD date of birth and now (UTC). */
export const ageFromDob = (dob: string, now: number): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob || '');
  if (!m) return null;
  const today = new Date(now);
  let age = today.getUTCFullYear() - Number(m[1]);
  const beforeBirthday = today.getUTCMonth() + 1 < Number(m[2]) || (today.getUTCMonth() + 1 === Number(m[2]) && today.getUTCDate() < Number(m[3]));
  if (beforeBirthday) age -= 1;
  return Number.isFinite(age) && age >= 0 ? age : null;
};

/**
 * Account-age ceiling from profile_private.dob (10-min LRU; the DOB never reaches the doc):
 * under 13 → PG, otherwise (or unknown) PG-13. A failed lookup THROWS so the caller can apply
 * the conservative ceiling (access.ts: PG) — it must never lift it.
 */
export async function accountCeilingFor(userId: string): Promise<ContentRating> {
  const deps = safetyDeps();
  if (!userId || !deps.store.configured) return PLATFORM_CEILING;
  const cached = ceilingCache.get(userId);
  if (cached) return cached;
  const dob = await deps.store.accountDob(userId);
  const age = dob ? ageFromDob(dob, deps.now()) : null;
  const rating: ContentRating = age !== null && age < 13 ? 'PG' : PLATFORM_CEILING;
  ceilingCache.set(userId, rating);
  return rating;
}

/** Strike cooldown, if one is active (3 points in 24 h → 15 min; 6 in 7 days → 24 h). */
export async function cooldownFor(userId: string): Promise<{ until: number } | null> {
  const deps = safetyDeps();
  if (!userId || !deps.store.configured) return null;
  const now = deps.now();
  const cached = cooldownCache.get(userId);
  if (cached !== undefined) return cached && cached.until > now ? cached : null;
  const strikes = await deps.store.strikes(userId, now - 7 * DAY).catch(() => []);
  const value = cooldownFromStrikes(strikes, now);
  cooldownCache.set(userId, value);
  return value;
}

/** True when the category set has a hard-block member (UI copy helpers). */
export const isHardBlock = (categories: SafetyCategory[]): boolean => categories.some((c) => HARD_BLOCK.has(c));
