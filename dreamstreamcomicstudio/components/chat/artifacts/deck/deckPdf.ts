// A deck as a PDF, drawn from the same finished slides (`Scene`) as the screen and the PowerPoint file. The words are
// text in the deck's own faces, the charts are lines and shapes, so it stays sharp at any size and can be searched and
// copied. Loaded only when someone asks for a PDF.
//
// The faces the app ships hold Latin letters. Words with other letters (Arabic, Japanese, Cyrillic) are drawn by the
// browser's own fonts, which shape them properly, as a sharp picture, with the same words unseen on top of it so that
// they can still be found and copied.
import type { PDFDocument, PDFImage, PDFPage, PDFRef } from '@cantoo/pdf-lib';
import { chartMarks, faceRise, wrapText, type ChartMark, type DeckScenes, type FaceId, type Scene, type SceneItem, type SceneText } from '../../../../packages/platform-core/src/models/deck';
import { embedFont, openWoff, type OpenFont, type PdfLib } from './pdfFonts';

export interface PdfPicture {
  bytes: Uint8Array;
  mime: 'image/png' | 'image/jpeg';
}

/** Words with letters our faces do not have, as a picture of `width` by `height` points on nothing. */
export type PaintWords = (item: SceneText) => Promise<{ png: Uint8Array; lines: string[] } | null>;

export interface DeckPdfOptions {
  /** The `.woff` file of a face. */
  loadFace: (face: FaceId, bold: boolean) => Promise<Uint8Array>;
  /** A picture of the deck, or null when there is none. */
  picture: (url: string) => Promise<PdfPicture | null>;
  paint?: PaintWords;
  /** Where each letter ends, in points, with the face's own spacing of pairs; the plain widths when it answers null. */
  spacing?: (text: string, face: FaceId, bold: boolean, size: number) => number[] | null;
  /** Upright pages with the slide above and its notes below. */
  notes?: boolean;
  signal?: AbortSignal;
  lib?: PdfLib;
}

const n = (v: number): string => {
  const t = v.toFixed(3).replace(/\.?0+$/, '');
  return t === '-0' || t === '' ? '0' : t;
};
const ink = (hex: string): string => [1, 3, 5].map((i) => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
const hex4 = (g: number): string => g.toString(16).padStart(4, '0');

/** A part of a circle as one Bézier curve. */
const ROUND = 0.5522847498;

/** The notes page: A4, with the slide across it. */
const SHEET = { w: 595, h: 842, margin: 56 };

interface Face {
  font: OpenFont;
  ref: PDFRef;
  name: string;
  used: Map<number, string>;
}

class Sheet {
  readonly out: string[] = [];
  readonly fonts = new Map<string, PDFRef>();
  readonly images = new Map<string, PDFRef>();
  readonly links: { box: [number, number, number, number]; url: string }[] = [];
}

/** Write a deck. Slides left out of the show are left out of the file; answers the bytes. */
export const writeDeckPdf = async (deck: DeckScenes, opts: DeckPdfOptions): Promise<Uint8Array> => {
  const lib = opts.lib ?? (await import('@cantoo/pdf-lib'));
  const pdf = await lib.PDFDocument.create();
  pdf.setTitle(deck.title, { showInWindowTitleBar: true });
  pdf.setCreator('DreamStream');
  pdf.setProducer('DreamStream');
  const faces = new Map<string, Promise<Face>>();
  const faceOf = (face: FaceId, bold: boolean): Promise<Face> => {
    // Two faces have one weight, which serves for both.
    const key = `${face}-${bold && face !== 'dela' && face !== 'ultra' && face !== 'fredoka' ? 'b' : 'r'}`;
    let hit = faces.get(key);
    if (!hit) {
      hit = opts.loadFace(face, bold).then((woff) => ({ font: openWoff(woff), ref: pdf.context.nextRef(), name: `Deck${face}${bold ? 'Bold' : ''}`, used: new Map<number, string>() }));
      faces.set(key, hit);
    }
    return hit;
  };
  const unseen: Face = { ...(await faceOf('plex', false)), ref: pdf.context.nextRef(), name: 'DeckWords', used: new Map() };
  const images = new Map<string, Promise<PDFImage | null>>();
  const imageOf = (key: string, load: () => Promise<PdfPicture | null>): Promise<PDFImage | null> => {
    let hit = images.get(key);
    if (!hit) {
      hit = load().then((p) => (p ? (p.mime === 'image/png' ? pdf.embedPng(p.bytes) : pdf.embedJpg(p.bytes)) : null));
      images.set(key, hit);
    }
    return hit;
  };

  /** A line in the faces that have its letters, or null when some letter is in none of them. */
  const runsOf = async (text: string, face: FaceId, bold: boolean): Promise<{ face: Face; id: FaceId; text: string }[] | null> => {
    const tries: FaceId[] = face === 'plex' ? ['plex'] : [face, 'plex'];
    const out: { face: Face; id: FaceId; text: string }[] = [];
    for (const ch of text) {
      const c = ch.codePointAt(0) as number;
      let found: { face: Face; id: FaceId } | null = null;
      for (const id of tries) {
        const f = await faceOf(id, bold);
        if (f.font.glyphs.has(c)) {
          found = { face: f, id };
          break;
        }
      }
      if (!found) return null;
      const last = out[out.length - 1];
      if (last && last.face === found.face) last.text += ch;
      else out.push({ ...found, text: ch });
    }
    return out;
  };

  const widthOf = (f: Face, text: string, size: number): number => {
    let sum = 0;
    for (const ch of text) sum += f.font.advances[f.font.glyphs.get(ch.codePointAt(0) as number) ?? 0] ?? 0;
    return (sum * size) / f.font.unitsPerEm;
  };

  /** One run with its first letter at `x` on the baseline `y`, both up from the foot of the page. */
  const show = (sheet: Sheet, f: Face, id: FaceId, bold: boolean, text: string, size: number, x: number, y: number, colour: string): number => {
    sheet.fonts.set(f.name, f.ref);
    const ends = opts.spacing ? opts.spacing(text, id, bold, size) : null;
    const parts: string[] = [];
    let run = '';
    let at = 0;
    Array.from(text).forEach((ch, i) => {
      const g = f.font.glyphs.get(ch.codePointAt(0) as number) ?? 0;
      if (!f.used.has(g)) f.used.set(g, ch);
      run += hex4(g);
      at += ((f.font.advances[g] ?? 0) * size) / f.font.unitsPerEm;
      const want = ends ? ends[i] : at;
      const off = Math.round(((at - want) / size) * 1000);
      if (Math.abs(off) >= 2) {
        parts.push(`<${run}>`, String(off));
        run = '';
        at = want;
      }
    });
    if (run) parts.push(`<${run}>`);
    sheet.out.push(`BT ${ink(colour)} rg /${f.name} ${n(size)} Tf 1 0 0 1 ${n(x)} ${n(y)} Tm [${parts.join(' ')}] TJ ET`);
    return at;
  };

  const picture = (sheet: Sheet, img: PDFImage, x: number, y: number, w: number, h: number): void => {
    const name = `P${img.ref.objectNumber}`;
    sheet.images.set(name, img.ref);
    sheet.out.push(`q ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(y)} cm /${name} Do Q`);
  };

  /** Words our faces do not have: the browser's drawing of them, and the words themselves unseen on top. */
  const painted = async (sheet: Sheet, item: SceneText, H: number): Promise<void> => {
    const [x, y, w, h] = item.box;
    const made = opts.paint ? await opts.paint(item) : null;
    if (made) picture(sheet, await pdf.embedPng(made.png), x, H - y - h, w, h);
    const lines = made ? made.lines : wrapText(item.text, w, item);
    sheet.fonts.set(unseen.name, unseen.ref);
    lines.forEach((line, i) => {
      const ids = Array.from(line).map((ch) => {
        for (const [id, t] of unseen.used) if (t === ch) return id;
        const id = unseen.used.size + 1;
        unseen.used.set(id, ch);
        return id;
      });
      if (!ids.length) return;
      const wide = Math.min(w, ids.length * item.size * 0.6);
      const left = item.align === 'right' ? x + w - wide : item.align === 'center' ? x + (w - wide) / 2 : x;
      sheet.out.push(`BT 3 Tr /${unseen.name} ${n(item.size)} Tf ${n((wide / (ids.length * item.size * 0.5)) * 100)} Tz 1 0 0 1 ${n(left)} ${n(H - y - (i + 0.78) * item.line)} Tm <${ids.map(hex4).join('')}> Tj 100 Tz 0 Tr ET`);
    });
  };

  const words = async (sheet: Sheet, item: SceneText, H: number): Promise<void> => {
    if (!item.text) return;
    const [x, y, w, h] = item.box;
    const lines = wrapText(item.text, w, item);
    const set = await Promise.all(lines.map((l) => runsOf(l, item.face, item.bold)));
    if (item.rtl || set.some((r) => !r)) {
      await painted(sheet, item, H);
      return;
    }
    const rise = faceRise(item.face, item.bold);
    const tall = lines.length * item.line;
    const top = y + (item.valign === 'middle' ? (h - tall) / 2 : item.valign === 'bottom' ? h - tall : 0);
    const first = top + (item.line - (rise.up + rise.down) * item.size) / 2 + rise.up * item.size;
    set.forEach((runs, i) => {
      const wide = (runs ?? []).reduce((a, r) => a + (opts.spacing?.(r.text, r.id, item.bold, item.size)?.slice(-1)[0] ?? widthOf(r.face, r.text, item.size)), 0);
      let at = item.align === 'right' ? x + w - wide : item.align === 'center' ? x + (w - wide) / 2 : x;
      for (const r of runs ?? []) at += show(sheet, r.face, r.id, item.bold, r.text, item.size, at, H - first - i * item.line, item.ink);
    });
  };

  const ellipse = (x: number, y: number, w: number, h: number): string => {
    const [a, b, cx, cy] = [w / 2, h / 2, x + w / 2, y + h / 2];
    const [ka, kb] = [a * ROUND, b * ROUND];
    return `${n(cx + a)} ${n(cy)} m ${n(cx + a)} ${n(cy + kb)} ${n(cx + ka)} ${n(cy + b)} ${n(cx)} ${n(cy + b)} c ${n(cx - ka)} ${n(cy + b)} ${n(cx - a)} ${n(cy + kb)} ${n(cx - a)} ${n(cy)} c ${n(cx - a)} ${n(cy - kb)} ${n(cx - ka)} ${n(cy - b)} ${n(cx)} ${n(cy - b)} c ${n(cx + ka)} ${n(cy - b)} ${n(cx + a)} ${n(cy - kb)} ${n(cx + a)} ${n(cy)} c h`;
  };
  /** A quarter of an ellipse whose square corner is at (`x`, `y`) and which reaches `w` and `h` from it (either may be negative). */
  const quarter = (x: number, y: number, w: number, h: number): string => `${n(x)} ${n(y)} m ${n(x + w)} ${n(y)} l ${n(x + w)} ${n(y + h * ROUND)} ${n(x + w * ROUND)} ${n(y + h)} ${n(x)} ${n(y + h)} c h`;
  const rounded = (x: number, y: number, w: number, h: number, r0: number): string => {
    const r = Math.min(r0, w / 2, h / 2);
    const k = r * (1 - ROUND);
    return `${n(x + r)} ${n(y)} m ${n(x + w - r)} ${n(y)} l ${n(x + w - k)} ${n(y)} ${n(x + w)} ${n(y + k)} ${n(x + w)} ${n(y + r)} c ${n(x + w)} ${n(y + h - r)} l ${n(x + w)} ${n(y + h - k)} ${n(x + w - k)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)} c ${n(x + r)} ${n(y + h)} l ${n(x + k)} ${n(y + h)} ${n(x)} ${n(y + h - k)} ${n(x)} ${n(y + h - r)} c ${n(x)} ${n(y + r)} l ${n(x)} ${n(y + k)} ${n(x + k)} ${n(y)} ${n(x + r)} ${n(y)} c h`;
  };
  /** A slice of a ring, clockwise from the top. */
  const slice = (m: Extract<ChartMark, { mark: 'arc' }>, H: number): string => {
    const pieces = Math.max(1, Math.ceil((m.to - m.from) * 8));
    const at = (t: number, r: number): [number, number] => [m.x + Math.sin(t * 2 * Math.PI) * r, H - m.y + Math.cos(t * 2 * Math.PI) * r];
    const along = (t: number, r: number, way: number): [number, number] => [Math.cos(t * 2 * Math.PI) * r * way, -Math.sin(t * 2 * Math.PI) * r * way];
    const arc = (from: number, to: number, r: number): string => {
      let out = '';
      const step = (to - from) / pieces;
      const k = (4 / 3) * Math.tan((Math.abs(step) * 2 * Math.PI) / 4);
      for (let i = 0; i < pieces; i++) {
        const [t0, t1] = [from + i * step, from + (i + 1) * step];
        const [p0, p1, d0, d1] = [at(t0, r), at(t1, r), along(t0, r, Math.sign(step)), along(t1, r, Math.sign(step))];
        out += ` ${n(p0[0] + d0[0] * k)} ${n(p0[1] + d0[1] * k)} ${n(p1[0] - d1[0] * k)} ${n(p1[1] - d1[1] * k)} ${n(p1[0])} ${n(p1[1])} c`;
      }
      return out;
    };
    const [a, b] = [at(m.from, m.r), at(m.to, m.r * m.hole)];
    return `${n(a[0])} ${n(a[1])} m${arc(m.from, m.to, m.r)} ${n(b[0])} ${n(b[1])} l${arc(m.to, m.from, m.r * m.hole)} h`;
  };

  const drawItem = async (sheet: Sheet, item: SceneItem, H: number): Promise<void> => {
    const { out } = sheet;
    const [x, y, w, h] = item.box;
    switch (item.kind) {
      case 'text':
        await words(sheet, item, H);
        if (item.href) sheet.links.push({ box: [x, H - y - h, x + w, H - y], url: item.href });
        return;
      case 'shape': {
        const foot = H - y - h;
        const path = item.shape === 'ellipse' ? ellipse(x, foot, w, h) : item.shape === 'round' ? rounded(x, foot, w, h, item.radius ?? 6)
          : item.shape === 'quarter' ? (item.corner === 'tl' ? quarter(x, foot + h, w, -h) : item.corner === 'tr' ? quarter(x + w, foot + h, -w, -h) : item.corner === 'bl' ? quarter(x, foot, w, h) : quarter(x + w, foot, -w, h))
          : `${n(x)} ${n(foot)} ${n(w)} ${n(h)} re`;
        out.push(`${ink(item.fill)} rg ${path} f`);
        return;
      }
      case 'picture': {
        const img = await imageOf(item.url, () => opts.picture(item.url));
        if (!img) return;
        const scale = Math.max(w / img.width, h / img.height);
        const [iw, ih] = [img.width * scale, img.height * scale];
        out.push(`q ${n(x)} ${n(H - y - h)} ${n(w)} ${n(h)} re W n`);
        picture(sheet, img, x - (iw - w) / 2, H - y - h - (ih - h) / 2, iw, ih);
        out.push('Q');
        return;
      }
      case 'table': {
        let top = y;
        for (let r = 0; r < item.rows.length; r++) {
          let left = x;
          for (let c = 0; c < item.rows[r].length; c++) {
            const cell = item.rows[r][c];
            await words(sheet, {
              kind: 'text', id: '', layer: 'front', box: [left + item.pad[1], top, item.cols[c] - 2 * item.pad[1], item.heights[r]], text: cell.text, face: item.face, bold: cell.bold, size: item.size, line: item.line, ink: cell.ink, align: cell.align, valign: 'middle', rtl: cell.rtl,
            }, H);
            left += item.cols[c];
          }
          top += item.heights[r];
          const thick = r === 0 ? 1.5 : 0.75;
          out.push(`${ink(r === 0 ? item.headRule : item.rule)} rg ${n(x)} ${n(H - top)} ${n(w)} ${n(thick)} re f`);
        }
        return;
      }
      default:
        for (const m of chartMarks(item)) {
          switch (m.mark) {
            case 'rect': out.push(`${ink(m.ink)} rg ${n(m.x)} ${n(H - m.y - m.h)} ${n(m.w)} ${n(m.h)} re f`); break;
            case 'rule': out.push(`${ink(m.ink)} RG ${n(m.wide)} w ${n(m.x1)} ${n(H - m.y1)} m ${n(m.x2)} ${n(H - m.y2)} l S`); break;
            case 'path': out.push(`q ${ink(m.ink)} RG ${n(m.wide)} w 1 J 1 j ${m.points.map((p, i) => `${n(p[0])} ${n(H - p[1])} ${i ? 'l' : 'm'}`).join(' ')} S Q`); break;
            case 'dot': out.push(`${ink(m.ink)} rg ${ink(m.rim)} RG 1.25 w ${ellipse(m.x - m.r, H - m.y - m.r, m.r * 2, m.r * 2)} B`); break;
            case 'arc': out.push(`${ink(m.ink)} rg ${ink(m.rim)} RG 1.5 w ${slice(m, H)} B`); break;
            default: {
              // A chart's text is placed by its baseline; as a box it is one line around it.
              const rise = faceRise(item.face, m.bold);
              const line = item.size * 1.3;
              const wide = 400;
              const left = m.anchor === 'end' ? m.x - wide : m.anchor === 'middle' ? m.x - wide / 2 : m.x;
              await words(sheet, {
                kind: 'text', id: '', layer: 'front', box: [left, m.y - rise.up * item.size - (line - (rise.up + rise.down) * item.size) / 2, wide, line], text: m.text, face: item.face, bold: m.bold, size: item.size, line, ink: m.ink,
                align: m.anchor === 'end' ? 'right' : m.anchor === 'middle' ? 'center' : 'left', valign: 'top', rtl: false,
              }, H);
            }
          }
        }
    }
  };

  const drawScene = async (sheet: Sheet, scene: Scene): Promise<void> => {
    sheet.out.push(`${ink(scene.paper)} rg 0 0 ${n(deck.width)} ${n(deck.height)} re f`);
    for (const layer of ['back', 'front'] as const) for (const item of scene.items) if (item.layer === layer) await drawItem(sheet, item, deck.height);
  };

  const close = (page: PDFPage, sheet: Sheet, scale = 1, dx = 0, dy = 0): void => {
    sheet.fonts.forEach((ref, name) => page.node.setFontDictionary(lib.PDFName.of(name), ref));
    sheet.images.forEach((ref, name) => page.node.setXObject(lib.PDFName.of(name), ref));
    page.node.addContentStream(pdf.context.register(pdf.context.flateStream(sheet.out.join('\n'))));
    for (const l of sheet.links) {
      page.node.addAnnot(pdf.context.register(pdf.context.obj({
        Type: 'Annot', Subtype: 'Link', Rect: [l.box[0] * scale + dx, l.box[1] * scale + dy, l.box[2] * scale + dx, l.box[3] * scale + dy], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: lib.PDFString.of(encodeURI(decodeSafe(l.url))) },
      })));
    }
  };

  const shown = deck.scenes.filter((s) => !s.hidden);
  for (const scene of shown) {
    if (opts.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const sheet = new Sheet();
    if (!opts.notes) {
      await drawScene(sheet, scene);
      close(pdf.addPage([deck.width, deck.height]), sheet);
      continue;
    }
    const scale = (SHEET.w - 2 * SHEET.margin) / deck.width;
    const foot = SHEET.h - SHEET.margin - deck.height * scale;
    sheet.out.push(`q ${n(scale)} 0 0 ${n(scale)} ${SHEET.margin} ${n(foot)} cm`);
    await drawScene(sheet, scene);
    sheet.out.push('Q', `0.8 0.8 0.8 RG 0.5 w ${SHEET.margin} ${n(foot)} ${n(deck.width * scale)} ${n(deck.height * scale)} re S`);
    const style = { face: 'plex' as FaceId, bold: false, size: 11.5 };
    const line = 17;
    const width = SHEET.w - 2 * SHEET.margin;
    let lines = scene.notes ? wrapText(scene.notes, width, style) : [];
    let page = pdf.addPage([SHEET.w, SHEET.h]);
    let top = SHEET.h - foot + 24;
    let current = sheet;
    for (;;) {
      const room = Math.max(1, Math.floor((SHEET.h - SHEET.margin - top) / line));
      const some = lines.slice(0, room);
      lines = lines.slice(room);
      if (some.length) await words(current, { kind: 'text', id: '', layer: 'front', box: [SHEET.margin, top, width, some.length * line], text: some.join('\n'), ...style, line, ink: '#1A1A1A', align: /[\u0590-\u08ff]/.test(some[0]) ? 'right' : 'left', valign: 'top', rtl: /[\u0590-\u08ff]/.test(some[0]) }, SHEET.h);
      close(page, current, current === sheet ? scale : 1, current === sheet ? SHEET.margin : 0, current === sheet ? foot : 0);
      if (!lines.length) break;
      page = pdf.addPage([SHEET.w, SHEET.h]);
      current = new Sheet();
      top = SHEET.margin;
    }
  }
  for (const loading of faces.values()) {
    const f = await loading;
    if (f.used.size) embedFont(lib, pdf, f.ref, f.font, f.name, f.used);
  }
  if (unseen.used.size) embedFont(lib, pdf, unseen.ref, unseen.font, unseen.name, unseen.used, true);
  return pdf.save();
};

const decodeSafe = (url: string): string => {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
};
