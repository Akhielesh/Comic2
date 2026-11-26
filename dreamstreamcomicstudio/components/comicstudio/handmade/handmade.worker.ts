// The Book bench's worker: analyses one photo at a time at 1024 px (the page, a preview of its flat) and redraws the
// corner editor's preview, off the main thread. Built like export/gifExport.worker.ts (a module worker the bench
// starts and terminates when it closes). The photo being edited stays decoded here (the last three), so a dragged
// corner redraws without decoding again. Bitmaps are closed as soon as they are read.

import type { Rgba } from '../../../shared/comic/handmade/image';
import type { CleanupRecipe } from '../../../shared/comic/handmade/types';
import { analyzeRgba, fitInside, previewRgba, WORKER_EDGE } from './handmadeAnalysis';

export type WorkerRequest =
  | { type: 'analyze'; id: number; key: string; bitmap: ImageBitmap; previewLong: number }
  | { type: 'preview'; id: number; key: string; recipe: CleanupRecipe; long: number }
  | { type: 'forget'; key: string };

const sources = new Map<string, Rgba>();
const KEEP = 3;

const encode = async (img: Rgba): Promise<Blob | null> => {
  const canvas = new OffscreenCanvas(img.w, img.h);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
  try {
    return await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 });
  } catch {
    return canvas.convertToBlob({ type: 'image/png' }).catch(() => null);
  }
};

const decode = (bitmap: ImageBitmap): Rgba => {
  const { w, h } = fitInside(bitmap.width, bitmap.height, WORKER_EDGE);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot read the photo here.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const data = ctx.getImageData(0, 0, w, h).data;
  return { data, w, h };
};

const remember = (key: string, src: Rgba) => {
  sources.delete(key);
  sources.set(key, src);
  while (sources.size > KEEP) sources.delete(sources.keys().next().value as string);
};

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.type === 'forget') {
    sources.delete(data.key);
    return;
  }
  try {
    if (data.type === 'analyze') {
      const src = decode(data.bitmap);
      remember(data.key, src);
      const result = await analyzeRgba(src, { previewLong: data.previewLong, encode });
      self.postMessage({ id: data.id, ok: true, result });
      return;
    }
    const src = sources.get(data.key);
    if (!src) {
      self.postMessage({ id: data.id, ok: false, gone: true });
      return;
    }
    const blob = await previewRgba(src, data.recipe, { long: data.long, encode });
    self.postMessage({ id: data.id, ok: true, blob });
  } catch {
    // The bench words every failure itself; nothing from the browser's error travels.
    self.postMessage({ id: data.id, ok: false, error: 'The photo could not be read.' });
  }
};
