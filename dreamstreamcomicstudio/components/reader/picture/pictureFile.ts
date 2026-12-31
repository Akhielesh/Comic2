// A picture as the reader holds it: measured before it is unpacked, shown by the browser from an address of its own. A
// drawing (SVG) is only ever a picture here: shown that way it runs nothing and fetches nothing. Its address holds the
// drawing itself (`data:`), because a `blob:` address opened in a tab of its own would be a page of this app.
import { pictureLook } from '../../../packages/platform-read/src/blocks';
import { readerCaps } from '../../../services/reader/device';
import { readOnce } from '../../../services/reader/readerClient';
import { ReaderError, type OpenFile, type ReaderLoad } from '../../../services/reader/types';
import { photoFacts, type PhotoFacts } from './photoFacts';

export interface PictureFile {
  url: string;
  image: HTMLImageElement;
  width: number;
  height: number;
  /** Made of shapes: sharp at every size. */
  drawing: boolean;
  /** Something shows through it. */
  clear: boolean;
  /** The file stops before the picture does. */
  cut: boolean;
  /** It moves, as some GIFs do. */
  moves: boolean;
  facts: PhotoFacts;
  end(): void;
}

/** Kinds only some browsers know. */
const RARE: Readonly<Record<string, string>> = {
  heic: 'This is a HEIC photo, the kind an iPhone takes, and this browser cannot show it. Save it as JPEG and open that here, or open this page in Safari.',
  tiff: 'This is a TIFF picture, and this browser cannot show it. Save it as PNG or JPEG and open that here.',
  jxl: 'This is a JPEG XL picture, and this browser cannot show it. Save it as PNG or JPEG and open that here.',
  avif: 'This is an AVIF picture, and this browser cannot show it. Update your browser, or save the picture as PNG and open that here.'
};

const letters = (b: Uint8Array, from: number, to: number): string => String.fromCharCode(...b.subarray(from, to));

/** More than one picture, one after the other. */
export const movesIn = (b: Uint8Array): boolean => {
  if (letters(b, 0, 4) === 'GIF8') {
    let pictures = 0;
    for (let at = 13; at + 8 < b.length; at += 1) if (b[at] === 0x21 && b[at + 1] === 0xf9 && b[at + 2] === 4 && b[at + 7] === 0 && (pictures += 1) > 1) return true;
    return false;
  }
  if (letters(b, 0, 4) === 'RIFF') return letters(b, 12, 16) === 'VP8X' && Boolean(b[20] & 2);
  if (b[0] === 0x89) {
    for (let at = 8; at + 8 < b.length; ) {
      const kind = letters(b, at + 4, at + 8);
      if (kind === 'acTL') return true;
      if (kind === 'IDAT') return false;
      at += 12 + b[at] * 2 ** 24 + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]);
    }
  }
  return false;
};

/** Looked at small: whether the page shows through somewhere, and whether there is anything at all. */
const lookAt = (image: HTMLImageElement, width: number, height: number): { clear: boolean; bare: boolean } => {
  const canvas = document.createElement('canvas');
  const k = Math.min(1, 96 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * k));
  canvas.height = Math.max(1, Math.round(height * k));
  let [clear, bare] = [false, false];
  try {
    const pen = canvas.getContext('2d', { willReadFrequently: true });
    if (!pen) return { clear, bare };
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data } = pen.getImageData(0, 0, canvas.width, canvas.height);
    bare = true;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 250) clear = true;
      if (data[i]) bare = false;
    }
  } catch {
    // A browser that lets nobody look says nothing about it.
  }
  return { clear, bare };
};

/** A photo ends with a sign of its own. Without it the file was cut off on its way. */
const isCut = (b: Uint8Array): boolean => {
  if (b[0] !== 0xff || b[1] !== 0xd8) return false;
  for (let at = b.length - 2; at >= Math.max(2, b.length - 65_536); at -= 1) if (b[at] === 0xff && b[at + 1] === 0xd9) return false;
  return true;
};

export const openPicture = async (file: OpenFile, io: ReaderLoad): Promise<PictureFile> => {
  const caps = readerCaps();
  const bytes = new Uint8Array(await file.blob.arrayBuffer());
  io.signal.throwIfAborted();
  // A PNG that does not begin with its size has none that could be read.
  if (bytes[0] === 0x89 && letters(bytes, 12, 16) !== 'IHDR') throw new ReaderError('damaged');
  const look = pictureLook(bytes);
  if (look?.width && look.height && look.width * look.height > caps.picturePixels) {
    throw new ReaderError('too-large', `This picture is ${look.width.toLocaleString()} by ${look.height.toLocaleString()} pixels, more than this device can show. Download it and open it in an app for pictures.`);
  }
  const exact = file.exact ?? '';
  const drawing = file.mime === 'image/svg+xml';
  const url = drawing ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await readOnce(file.blob, 'drawing', {}, { signal: io.signal }))}` : URL.createObjectURL(file.blob);
  io.signal.throwIfAborted();
  const letGo = (): void => {
    if (!drawing) URL.revokeObjectURL(url);
  };
  const image = new Image();
  image.decoding = 'async';
  image.draggable = false;
  try {
    await new Promise<void>((done, fail) => {
      image.onload = () => done();
      image.onerror = () => fail(RARE[exact] ? new ReaderError('unsupported', RARE[exact]) : new ReaderError('damaged'));
      io.signal.addEventListener('abort', () => fail(io.signal.reason), { once: true });
      image.src = url;
    });
    await image.decode?.().catch(() => undefined);
    io.signal.throwIfAborted();
    const width = image.naturalWidth || 300;
    const height = image.naturalHeight || 150;
    if (width * height > caps.picturePixels) throw new ReaderError('too-large');
    const photo = exact === 'jpg' || exact === 'heic';
    const { clear, bare } = lookAt(image, width, height);
    if (photo && bare) throw new ReaderError('damaged');
    return {
      url,
      image,
      width,
      height,
      drawing,
      clear: !photo && clear,
      cut: isCut(bytes),
      moves: movesIn(bytes),
      facts: photoFacts(bytes),
      end: () => {
        image.removeAttribute('src');
        letGo();
      }
    };
  } catch (error) {
    letGo();
    throw error;
  }
};
