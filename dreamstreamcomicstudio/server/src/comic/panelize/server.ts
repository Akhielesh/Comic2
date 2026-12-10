// Panelization on the server (pro plan §4.3 B2). STUB with fixed export names (K2b): B2 replaces the bodies in place and
// owns this file from the moment K2b merges (pro plan §10 stub rule). The detector is a no-op, so a page drawn as one
// picture is unchanged; LAY-2 adds the face-safe reframes of a page cut to its cells.
//
// Seam: jobs.ts letterPage calls panelizeAfterLetter after it committed a fresh page check (never on a reused image).
// The ops it returns are committed as the job's own ('job' origin): server-stamped cuts on the CURRENT drawing in
// shadow mode, plus frames and artMode 'panels' only when COMIC_AUTO_PANELIZE is on and the cuts are clean (PD-4).
// It must never throw and never hang a paid run: jobs.ts catches and logs whatever it does.

import { findPage, type QcReport } from '../../../../shared/comic/doc.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import { faceSafeCuts } from '../../../../shared/comic/composition/cells.js';
import type { StudioContext } from '../types.js';

/** The rollout flag (pro plan §4.8; off: shadow mode stores cuts only). */
export const AUTO_PANELIZE_FLAG = 'COMIC_AUTO_PANELIZE';

/** Whether new pages switch to panels mode by themselves (PD-4: off until the hidden test shows ≥ 80% clean detection). */
export const autoPanelizeEnabled = (env: Record<string, string | undefined> = process.env): boolean => env[AUTO_PANELIZE_FLAG] === '1';

export interface PanelizeInput {
  pageId: string;
  /** The drawing the check just read (render.asset.path): cuts are stamped for this path only. */
  path: string;
  /** The drawing itself (the data URL letterPage already holds; detection works on a 640 px grey copy). */
  dataUrl: string;
  /** The page check that just landed (seeds the detector with its panel boxes). */
  qc?: QcReport;
  signal: AbortSignal;
}

/**
 * Detect → map → tidy the drawing's panels; the ops to commit (none = nothing to do). The detector itself is still a
 * STUB (nothing for a page drawn as one picture). Drawn to the layout (LAY-2): a page cut to its cells gets free,
 * face-safe reframes — a cut that clips a face the check just found slides toward it inside the drawn slack
 * (composition/cells.ts faceSafeCuts; path-guarded, `by` kept as 'guide').
 */
export async function panelizeAfterLetter(ctx: StudioContext, input: PanelizeInput): Promise<DocOp[]> {
  const page = findPage(ctx.session.doc, input.pageId);
  if (!page || page.render.asset?.path !== input.path) return [];
  // The check that just landed reads the drawing as it is; the page's own copy is the one the cuts were made with.
  const qc = input.qc ?? page.render.qc;
  const reframe = faceSafeCuts(qc ? { ...page, render: { ...page.render, qc } } : page, input.path, Date.now());
  return reframe ? [reframe] : [];
}
