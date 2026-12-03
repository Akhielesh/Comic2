// The finish step of a handmade book's drawn page ($0, no model): the image model drew on plain white; this lays the
// child's measured notebook paper under it, and keeps the paper-free art beside the page.
//
//   1. the art's white point is normalized (a grey film would darken the paper);
//   2. notebook rules the model drew anyway are removed (pale blue rows at a pitch; never ink or crayon);
//   3. the paper is synthesized at the render's size from the PaperSpec measured on the cover (the same rule pitch and
//      first rule as a share of the page, the margin, a faint grain seeded by the page id);
//   4. sharp multiplies the art onto it: the page asset;
//   5. the paper-free art is returned too: the job stores it as VersionMeta.paperless (GC keeps it), edits and panel
//      fixes start from it, and the style meter reads it.
//
// It runs before saveImage for page, edit and panel jobs of a book whose look is on ruled paper (style.paperGround).
// One finish per container at a time (a FIFO chain, like the flatten), the decode and encode inside withSharpSlot; the
// pixel loops are plain typed arrays outside the Node heap, run in row bands that yield to the event loop between them
// (a 2K page is about 3 million pixels a pass), and are dropped when the finish returns.

import sharp from 'sharp';
import type { ComicDoc } from '../../../../shared/comic/doc.js';
import { styleMeter } from '../../../../shared/comic/handmade/fingerprint.js';
import { fitLong, resizeArea, type Rgba } from '../../../../shared/comic/handmade/image.js';
import { paperForAsync, paperlessArtAsync, paperSeedOf } from '../../../../shared/comic/handmade/paperComposite.js';
import type { HandFingerprint, HandmadeFit, PaperSpec } from '../../../../shared/comic/handmade/types.js';
import { HANDMADE_PRESET_ID } from '../../../../shared/comic/stylePresets.js';
import { SHARP_INPUT, withSharpSlot } from '../imageMeasure.js';

/** The style meter reads the art at the size the cover's hand was measured at (the 2048 px flat). */
const METER_EDGE = 2048;
const yieldTick = () => new Promise<void>((resolve) => setImmediate(resolve));

/** The book lays its drawn pages on the measured notebook paper (its own look, ruled, with a measured paper). */
export const paperOfDoc = (doc: Pick<ComicDoc, 'style' | 'handmade'>): PaperSpec | null =>
  doc.handmade?.paper && doc.style.paperGround === 'ruled' && doc.style.presetId === HANDMADE_PRESET_ID ? doc.handmade.paper : null;

export interface PaperFinish {
  /** The page on the paper (a PNG data URL, WebP lossless for a lossless save; saveGenerated encodes it). */
  page: string;
  /** The art without the paper (PNG data URL). */
  paperless: string;
  /** Notebook rows the model drew that were removed (0 = none). */
  drawnRules: number;
  /** The style meter on the paper-free art against the cover's hand (absent without a measured hand). */
  fit?: HandmadeFit;
}

const bytesOf = (dataUrl: string): Buffer => {
  const m = /^data:[^;,]+;base64,(.*)$/s.exec(dataUrl || '');
  if (!m) throw new Error('Not an image data URL.');
  return Buffer.from(m[1], 'base64');
};

const decode = (buffer: Buffer): Promise<Rgba> =>
  withSharpSlot(async () => {
    const { data, info } = await sharp(buffer, SHARP_INPUT).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), w: info.width, h: info.height };
  });

const raw = (img: Rgba) => ({ input: Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), raw: { width: img.w, height: img.h, channels: 4 as const } });
const png = (buffer: Buffer) => `data:image/png;base64,${buffer.toString('base64')}`;

let chain: Promise<unknown> = Promise.resolve();
const serial = <T>(work: () => Promise<T>): Promise<T> => {
  const run = chain.then(work);
  chain = run.catch(() => undefined);
  return run;
};

/** Lays a drawn page on the child's paper; returns the page, the paper-free art and the style meter's reading. */
export function finishOnPaper(args: { dataUrl: string; paper: PaperSpec; pageId: string; hand?: HandFingerprint; lossless?: boolean }): Promise<PaperFinish> {
  return serial(async () => {
    const art = await decode(bytesOf(args.dataUrl));
    // Row bands with a yield between them: other requests and streams keep moving while a 2K page is finished.
    const clean = await paperlessArtAsync(art, yieldTick);
    const sheet = await paperForAsync(args.paper, art.w, art.h, paperSeedOf(args.pageId), yieldTick);
    // A scoped edit is saved lossless (its untouched pixels stay exact): WebP lossless then, else PNG.
    const encode = (img: ReturnType<typeof sharp>) => (args.lossless ? img.webp({ lossless: true, effort: 1 }) : img.png({ compressionLevel: 3 })).toBuffer();
    const [page, paperless] = await withSharpSlot(() =>
      Promise.all([
        encode(sharp(raw(sheet).input, { raw: raw(sheet).raw }).composite([{ ...raw(clean.img), blend: 'multiply' }]).removeAlpha()),
        encode(sharp(raw(clean.img).input, { raw: raw(clean.img).raw }).removeAlpha())
      ])
    );
    const url = (b: Buffer) => (args.lossless ? `data:image/webp;base64,${b.toString('base64')}` : png(b));
    let fit: HandmadeFit | undefined;
    if (args.hand && typeof args.hand.strokeW === 'number') {
      const size = fitLong(clean.img.w, clean.img.h, METER_EDGE);
      const meterArt = size.w < clean.img.w ? resizeArea(clean.img, size.w, size.h) : clean.img;
      fit = (await styleMeter(meterArt, args.hand, { tick: yieldTick })).fit;
    }
    return { page: url(page), paperless: url(paperless), drawnRules: clean.drawnRules, ...(fit ? { fit } : {}) };
  });
}
