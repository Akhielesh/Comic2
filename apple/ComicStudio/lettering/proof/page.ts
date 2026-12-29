// The browser's half of prove.mjs: draws one page with the web's own renderer and once from the engine's commands.

import type { ComicDoc } from '../../../../dreamstreamcomicstudio/shared/comic/doc';
import { localizeDoc } from '../../../../dreamstreamcomicstudio/shared/comic/i18n';
import { letteringAspect, planLettering } from '../../../../dreamstreamcomicstudio/shared/comic/lettering/layout';
import { FONT_REGISTRY, PRO_FONT_REGISTRY } from '../../../../dreamstreamcomicstudio/shared/comic/lettering/fonts';
import { drawLetterPlan, drawSvgNodes } from '../../../../dreamstreamcomicstudio/components/comicstudio/export/canvasDraw';
import { coverTitleNodes } from '../../../../dreamstreamcomicstudio/components/comicstudio/export/coverTitle';
import type { Command } from '../recorder';
import { cases } from './comics';
import { replay } from './replay';

declare const Letters: {
  open(answer: string, measure: (text: string, family: string, weight: number, italic: boolean, size: number) => number): void;
  letters(page: string, language: string, aspect: number, shown: number): string;
};

const all = cases();
const stacks = new Map([...Object.values(FONT_REGISTRY), ...Object.values(PRO_FONT_REGISTRY)].map((f) => [f.family, `"${f.family}", ${f.fallback}`]));
const stackOf = (family: string) => stacks.get(family) ?? `"${family}"`;
const ruler = document.createElement('canvas').getContext('2d')!;
const measured = (text: string, font: string) => {
  ruler.font = font;
  return ruler.measureText(text).width;
};

const sheet = (width: number, aspect: number, flat?: string) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round(width / aspect);
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  // Something under the letters, so that see-through paint shows.
  const sky = c.createLinearGradient(0, 0, canvas.width, canvas.height);
  sky.addColorStop(0, '#264653');
  sky.addColorStop(0.5, '#e9c46a');
  sky.addColorStop(1, '#e76f51');
  c.fillStyle = flat ?? sky;
  c.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, c };
};

export const names = all.map((one) => one.name);

/** The web's own renderer, over a sheet. */
function paintWeb(web: ReturnType<typeof sheet>, one: (typeof all)[number], width: number) {
  // A ruler of its own: the planner remembers what a ruler said, and the first drawing's had no faces yet.
  const measure = (text: string, font: string) => measured(text, font);
  const doc = localizeDoc(JSON.parse(JSON.stringify(one.doc)) as ComicDoc, one.language);
  web.c.save();
  web.c.scale(width / 1000, width / 1000);
  if (one.page === 'cover') drawSvgNodes(web.c, coverTitleNodes(doc, one.aspect, measure), {});
  else {
    const page = doc.pages[0];
    const recorded = letteringAspect(doc, page);
    const aspect = Math.abs(Math.log(one.aspect / recorded)) <= 0.01 ? recorded : one.aspect;
    drawLetterPlan(web.c, planLettering(doc, page, aspect, measure), { aspect: one.aspect, widthPx: one.shown });
  }
  web.c.restore();
}

/** Pixels that differ, how far, and (asked for) the pictures. */
export async function compare(name: string, width: number, pictures: boolean) {
  const one = all.find((c) => c.name === name)!;
  const answer = JSON.stringify({ doc: one.doc });
  const drawTwice = () => {
    Letters.open(answer, (text, family, weight, italic, size) => measured(text, `${italic ? 'italic ' : ''}${weight} ${size}px ${stackOf(family)}`));
    const drawing = JSON.parse(Letters.letters(one.page, one.language, one.aspect, one.shown)) as { w: number; list: Command[] };
    const mine = sheet(width, one.aspect);
    replay(mine.canvas, drawing.list, width / drawing.w, stackOf);

    const web = sheet(width, one.aspect);
    paintWeb(web, one, width);
    return { drawing, mine, web };
  };
  // The first drawing says which faces the page needs; the pictures count once all are there.
  const textOf = (list: Command[]): Extract<Command, { t: string }>[] => list.flatMap((c) => ('t' in c ? [c] : c.k === 'layer' ? textOf(c.list) : []));
  for (const t of textOf(drawTwice().drawing.list)) await document.fonts.load(`${t.italic ? 'italic ' : ''}${t.weight} 20px ${stackOf(t.font)}`, t.t);
  const { drawing, mine, web } = drawTwice();

  const a = web.c.getImageData(0, 0, web.canvas.width, web.canvas.height).data;
  const b = mine.c.getImageData(0, 0, web.canvas.width, web.canvas.height).data;
  const bare = sheet(width, one.aspect).c.getImageData(0, 0, web.canvas.width, web.canvas.height).data;
  const count = { differ: 0, far: 0, inked: 0, most: 0 };
  for (let i = 0; i < a.length; i += 4) {
    const by = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
    if (by > 0) count.differ += 1;
    if (by > 16) count.far += 1;
    if (a[i] !== bare[i] || a[i + 1] !== bare[i + 1] || a[i + 2] !== bare[i + 2]) count.inked += 1;
    count.most = Math.max(count.most, by);
  }
  const kinds: Record<string, number> = {};
  const tally = (list: Command[]) => list.forEach((c) => { kinds[c.k] = (kinds[c.k] ?? 0) + 1; if (c.k === 'layer') tally(c.list); });
  tally(drawing.list);
  return {
    name, pixels: a.length / 4, ...count, kinds, bytes: JSON.stringify(drawing).length,
    ...(pictures ? { web: web.canvas.toDataURL(), mine: mine.canvas.toDataURL() } : {})
  };
}

/** The published answer and what the engine draws of it, for the app's tests. After `compare`, which loads the typefaces. */
export function answerOf(name: string) {
  const { doc, ...one } = all.find((c) => c.name === name)!;
  const answer = JSON.stringify({ doc });
  Letters.open(answer, (text, family, weight, italic, size) => measured(text, `${italic ? 'italic ' : ''}${weight} ${size}px ${stackOf(family)}`));
  return { ...one, answer, drawing: JSON.parse(Letters.letters(one.page, one.language, one.aspect, one.shown)) };
}

/** The web's picture of a page over one plain colour, for the app's painter to be compared with on a Mac. */
export function pictureOf(name: string) {
  const one = all.find((c) => c.name === name)!;
  const web = sheet(480, one.aspect, '#2a9d8f');
  paintWeb(web, one, 480);
  return web.canvas.toDataURL();
}

Object.assign(window, { Proof: { names, compare, answerOf, pictureOf } });
