// Make my comic's drawings (KID-4, docs/features/simple-creation.md § Make my comic): once New comic has made the comic,
// the drawings the tray made ready go to its refs inbox (the same upload the composer's photos use), and the paths come
// back for the first message. Two at a time; a drawing the server refuses, or one that cannot reach it, is left out and
// counted, so the studio can say so once ("2 drawings couldn't come along"). An exact copy already in the inbox is
// used as it is. Nothing here spends.

import type { PreparedImage } from '../refs/downscale';
import type { RefUploadParams, RefUploadResponse } from '../studioApi';

export type UploadRef = (projectId: string, file: Blob, params: RefUploadParams) => Promise<RefUploadResponse>;

export interface UploadedDrawings {
  /** The inbox paths, in the tray's order, each once. */
  inboxPaths: string[];
  /** How many could not come along. */
  dropped: number;
}

const AT_ONCE = 2;

export async function uploadDrawingsToInbox(projectId: string, drawings: readonly PreparedImage[], upload: UploadRef): Promise<UploadedDrawings> {
  const paths: (string | null)[] = drawings.map(() => null);
  let next = 0;
  const worker = async () => {
    while (next < drawings.length) {
      const i = next;
      next += 1;
      const d = drawings[i];
      try {
        const res = await upload(projectId, d.blob, { to: { kind: 'inbox' }, name: d.name, ...(d.hash ? { hash: d.hash } : {}) });
        paths[i] = res?.ref?.path || res?.duplicateOf || null;
      } catch {
        paths[i] = null;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, drawings.length) }, worker));
  const inboxPaths: string[] = [];
  for (const p of paths) if (p && !inboxPaths.includes(p)) inboxPaths.push(p);
  return { inboxPaths, dropped: paths.filter((p) => !p).length };
}
