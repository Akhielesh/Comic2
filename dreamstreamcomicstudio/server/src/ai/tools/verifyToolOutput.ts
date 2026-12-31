import type { ToolExecResult } from './types.js';

// A pure, deterministic post-check on a structured tool's result. It catches SILENT
// degradation — where a tool returns a success-shaped result that's actually mangled —
// and returns a capability `notice` the chat loop surfaces (notice-only: it never
// retries, mutates artifacts, or changes control flow, so it's safe to run on every
// tool result). The swarm/research paths have a verifier (agents/verify.ts); the default
// chat loop had none.
//
// Every check is a RAW-args-vs-RENDERED-artifact diff or an exact sentinel match — never
// a heuristic on the output's plausibility — so it cannot fire on well-formed data
// (genuine zeros, legitimately-empty results, real errors the tool already noticed).

/**
 * Count the points render_chart had to leave out: a `y` that is there but is not a number, and an empty `x`. A `y` that
 * is missing or null is a gap the model meant, and a real 0 is a value; neither is counted.
 */
const countLeftOut = (rawSeries: unknown[]): { badY: number; noLabel: number } => {
  let badY = 0;
  let noLabel = 0;
  for (const s of rawSeries) {
    const pts = (s as Record<string, unknown>)?.points;
    if (!Array.isArray(pts)) continue;
    for (const p of pts) {
      const { x, y } = (p ?? {}) as Record<string, unknown>;
      if (y !== undefined && y !== null && y !== '' && !Number.isFinite(Number(y))) badY += 1;
      else if (String(x ?? '') === '') noLabel += 1;
    }
  }
  return { badY, noLabel };
};

export const verifyToolOutput = (
  toolName: string,
  args: Record<string, unknown>,
  out: ToolExecResult
): { level: 'warn'; message: string } | null => {
  // Never double-flag a tool that already self-reported a problem (degraded mode,
  // missing key, empty result, real error).
  if (out?.notice) return null;

  if (toolName === 'render_chart') {
    const artifact = out.artifacts?.find((a) => a.type === 'chart');
    // No artifact → the tool already returned "no usable chart data"; nothing to diff.
    if (!artifact) return null;
    const rawSeries = Array.isArray(args?.series) ? (args.series as unknown[]) : [];
    if (!rawSeries.length) return null;
    const { badY, noLabel } = countLeftOut(rawSeries);
    const left: string[] = [];
    if (badY > 0) left.push(`${badY} point${badY === 1 ? '' : 's'} without a usable number`);
    if (noLabel > 0) left.push(`${noLabel} point${noLabel === 1 ? '' : 's'} without a name`);
    // The person reads this under the answer.
    return left.length ? { level: 'warn', message: `The chart leaves out ${left.join(' and ')}, so it does not show everything. Ask for the missing values.` } : null;
  }

  return null;
};
