// The Book bench's state: photos picked on this device (prepared one at a time, sent three at a time), the stored
// flats asked for one at a time, the cover chosen once the photos picked together are all looked at, and the family's
// answers to each problem. Everything that matters lives in doc.handmade, so closing the tab, switching devices or a
// phone going to sleep loses nothing but the photos not sent yet. No timers: a retry waits for the `online` event, and
// photos added on another device appear when this tab is looked at again (one reload on visibilitychange).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { currentFlat } from '../../../shared/comic/handmade/book';
import type { HandmadeBook } from '../../../shared/comic/handmade/types';
import type { RecipePatch } from '../../../shared/comic/handmade/recipe';
import { actOutcomeOf } from '../useStudio';
import type { StudioController } from '../types';
import { StudioApiError } from '../studioApi';
import { HEIC_HELP, isHeicFile } from '../refs/heic';
import { HANDMADE_EDGE, PrepareError, captureRanks, prepareImageFile, quickReject } from '../refs/downscale';
import { createHandmadeWorker, type HandmadeWorkerClient } from './handmadeWorker';
import { chooseCover, MESSAGES, needsFlatten, roomLeft, tilesOf, type LocalPhoto, type TileView } from './handmadeModel';

const PARALLEL_UPLOADS = 3;
const DISMISSED_KEY = 'comicstudio.handmade.kept';

const readDismissed = (bookKey: string): Set<string> => {
  try {
    const raw = window.localStorage.getItem(`${DISMISSED_KEY}.${bookKey}`);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(Array.isArray(list) ? list.filter((s): s is string => typeof s === 'string').slice(0, 200) : []);
  } catch {
    return new Set();
  }
};
const writeDismissed = (bookKey: string, set: Set<string>) => {
  try {
    window.localStorage.setItem(`${DISMISSED_KEY}.${bookKey}`, JSON.stringify([...set].slice(-200)));
  } catch {
    /* a private window: answers last this visit only */
  }
};

let localSeq = 0;
const newKey = () => `local-${Date.now().toString(36)}-${(localSeq += 1)}`;

export interface HandmadeBench {
  book: HandmadeBook | undefined;
  tiles: TileView[];
  room: number;
  /** Photos picked together are still being looked at. */
  preparing: boolean;
  addFiles(files: File[], opts?: { replaces?: string }): void;
  tryAgain(key: string): void;
  keepBoth(key: string): void;
  dismiss(id: string, kind: string): void;
  discard(key: string): void;
  removePhoto(photoId: string): Promise<void>;
  makeCover(photoId: string): Promise<void>;
  rotate(photoId: string): Promise<void>;
  setRecipe(photoId: string, patch: RecipePatch, label: string): Promise<void>;
  moveBy(photoId: string, dir: -1 | 1): Promise<void>;
  /** The worker (corner previews); null until the bench opens. */
  worker: HandmadeWorkerClient | null;
  /** The local file of a photo picked on this device, if it is still here. */
  fileOf(photoId: string): Blob | undefined;
}

export function useHandmadeBench(studio: StudioController, open: boolean): HandmadeBench {
  const book = studio.doc?.handmade;
  const docId = studio.doc?.id ?? '';
  const [locals, setLocals] = useState<LocalPhoto[]>([]);
  const [flattening, setFlattening] = useState<ReadonlySet<string>>(() => new Set());
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [dismissed, setDismissed] = useState<Set<string>>(() => (docId ? readDismissed(docId) : new Set()));
  const [worker, setWorker] = useState<HandmadeWorkerClient | null>(null);
  const scores = useRef(new Map<string, number>());
  const localsRef = useRef(locals);
  localsRef.current = locals;
  const studioRef = useRef(studio);
  studioRef.current = studio;
  const uploading = useRef(0);
  const prepQueue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => setDismissed(docId ? readDismissed(docId) : new Set()), [docId]);

  // The worker lives while the bench is open.
  useEffect(() => {
    if (!open) return undefined;
    const w = createHandmadeWorker();
    setWorker(w);
    return () => {
      w.terminate();
      setWorker(null);
    };
  }, [open]);
  const workerRef = useRef(worker);
  workerRef.current = worker;

  // Object URLs go when their photo does.
  useEffect(
    () => () => {
      for (const l of localsRef.current) {
        if (l.originalUrl) URL.revokeObjectURL(l.originalUrl);
        if (l.previewUrl) URL.revokeObjectURL(l.previewUrl);
      }
    },
    []
  );

  const update = useCallback((key: string, patch: Partial<LocalPhoto> | ((l: LocalPhoto) => Partial<LocalPhoto>)) => {
    setLocals((list) => list.map((l) => (l.key === key ? { ...l, ...(typeof patch === 'function' ? patch(l) : patch) } : l)));
  }, []);

  const upload = useCallback(
    async (local: LocalPhoto, blob: Blob, opts: { hash?: string; rank?: number; index?: number }) => {
      const analysis = local.analysis;
      if (!analysis) return;
      uploading.current += 1;
      update(local.key, { stage: 'uploading', progress: 0, error: undefined });
      try {
        const res = await studioRef.current.uploadRef(blob, { kind: 'handmade' }, {
          name: local.name,
          ...(opts.hash ? { hash: opts.hash } : {}),
          ...(typeof opts.index === 'number' ? { index: opts.index } : {}),
          onProgress: (f) => update(local.key, { progress: f }),
          handmade: { recipe: analysis.recipe, confidence: analysis.confidence, flags: analysis.flags.filter((f) => f !== 'finger_on_art'), ...(opts.rank !== undefined ? { rank: opts.rank } : {}) }
        });
        if (res.duplicateOf) {
          update(local.key, { stage: 'failed', duplicateOf: res.duplicateOf, progress: 1 });
          return;
        }
        const photoId = res.photoId;
        if (photoId) scores.current.set(photoId, analysis.coverScore);
        update(local.key, { stage: 'sent', progress: 1, ...(photoId ? { photoId } : {}), ...(res.notice?.kind === 'near_duplicate' ? { nearOf: res.notice.of } : {}) });
        // A retake takes the place (and the cover) of the photo it replaces.
        if (local.replaces && photoId) {
          const old = studioRef.current.doc?.handmade?.photos.find((p) => p.id === local.replaces);
          if (old) {
            const wasCover = studioRef.current.doc?.handmade?.coverPhotoId === old.id;
            await studioRef.current.patch([{ op: 'ref_remove', owner: { kind: 'handmade' }, path: old.ref.path }], { undo: false });
            if (wasCover) await studioRef.current.patch([{ op: 'handmade_role', photoId, role: 'cover' }], { undo: false });
          }
        }
      } catch (failure) {
        // StudioApiError carries calm copy already (studioApi.ts maps every server and network answer to words).
        const api = failure instanceof StudioApiError ? failure : null;
        const offline = !api || api.status === 0 || api.retryable;
        const words = api ? String(api.message) : MESSAGES.notSent;
        update(local.key, {
          stage: 'failed',
          error: offline ? { kind: 'not_sent', message: MESSAGES.notSent } : api?.code === 'LIMIT' ? { kind: 'limit', message: MESSAGES.limit } : { kind: 'refused', message: words || MESSAGES.notSent }
        });
      } finally {
        uploading.current -= 1;
      }
    },
    [update]
  );

  /** Sends what is prepared, at most three at a time. */
  const pump = useRef<() => void>(() => undefined);
  const pending = useRef<{ local: LocalPhoto; blob: Blob; hash?: string; rank?: number; index?: number }[]>([]);
  pump.current = () => {
    while (uploading.current < PARALLEL_UPLOADS && pending.current.length) {
      const job = pending.current.shift()!;
      void upload(job.local, job.blob, job).finally(() => pump.current());
    }
  };

  const prepare = useCallback(
    (batch: LocalPhoto[], files: Blob[], replaceIndex?: number) => {
      const base = studioRef.current.doc?.handmade?.photos.length ?? 0;
      const prepared: ({ blob: Blob; hash?: string; takenAt?: number; local: LocalPhoto; twin?: LocalPhoto } | null)[] = new Array(batch.length).fill(null);
      let left = batch.length;
      const finishBatch = () => {
        // Ranks by when the photos were taken (only the rank leaves this device), then everything prepared goes out.
        const ranks = captureRanks(prepared.map((p) => ({ takenAt: p?.takenAt })));
        batch.forEach((_, i) => {
          const p = prepared[i];
          if (!p?.local.analysis) return;
          pending.current.push({ local: p.local, blob: p.blob, hash: p.hash, rank: base + ranks[i], ...(replaceIndex !== undefined ? { index: replaceIndex } : {}) });
          // A two-page photo: the right page follows as its own photo (the same picture, its own corners, no
          // fingerprint so it is not taken for the left page again).
          if (p.twin) pending.current.push({ local: p.twin, blob: p.blob, rank: base + ranks[i] });
        });
        pump.current();
      };
      batch.forEach((local, i) => {
        prepQueue.current = prepQueue.current.then(async () => {
          const file = files[i];
          try {
            const reject = await quickReject(file);
            if (reject) throw new PrepareError('type', reject);
            const w = workerRef.current ?? createHandmadeWorker();
            let analysis;
            try {
              analysis = await w.analyze(local.key, file);
            } catch {
              if (await isHeicFile(file)) throw new PrepareError('heic', HEIC_HELP);
              throw new PrepareError('decode', 'That file couldn’t be opened as a photo.');
            }
            const page = analysis.pages[0];
            const previewUrl = analysis.preview ? URL.createObjectURL(analysis.preview) : undefined;
            const done = await prepareImageFile(file, {}, { maxEdge: HANDMADE_EDGE, alwaysReencode: true, captureTime: true });
            const shared = { confidence: analysis.confidence, flags: analysis.flags, cutSides: analysis.cutSides, coverScore: analysis.coverScore };
            const found: Partial<LocalPhoto> = {
              ...(previewUrl ? { previewUrl } : {}),
              analysis: { ...shared, recipe: page.recipe, quad: page.quad },
              ...(analysis.pages.length > 1 ? { half: 'left' as const } : {})
            };
            update(local.key, found);
            prepared[i] = { blob: done.blob, local: { ...local, ...found }, ...(done.hash ? { hash: done.hash } : {}), ...(done.takenAt !== undefined ? { takenAt: done.takenAt } : {}) };
            if (analysis.pages.length > 1) {
              // Keep both pages (the default): the right page is sent as its own photo of the same picture.
              const right = analysis.pages[1];
              const twin: LocalPhoto = {
                key: newKey(),
                name: local.name,
                file,
                ...(local.originalUrl ? { originalUrl: local.originalUrl } : {}),
                stage: 'preparing',
                progress: 0,
                half: 'right',
                addedAt: local.addedAt + 0.5,
                analysis: { ...shared, recipe: right.recipe, quad: right.quad }
              };
              setLocals((list) => [...list, twin]);
              localsRef.current = [...localsRef.current, twin];
              prepared[i] = { ...prepared[i]!, twin };
            }
          } catch (failure) {
            // PrepareError carries calm copy (refs/downscale.ts); anything else gets the bench's own words.
            const prep = failure instanceof PrepareError ? failure : new PrepareError('decode', 'That file couldn’t be opened as a photo.');
            const words = String(prep.message);
            update(local.key, { stage: 'failed', error: prep.code === 'heic' ? { kind: 'heic', message: words } : { kind: 'type', message: words } });
          } finally {
            left -= 1;
            if (!left) finishBatch();
          }
        });
      });
    },
    [update]
  );

  const addFiles = useCallback(
    (files: File[], opts: { replaces?: string } = {}) => {
      if (!files.length) return;
      const room = roomLeft(studioRef.current.doc?.handmade, localsRef.current) + (opts.replaces ? 1 : 0);
      const now = Date.now();
      const taking = files.slice(0, room);
      const over = files.slice(room);
      const batch: LocalPhoto[] = taking.map((file, i) => ({
        key: newKey(),
        name: file.name || 'photo',
        file,
        originalUrl: URL.createObjectURL(file),
        stage: 'preparing',
        progress: 0,
        addedAt: now + i,
        ...(opts.replaces ? { replaces: opts.replaces } : {})
      }));
      const refused: LocalPhoto[] = over.map((file, i) => ({
        key: newKey(),
        name: file.name || 'photo',
        stage: 'failed',
        progress: 0,
        addedAt: now + taking.length + i,
        error: { kind: 'limit', message: MESSAGES.limit }
      }));
      const next = [...localsRef.current, ...batch, ...refused];
      localsRef.current = next;
      setLocals(next);
      const replaceIndex = opts.replaces ? studioRef.current.doc?.handmade?.photos.findIndex((p) => p.id === opts.replaces) : undefined;
      prepare(batch, taking, replaceIndex !== undefined && replaceIndex >= 0 ? replaceIndex : undefined);
    },
    [prepare]
  );

  // Photos waiting for their stored flat: one at a time, each through the action stream (progress, no polling).
  const flatBusy = useRef(false);
  useEffect(() => {
    if (!open || flatBusy.current) return;
    const next = needsFlatten(book, flattening, failed)[0];
    if (!next) return;
    flatBusy.current = true;
    setFlattening((s) => new Set(s).add(next));
    void studio
      .act({ type: 'handmade_flatten', photoId: next })
      .then((res) => {
        const outcome = actOutcomeOf(res);
        if (outcome && !outcome.ok) setFailed((s) => new Set(s).add(next));
      })
      .finally(() => {
        flatBusy.current = false;
        setFlattening((s) => {
          const out = new Set(s);
          out.delete(next);
          return out;
        });
      });
  }, [open, book, flattening, failed, studio]);

  const preparing = locals.some((l) => l.stage === 'preparing');

  // The cover: once the photos picked together have all been looked at, the most cover-like one (never over a choice).
  useEffect(() => {
    if (!open) return;
    const id = chooseCover(book, scores.current, preparing);
    if (!id) return;
    void studio.patch([{ op: 'handmade_role', photoId: id, role: 'cover' }], { label: 'choose the cover photo' }).then(() => {
      const photo = studioRef.current.doc?.handmade?.photos.find((p) => p.id === id);
      if (currentFlat(photo)) void studioRef.current.act({ type: 'handmade_cover', photoId: id });
    });
  }, [open, book, preparing, studio]);

  // Not sent while offline: try again when the connection is back (an event, never a timer).
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    const onOnline = () => {
      for (const l of localsRef.current) if (l.error?.kind === 'not_sent') retryRef.current(l.key);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [open]);

  // Photos added on another device (the phone): reload once when this tab is looked at again.
  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    const onVisible = () => {
      if (document.visibilityState === 'visible') void studioRef.current.refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [open]);

  const retryRef = useRef<(key: string) => void>(() => undefined);
  retryRef.current = (key: string) => {
    const local = localsRef.current.find((l) => l.key === key);
    if (!local?.file) return;
    update(key, { stage: 'preparing', error: undefined, progress: 0, duplicateOf: undefined });
    const fresh = { ...local, stage: 'preparing' as const, error: undefined };
    prepare([fresh], [local.file]);
  };

  const discard = useCallback((key: string) => {
    setLocals((list) => {
      const l = list.find((x) => x.key === key);
      if (l?.originalUrl && !list.some((x) => x !== l && x.originalUrl === l.originalUrl)) URL.revokeObjectURL(l.originalUrl);
      if (l?.previewUrl) URL.revokeObjectURL(l.previewUrl);
      return list.filter((x) => x.key !== key);
    });
    workerRef.current?.forget(key);
  }, []);

  const dismiss = useCallback(
    (id: string, kind: string) => {
      setDismissed((s) => {
        const next = new Set(s).add(`${id}:${kind}`);
        if (docId) writeDismissed(docId, next);
        return next;
      });
    },
    [docId]
  );

  const removePhoto = useCallback(async (photoId: string) => {
    const photo = studioRef.current.doc?.handmade?.photos.find((p) => p.id === photoId);
    if (!photo) return;
    await studioRef.current.patch([{ op: 'ref_remove', owner: { kind: 'handmade' }, path: photo.ref.path }], { undo: false });
    setLocals((list) => list.filter((l) => l.photoId !== photoId));
  }, []);

  const makeCover = useCallback(async (photoId: string) => {
    await studioRef.current.patch([{ op: 'handmade_role', photoId, role: 'cover' }], { label: 'change the cover photo' });
    void studioRef.current.act({ type: 'handmade_cover', photoId });
  }, []);

  const setRecipe = useCallback(async (photoId: string, patch: RecipePatch, label: string) => {
    await studioRef.current.patch([{ op: 'handmade_recipe', photoId, patch }], { label });
    setFailed((s) => {
      if (!s.has(photoId)) return s;
      const out = new Set(s);
      out.delete(photoId);
      return out;
    });
  }, []);

  const rotate = useCallback(
    async (photoId: string) => {
      const photo = studioRef.current.doc?.handmade?.photos.find((p) => p.id === photoId);
      if (!photo) return;
      await setRecipe(photoId, { rotate: (((photo.recipe.rotate + 90) % 360) as RecipePatch['rotate']) }, 'turn a page');
    },
    [setRecipe]
  );

  const moveBy = useCallback(async (photoId: string, dir: -1 | 1) => {
    const b = studioRef.current.doc?.handmade;
    if (!b) return;
    const keys = b.order.map((it) => ('photoId' in it ? it.photoId : `gap:${it.gapId}`));
    const i = keys.indexOf(photoId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= keys.length) return;
    const next = keys.slice();
    [next[i], next[j]] = [next[j], next[i]];
    await studioRef.current.patch([{ op: 'handmade_order', order: next }], { label: 'reorder the book’s pages' });
  }, []);

  const keepBoth = useCallback(
    (key: string) => {
      const local = localsRef.current.find((l) => l.key === key);
      if (!local) return;
      if (local.duplicateOf && local.file) {
        // Send the same file again without its fingerprint: a second copy of the page.
        update(key, { duplicateOf: undefined, stage: 'uploading', progress: 0 });
        void prepareImageFile(local.file, {}, { maxEdge: HANDMADE_EDGE, alwaysReencode: true }).then((p) => {
          pending.current.push({ local: { ...local, duplicateOf: undefined }, blob: p.blob });
          pump.current();
        });
        return;
      }
      update(key, { nearOf: undefined });
      if (local.photoId) dismiss(local.photoId, 'near_duplicate');
    },
    [update, dismiss]
  );

  const tiles = useMemo(() => tilesOf({ book, locals, flattening, failed, dismissed }), [book, locals, flattening, failed, dismissed]);

  return {
    book,
    tiles,
    room: roomLeft(book, locals),
    preparing,
    addFiles,
    tryAgain: (key) => retryRef.current(key),
    keepBoth,
    dismiss,
    discard,
    removePhoto,
    makeCover,
    rotate,
    setRecipe,
    moveBy,
    worker,
    fileOf: (photoId) => locals.find((l) => l.photoId === photoId)?.file
  };
}
