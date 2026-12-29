// A finished book for the Style page and reader scenes: the twelve-page demo comic with every page drawn into the layout
// the real chooser gave it (slants, bleeds, insets, rounds and rows), each in its frames, a few words over the art, and
// a cover. Synthetic throughout: the pictures are drawn here and no page is anyone's comic.

import { coverSpecHash, normalizeDoc, pageSpecHash, type ComicDoc, type Page } from '../../shared/comic/doc';
import { applyOps } from '../../shared/comic/ops';
import { cellsOf, guideCutOps } from '../../shared/comic/composition/cells';
import { getStylePreset } from '../../shared/comic/stylePresets';
import { rhythmDemoDoc, rhythmDemoImages } from '../../components/comicstudio/layout/rhythmDemoDoc';

const COVER = 'qa/finished-book-cover.png';
const PAGES = Array.from({ length: 12 }, (_, i) => i + 1);

const coverArt = (): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1500"><rect width="1000" height="1500" fill="#1d3557"/><circle cx="700" cy="330" r="130" fill="#f6e7a1"/>` +
      `<path d="M430 1010 L470 420 H560 L600 1010Z" fill="#fdfaf3"/><rect x="452" y="350" width="126" height="80" rx="10" fill="#e9c46a"/><path d="M440 350 h150 l-75 -80z" fill="#c1440e"/>` +
      `<path d="M0 1010 Q250 930 520 1000 T1000 960 V1500 H0Z" fill="#14213d"/><path d="M0 1200 Q300 1130 620 1190 T1000 1160 V1500 H0Z" fill="#2b4c7e"/></svg>`
  )}`;

/** What the narrator says over the page's main picture; pages left out are wordless. */
const CAPTIONS: Readonly<Record<number, string>> = {
  1: 'The lamp on Gull Point had never gone out. Until tonight.',
  2: 'Nobody had climbed to the door in years.',
  4: 'Three hundred steps, and every one of them wet.',
  6: 'The last door was already open.',
  9: 'Out in the bay, a boat turned the wrong way.',
  12: 'It has not gone out since.'
};

export const finishedBookDoc = (lookId = 'ligne-claire'): ComicDoc => {
  const base = rhythmDemoDoc({ cells: true, drawn: PAGES });
  const look = getStylePreset(lookId)!;
  let doc: ComicDoc = {
    ...base,
    id: 'proj_qa_finished_book',
    brief: { ...base.brief, genre: 'adventure', audience: 'all ages' },
    style: { ...base.style, status: 'drafted', presetId: look.id, name: look.name, spec: look.spec, palette: look.palette, linework: look.linework, avoid: look.avoid },
    cover: { ...base.cover, title: base.brief.title, render: { status: 'ready', history: [], asset: { path: COVER, source: 'generated', at: 1, w: 1000, h: 1500 } } }
  };
  for (const page of doc.pages) {
    const words = CAPTIONS[page.n];
    const star = page.panels.find((p) => p.size === 'large') ?? page.panels[0];
    if (words) {
      const lineId = `ln_${page.n}`;
      const cell = cellsOf(doc, page).find((c) => c.panelId === star.id)!.box;
      doc = {
        ...doc,
        pages: doc.pages.map((p) =>
          p.id === page.id
            ? ({
                ...p,
                panels: p.panels.map((x) => (x.id === star.id ? { ...x, lines: [{ id: lineId, kind: 'caption', text: words }] } : x)),
                balloons: [{ lineId, x: cell.x + cell.w * 0.08, y: cell.y + cell.h * 0.07, w: Math.min(0.46, cell.w * 0.72) }]
              } as Page)
            : p
        )
      };
    }
  }
  // Each drawing followed its layout, so every page shows in its frames, as the server leaves it after the check.
  for (const page of doc.pages) {
    const cells = cellsOf(doc, page);
    doc = applyOps(doc, guideCutOps(page, page.render.asset!.path, cells, { status: 'ok', score: 0.95, cells: cells.map((c) => ({ panelId: c.panelId, score: 0.95, cut: { ...c.box } })) }, 2));
  }
  doc = normalizeDoc({ ...doc, gate: null });
  // Drawn from these words and this look, so nothing reads as out of date.
  doc = { ...doc, pages: doc.pages.map((p) => ({ ...p, render: { ...p.render, specHash: pageSpecHash(doc, p) } })) };
  return { ...doc, cover: { ...doc.cover, render: { ...doc.cover.render, specHash: coverSpecHash(doc) } } };
};

/** The book's pictures by path. */
export const finishedBookImages = (doc: ComicDoc): Record<string, string> => ({ ...rhythmDemoImages(doc), [COVER]: coverArt() });
