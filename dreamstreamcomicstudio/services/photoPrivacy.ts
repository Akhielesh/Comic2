// A picked photo without what its file says about the person: where and when it was taken, the camera, its owner, edits,
// comments, and anything a phone hides after the picture (a motion clip, a second picture with its own place).
//
// The picture itself is untouched: no decoding, no new compression. What the picture needs to look right stays (its colour
// profile, and for a JPEG which way is up, rewritten alone). Only what is on the lists below is kept, so a new kind of note
// is dropped by default. JPEG, PNG and WebP are what cameras and phones usually hand to a browser. An iPhone's own format
// (HEIC), AVIF and TIFF carry the same notes in ways not read here, so such a photo is drawn again into a new file; where the
// browser cannot open it, it is turned away with a sentence that helps, never sent as it is. A GIF has no such notes.
//
// The Comic Studio's own photos do not need this: the server draws them again without metadata (server/src/comic/assets.ts).

const ascii = (b: Uint8Array, at: number, text: string): boolean => {
  if (at + text.length > b.length) return false;
  for (let i = 0; i < text.length; i += 1) if (b[at + i] !== text.charCodeAt(i)) return false;
  return true;
};
const view = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** The EXIF orientation (2 to 8) of a JPEG's APP1 body, or 0 when it is upright, missing or unreadable. */
const orientationOf = (exif: Uint8Array): number => {
  if (!ascii(exif, 0, 'Exif\0\0') || exif.length < 14) return 0;
  const tiff = exif.subarray(6);
  const d = view(tiff);
  const little = ascii(tiff, 0, 'II');
  if (!little && !ascii(tiff, 0, 'MM')) return 0;
  const ifd = d.getUint32(4, little);
  if (ifd + 2 > tiff.length) return 0;
  const count = d.getUint16(ifd, little);
  for (let i = 0; i < count; i += 1) {
    const at = ifd + 2 + i * 12;
    if (at + 12 > tiff.length) return 0;
    if (d.getUint16(at, little) !== 0x0112) continue;
    const value = d.getUint16(at + 8, little);
    return value >= 2 && value <= 8 ? value : 0;
  }
  return 0;
};

/** An APP1 segment that says which way is up and nothing else. */
const uprightSegment = (orientation: number): Uint8Array =>
  // FFE1, length 34, "Exif\0\0", big-endian TIFF, one entry (0x0112, SHORT, 1, value), no next directory.
  new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);

const cleanJpeg = (b: Uint8Array): Uint8Array[] | null => {
  const head: Uint8Array[] = [];
  const body: Uint8Array[] = [];
  let orientation = 0;
  let at = 2;
  let scanned = false;
  while (at + 1 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1];
    if (marker === 0xff) {
      at += 1; // a fill byte
      continue;
    }
    if (marker === 0xd9) {
      if (!scanned) return null;
      // The end of the picture: whatever a phone added after it stays behind.
      return [b.subarray(0, 2), ...head, ...(orientation ? [uprightSegment(orientation)] : []), ...body, b.subarray(at, at + 2)];
    }
    if (at + 4 > b.length) return null;
    const end = at + 2 + ((b[at + 2] << 8) | b[at + 3]);
    if (end < at + 4 || end > b.length) return null;
    const inside = b.subarray(at + 4, end);
    if (marker >= 0xe0 && marker <= 0xef) {
      if (marker === 0xe0 && ascii(inside, 0, 'JFIF\0')) head.push(b.subarray(at, end));
      else if (marker === 0xe1) orientation = orientation || orientationOf(inside);
      else if ((marker === 0xe2 && ascii(inside, 0, 'ICC_PROFILE\0')) || (marker === 0xee && ascii(inside, 0, 'Adobe'))) body.push(b.subarray(at, end));
    } else if (marker !== 0xfe) body.push(b.subarray(at, end));
    at = end;
    if (marker !== 0xda) continue;
    // The picture's data runs to the next marker that is neither a stuffed byte nor a restart.
    scanned = true;
    const from = at;
    while (at + 1 < b.length && !(b[at] === 0xff && b[at + 1] !== 0 && b[at + 1] !== 0xff && !(b[at + 1] >= 0xd0 && b[at + 1] <= 0xd7))) at += 1;
    if (at + 1 >= b.length) return null;
    body.push(b.subarray(from, at));
  }
  return null;
};

/** What a PNG needs to be drawn: the picture, its transparency, colour, size and animation. */
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'cICP', 'mDCV', 'cLLI', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT']);

const cleanPng = (b: Uint8Array): Uint8Array[] | null => {
  const out = [b.subarray(0, 8)];
  const d = view(b);
  let at = 8;
  while (at + 12 <= b.length) {
    const end = at + 12 + d.getUint32(at);
    if (end > b.length) return null;
    const type = String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]);
    if (PNG_KEEP.has(type)) out.push(b.subarray(at, end));
    if (type === 'IEND') return out;
    at = end;
  }
  return null;
};

const WEBP_KEEP = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);

const cleanWebp = (b: Uint8Array): Uint8Array[] | null => {
  const d = view(b);
  const riffEnd = 8 + d.getUint32(4, true);
  if (riffEnd > b.length) return null;
  const chunks: Uint8Array[] = [];
  let size = 4;
  let at = 12;
  while (at + 8 <= riffEnd) {
    const length = d.getUint32(at + 4, true);
    const end = at + 8 + length + (length % 2);
    if (at + 8 + length > riffEnd) return null;
    const type = String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
    if (WEBP_KEEP.has(type)) {
      const chunk = b.slice(at, Math.min(end, b.length));
      // Its header promises no EXIF (0x08) and no XMP (0x04) any more.
      if (type === 'VP8X' && length) chunk[8] &= ~0x0c;
      chunks.push(chunk);
      size += chunk.length;
    }
    at = end;
  }
  if (!chunks.length) return null;
  const head = b.slice(0, 12);
  view(head).setUint32(4, size, true);
  return [head, ...chunks];
};

const cleaned = (b: Uint8Array): Uint8Array[] | null => {
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) return cleanJpeg(b);
  if (b.length > 20 && b[0] === 0x89 && ascii(b, 1, 'PNG\r\n\x1a\n')) return cleanPng(b);
  if (b.length > 20 && ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return cleanWebp(b);
  return null;
};

/** HEIC, AVIF and TIFF: photos that can say where they were taken, in a form this file does not read. */
const isOtherPhoto = (b: Uint8Array): boolean => ascii(b, 4, 'ftyp') || ascii(b, 0, 'II*\0') || ascii(b, 0, 'MM\0*');

/** The widest side of a photo drawn again: what every browser's canvas can hold. */
const REDRAW_EDGE = 4096;

/** The picture alone, in a new file: decoded by the browser and drawn the right way up. Null when the browser cannot. */
const drawnAgain = async (file: Blob): Promise<Blob | null> => {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  try {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, REDRAW_EDGE / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    const pen = canvas.getContext('2d');
    if (!pen) return null;
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close?.();
    for (const type of ['image/webp', 'image/jpeg']) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
      // A browser that cannot write WebP hands back a PNG instead, many times larger.
      if (blob?.type === type) return blob;
    }
  } catch {
    /* not a picture this browser opens */
  }
  return null;
};

/** Why a photo was turned away, and what to do. */
export const PHOTO_NOT_OPENED = 'This browser cannot open that photo. Save it as a JPEG and choose it again.';
/** What a person reads when a photo could not be added: our own words only, never those of a browser or a server. */
export const photoProblem = (e: unknown): string =>
  e instanceof Error && e.message === PHOTO_NOT_OPENED ? PHOTO_NOT_OPENED : 'That picture could not be added. Try again.';

const bytesOf = (file: Blob): Promise<ArrayBuffer> =>
  typeof file.arrayBuffer === 'function'
    ? file.arrayBuffer()
    : new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
      });

/** The same picture without what its file says about the person (see the top of this file). */
export async function withoutHiddenData<T extends Blob>(file: T, redraw: (file: Blob) => Promise<Blob | null> = drawnAgain): Promise<T | Blob> {
  const bytes = new Uint8Array(await bytesOf(file));
  let parts: Uint8Array[] | null = null;
  try {
    parts = cleaned(bytes);
  } catch {
    parts = null; // a cut-off file: the browser decides whether it is a picture at all
  }
  if (parts) return new Blob(parts as BlobPart[], { type: file.type });
  if (!isOtherPhoto(bytes)) return file;
  const again = await redraw(file);
  if (!again) throw new Error(PHOTO_NOT_OPENED);
  return again;
}

/** A picked photo as a data URL, without its hidden data. */
export async function photoDataUrl(file: File): Promise<string> {
  const clean = await withoutHiddenData(file);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}. Choose the file again.`));
    reader.readAsDataURL(clean);
  });
}
