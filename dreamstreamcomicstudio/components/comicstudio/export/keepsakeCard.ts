// Print & keep (PUB-4): the family keepsake's QR card sheet. Four cards on one A4 or Letter page, cut along the dashed
// lines and handed out: the book's cover, its title, who it is for ("For Grandma", the dedication the owner wrote under
// "Who is it for?") and a QR code that opens the Family link. The QR is drawn by the PDF itself (sharp at any size, the
// same matrix as share/QrCode.tsx); the cover and words are drawn on a canvas, so every script letters right. The
// owner's sheet shows the real cover; one made from a public link shows the masked one (the caller passes which).

import { downloadBlob } from '../../../services/download';
import { PAPER_SPECS, PT_PER_IN, type HomePaper } from '../../../shared/comic/release/print';
import { qrMatrix } from '../share/QrCode';
import { checkCancelled } from './batch';
import { ExportError } from './errors';
import { loadExportImage } from './rasterize';
import { blobBytes } from './zipExport';

export interface KeepsakeCard {
  title: string;
  /** The Family link the QR opens. */
  url: string;
  /** "For Grandma" (the dedication), when there is one. */
  forWhom?: string;
  /** The cover as readers get it (the owner's real cover, or the masked public one). */
  coverUrl?: string;
}

/** Cards per sheet: 2 × 2. */
export const CARDS_PER_SHEET = 4;

/** Where things sit on a card, as fractions of its width and height (top-left origin). */
export const CARD_LAYOUT = {
  cover: { x: 0.08, y: 0.05, w: 0.84, h: 0.42 },
  title: { x: 0.08, y: 0.5, w: 0.84, h: 0.1 },
  forWhom: { x: 0.08, y: 0.6, w: 0.84, h: 0.06 },
  qr: { x: 0.08, y: 0.7, size: 0.26 },
  scan: { x: 0.44, y: 0.76, w: 0.48, h: 0.12 }
} as const;

/** The four card boxes on a portrait sheet (PDF points, origin bottom-left). */
export function cardBoxes(paper: HomePaper): { x: number; y: number; width: number; height: number }[] {
  const p = PAPER_SPECS[paper];
  const W = p.w * PT_PER_IN;
  const H = p.h * PT_PER_IN;
  const w = W / 2;
  const h = H / 2;
  return [
    { x: 0, y: h, width: w, height: h },
    { x: w, y: h, width: w, height: h },
    { x: 0, y: 0, width: w, height: h },
    { x: w, y: 0, width: w, height: h }
  ];
}

/** "Scan to read", and the words under it. */
export const SCAN_WORDS = 'Scan to read';

/** The card's face (cover, title, who it is for, "Scan to read") as a PNG, `pxW` wide (the browser's canvas; tests pass their own). */
export type RenderCardFace = (card: KeepsakeCard, pxW: number, pxH: number, signal?: AbortSignal) => Promise<Blob>;

const fitText = (ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number, weight: number, min: number): number => {
  let s = size;
  for (;;) {
    ctx.font = `${weight} ${s}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif`;
    if (ctx.measureText(text).width <= maxW || s <= min) return s;
    s = Math.max(min, s * 0.92);
  }
};

export const renderCardFaceCanvas: RenderCardFace = async (card, pxW, pxH, signal) => {
  if (typeof document === 'undefined') throw new ExportError('Exports run in the browser.');
  const canvas = document.createElement('canvas');
  canvas.width = pxW;
  canvas.height = pxH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ExportError('This browser can’t draw the cards.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, pxW, pxH);
  const L = CARD_LAYOUT;
  if (card.coverUrl) {
    const img = await loadExportImage(card.coverUrl, signal).catch(() => null);
    if (img) {
      try {
        const box = { x: L.cover.x * pxW, y: L.cover.y * pxH, w: L.cover.w * pxW, h: L.cover.h * pxH };
        const s = Math.min(box.w / img.width, box.h / img.height);
        const w = img.width * s;
        const h = img.height * s;
        ctx.drawImage(img.source, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
      } finally {
        img.release();
      }
    }
  }
  ctx.fillStyle = '#221e19';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const title = card.title.trim() || 'Our comic';
  fitText(ctx, title, L.title.w * pxW, Math.round(pxH * 0.06), 700, Math.round(pxH * 0.03));
  ctx.fillText(title, pxW / 2, (L.title.y + L.title.h / 2) * pxH, L.title.w * pxW);
  if (card.forWhom?.trim()) {
    ctx.fillStyle = '#6a6157';
    fitText(ctx, card.forWhom.trim(), L.forWhom.w * pxW, Math.round(pxH * 0.035), 400, Math.round(pxH * 0.022));
    ctx.fillText(card.forWhom.trim(), pxW / 2, (L.forWhom.y + L.forWhom.h / 2) * pxH, L.forWhom.w * pxW);
  }
  ctx.fillStyle = '#221e19';
  ctx.textAlign = 'left';
  fitText(ctx, SCAN_WORDS, L.scan.w * pxW, Math.round(pxH * 0.04), 700, Math.round(pxH * 0.024));
  ctx.fillText(SCAN_WORDS, L.scan.x * pxW, (L.scan.y + L.scan.h * 0.3) * pxH, L.scan.w * pxW);
  ctx.fillStyle = '#6a6157';
  let host = '';
  try {
    host = new URL(card.url).host;
  } catch {
    host = '';
  }
  if (host) {
    fitText(ctx, host, L.scan.w * pxW, Math.round(pxH * 0.026), 400, Math.round(pxH * 0.018));
    ctx.fillText(host, L.scan.x * pxW, (L.scan.y + L.scan.h * 0.75) * pxH, L.scan.w * pxW);
  }
  const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  canvas.width = canvas.height = 0;
  if (!out) throw new ExportError('The browser couldn’t draw the cards.');
  return out;
};

export interface KeepsakeOptions {
  paper: HomePaper;
  fileStem: string;
  signal?: AbortSignal;
  download?: (blob: Blob, fileName: string) => void;
  renderFace?: RenderCardFace;
}

/** One sheet of four keepsake cards with the Family link's QR code. */
export async function exportKeepsakeCards(card: KeepsakeCard, opts: KeepsakeOptions): Promise<{ fileName: string; cards: number }> {
  if (!/^https:\/\//i.test(card.url)) throw new ExportError('The cards need the comic’s link. Share it as a Family link first.');
  const matrix = qrMatrix(card.url);
  const boxes = cardBoxes(opts.paper);
  const lib = await import('@cantoo/pdf-lib');
  const pdf = await lib.PDFDocument.create();
  pdf.setTitle(`${card.title} · keepsake cards`);
  pdf.setCreator('DreamStream Comic Studio');
  const p = PAPER_SPECS[opts.paper];
  const page = pdf.addPage([p.w * PT_PER_IN, p.h * PT_PER_IN]);
  const dpi = 200;
  const pxW = Math.round((boxes[0].width / PT_PER_IN) * dpi);
  const pxH = Math.round((boxes[0].height / PT_PER_IN) * dpi);
  const face = await pdf.embedPng(await blobBytes(await (opts.renderFace ?? renderCardFaceCanvas)(card, pxW, pxH, opts.signal)));
  checkCancelled(opts.signal);
  const ink = lib.rgb(0.13, 0.12, 0.1);
  const L = CARD_LAYOUT;
  for (const box of boxes) {
    page.drawImage(face, box);
    // The QR: one square per dark module, drawn by the PDF (top-left origin in the matrix, bottom-left in the PDF).
    const side = L.qr.size * box.height;
    const cell = side / matrix.length;
    const qx = box.x + L.qr.x * box.width;
    const qtop = box.y + box.height - L.qr.y * box.height;
    matrix.forEach((row, y) => row.forEach((on, x) => on && page.drawRectangle({ x: qx + x * cell, y: qtop - (y + 1) * cell, width: cell + 0.05, height: cell + 0.05, color: ink })));
  }
  // Dashed cut lines between the cards.
  const W = p.w * PT_PER_IN;
  const H = p.h * PT_PER_IN;
  const cut = lib.rgb(0.7, 0.68, 0.64);
  page.drawLine({ start: { x: W / 2, y: 0 }, end: { x: W / 2, y: H }, thickness: 0.5, color: cut, dashArray: [4, 4] });
  page.drawLine({ start: { x: 0, y: H / 2 }, end: { x: W, y: H / 2 }, thickness: 0.5, color: cut, dashArray: [4, 4] });
  const data = await pdf.save();
  checkCancelled(opts.signal);
  const fileName = `${opts.fileStem}-keepsake-cards.pdf`;
  (opts.download || downloadBlob)(new Blob([data as BlobPart], { type: 'application/pdf' }), fileName);
  return { fileName, cards: CARDS_PER_SHEET };
}
