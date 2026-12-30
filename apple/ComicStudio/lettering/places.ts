// Where each line of a page stands, for the app that reads the page out: the outline of its balloon or caption as it is
// drawn, turned and without the tail, or the words themselves where there is no outline.

import type { LetterPlan, Measure } from '../../../dreamstreamcomicstudio/shared/comic/lettering/layout';
import { drawLetterPlan } from '../../../dreamstreamcomicstudio/components/comicstudio/export/canvasDraw';
import { multiply, pathNumbers, RecordingCanvas, type Command, type Matrix, type PathNumbers } from './recorder';

/** A line of the document and its box, in the units it is planned in. */
export type LinePlace = [line: string, x: number, y: number, w: number, h: number];
/** The page's shape and how wide it is shown, as the letters are drawn with. */
interface Size {
  aspect: number;
  widthPx: number;
}

/** The smallest box around the points it is shown. */
class Around {
  private left = Infinity;
  private top = Infinity;
  private right = -Infinity;
  private bottom = -Infinity;

  see(x: number, y: number, room = 0) {
    this.left = Math.min(this.left, x - room);
    this.top = Math.min(this.top, y - room);
    this.right = Math.max(this.right, x + room);
    this.bottom = Math.max(this.bottom, y + room);
  }

  box(line: string): LinePlace | undefined {
    const box: LinePlace = [line, this.left, this.top, this.right - this.left, this.bottom - this.top];
    return box.slice(1).every(Number.isFinite) && box[3] > 0 && box[4] > 0 ? box : undefined;
  }
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const move = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];

/** A curve is looked at in this many places: off by less than a point on the largest balloon. */
const PARTS = 8;

/** Control points lie outside a curve, so curves are followed. */
function along(path: PathNumbers, m: Matrix, around: Around, room = 0) {
  const see = (x: number, y: number) => around.see(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5], room);
  let [x, y] = [0, 0];
  for (let i = 0; i < path.length; ) {
    const kind = path[i];
    const n = path.slice(i + 1, i + [3, 3, 5, 7, 1][kind]);
    i += n.length + 1;
    if (kind === 4) continue;
    const [ex, ey] = n.slice(-2);
    for (let part = 1; kind > 1 && part < PARTS; part += 1) {
      const t = part / PARTS;
      const u = 1 - t;
      if (kind === 2) see(u * u * x + 2 * u * t * n[0] + t * t * ex, u * u * y + 2 * u * t * n[1] + t * t * ey);
      else {
        see(u * u * u * x + 3 * u * u * t * n[0] + 3 * u * t * t * n[2] + t * t * t * ex,
          u * u * u * y + 3 * u * u * t * n[1] + 3 * u * t * t * n[3] + t * t * t * ey);
      }
    }
    see(ex, ey);
    [x, y] = [ex, ey];
  }
}

function outline(plan: LetterPlan): LinePlace | undefined {
  const around = new Around();
  const angle = ((plan.transform?.rotate ?? 0) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  // Turned about the middle of the text box, as it is drawn.
  const turned = multiply(multiply(move(plan.x + plan.w / 2, plan.y + plan.h / 2), [cos, sin, -sin, cos, 0, 0]), move(-plan.w / 2, -plan.h / 2));
  const { body = '', inner = '', extras = [] } = plan.geometry;
  // Some shapes have strokes of their own beyond the balloon.
  for (const path of [body, inner, ...extras]) along(pathNumbers(path), turned, around, plan.stroke / 2);
  return around.box(plan.lineId);
}

/** What stands above the line and hangs below it, in shares of the letters' size. One script climbs higher. */
const above = (font: string) => (/nastaliq/i.test(font) ? 1.3 : 0.9);
const BELOW = 0.3;

/** Words without an outline stand anywhere in their text box, often in a small part of it. */
function words(plan: LetterPlan, size: Size, measure: Measure): LinePlace | undefined {
  const canvas = new RecordingCanvas(1, 1, {});
  const { makePath, createLayer, context } = canvas;
  const alone: LetterPlan = { ...plan, geometry: { ...plan.geometry, tail: undefined, bubbles: [] }, linkTo: undefined };
  drawLetterPlan(context, [alone], { ...size, makePath, createLayer });
  const flat = (list: Command[]): Command[] => list.flatMap((one) => (one.k === 'layer' ? flat(one.list) : [one]));
  const written = new Around();
  const drawn = new Around();
  for (const one of flat(canvas.list)) {
    const m = 'm' in one && one.m ? one.m : IDENTITY;
    if (one.k === 'text' || one.k === 'outline') {
      const width = measure(one.t, `${one.italic ? 'italic ' : ''}${one.weight} ${one.size}px "${one.font}"`) + (one.gap ?? 0) * [...one.t].length;
      const [left, top, right, bottom] = [one.x - width * one.at, one.y - one.size * above(one.font), one.x + width * (1 - one.at), one.y + one.size * BELOW];
      along([0, left, top, 1, right, top, 1, right, bottom, 1, left, bottom], m, written, one.k === 'outline' ? one.w / 2 : 0);
    } else if (one.k === 'fill') along(one.p, m, drawn);
  }
  // Letters that are bent come as shapes.
  return written.box(plan.lineId) ?? drawn.box(plan.lineId);
}

/** The place of each line. One that cannot be told is left out: it costs the page nothing. */
export function linePlaces(plans: readonly LetterPlan[], size: Size, measure: Measure): LinePlace[] {
  return plans.flatMap((plan) => {
    try {
      const place = plan.geometry.body ? outline(plan) : words(plan, size, measure);
      return place ? [place] : [];
    } catch {
      return [];
    }
  });
}
