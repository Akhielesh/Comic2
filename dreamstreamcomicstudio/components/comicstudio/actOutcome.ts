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
