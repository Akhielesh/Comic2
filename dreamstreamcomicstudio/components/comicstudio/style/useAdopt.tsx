// Adopting a picture the person already has (STY-4; style-from-drawings.md § Reuse and refusals): one tap, free, with
// an Undo toast ("Added Page 2 from “Sky Lanterns” · free · Undo"). The sheet's tiles run library_use; the chat's
// picture options run pick_option (the server adopts and answers the question in one go). The Undo is read when it is
// tapped: it removes every copy of that picture the adoption added (ref_remove) and gives the lead back when the
// adoption took it, so a later edit is never undone by mistake. A Studio Original's or a preset's look that the adoption
// replaced (one Library look at a time) is put back through the server (library_use with `restore`): its pictures where
// they sat, starred and hidden as they were, and a Studio Original's Look card corrections. The toast is the timeline's
// UndoToast (one app slot). undoAdoption is the one Undo every "Use this look" offers: the sheet's tiles, the Library's
// and the End card's button (PendingLookAdopt), the chat's picture options, and the Style panel's preset row.
//
// Also here: the person's comic list the studio shell already holds (SourceProjectsContext, never fetched again), and
// the signed URL of a picture from another comic or from Images (useSourceImageUrl: once per picture, on mount; never
// on a timer). The tiles of one card ask together: one request per comic, and one Images list for several pictures.

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { OptionVisual, RefOwner, SourceNoteCard } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import type { Project } from '../../../types';
import { adoptedIn } from '../../../shared/comic/pickedTile';
import { endToastClaim, toast as showToast } from '../../ds/Toast';
import { actOutcomeOf } from '../actOutcome';
import { signStudioUrls } from '../studioApi';
import { UndoToast, claimUndoToast, type UndoEntry } from '../timeline/UndoToast';
import type { StudioController } from '../types';
import {
  adoptToastWords,
  adoptUndoLeadAfter,
  adoptUndoOf,
  adoptUndoOps,
  adoptUndoReadopt,
  alreadyThereWords,
  kitAdoptItem,
  latestSourceNote,
  type AdoptUndo
} from './sourceModel';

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

/** Pictures asked for in the same tick (one card's tiles mount together), gathered so they go out as one request. */
interface Batch<T> {
  keys: Set<string>;
  run: Promise<T>;
}

const comicBatches = new Map<string, Batch<Record<string, string>>>();

/** Every path of one comic asked for in this tick, signed in one POST /projects/:id/urls (the owner's own comic only). */
const signInBatch = (projectId: string, path: string): Promise<string | undefined> => {
  let batch = comicBatches.get(projectId);
  if (!batch) {
    const keys = new Set<string>();
    const run = Promise.resolve().then(() => {
      comicBatches.delete(projectId);
      return signStudioUrls(projectId, [...keys]);
    });
    batch = { keys, run };
    comicBatches.set(projectId, batch);
  }
  batch.keys.add(path);
  return batch.run.then((urls) => urls[path] || undefined);
};

const fileOf = (path: string): string => path.split('/').pop() || '';

let imageBatch: Batch<Map<string, string>> | null = null;

/**
 * Every Images picture asked for in this tick: one alone is read by its file; several share one read of the newest
 * page of the workspace (find_images offers the newest), and any it does not hold is read by its file.
 */
const newImageBatch = (): Batch<Map<string, string>> => {
  const keys = new Set<string>();
  const run = Promise.resolve().then(async () => {
    imageBatch = null;
    const { loadImageHistory, reopenStandalone } = await import('../../../services/standaloneImages');
    const found = new Map<string, string>();
    if (keys.size > 1) {
      const page = await loadImageHistory(0).catch(() => null);
      for (const img of page?.images ?? []) if (img?.imageUrl) found.set(fileOf(img.imageId), img.imageUrl);
    }
    await Promise.all(
      [...keys]
        .filter((file) => !found.has(file))
        .map(async (file) => {
          const img = await reopenStandalone({ imageId: file, imageUrl: '', createdAt: '' }).catch(() => null);
          if (img?.imageUrl) found.set(file, img.imageUrl);
        })
    );
    return found;
  });
  return { keys, run };
};

const imageInBatch = (path: string): Promise<string | undefined> => {
  const batch = imageBatch ?? (imageBatch = newImageBatch());
  const file = fileOf(path);
  batch.keys.add(file);
  return batch.run.then((found) => found.get(file));
};

/** Test seam: forget the signed URLs this page asked for. */
export const resetSourceUrls = (): void => {
  urlCache.clear();
  comicBatches.clear();
  imageBatch = null;
};

/** A signed URL for a path in another of the person's comics (POST /projects/:id/urls: the owner's own comic only). */
export const signedComicUrl = (projectId: string, path: string): Promise<string | undefined> =>
  once(`comic:${projectId}:${path}`, () => signInBatch(projectId, path));

/** A signed URL for an Images picture (the workspace's own read). */
export const signedImageUrl = (path: string): Promise<string | undefined> => once(`image:${path}`, () => imageInBatch(path));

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

/** The line when the look an Undo puts back could not be added again (nothing else changes; the person can retry). */
export const putBackFailedWords = (title: string | undefined): string =>
  `${title ? `The look of ${title}` : 'The look you had'} couldn't be put back. Use this look to add it again.`;

/**
 * The one Undo of an adoption, read on the doc as it is when tapped (sourceModel adoptUndoOps): the copies it added and
 * the lead it took, with `extra` (a preset's words) in the same patch. Then the Library look it replaced, put back
 * through the server (library_use with `restore`, free: provenance is never written by a client) where its pictures
 * were, with its Look card corrections and nothing else changed, and the lead as it was (adoptUndoLeadAfter). `studio`
 * is read again at each step (the doc moves on between them).
 */
export async function undoAdoption(studio: () => Pick<StudioController, 'doc' | 'patch' | 'act'>, undo: AdoptUndo, label: string, extra: readonly DocOp[] = []): Promise<void> {
  const doc = studio().doc;
  const ops = [...adoptUndoOps(doc, undo), ...extra];
  const readopt = adoptUndoReadopt(doc, undo);
  if (ops.length) {
    try {
      await studio().patch(ops, { label });
    } catch {
      return; // The patch says so itself; the look is not added on top of pictures that are still there.
    }
  }
  if (!readopt) return;
  let out: ReturnType<typeof actOutcomeOf> = null;
  try {
    out = actOutcomeOf(await studio().act({ type: 'library_use', itemId: readopt, ...(undo.restore ? { restore: undo.restore } : {}) }));
  } catch {
    showToast({ title: putBackFailedWords(undo.replacedTitle) });
    return;
  }
  if (out?.skipped) return;
  if (out && !out.ok) {
    showToast({ title: putBackFailedWords(undo.replacedTitle) });
    return;
  }
  const leadOff = adoptUndoLeadAfter(undo, doc);
  if (leadOff.length) await studio().patch(leadOff, { undo: false, label }).catch(() => undefined);
}

/** Where an adopted picture came from, for the toast's "from …" (a Studio Original's look names itself: 'this'). */
export type AdoptWhere = { kind: 'comic'; title: string } | { kind: 'image' } | { kind: 'this' };

export type AdoptOutcome =
  /** Added (the Undo toast shows), or already there (a plain line says so; nothing to undo). */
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

/** The one line for a picture adopted there before (the server says the same). */
export const ALREADY_THERE = 'That picture is already there.';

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
      // Adopted there before: nothing is copied again, and there is nothing to undo.
      if (adoptedIn(before, owner, item.itemId)) {
        showToast({ title: alreadyThereWords(item) });
        return { ok: true };
      }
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
      const already = adoptedIn(before, owner, itemId);
      const undo = adoptUndoOf(before, itemId, owner);
      let ok = false;
      try {
        const out = actOutcomeOf(await live.act({ type: 'pick_option', msgId, cardId, optionId }));
        ok = !out || (out.ok && !out.skipped);
      } catch {
        ok = false;
      }
      // The question is answered either way; a picture that was already there has nothing to undo.
      if (ok && already) {
        const kit = kitAdoptItem(itemId);
        showToast({ title: kit ? alreadyThereWords(kit) : ALREADY_THERE });
      }
      else if (ok) offer(words, undo);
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
        void undoAdoption(() => studioRef.current, (entry as Kept).undo, `Undo: ${entry.message}`);
      }}
      onDismiss={() => setKept(null)}
    />
  );

  return { adopt, pick, noteFor, toast };
}
