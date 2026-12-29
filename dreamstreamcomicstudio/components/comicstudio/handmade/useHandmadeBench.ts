// The Book bench's state: photos picked on this device (prepared one at a time, sent three at a time), the stored
// flats asked for one at a time (the cover first), the cover chosen once the photos picked together are all looked at
// and kept in step with the comic's cover, and the family's answers to each problem. Everything that matters lives in
// doc.handmade, so closing the tab, switching devices or a phone going to sleep loses nothing but the photos not sent
// yet. The bench's slot keeps this hook alive after Done (and mounts it whenever the book still has pages to
// straighten), so closing the sheet never drops a photo on its way or a page waiting for its flat. No timers: a retry
// waits for the `online` event, and photos added on another device appear when the studio re-reads the comic on
// visibilitychange (useStudio).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isHandmadeCover, photoById, shownAssetOf } from '../../../shared/comic/handmade/book';
import type { HandmadeBook } from '../../../shared/comic/handmade/types';
import type { RecipePatch } from '../../../shared/comic/handmade/recipe';
import type { StudioController } from '../types';
import { StudioApiError } from '../studioApi';
import { HEIC_HELP, isHeicFile } from '../refs/heic';
import { HANDMADE_EDGE, PrepareError, captureRanks, prepareImageFile, quickReject } from '../refs/downscale';
import { ackAppMedia } from '../../../services/appBridge';
import { createHandmadeWorker, type HandmadeWorkerClient } from './handmadeWorker';
import {
  chooseCover,
  coverHint,
  failedFlats,
  flattenTryKey,
  MESSAGES,
  movedOrder,
  needsFlatten,
  roomLeft,
  tilesOf,
  type LocalPhoto,
  type TileView
} from './handmadeModel';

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

/** One prepared photo on its way: exactly what Try again sends again (never analysed a second time). */
interface UploadJob {
  local: LocalPhoto;
  blob: Blob;
  hash?: string;
  rank?: number;
  /** A retake: the photo whose place it takes (the server swaps them in one commit). */
  replaces?: string;
}

const isBusyRender = (status: string | undefined) => status === 'queued' || status === 'rendering';

export interface HandmadeBench {
  book: HandmadeBook | undefined;
  tiles: TileView[];
  room: number;
  /** Photos picked together are still being looked at. */
  preparing: boolean;
  /** The tray's "No cover?" line, or null. */
  coverHint: string | null;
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
  /** The worker (corner previews); null while the sheet is closed and nothing is being prepared. */
  worker: HandmadeWorkerClient | null;
  /** The local file of a photo picked on this device, if it is still here (stable until the photos change). */
  fileOf(photoId: string): Blob | undefined;
}

export function useHandmadeBench(studio: StudioController, open: boolean): HandmadeBench {
  const book = studio.doc?.handmade;
  const docId = studio.doc?.id ?? '';
  const [locals, setLocals] = useState<LocalPhoto[]>([]);
  const [flattening, setFlattening] = useState<ReadonlySet<string>>(() => new Set());
  /** Flatten tries made in this visit (flattenTryKey): one per photo and recipe. */
  const [tried, setTried] = useState<ReadonlySet<string>>(() => new Set());
  const [dismissed, setDismissed] = useState<Set<string>>(() => (docId ? readDismissed(docId) : new Set()));
  const [worker, setWorker] = useState<HandmadeWorkerClient | null>(null);
  /** Photos in the preparation queue (the worker stays while any are, even after the sheet closes). */
  const [analysing, setAnalysing] = useState(0);
  const scores = useRef(new Map<string, number>());
  const localsRef = useRef(locals);
  localsRef.current = locals;
  const studioRef = useRef(studio);
  studioRef.current = studio;
  const uploading = useRef(0);
  const prepQueue = useRef<Promise<unknown>>(Promise.resolve());
  const jobs = useRef(new Map<string, UploadJob>());
  const pending = useRef<UploadJob[]>([]);
  /** Photos the family let go of before they were sent ("Just this one", Remove on a photo not sent yet). */
  const discarded = useRef(new Set<string>());
  /** Photos the studio needs no other copy of: stored, already in the book, refused for good, or let go of. */
  const settled = useRef(new Set<string>());
  /**
   * A photo the iPhone app handed over can go from its temporary copies (bridge v2 `media.ack`), once every page made
   * from it is settled (a photo of two pages is sent as two). Never for a failure that may pass: that photo is offered
   * again after a reload. Nothing for a photo picked in a browser.
   */
  const settle = useCallback((local: LocalPhoto) => {
    settled.current.add(local.key);
    if (!local.file || localsRef.current.some((l) => l.file === local.file && !settled.current.has(l.key))) return;
    ackAppMedia(local.file);
  }, []);

  useEffect(() => setDismissed(docId ? readDismissed(docId) : new Set()), [docId]);

  // The worker lives while the sheet is open, or while photos picked before Done are still being prepared.
  const workerRef = useRef<HandmadeWorkerClient | null>(null);
  const ensureWorker = useCallback((): HandmadeWorkerClient => {
    if (!workerRef.current) {
      workerRef.current = createHandmadeWorker();
      setWorker(workerRef.current);
    }
    return workerRef.current;
  }, []);
  useEffect(() => {
    if (open) ensureWorker();
  }, [open, ensureWorker]);
  useEffect(() => {
    if (open || analysing > 0) return;
    const w = workerRef.current;
    if (!w) return;
    workerRef.current = null;
    setWorker(null);
    w.terminate();
  }, [open, analysing]);

  // Leaving the comic: the worker and the object URLs go with it (and nothing still queued starts a new worker).
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      workerRef.current?.terminate();
      workerRef.current = null;
      for (const l of localsRef.current) {
        if (l.originalUrl) URL.revokeObjectURL(l.originalUrl);
        if (l.previewUrl) URL.revokeObjectURL(l.previewUrl);
      }
    };
  }, []);

  const update = useCallback((key: string, patch: Partial<LocalPhoto> | ((l: LocalPhoto) => Partial<LocalPhoto>)) => {
    setLocals((list) => list.map((l) => (l.key === key ? { ...l, ...(typeof patch === 'function' ? patch(l) : patch) } : l)));
  }, []);

  const dropPhoto = useCallback(async (photoId: string) => {
    const photo = studioRef.current.doc?.handmade?.photos.find((p) => p.id === photoId);
    if (!photo?.ref) return;
    await studioRef.current.patch([{ op: 'ref_remove', owner: { kind: 'handmade' }, path: photo.ref.path }], { undo: false });
    setLocals((list) => list.filter((l) => l.photoId !== photoId));
  }, []);

  const upload = useCallback(
    async (job: UploadJob) => {
      const { local, blob } = job;
      const analysis = local.analysis;
      if (!analysis || discarded.current.has(local.key)) return;
      uploading.current += 1;
      update(local.key, { stage: 'uploading', progress: 0, error: undefined });
      try {
        const res = await studioRef.current.uploadRef(blob, { kind: 'handmade' }, {
          name: local.name,
          ...(job.hash ? { hash: job.hash } : {}),
          onProgress: (f) => update(local.key, { progress: f }),
          handmade: {
            recipe: analysis.recipe,
            confidence: analysis.confidence,
            flags: analysis.flags.filter((f) => f !== 'finger_on_art'),
            ...(job.rank !== undefined ? { rank: job.rank } : {}),
            ...(job.replaces ? { replaces: job.replaces } : {})
          }
        });
        if (res.ref || res.photoId || res.duplicateOf) settle(local);
        if (res.duplicateOf) {
          update(local.key, { stage: 'failed', duplicateOf: res.duplicateOf, progress: 1 });
          return;
        }
        const photoId = res.photoId;
        if (photoId) scores.current.set(photoId, analysis.coverScore);
        jobs.current.delete(local.key);
        // Let go of while it was on its way ("Just this one" on the other page): it leaves the book again at once.
        if (discarded.current.has(local.key)) {
          if (photoId) void dropPhoto(photoId);
          return;
        }
        update(local.key, { stage: 'sent', progress: 1, ...(photoId ? { photoId } : {}), ...(res.notice?.kind === 'near_duplicate' ? { nearOf: res.notice.of } : {}) });
      } catch (failure) {
        // StudioApiError carries calm copy already (studioApi.ts maps every server and network answer to words).
        const api = failure instanceof StudioApiError ? failure : null;
        const offline = !api || api.status === 0 || api.retryable;
        const words = api ? String(api.message) : MESSAGES.notSent;
        // The content rules would refuse it again.
        if (api && (api.kind === 'content_policy' || api.code === 'CONTENT_POLICY' || api.code === 'SAFETY_BLOCKED')) settle(local);
        update(local.key, {
          stage: 'failed',
          error: offline ? { kind: 'not_sent', message: MESSAGES.notSent } : api?.code === 'LIMIT' ? { kind: 'limit', message: MESSAGES.limit } : { kind: 'refused', message: words || MESSAGES.notSent }
        });
      } finally {
        uploading.current -= 1;
      }
    },
    [update, dropPhoto, settle]
  );

  /** Sends what is prepared, at most three at a time. */
  const pump = useRef<() => void>(() => undefined);
  pump.current = () => {
    while (uploading.current < PARALLEL_UPLOADS && pending.current.length) {
      const job = pending.current.shift()!;
      void upload(job).finally(() => pump.current());
    }
  };
  const enqueue = useCallback((job: UploadJob) => {
    if (discarded.current.has(job.local.key)) return;
    jobs.current.set(job.local.key, job);
    pending.current.push(job);
  }, []);

  const prepare = useCallback(
    (batch: LocalPhoto[], files: Blob[]) => {
      const base = studioRef.current.doc?.handmade?.photos.length ?? 0;
      const prepared: ({ blob: Blob; hash?: string; takenAt?: number; local: LocalPhoto; twin?: LocalPhoto } | null)[] = new Array(batch.length).fill(null);
      let left = batch.length;
      setAnalysing((n) => n + batch.length);
      const finishBatch = () => {
        // Ranks by when the photos were taken (only the rank leaves this device), then everything prepared goes out.
        const ranks = captureRanks(prepared.map((p) => ({ takenAt: p?.takenAt })));
        batch.forEach((_, i) => {
          const p = prepared[i];
          if (!p?.local.analysis) return;
          enqueue({ local: p.local, blob: p.blob, hash: p.hash, rank: base + ranks[i], ...(p.local.replaces ? { replaces: p.local.replaces } : {}) });
          // A two-page photo: the right page follows as its own photo (the same picture, its own corners, no
          // fingerprint so it is not taken for the left page again).
          if (p.twin) enqueue({ local: p.twin, blob: p.blob, rank: base + ranks[i] });
        });
        pump.current();
      };
      batch.forEach((local, i) => {
        prepQueue.current = prepQueue.current.then(async () => {
          const file = files[i];
          try {
            if (!alive.current || discarded.current.has(local.key)) return;
            const reject = await quickReject(file);
            if (reject) throw new PrepareError('type', reject);
            const w = ensureWorker();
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
            setAnalysing((n) => Math.max(0, n - 1));
            if (!left) finishBatch();
          }
        });
      });
    },
    [update, enqueue, ensureWorker]
  );

  const addFiles = useCallback(
    (files: File[], opts: { replaces?: string } = {}) => {
      if (!files.length) return;
      // A retake takes its photo's place, so it needs no room of its own.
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
        // Kept only so that taking it out also lets go of the iPhone app's copy (settle).
        file,
        stage: 'failed',
        progress: 0,
        addedAt: now + taking.length + i,
        error: { kind: 'limit', message: MESSAGES.limit }
      }));
      const next = [...localsRef.current, ...batch, ...refused];
      localsRef.current = next;
      setLocals(next);
      prepare(batch, taking);
    },
    [prepare]
  );

  // Photos waiting for their stored flat: one at a time, the cover first, each through the action stream (progress,
  // no polling). A try that ends without a flat for that recipe is a failed try (the action's answer may not say so),
  // and is never asked again in this visit: no retry storm against a failing dependency.
  const failed = useMemo(() => failedFlats(book, tried, flattening), [book, tried, flattening]);
  const flatBusy = useRef(false);
  useEffect(() => {
    if (flatBusy.current) return;
    const next = needsFlatten(book, flattening, failed)[0];
    const photo = photoById(book, next);
    if (!next || !photo) return;
    const key = flattenTryKey(photo);
    flatBusy.current = true;
    setFlattening((s) => new Set(s).add(next));
    void studioRef.current
      .act({ type: 'handmade_flatten', photoId: next })
      .catch(() => undefined)
      .finally(() => {
        flatBusy.current = false;
        setTried((s) => new Set(s).add(key));
        setFlattening((s) => {
          const out = new Set(s);
          out.delete(next);
          return out;
        });
      });
  }, [book, flattening, failed]);

  const preparing = locals.some((l) => l.stage === 'preparing');

  // The cover: once the photos picked together have all been looked at, the most cover-like one (never over a choice,
  // and never over a comic cover that is already the child's, e.g. after the cover photo was removed). Not an Undo step:
  // it is the bench's suggestion, changed with "Make this the cover".
  useEffect(() => {
    const doc = studioRef.current.doc;
    if (!doc || isHandmadeCover(doc)) return;
    const id = chooseCover(book, scores.current, preparing);
    if (!id) return;
    void studioRef.current.patch([{ op: 'handmade_role', photoId: id, role: 'cover' }], { undo: false });
  }, [book, preparing]);

  // The comic's cover follows the photo tagged Cover: a new cover photo, its new flat (Fix corners, Rotate, "Use the
  // photo as it is"), an Undo or a History restore of that choice. On arrival, an earlier flat of the child's cover
  // picked in Versions is left as it is; from then on every change of the Cover tile is followed.
  const coverId = book?.coverPhotoId;
  const coverShown = shownAssetOf(photoById(book, coverId))?.path;
  const comicCover = studio.doc?.cover.render.asset?.path;
  const synced = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const key = coverId && coverShown ? `${coverId}|${coverShown}` : null;
    const first = synced.current === undefined;
    if (key === synced.current) return;
    synced.current = key;
    const doc = studioRef.current.doc;
    if (!key || !coverId || !doc || comicCover === coverShown || isBusyRender(doc.cover.render.status)) return;
    if (first && isHandmadeCover(doc)) return;
    void studioRef.current.act({ type: 'handmade_cover', photoId: coverId });
  }, [coverId, coverShown, comicCover]);

  const retryRef = useRef<(key: string) => void>(() => undefined);
  retryRef.current = (key: string) => {
    const local = localsRef.current.find((l) => l.key === key);
    if (!local) return;
    const job = jobs.current.get(key);
    update(key, { stage: 'preparing', error: undefined, progress: 0, duplicateOf: undefined });
    if (job) {
      // Exactly what failed goes again: the same prepared photo, its own page of a spread, no second analysis.
      enqueue({ ...job, local: { ...job.local, error: undefined } });
      pump.current();
      return;
    }
    if (local.file) prepare([{ ...local, stage: 'preparing', error: undefined }], [local.file]);
  };
  const tryAgain = useCallback((key: string) => retryRef.current(key), []);

  // Not sent while offline: try again when the connection is back (an event, never a timer).
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onOnline = () => {
      for (const l of localsRef.current) if (l.error?.kind === 'not_sent') retryRef.current(l.key);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  const discard = useCallback((key: string) => {
    discarded.current.add(key);
    const gone = localsRef.current.find((l) => l.key === key);
    if (gone) settle(gone);
    pending.current = pending.current.filter((j) => j.local.key !== key);
    jobs.current.delete(key);
    setLocals((list) => {
      const l = list.find((x) => x.key === key);
      if (l?.originalUrl && !list.some((x) => x !== l && x.originalUrl === l.originalUrl)) URL.revokeObjectURL(l.originalUrl);
      if (l?.previewUrl) URL.revokeObjectURL(l.previewUrl);
      return list.filter((x) => x.key !== key);
    });
    workerRef.current?.forget(key);
  }, [settle]);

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

  const makeCover = useCallback(async (photoId: string) => {
    // The comic's cover follows (the effect above): at once when the photo's flat is there, or the moment it lands.
    await studioRef.current.patch([{ op: 'handmade_role', photoId, role: 'cover' }], { label: 'change the cover photo' });
  }, []);

  const setRecipe = useCallback(async (photoId: string, patch: RecipePatch, label: string) => {
    await studioRef.current.patch([{ op: 'handmade_recipe', photoId, patch }], { label });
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
    const next = b ? movedOrder(b, photoId, dir) : null;
    if (next) await studioRef.current.patch([{ op: 'handmade_order', order: next }], { label: 'reorder the book’s pages' });
  }, []);

  const keepBoth = useCallback(
    (key: string) => {
      const local = localsRef.current.find((l) => l.key === key);
      if (!local) return;
      if (local.duplicateOf && local.file) {
        // Send the same file again without its fingerprint: a second copy of the page.
        update(key, { duplicateOf: undefined, stage: 'uploading', progress: 0 });
        void prepareImageFile(local.file, {}, { maxEdge: HANDMADE_EDGE, alwaysReencode: true }).then((p) => {
          enqueue({ local: { ...local, duplicateOf: undefined }, blob: p.blob });
          pump.current();
        });
        return;
      }
      update(key, { nearOf: undefined });
      if (local.photoId) dismiss(local.photoId, 'near_duplicate');
    },
    [update, dismiss, enqueue]
  );

  const fileOf = useCallback((photoId: string) => locals.find((l) => l.photoId === photoId)?.file, [locals]);

  const tiles = useMemo(() => tilesOf({ book, locals, flattening, failed, dismissed }), [book, locals, flattening, failed, dismissed]);
  const hint = studio.doc && isHandmadeCover(studio.doc) ? null : coverHint(book, tiles);

  return {
    book,
    tiles,
    room: roomLeft(book, locals),
    preparing,
    coverHint: hint,
    addFiles,
    tryAgain,
    keepBoth,
    dismiss,
    discard,
    removePhoto: dropPhoto,
    makeCover,
    rotate,
    setRecipe,
    moveBy,
    worker,
    fileOf
  };
}
