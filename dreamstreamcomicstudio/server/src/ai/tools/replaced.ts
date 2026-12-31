// A tool that is called again in the same turn can make its earlier result out of date (ToolExecResult.replaces). The
// turn then drops what it had kept of it, so the answer shows the corrected file and not both.

import type { ToolExecResult } from './types.js';

interface TurnKeeps {
  images: object[];
  artifacts: { data: unknown }[];
  /** In step with `artifacts`. */
  artifactKeys: string[];
  notices: { tool?: string; message: string }[];
}

/** Take out of the turn's lists, in place, what this result replaces. Call it before adding the result's own things. */
export const dropReplaced = (keeps: TurnKeeps, tool: string, out: Pick<ToolExecResult, 'replaces'>): void => {
  if (!out.replaces?.length) return;
  const gone = new Set<unknown>(out.replaces);
  const messages = new Set(out.replaces.map((o) => (o as { message?: unknown }).message).filter((m) => typeof m === 'string'));
  const takeOut = <T>(list: T[], isGone: (item: T, i: number) => boolean) => {
    for (let i = list.length - 1; i >= 0; i -= 1) if (isGone(list[i], i)) list.splice(i, 1);
  };
  takeOut(keeps.images, (image) => gone.has(image));
  takeOut(keeps.artifactKeys, (_, i) => gone.has(keeps.artifacts[i]?.data));
  takeOut(keeps.artifacts, (card) => gone.has(card.data));
  // The turn keeps its own copy of a notice, with the tool's name on it.
  takeOut(keeps.notices, (notice) => notice.tool === tool && messages.has(notice.message));
};
