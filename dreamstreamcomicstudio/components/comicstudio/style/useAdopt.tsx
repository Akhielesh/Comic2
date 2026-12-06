// Adopting a picture the person already has (STY-4; style-from-drawings.md § Reuse and refusals): one tap, free, with
// an Undo toast ("Added Page 2 from “Sky Lanterns” · free · Undo"). The sheet's tiles run library_use; the chat's
// picture options run pick_option (the server adopts and answers the question in one go). The Undo is read when it is
// tapped: it removes every copy of that picture the adoption added (ref_remove) and gives the lead back when the
// adoption took it, so a later edit is never undone by mistake. The toast is the timeline's UndoToast (one app slot).
//
// Also here: the person's comic list the studio shell already holds (SourceProjectsContext, never fetched again), and
// the signed URL of a picture from another comic or from Images (useSourceImageUrl: once per picture, on mount; never
// on a timer).

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { OptionVisual, RefOwner, SourceNoteCard } from '../../../shared/comic/doc';
import type { Project } from '../../../types';
import { endToastClaim } from '../../ds/Toast';
import { actOutcomeOf } from '../actOutcome';
import { signStudioUrls } from '../studioApi';
import { UndoToast, claimUndoToast, type UndoEntry } from '../timeline/UndoToast';
import type { StudioController } from '../types';
import { adoptToastWords, adoptUndoOf, adoptUndoOps, latestSourceNote, type AdoptUndo } from './sourceModel';

// ── The comic list ─────────────────────────────────────────────────────────────────────────────────────────────

/** App's project list, as the studio shell holds it (ComicStudio.tsx); null outside a studio (the gallery, tests). */
export const SourceProjectsContext = createContext<readonly Project[] | null>(null);
export const useSourceProjects = (): readonly Project[] | null => useContext(SourceProjectsContext);

/** A comic's title from the list the shell holds (the toast's "from “…”"). */
export const titleOfProject = (projects: readonly Project[] | null, id: string | undefined): string | undefined => {
  const p = id ? projects?.find((x) => x.id === id) : undefined;
  return p ? (p.name || '').trim() || 'Untitled comic' : undefined;
};

// ── A picture's URL ────────────────────────────────────────────────────────────────────────────────────────────

const urlCache = new Map<string, Promise<string | undefined>>();

/** Test seam: forget the signed URLs this page asked for. */
export const resetSourceUrls = (): void => urlCache.clear();

const once = (key: string, load: () => Promise<string | undefined>): Promise<string | undefined> => {
  const hit = urlCache.get(key);
  if (hit) return hit;
  const p = load().catch(() => {
    // A failure is not remembered: the next mount may ask again.
    urlCache.delete(key);
    return undefined;
  });
  urlCache.set(key, p);
  return p;
};

/** A signed URL for a path in another of the person's comics (POST /projects/:id/urls: the owner's own comic only). */
export const signedComicUrl = (projectId: string, path: string): Promise<string | undefined> =>
  once(`comic:${projectId}:${path}`, async () => (await signStudioUrls(projectId, [path]))[path]);

/** A signed URL for an Images picture (the workspace's own read of one file). */
export const signedImageUrl = (path: string): Promise<string | undefined> =>
  once(`image:${path}`, async () => {
    const { reopenStandalone } = await import('../../../services/standaloneImages');
    const img = await reopenStandalone({ imageId: path, imageUrl: '', createdAt: '' });
    return img?.imageUrl || undefined;
  });

/**
 * The picture of an 'image' option: this comic's own through urlFor; another comic's or an Images one signed once when
 * the tile mounts (never on a timer). Undefined while it loads or when it can't be signed (the tile shows its icon).
 */
export const useSourceImageUrl = (visual: Extract<OptionVisual, { kind: 'image' }> | null, studio: Pick<StudioController, 'doc' | 'urlFor'>): string | undefined => {
  const own = !!visual && (visual.from === 'upload' || (visual.from === 'comic' && (!visual.projectId || visual.projectId === studio.doc?.id)));
  const local = visual && own ? studio.urlFor(visual.path, { width: 320 }) : undefined;
  const [remote, setRemote] = useState<string | undefined>(undefined);
  const key = visual && !own ? `${visual.from}:${visual.projectId ?? ''}:${visual.path}` : '';
  useEffect(() => {
    if (!visual || own) return undefined;
    let live = true;
    const load = visual.from === 'image' ? signedImageUrl(visual.path) : visual.projectId ? signedComicUrl(visual.projectId, visual.path) : Promise.resolve(undefined);
    void load.then((url) => {
      if (live) setRemote(url);
    });
    return () => {
      live = false;
    };
    // The key names the picture; the visual object may be a new one each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, own]);
  return own ? local : remote;
};

// ── Adopting ───────────────────────────────────────────────────────────────────────────────────────────────────

export type AdoptWhere = { kind: 'comic'; title: string } | { kind: 'image' } | { kind: 'this' };

export type AdoptOutcome =
  /** Added (or already there): the Undo toast shows. */
  | { ok: true }
  /** A rule blocked it: the one sentence, and the note the server posted (its closest looks), read from the doc. */
  | { ok: false; words: string; from: number }
  /** Nothing happened (a double tap, the comic still loading). */
  | { ok: false; skipped: true };

export interface Adopter {
  /** The sheet's tile: library_use, then the Undo toast when it was added. */
  adopt(item: { itemId: string; label: string }, owner: RefOwner, where: AdoptWhere): Promise<AdoptOutcome>;
  /** A chat picture option: pick_option on its question, then the same Undo toast. */
  pick(input: { msgId: string; cardId: string; optionId: string; itemId: string; owner: RefOwner; words: string }): Promise<boolean>;
  /** The note a refusal posted, once the doc holds it. */
  noteFor(itemId: string, from: number): SourceNoteCard | null;
  /** Render once where the hook is used. */
  toast: React.ReactNode;
}

interface Kept extends UndoEntry {
  undo: AdoptUndo;
}

export function useAdopt(studio: StudioController): Adopter {
  const [kept, setKept] = useState<Kept | null>(null);
  const studioRef = useRef(studio);
  studioRef.current = studio;

  useEffect(() => {
    if (!kept) return undefined;
    const id = kept.id;
    return () => endToastClaim(id);
  }, [kept]);

  const offer = useCallback((message: string, undo: AdoptUndo) => {
    setKept({ id: claimUndoToast(), message, inverse: [], undo });
  }, []);

  const adopt = useCallback<Adopter['adopt']>(
    async (item, owner, where) => {
      const live = studioRef.current;
      const before = live.doc;
      if (!before) return { ok: false, skipped: true };
      const undo = adoptUndoOf(before, item.itemId, owner);
      const from = before.conversation.length;
      const out = actOutcomeOf(await live.act({ type: 'library_use', itemId: item.itemId, ...(owner.kind === 'style' ? {} : { to: owner }) }));
      if (out?.skipped) return { ok: false, skipped: true };
      if (out && !out.ok) return { ok: false, words: out.error || "I can't use that one.", from };
      offer(adoptToastWords(item.label, where), undo);
      return { ok: true };
    },
    [offer]
  );

  const pick = useCallback<Adopter['pick']>(
    async ({ msgId, cardId, optionId, itemId, owner, words }) => {
      const live = studioRef.current;
      const before = live.doc;
      if (!before) return false;
      const undo = adoptUndoOf(before, itemId, owner);
      let ok = false;
      try {
        const out = actOutcomeOf(await live.act({ type: 'pick_option', msgId, cardId, optionId }));
        ok = !out || (out.ok && !out.skipped);
      } catch {
        ok = false;
      }
      if (ok) offer(words, undo);
      return ok;
    },
    [offer]
  );

  const noteFor = useCallback((itemId: string, from: number) => latestSourceNote(studioRef.current.doc, itemId, from), []);

  const toast = (
    <UndoToast
      entry={kept}
      onUndo={(entry) => {
        setKept(null);
        const live = studioRef.current;
        const ops = adoptUndoOps(live.doc, (entry as Kept).undo);
        if (ops.length) void live.patch(ops, { label: `Undo: ${entry.message}` });
      }}
      onDismiss={() => setKept(null)}
    />
  );

  return { adopt, pick, noteFor, toast };
}
