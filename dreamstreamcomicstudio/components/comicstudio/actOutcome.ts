// What `studio.act()` resolved to, read without the studio controller. A leaf module (types only), so a part of the
// studio that loads on its own (the Book bench, the share sheet's handmade part) reads an outcome without importing
// useStudio and, through it, the whole studio: the reader, the share sheet and History stay in their own chunks.
// useStudio re-exports it under the same name.

import type { StudioActOutcome } from './types';

/** A StudioActOutcome from whatever `studio.act()` resolved to (null for a controller that resolves void). */
export const actOutcomeOf = (result: unknown): StudioActOutcome | null => {
  if (!result || typeof result !== 'object') return null;
  const r = result as Partial<StudioActOutcome>;
  return typeof r.ok === 'boolean' && typeof r.gated === 'boolean' ? (r as StudioActOutcome) : null;
};

/**
 * Whether the drawing an action asked for may still be running: the connection dropped, no answer came back, or the same
 * tap was already on its way. Only the server's own no means nothing started, so only that puts a change back.
 */
export const mayBeDrawing = (out: StudioActOutcome | null): boolean =>
  !!out && !out.ok && !out.gated && (!!out.lost || !!out.aborted || !!out.unanswered || (!!out.skipped && !out.error));

/** What happened when `mayBeDrawing`, before the words that say the drawing may still be running. */
export const unsureWhy = (out: StudioActOutcome | null): string => (out?.skipped ? 'This drawing was already asked for.' : 'The connection dropped.');

/** Why the server said no to a drawing, for the person ('' when it gave no reason). `young`: a young creator's words. */
export const whyNotDrawn = (out: StudioActOutcome | null, young = false): string =>
  out?.code === 'BILLING_DENIED'
    ? young
      ? 'Not enough drawing time left. Ask a grown-up for more.'
      : 'Not enough left for this drawing. The chat says how to go on.'
    : out?.error?.trim() || '';
