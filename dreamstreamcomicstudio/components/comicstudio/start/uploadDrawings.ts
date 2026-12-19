// Make my comic's drawings (KID-4, docs/features/simple-creation.md § Make my comic): once New comic has made the comic,
// the drawings the tray made ready go to its refs inbox (the same upload the composer's photos use), and the paths come
// back for the first message. Two at a time; a drawing the server refuses, or one that cannot reach it, is left out and
// counted, so the studio can say so once ("2 drawings couldn't come along"). An exact copy already in the inbox is
// used as it is. Nothing here spends.
//
// The Full New comic form (STY-2, docs/features/style-from-drawings.md § New comic) sends its drawings to the new
// comic's Style instead ({kind:'style'}), where they lead the look: the same upload, another destination.

import type { ComicDoc, RefOwner } from '../../../shared/comic/doc';
import type { PreparedImage } from '../refs/downscale';
import type { RefUploadParams, RefUploadResponse } from '../studioApi';
import { ackAppMedia } from '../../../services/appBridge';

export type UploadRef = (projectId: string, file: Blob, params: RefUploadParams) => Promise<RefUploadResponse>;

export interface UploadedDrawingPaths {
  /** The stored paths, in the tray's order, each once. */
  paths: string[];
  /** How many could not come along. */
  dropped: number;
}

export interface UploadedDrawings {
  /** The inbox paths, in the tray's order, each once. */
  inboxPaths: string[];
  /** How many could not come along. */
  dropped: number;
}

const AT_ONCE = 2;

/** Uploads the ready drawings to `to` (two at a time), in the tray's order. A refused or unreachable one is counted. */
export async function uploadDrawingsTo(projectId: string, drawings: readonly PreparedImage[], upload: UploadRef, to: RefOwner): Promise<UploadedDrawingPaths> {
  const paths: (string | null)[] = drawings.map(() => null);
  let next = 0;
  const worker = async () => {
    while (next < drawings.length) {
      const i = next;
      next += 1;
      const d = drawings[i];
      try {
        const res = await upload(projectId, d.blob, { to, name: d.name, ...(d.hash ? { hash: d.hash } : {}) });
        paths[i] = res?.ref?.path || res?.duplicateOf || null;
        // Stored: a drawing the iOS app handed over can go from its temporary copies (bridge v2 `media.ack`).
        if (paths[i]) ackAppMedia(d);
      } catch {
        paths[i] = null;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, drawings.length) }, worker));
  const out: string[] = [];
  for (const p of paths) if (p && !out.includes(p)) out.push(p);
  return { paths: out, dropped: paths.filter((p) => !p).length };
}

/** Make my comic: the drawings go to the new comic's inbox, for its first message. */
export async function uploadDrawingsToInbox(projectId: string, drawings: readonly PreparedImage[], upload: UploadRef): Promise<UploadedDrawings> {
  const { paths, dropped } = await uploadDrawingsTo(projectId, drawings, upload, { kind: 'inbox' });
  return { inboxPaths: paths, dropped };
}

export interface DrawingsToStyleDeps {
  upload: UploadRef;
  /** Reads the comic as it is now (after the uploads: a new revision). */
  load(projectId: string): Promise<{ doc: ComicDoc }>;
  /** Work step by step: the studio opens on the Style tab, where the Look card says what the drawings show. */
  openOnStyle(): void;
  /** Still the same account (App's accountRef): false stops here. */
  live(): boolean;
}

/**
 * The Full New comic form's drawings (STY-2, style-from-drawings.md § New comic), once the comic exists (created with
 * `styleLead`): they go to its Style and lead the look. Draft it for me then starts on the comic as it is now, so its
 * read of the drawings comes first (the created copy's revision is stale once a drawing landed; a failed read of it keeps
 * the created copy, and the draft then says plainly that it could not start, the idea saved). Work step by step opens on
 * the Style tab. None came along: nothing changes. Null: the account changed meanwhile.
 */
export async function bringDrawingsToStyle(
  projectId: string,
  created: ComicDoc,
  drawings: readonly PreparedImage[],
  drafting: boolean,
  deps: DrawingsToStyleDeps
): Promise<ComicDoc | null> {
  const sent = await uploadDrawingsTo(projectId, drawings, deps.upload, { kind: 'style' });
  if (!deps.live()) return null;
  if (!sent.paths.length) return created;
  if (drafting) {
    if (!created.directorDraft) return created;
    const doc = await deps.load(projectId).then(
      (loaded) => loaded.doc,
      () => created
    );
    return deps.live() ? doc : null;
  }
  deps.openOnStyle();
  return created;
}
