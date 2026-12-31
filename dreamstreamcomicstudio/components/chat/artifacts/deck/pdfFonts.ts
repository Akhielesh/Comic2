// Fonts for the PDF of a deck. The app ships its faces as web fonts; a PDF wants plain TrueType. A `.woff` file is the
// same tables packed one by one, so they are unpacked here and put back in order, and the few numbers a PDF asks for are
// read from them. Nothing about the letters is changed. pdf-lib alone embeds only its fourteen built-in fonts.
import { unzlibSync } from 'fflate';
import type { PDFDocument, PDFRef } from '@cantoo/pdf-lib';

export type PdfLib = typeof import('@cantoo/pdf-lib');

export interface OpenFont {
  /** The TrueType file. */
  bytes: Uint8Array;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  box: [number, number, number, number];
  /** Character to glyph. */
  glyphs: Map<number, number>;
  /** Glyph to advance width, in font units. */
  advances: number[];
}

/** Tables a PDF reader needs to draw glyphs; the rest (features for shaping) is left out to keep the file small. */
const KEPT = new Set(['cmap', 'cvt ', 'fpgm', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'OS/2', 'post', 'prep']);

const cmapOf = (view: DataView, start: number): Map<number, number> => {
  const out = new Map<number, number>();
  const count = view.getUint16(start + 2);
  for (let i = 0; i < count; i++) {
    const at = start + view.getUint32(start + 4 + i * 8 + 4);
    const platform = view.getUint16(start + 4 + i * 8);
    if (platform !== 3 && platform !== 0) continue;
    const format = view.getUint16(at);
    if (format === 4) {
      const segs = view.getUint16(at + 6) / 2;
      for (let s = 0; s < segs; s++) {
        const end = view.getUint16(at + 14 + s * 2);
        const first = view.getUint16(at + 16 + segs * 2 + s * 2);
        const delta = view.getUint16(at + 16 + segs * 4 + s * 2);
        const rangeAt = at + 16 + segs * 6 + s * 2;
        const range = view.getUint16(rangeAt);
        for (let c = first; c <= end && c !== 0xffff; c++) {
          let g = c;
          if (range) {
            const p = rangeAt + range + (c - first) * 2;
            if (p + 2 > view.byteLength) continue;
            g = view.getUint16(p);
            if (!g) continue;
          }
          g = (g + delta) & 0xffff;
          if (g && !out.has(c)) out.set(c, g);
        }
      }
    } else if (format === 12) {
      const groups = view.getUint32(at + 12);
      for (let g = 0; g < groups; g++) {
        const first = view.getUint32(at + 16 + g * 12);
        const last = Math.min(view.getUint32(at + 20 + g * 12), first + 0xffff);
        const glyph = view.getUint32(at + 24 + g * 12);
        for (let c = first; c <= last; c++) if (!out.has(c)) out.set(c, glyph + c - first);
      }
    }
  }
  return out;
};

/** A `.woff` file as TrueType, with what a PDF needs to know about it. Throws when it is not one. */
export const openWoff = (woff: Uint8Array): OpenFont => {
  const view = new DataView(woff.buffer, woff.byteOffset, woff.byteLength);
  if (woff.length < 44 || view.getUint32(0) !== 0x774f4646) throw new Error('not a woff file');
  const tables: { tag: string; sum: number; data: Uint8Array }[] = [];
  const n = view.getUint16(12);
  for (let i = 0; i < n; i++) {
    const e = 44 + i * 20;
    const tag = String.fromCharCode(woff[e], woff[e + 1], woff[e + 2], woff[e + 3]);
    if (!KEPT.has(tag)) continue;
    const [offset, packed, length, sum] = [view.getUint32(e + 4), view.getUint32(e + 8), view.getUint32(e + 12), view.getUint32(e + 16)];
    const raw = woff.subarray(offset, offset + packed);
    tables.push({ tag, sum, data: packed < length ? unzlibSync(raw, { out: new Uint8Array(length) }) : raw });
  }
  const get = (tag: string): DataView => {
    const t = tables.find((x) => x.tag === tag);
    if (!t) throw new Error(`the font has no ${tag} table`);
    return new DataView(t.data.buffer, t.data.byteOffset, t.data.byteLength);
  };
  get('glyf');
  const size = 12 + tables.length * 16 + tables.reduce((a, t) => a + ((t.data.length + 3) & ~3), 0);
  const bytes = new Uint8Array(size);
  const w = new DataView(bytes.buffer);
  const power = Math.floor(Math.log2(tables.length));
  w.setUint32(0, 0x00010000);
  w.setUint16(4, tables.length);
  w.setUint16(6, 16 * 2 ** power);
  w.setUint16(8, power);
  w.setUint16(10, tables.length * 16 - 16 * 2 ** power);
  let at = 12 + tables.length * 16;
  tables.forEach((t, i) => {
    const e = 12 + i * 16;
    for (let k = 0; k < 4; k++) bytes[e + k] = t.tag.charCodeAt(k);
    w.setUint32(e + 4, t.sum);
    w.setUint32(e + 8, at);
    w.setUint32(e + 12, t.data.length);
    bytes.set(t.data, at);
    at += (t.data.length + 3) & ~3;
  });
  const head = get('head');
  const hhea = get('hhea');
  const hmtx = get('hmtx');
  const os2 = get('OS/2');
  const cmap = get('cmap');
  const metrics = hhea.getUint16(34);
  const advances: number[] = [];
  const count = get('maxp').getUint16(4);
  for (let g = 0; g < count; g++) advances.push(hmtx.getUint16(Math.min(g, metrics - 1) * 4));
  const ascent = hhea.getInt16(4);
  return {
    bytes, unitsPerEm: head.getUint16(18), ascent, descent: hhea.getInt16(6), capHeight: os2.getUint16(0) >= 2 && os2.byteLength >= 90 ? os2.getInt16(88) : Math.round(ascent * 0.7),
    box: [head.getInt16(36), head.getInt16(38), head.getInt16(40), head.getInt16(42)], glyphs: cmapOf(cmap, 0), advances,
  };
};

const hex4 = (n: number): string => n.toString(16).padStart(4, '0');
const utf16 = (text: string): string => Array.from({ length: text.length }, (_, i) => hex4(text.charCodeAt(i))).join('');

/** The table that lets a reader copy and search the words: glyph number to text. */
export const toUnicodeMap = (pairs: [number, string][]): string => {
  const parts: string[] = [];
  for (let i = 0; i < pairs.length; i += 100) {
    const some = pairs.slice(i, i + 100);
    parts.push(`${some.length} beginbfchar\n${some.map(([g, t]) => `<${hex4(g)}> <${utf16(t)}>`).join('\n')}\nendbfchar`);
  }
  return `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${parts.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
};

/**
 * Put a font into a PDF under `ref`, with the widths and the text of the glyphs that were used. With `blank`, the
 * numbers drawn are not glyphs but places in `used`, every one of them empty and half as wide as it is high: the
 * unseen words over a picture of words, so that they can be found and copied.
 */
export const embedFont = (lib: PdfLib, pdf: PDFDocument, ref: PDFRef, font: OpenFont, name: string, used: Map<number, string>, blank = false): void => {
  const { context } = pdf;
  const k = 1000 / font.unitsPerEm;
  const scaled = (n: number): number => Math.round(n * k);
  const file = context.register(context.flateStream(font.bytes, { Length1: font.bytes.length }));
  const descriptor = context.register(context.obj({
    Type: 'FontDescriptor', FontName: name, Flags: 4, FontBBox: font.box.map(scaled), ItalicAngle: 0, Ascent: scaled(font.ascent), Descent: scaled(font.descent), CapHeight: scaled(font.capHeight), StemV: 90, FontFile2: file,
  }));
  const ids = Array.from(used.keys()).sort((a, b) => a - b);
  const widths: (number | number[])[] = [];
  if (!blank) for (const g of ids) widths.push(g, [scaled(font.advances[g] ?? 0)]);
  const letters = context.register(context.obj({
    Type: 'Font', Subtype: 'CIDFontType2', BaseFont: name, CIDSystemInfo: { Registry: lib.PDFString.of('Adobe'), Ordering: lib.PDFString.of('Identity'), Supplement: 0 }, FontDescriptor: descriptor, DW: blank ? 500 : 0, W: widths,
    CIDToGIDMap: blank ? context.register(context.flateStream(new Uint8Array(2 * (Math.max(0, ...ids) + 1)))) : 'Identity',
  }));
  const unicode = context.register(context.flateStream(toUnicodeMap(ids.map((g): [number, string] => [g, used.get(g) as string]))));
  context.assign(ref, context.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: name, Encoding: 'Identity-H', DescendantFonts: [letters], ToUnicode: unicode }));
};
