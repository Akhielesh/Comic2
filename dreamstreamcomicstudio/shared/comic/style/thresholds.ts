// The same-hand pass line, one rule for every caller: Handmade Books (handmade/draw.ts handmadePasses) and Your drawings
// lead (check.ts). A page reads as the same hand when its measured fit is at least 0.7 and the page check's sameHand at
// least 0.6; a check that could not answer (no reading, or the fail-open timer won) judges on the fit alone. Frozen by
// thresholds.test.ts: moving a number is an owner decision, re-measured by server/scripts/styleEval.ts first.

export const STYLE_PASS = { fit: 0.7, sameHand: 0.6 } as const;

/** What the pass rule reads: a fit score and, when the check answered, its sameHand. */
export interface PassInput {
  fit: { score: number };
  sameHand?: number;
}

/**
 * true: the same hand; false: drifted; undefined: not checked yet. `fitOnly`: judge on the fit alone (the check's answer
 * came too late to count: the fail-open timer won).
 */
export const stylePasses = (h: PassInput | undefined, opts: { fitOnly?: boolean } = {}): boolean | undefined => {
  if (!h) return undefined;
  if (!(h.fit.score >= STYLE_PASS.fit)) return false;
  return opts.fitOnly === true || h.sameHand === undefined || h.sameHand >= STYLE_PASS.sameHand;
};
