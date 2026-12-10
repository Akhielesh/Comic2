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
import type { OpSanitizer } from '../extensions.js';
import { StudioError } from '../types.js';

type ReleaseOp = Extract<DocOp, { op: 'release' }>;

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

export const RELEASE_SANITIZERS: OpSanitizer[] = [sanitizeRelease as OpSanitizer];
