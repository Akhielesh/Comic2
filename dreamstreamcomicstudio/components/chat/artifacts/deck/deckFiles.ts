// A deck to a file on the person's own device, as PowerPoint or PDF. The story is laid out here once more, by the same
// engine that drew it on the screen, with the pictures that really arrived: a picture that cannot be fetched is left
// out and its slide is laid out without it, so a download never fails or shows an empty frame because of one.
import { FACE_NAMES, layoutStory, weightOf, type DeckStory, type FaceId, type SceneText } from '../../../../packages/platform-core/src/models/deck';
import { wrapText } from '../../../../packages/platform-core/src/models/deck/measure';
import { browserTranscoder, exportDeckPdf, exportDeckPptx, type DeckPicture, type PlatformFile } from '../../../../services/platformExport';
import type { PaintWords } from './deckPdf';
import { FACE_CSS, loadLookFaces } from './faces';

export type DeckFileKind = 'pptx' | 'pdf' | 'pdf-notes';

export interface DeckFile {
  file: PlatformFile;
  /** The numbers of the slides whose picture could not be put in. */
  without: number[];
}

const PICTURE_MS = 15_000;
const PICTURE_MAX = 25_000_000;

const kindOfBytes = (b: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null =>
  b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png'
    : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
      : b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 ? 'image/webp' : null;

/** The bytes of a picture, as a PNG or a JPEG. Null when it does not arrive or is something else. */
export const fetchPicture = async (url: string, signal?: AbortSignal): Promise<DeckPicture | null> => {
  try {
    const limit = AbortSignal.timeout(PICTURE_MS);
    // Nothing about the person goes with the request.
    const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, limit]) : limit, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok || Number(res.headers.get('content-length') ?? 0) > PICTURE_MAX) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    const mime = bytes.length > PICTURE_MAX ? null : kindOfBytes(bytes);
    if (!mime) return null;
    if (mime !== 'image/webp') return { bytes, mime };
    const convert = browserTranscoder();
    return convert ? await convert({ bytes, mime }) : null;
  } catch {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    return null;
  }
};

/** The story without the pictures at these addresses. */
export const withoutPictures = (story: DeckStory, gone: ReadonlySet<string>): DeckStory =>
  gone.size ? { ...story, slides: story.slides.map((s) => (s.picture?.url && gone.has(s.picture.url) ? { ...s, picture: { ...s.picture, url: undefined, credit: undefined } } : s)) } : story;

const FILES: Record<string, () => Promise<{ default: string }>> = {
  'fredoka-600': () => import('@fontsource/fredoka/files/fredoka-latin-600-normal.woff?url'),
  'atkinson-400': () => import('@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff?url'),
  'atkinson-700': () => import('@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-700-normal.woff?url'),
  'dela-400': () => import('@fontsource/dela-gothic-one/files/dela-gothic-one-latin-400-normal.woff?url'),
  'ultra-400': () => import('@fontsource/ultra/files/ultra-latin-400-normal.woff?url'),
};
const OWN: Record<string, string> = {
  'plex-400': 'ibm-plex-sans-latin-400', 'plex-600': 'ibm-plex-sans-latin-600', 'grotesk-500': 'space-grotesk-latin-500', 'grotesk-700': 'space-grotesk-latin-700',
};

const loadFace = async (face: FaceId, bold: boolean): Promise<Uint8Array> => {
  const key = `${face}-${weightOf(face, bold)}`;
  const url = OWN[key] ? `/fonts/${OWN[key]}-normal.woff` : (await FILES[key]()).default;
  const res = await fetch(url);
  // Worded as a failed load, which the export explains as a connection problem.
  if (!res.ok) throw new TypeError('Failed to fetch');
  return new Uint8Array(await res.arrayBuffer());
};

const cssFont = (face: FaceId, bold: boolean, size: number): string => `${weightOf(face, bold)} ${size}px ${FACE_CSS[face]}`;

let pen: CanvasRenderingContext2D | null | undefined;
const ruler = (): CanvasRenderingContext2D | null => {
  if (pen === undefined) pen = document.createElement('canvas').getContext('2d');
  return pen;
};

/** Where each letter of a line ends, as the browser sets it (pairs like "AV" stand closer). */
const spacing = (text: string, face: FaceId, bold: boolean, size: number): number[] | null => {
  const ctx = ruler();
  if (!ctx || !document.fonts?.check(`${weightOf(face, bold)} 20px ${FACE_CSS[face].split(',')[0]}`)) return null;
  ctx.font = cssFont(face, bold, 100);
  const out: number[] = [];
  let soFar = '';
  for (const ch of text) {
    soFar += ch;
    out.push((ctx.measureText(soFar).width * size) / 100);
  }
  return out;
};

const SHARP = 4;

/** Words in letters our faces do not have, set by the browser with the reader's own fonts. */
const paint: PaintWords = async (item: SceneText) => {
  const [, , w, h] = item.box;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * SHARP);
  canvas.height = Math.ceil(h * SHARP);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(SHARP, SHARP);
  ctx.font = cssFont(item.face, item.bold, item.size);
  ctx.fillStyle = item.ink;
  ctx.direction = item.rtl ? 'rtl' : 'ltr';
  ctx.textAlign = item.align;
  ctx.textBaseline = 'alphabetic';
  const lines = wrapText(item.text, w, (t) => ctx.measureText(t).width);
  const first = item.valign === 'middle' ? (h - lines.length * item.line) / 2 : item.valign === 'bottom' ? h - lines.length * item.line : 0;
  const x = item.align === 'right' ? w : item.align === 'center' ? w / 2 : 0;
  lines.forEach((l, i) => ctx.fillText(l, x, first + i * item.line + item.line / 2 + item.size * 0.35));
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  return blob ? { png: new Uint8Array(await blob.arrayBuffer()), lines } : null;
};

/** Make the file. Throws the app's `ExportError` when it cannot be made. */
export const makeDeckFile = async (story: DeckStory, kind: DeckFileKind, opts: { signal?: AbortSignal; words?: { other: string } } = {}): Promise<DeckFile> => {
  const addresses = new Set<string>();
  // The PDF leaves hidden slides out, so it does not wait for their pictures.
  layoutStory(story, opts.words).scenes.forEach((s) => s.items.forEach((i) => {
    if (i.kind === 'picture' && !(kind !== 'pptx' && s.hidden)) addresses.add(i.url);
  }));
  const pictures = new Map<string, DeckPicture>();
  const gone = new Set<string>();
  await Promise.all(Array.from(addresses, async (url) => {
    const got = await fetchPicture(url, opts.signal);
    if (got) pictures.set(url, got);
    else gone.add(url);
  }));
  const deck = layoutStory(withoutPictures(story, gone), opts.words);
  const without = deck.scenes.filter((s) => s.part === 1 && story.slides.some((x) => x.id === s.of && x.picture?.url && gone.has(x.picture.url))).map((s) => s.number);
  const common = { fileName: story.title, pictures, signal: opts.signal };
  if (kind === 'pptx') return { file: await exportDeckPptx(deck, common), without };
  loadLookFaces(story.look);
  await document.fonts?.ready.catch(() => undefined);
  const file = await exportDeckPdf(deck, { ...common, ...(kind === 'pdf-notes' ? { fileName: `${story.title} notes`, notes: true } : {}), loadFace, paint, spacing });
  return { file, without };
};

/** The faces a deck is set in, by the names a font list has them under. */
export const facesOf = (story: DeckStory): string[] => {
  const { faces } = layoutStory({ ...story, slides: story.slides.slice(0, 1) });
  return Array.from(new Set([FACE_NAMES[faces.display], FACE_NAMES[faces.body]]));
};
