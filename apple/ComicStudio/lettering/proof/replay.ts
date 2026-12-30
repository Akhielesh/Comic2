// Draws the engine's commands on a canvas the way the app's painter draws them with Core Graphics
// (ComicStudio/Lettering/LetterPainter.swift): one command at a time, each from a clean state, with paths, a colour or a
// straight gradient, pictures, clips, text by its anchor, and layers. Nothing else, so a page that matches here needs
// nothing else.

import type { Command, Matrix } from '../recorder';

const pathOf = (n: number[]): Path2D => {
  const path = new Path2D();
  for (let i = 0; i < n.length; ) {
    const kind = n[i];
    if (kind === 0) path.moveTo(n[i + 1], n[i + 2]);
    if (kind === 1) path.lineTo(n[i + 1], n[i + 2]);
    if (kind === 2) path.quadraticCurveTo(n[i + 1], n[i + 2], n[i + 3], n[i + 4]);
    if (kind === 3) path.bezierCurveTo(n[i + 1], n[i + 2], n[i + 3], n[i + 4], n[i + 5], n[i + 6]);
    if (kind === 4) path.closePath();
    i += [3, 3, 5, 7, 1][kind];
  }
  return path;
};

/** Pictures by the name the document gives them. */
export type Pictures = ReadonlyMap<string, { source: CanvasImageSource; width: number; height: number }>;

export function replay(canvas: HTMLCanvasElement, list: Command[], scale: number, stackOf: (family: string) => string, pictures: Pictures = new Map()) {
  const page: Matrix = [scale, 0, 0, scale, 0, 0];
  const draw = (sheet: HTMLCanvasElement, commands: Command[]) => {
    const c = sheet.getContext('2d')!;
    c.imageSmoothingQuality = 'high';
    for (const one of commands) {
      c.save();
      c.setTransform(...page);
      for (const clip of one.clip ?? []) {
        // Added to another path a rectangle is no longer known as one, and its edges are smoothed differently.
        const path = new Path2D();
        if (clip.m) path.addPath(pathOf(clip.p), new DOMMatrix(clip.m));
        c.clip(clip.m ? path : pathOf(clip.p));
      }
      if (one.k === 'layer') {
        const layer = document.createElement('canvas');
        layer.width = sheet.width;
        layer.height = sheet.height;
        draw(layer, one.list);
        c.beginPath();
        c.rect(one.x, one.y, one.w, one.h);
        c.clip();
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.globalAlpha = one.a;
        if (one.b) c.globalCompositeOperation = one.b;
        c.drawImage(layer, 0, 0);
        c.restore();
        continue;
      }
      if (one.m) c.transform(...one.m);
      if ('b' in one && one.b) c.globalCompositeOperation = one.b;
      if (one.k === 'picture') {
        const picture = pictures.get(one.n);
        c.globalAlpha = one.a ?? 1;
        const [x, y, w, h] = one.s;
        if (!picture) throw new Error(`no picture ${one.n}`);
        c.drawImage(picture.source, x * picture.width, y * picture.height, w * picture.width, h * picture.height, one.x, one.y, one.w, one.h);
        c.restore();
        continue;
      }
      if (one.k === 'cut') {
        c.globalCompositeOperation = 'destination-out';
        c.fill(pathOf(one.p));
        c.restore();
        continue;
      }
      let paint: string | CanvasGradient = '';
      if (one.c) paint = `rgba(${one.c.join(',')})`;
      if (one.g) {
        paint = c.createLinearGradient(one.g.x1, one.g.y1, one.g.x2, one.g.y2);
        for (const [at, ...colour] of one.g.stops) paint.addColorStop(at, `rgba(${colour.join(',')})`);
        c.globalAlpha = one.a ?? 1;
      }
      c.fillStyle = paint;
      c.strokeStyle = paint;
      if (one.k === 'stroke' || one.k === 'outline') {
        c.lineWidth = one.w;
        c.lineJoin = one.join as CanvasLineJoin;
        if (one.k === 'stroke') {
          c.lineCap = one.cap as CanvasLineCap;
          c.setLineDash(one.dash ?? []);
        }
      }
      if (one.k === 'fill') c.fill(pathOf(one.p), one.even ? 'evenodd' : 'nonzero');
      if (one.k === 'stroke') c.stroke(pathOf(one.p));
      if (one.k === 'text' || one.k === 'outline') {
        c.font = `${one.italic ? 'italic ' : ''}${one.weight} ${one.size}px ${stackOf(one.font)}`;
        c.direction = one.rtl ? 'rtl' : 'ltr';
        if (one.gap) c.letterSpacing = `${one.gap}px`;
        c.textAlign = one.at === 0.5 ? 'center' : one.at === 0 ? 'left' : 'right';
        if (one.k === 'text') c.fillText(one.t, one.x, one.y);
        else c.strokeText(one.t, one.x, one.y);
      }
      c.restore();
    }
  };
  draw(canvas, list);
}
