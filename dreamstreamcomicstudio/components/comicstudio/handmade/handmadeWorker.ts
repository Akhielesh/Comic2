// The bench's handle on handmade.worker.ts: one job at a time (phone memory), a corner preview that replaces any
// preview still waiting for the same photo (the latest drag wins), and terminate() when the bench closes. Without a
// worker (or OffscreenCanvas), the same shared code runs on the main thread at 768 px, yielding to the page every few
// rows through requestAnimationFrame, so the tray stays responsive.

import type { Rgba } from '../../../shared/comic/handmade/image';
import type { CleanupRecipe } from '../../../shared/comic/handmade/types';
import { analyzeRgba, FALLBACK_EDGE, fitInside, previewRgba, WORKER_EDGE, type AnalyzeResult } from './handmadeAnalysis';
import type { WorkerRequest } from './handmade.worker';

export interface HandmadeWorkerClient {
  /** Finds the page(s) in a picked photo and cleans a preview. */
  analyze(key: string, file: Blob): Promise<AnalyzeResult>;
  /** A preview with this recipe of a photo already analysed (null when it is no longer kept or cannot be drawn). */
  preview(key: string, recipe: CleanupRecipe, long: number): Promise<Blob | null>;
  /** Decodes a photo this device did not pick (a signed URL) so its corners can be previewed. */
  load(key: string, file: Blob): Promise<boolean>;
  forget(key: string): void;
  terminate(): void;
}

type Reply = { id: number; ok: true; result?: AnalyzeResult; blob?: Blob | null } | { id: number; ok: false; gone?: boolean; error?: string };

const canWorker = (): boolean =>
  typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function';

/** One job at a time; a newer preview for the same key replaces an older queued one. */
const makeQueue = () => {
  let tail: Promise<unknown> = Promise.resolve();
  const latestPreview = new Map<string, number>();
  let n = 0;
  return {
    run<T>(work: () => Promise<T>): Promise<T> {
      const next = tail.then(work, work);
      tail = next.catch(() => undefined);
      return next;
    },
    previewTicket(key: string): () => boolean {
      n += 1;
      const mine = n;
      latestPreview.set(key, mine);
      return () => latestPreview.get(key) === mine;
    }
  };
};

const workerClient = (): HandmadeWorkerClient => {
  const worker = new Worker(new URL('./handmade.worker.ts', import.meta.url), { type: 'module' });
  const queue = makeQueue();
  const waiting = new Map<number, (r: Reply) => void>();
  let id = 0;
  let dead = false;
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    const done = waiting.get(data.id);
    waiting.delete(data.id);
    done?.(data);
  };
  worker.onerror = () => {
    for (const [, done] of waiting) done({ id: -1, ok: false, error: 'The photo helper stopped.' });
    waiting.clear();
  };
  const send = (req: WorkerRequest, transfer: Transferable[] = []): Promise<Reply> =>
    new Promise((resolve) => {
      if (dead) return resolve({ id: -1, ok: false, error: 'closed' });
      if ('id' in req) waiting.set(req.id, resolve);
      worker.postMessage(req, transfer);
    });
  const bitmapOf = async (file: Blob) => {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions).catch(() => createImageBitmap(file));
    return bitmap;
  };
  return {
    analyze: (key, file) =>
      queue.run(async () => {
        const bitmap = await bitmapOf(file);
        const reply = await send({ type: 'analyze', id: (id += 1), key, bitmap, previewLong: WORKER_EDGE }, [bitmap]);
        if (!reply.ok || !reply.result) throw new Error(('error' in reply && reply.error) || 'The photo could not be read.');
        return reply.result;
      }),
    preview: (key, recipe, long) => {
      const current = queue.previewTicket(key);
      return queue.run(async () => {
        if (!current()) return null;
        const reply = await send({ type: 'preview', id: (id += 1), key, recipe, long });
        return reply.ok ? reply.blob ?? null : null;
      });
    },
    load: (key, file) =>
      queue.run(async () => {
        const bitmap = await bitmapOf(file);
        const reply = await send({ type: 'analyze', id: (id += 1), key, bitmap, previewLong: 256 }, [bitmap]);
        return reply.ok;
      }),
    forget: (key) => void send({ type: 'forget', key }),
    terminate: () => {
      dead = true;
      worker.terminate();
      for (const [, done] of waiting) done({ id: -1, ok: false, error: 'closed' });
      waiting.clear();
    }
  };
};

/** Main thread, 768 px, yielding a frame every few rows. */
const mainThreadClient = (): HandmadeWorkerClient => {
  const queue = makeQueue();
  const sources = new Map<string, Rgba>();
  let dead = false;
  const tick = () => new Promise<void>((resolve) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => resolve()) : setTimeout(resolve, 0)));
  const canvasOf = (w: number, h: number): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  const encode = async (img: Rgba): Promise<Blob | null> => {
    if (typeof document === 'undefined') return null;
    const c = canvasOf(img.w, img.h);
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
    return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/webp', 0.9));
  };
  const decode = async (file: Blob): Promise<Rgba> => {
    let source: CanvasImageSource;
    let width: number;
    let height: number;
    let close = () => undefined as void;
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(file);
      source = bmp;
      width = bmp.width;
      height = bmp.height;
      close = () => bmp.close();
    } else {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('The photo could not be read.'));
        img.src = url;
      });
      URL.revokeObjectURL(url);
      source = img;
      width = img.naturalWidth;
      height = img.naturalHeight;
    }
    const { w, h } = fitInside(width, height, FALLBACK_EDGE);
    const c = canvasOf(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('This browser cannot read the photo here.');
    ctx.drawImage(source, 0, 0, w, h);
    close();
    return { data: ctx.getImageData(0, 0, w, h).data, w, h };
  };
  const remember = (key: string, src: Rgba) => {
    sources.delete(key);
    sources.set(key, src);
    while (sources.size > 3) sources.delete(sources.keys().next().value as string);
  };
  return {
    analyze: (key, file) =>
      queue.run(async () => {
        if (dead) throw new Error('closed');
        const src = await decode(file);
        remember(key, src);
        return analyzeRgba(src, { previewLong: FALLBACK_EDGE, tick, encode });
      }),
    preview: (key, recipe, long) => {
      const current = queue.previewTicket(key);
      return queue.run(async () => {
        const src = sources.get(key);
        if (dead || !current() || !src) return null;
        return previewRgba(src, recipe, { long: Math.min(long, FALLBACK_EDGE), tick, encode });
      });
    },
    load: (key, file) =>
      queue.run(async () => {
        if (dead) return false;
        remember(key, await decode(file));
        return true;
      }),
    forget: (key) => void sources.delete(key),
    terminate: () => {
      dead = true;
      sources.clear();
    }
  };
};

/** The bench's photo helper: a worker where the browser has one, else the main thread. */
export const createHandmadeWorker = (): HandmadeWorkerClient => {
  if (canWorker()) {
    try {
      return workerClient();
    } catch {
      /* fall through */
    }
  }
  return mainThreadClient();
};
