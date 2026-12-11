// Client-patch sanitizer "release" (PUB-1; docs/features/publishing-releases.md): the link card's design.
//
//   release { card: ReleaseCard | null }   the template, the picture (a page of THIS comic that is drawn, and a box
//                                          inside it), the quoted line (a line of this comic), the card's one line
//                                          (≤ 40), the tone and its colour; null goes back to today's Cover card.
//
// Free (no spend, no render, no new asset): the server draws the card from it only when the person publishes. The op is
// rebuilt from known keys (release/card.ts normalizeReleaseCard); a picture or a quote this comic does not have, or a
// line over the cap, rejects the batch with a plain 400. The line's words then go through the batch-wide safety screen
// (sanitize/safety.ts) like every published word, and the publish gate checks them again (publishableText).

import type { ComicDoc } from '../../../../shared/comic/doc.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import { CARD_TEMPLATES, normalizeReleaseCard, RELEASE_LIMITS } from '../../../../shared/comic/release/card.js';
import { coverCandidates, EXTRAS_LIMITS, normalizeExtras, normalizePrint, sketchCandidates } from '../../../../shared/comic/release/extras.js';
import { isPrintTrim } from '../../../../shared/comic/release/print.js';
import type { OpSanitizer } from '../extensions.js';
import { StudioError } from '../types.js';

type ReleaseOp = Extract<DocOp, { op: 'release' }>;
type ExtrasOp = Extract<DocOp, { op: 'release_extras' }>;
type PrintOp = Extract<DocOp, { op: 'release_print' }>;

const bad = (message: string) => new StudioError('BAD_REQUEST', message, { status: 400 });
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The card a client may store for this doc, or a refusal in words. */
export function sanitizeReleaseCard(doc: ComicDoc, raw: unknown): NonNullable<ReleaseOp['card']> {
  if (!isObject(raw)) throw bad('Pick a card design.');
  if (!(CARD_TEMPLATES as readonly unknown[]).includes(raw.template)) throw bad(`A card is one of: ${CARD_TEMPLATES.join(', ')}.`);
  if (typeof raw.line === 'string' && Array.from(raw.line.trim()).length > RELEASE_LIMITS.lineChars) throw bad(`The card's line can be up to ${RELEASE_LIMITS.lineChars} characters.`);
  const card = normalizeReleaseCard(raw);
  if (!card) throw bad('That card design isn’t one the studio knows.');
  if (card.crop) {
    const page = doc.pages.find((p) => p.id === card.crop!.pageId);
    if (!page?.render?.asset?.path) throw bad('That picture’s page isn’t drawn any more. Pick another picture.');
  } else if (raw.crop !== undefined && raw.crop !== null) throw bad('That picture isn’t a part of a page.');
  if (card.quoteLineId && !doc.pages.some((p) => p.panels.some((panel) => panel.lines.some((l) => l.id === card.quoteLineId)))) throw bad('That line isn’t in the comic any more.');
  return card;
}

export const sanitizeRelease: OpSanitizer<ReleaseOp> = {
  op: 'release',
  sanitize(doc, op) {
    if (op.card === null) return { op: 'release', card: null };
    return { op: 'release', card: sanitizeReleaseCard(doc, op.card) };
  }
};

/**
 * PUB-4: the Extras section. Only this comic's own earlier covers and its studio-drawn sheets or look board can be
 * picked (never an upload, never a handmade book's photos, never a path from anywhere else); each list ≤ 8. Free: the
 * pictures are checked and copied only when the person publishes (publishGate, snapshot planExtras).
 */
export const sanitizeReleaseExtras: OpSanitizer<ExtrasOp> = {
  op: 'release_extras',
  sanitize(doc, op) {
    if (op.extras === null) return { op: 'release_extras', extras: null };
    const raw = op.extras as unknown;
    if (!isObject(raw) || typeof raw.on !== 'boolean') throw bad('Turn the Extras on or off.');
    if (doc.handmade) throw bad('A handmade book keeps its pages as the child made them: it has no Extras.');
    for (const [key, max, label] of [['altCovers', EXTRAS_LIMITS.altCovers, 'alternate covers'], ['sketches', EXTRAS_LIMITS.sketches, 'sketches']] as const) {
      const list = raw[key];
      if (list === undefined) continue;
      if (!Array.isArray(list) || list.some((p) => typeof p !== 'string')) throw bad(`Pick the ${label} from this comic.`);
      if (new Set(list).size > max) throw bad(`Pick up to ${max} ${label}.`);
    }
    const extras = normalizeExtras(raw);
    if (!extras) throw bad('Those Extras aren’t ones the studio knows.');
    const covers = new Set(coverCandidates(doc).map((c) => c.path));
    if ((extras.altCovers ?? []).some((p) => !covers.has(p))) throw bad('That cover isn’t one of this comic’s earlier covers. Pick another.');
    const sketches = new Set(sketchCandidates(doc).map((c) => c.path));
    if ((extras.sketches ?? []).some((p) => !sketches.has(p))) throw bad('That sketch isn’t one of this comic’s drawings. Pick another.');
    return { op: 'release_extras', extras };
  }
};

/** PUB-4: the owner's last print choices (a trim, crop marks, a home paper). Free; nothing is made on the server. */
export const sanitizeReleasePrint: OpSanitizer<PrintOp> = {
  op: 'release_print',
  sanitize(_doc, op) {
    if (op.print === null) return { op: 'release_print', print: null };
    const raw = op.print as unknown;
    if (!isObject(raw) || !isPrintTrim(raw.trim)) throw bad('Pick a print size.');
    const print = normalizePrint(raw);
    if (!print) throw bad('That print choice isn’t one the studio knows.');
    return { op: 'release_print', print };
  }
};

export const RELEASE_SANITIZERS: OpSanitizer[] = [sanitizeRelease as OpSanitizer, sanitizeReleaseExtras as OpSanitizer, sanitizeReleasePrint as OpSanitizer];
