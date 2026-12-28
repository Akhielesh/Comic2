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

/** The exact "did nothing" sentinel run_python emits (runPython.ts). */
const PY_NO_OUTPUT = 'The code ran but printed nothing and produced no /output files.';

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
    const issues: string[] = [];
    if (badY > 0) issues.push(`left out ${badY} point${badY === 1 ? '' : 's'} whose y was not a number`);
    if (noLabel > 0) issues.push(`left out ${noLabel} point${noLabel === 1 ? '' : 's'} with an empty x-label`);
    if (issues.length) {
      return {
        level: 'warn',
        message: `render_chart ${issues.join(' and ')} — the chart may be misleading; re-check the data you charted before relying on it.`
      };
    }
    return null;
  }

  if (toolName === 'run_python') {
    // Empty output, no error (would carry a notice), and no produced image — the code
    // did nothing useful. Exact sentinel match so a script that prints "0"/"[]" is fine.
    if ((out.images?.length ?? 0) === 0 && typeof out.content === 'string' && out.content.startsWith(PY_NO_OUTPUT)) {
      return {
        level: 'warn',
        message:
          'run_python produced no stdout, no files and no error — the code likely did nothing useful (a missing print()/save, or a no-op). Re-examine the code and re-run if a result was expected.'
      };
    }
    return null;
  }

  return null;
};
