// Photographs on a night page. The page is turned over by a filter; a face turned over is no face, so pictures are copied
// from the drawing and laid over it as they are. A picture that is mostly paper (a scan, a chart, a formula) stays turned
// over like the text around it.
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

interface Part {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Picture extends Part {
  /** Its corners, when it does not stand straight. */
  corners?: [number, number][];
}
interface Drawn {
  canvas: HTMLCanvasElement;
  turn: number;
}

const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.004;

/** Where the pictures of a page are, as parts of it. `turn` is how many quarter turns it was given since they were noted. */
export const picturesIn = (coordinates: ArrayLike<number> | null | undefined, turn = 0): Picture[] => {
  const out: Picture[] = [];
  if (!coordinates) return out;
  const quarter = (([x, y]: [number, number]): [number, number] => (turn === 0 ? [x, y] : turn === 1 ? [1 - y, x] : turn === 2 ? [1 - x, 1 - y] : [y, 1 - x]));
  for (let i = 0; i + 5 < coordinates.length && out.length < 2000; i += 6) {
    const [a, b, c] = [0, 2, 4].map((k) => quarter([coordinates[i + k], coordinates[i + k + 1]]));
    const corners = [a, b, [b[0] + c[0] - a[0], b[1] + c[1] - a[1]] as [number, number], c];
    if (corners.some(([x, y]) => !Number.isFinite(x + y))) continue;
    const [xs, ys] = [corners.map((p) => p[0]), corners.map((p) => p[1])];
    const [x, y] = [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys))];
    const [width, height] = [Math.min(1, Math.max(...xs)) - x, Math.min(1, Math.max(...ys)) - y];
    if (width < 0.01 || height < 0.004) continue;
    const straight = (near(a[0], b[0]) && near(a[1], c[1])) || (near(a[1], b[1]) && near(a[0], c[0]));
    out.push(straight ? { x, y, width, height } : { x, y, width, height, corners });
  }
  // A photograph is often cut into strips; judged one by one, its sky would be taken for paper.
  out.sort((a, b) => a.x - b.x || a.width - b.width || a.y - b.y);
  const whole: Picture[] = [];
  for (const p of out) {
    const last = whole[whole.length - 1];
    if (last && !last.corners && !p.corners && near(last.x, p.x) && near(last.width, p.width) && p.y - (last.y + last.height) < 0.004 && p.y >= last.y) last.height = Math.max(last.height, p.y + p.height - last.y);
    else whole.push(p);
  }
  return whole.filter((p) => p.width * p.height > 0.0008).slice(0, 200);
};

let glance: CanvasRenderingContext2D | null = null;
const GLANCE = 24;
/** Mostly light: paper with something on it. */
const isPaper = (canvas: HTMLCanvasElement, p: Part): boolean => {
  if (!glance) {
    const small = document.createElement('canvas');
    small.width = small.height = GLANCE;
    glance = small.getContext('2d', { willReadFrequently: true });
  }
  if (!glance) return true;
  glance.drawImage(canvas, p.x * canvas.width, p.y * canvas.height, Math.max(1, p.width * canvas.width), Math.max(1, p.height * canvas.height), 0, 0, GLANCE, GLANCE);
  const { data } = glance.getImageData(0, 0, GLANCE, GLANCE);
  let light = 0;
  for (let i = 0; i < data.length; i += 4) if (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2] > 205) light += 1;
  return light > 0.5 * GLANCE * GLANCE;
};

const EDGE = 2;
const per = (part: number): string => `${Math.round(part * 1e6) / 1e4}%`;
const copy = (canvas: HTMLCanvasElement, from: Part, at: Part, picture: Picture): HTMLCanvasElement | null => {
  const [x, y] = [Math.max(0, Math.floor(from.x * canvas.width) - 1), Math.max(0, Math.floor(from.y * canvas.height) - 1)];
  const [w, h] = [Math.min(canvas.width, Math.ceil((from.x + from.width) * canvas.width) + 1) - x, Math.min(canvas.height, Math.ceil((from.y + from.height) * canvas.height) + 1) - y];
  if (w < 1 || h < 1) return null;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const pen = out.getContext('2d');
  pen?.drawImage(canvas, x, y, w, h, 0, 0, w, h);
  if (pen && !picture.corners && w > 12 && h > 12) {
    // At its edge a picture is mixed with the paper around it, a bright line in the dark: the pixels beside it take its place.
    pen.drawImage(canvas, x + EDGE, y, 1, h, 0, 0, EDGE, h);
    pen.drawImage(canvas, x + w - EDGE - 1, y, 1, h, w - EDGE, 0, EDGE, h);
    pen.drawImage(out, 0, EDGE, w, 1, 0, 0, w, EDGE);
    pen.drawImage(out, 0, h - EDGE - 1, w, 1, 0, h - EDGE, w, EDGE);
  }
  // Whole pixels were copied: the box is what they cover, not what the picture said.
  const k = [at.width / from.width, at.height / from.height];
  const box = { x: at.x + (x / canvas.width - from.x) * k[0], y: at.y + (y / canvas.height - from.y) * k[1], width: (w / canvas.width) * k[0], height: (h / canvas.height) * k[1] };
  out.style.cssText = `position:absolute;left:${per(box.x)};top:${per(box.y)};width:${per(box.width)};height:${per(box.height)};filter:brightness(0.9)`;
  if (picture.corners) out.style.clipPath = `polygon(${picture.corners.map(([cx, cy]) => `${per((cx - box.x) / box.width)} ${per((cy - box.y) / box.height)}`).join(',')})`;
  return out;
};

export const photosIn = (source: Pick<PDFPageProxy, 'imageCoordinates'>, base: Drawn, detail: (Drawn & Part) | null, turn = 0): HTMLCanvasElement[] => {
  const { canvas } = base;
  const out: HTMLCanvasElement[] = [];
  const photos = picturesIn(source.imageCoordinates as ArrayLike<number> | null, turn).filter((p) => !isPaper(canvas, p));
  for (const p of photos) out.push(...[copy(canvas, p, p, p)].filter((c) => c !== null));
  if (detail)
    for (const p of photos) {
      const x = Math.max(p.x, detail.x);
      const y = Math.max(p.y, detail.y);
      const width = Math.min(p.x + p.width, detail.x + detail.width) - x;
      const height = Math.min(p.y + p.height, detail.y + detail.height) - y;
      if (width <= 0 || height <= 0) continue;
      const at = { x, y, width, height };
      const sharp = copy(detail.canvas, { x: (x - detail.x) / detail.width, y: (y - detail.y) / detail.height, width: width / detail.width, height: height / detail.height }, at, p);
      if (sharp) out.push(sharp);
    }
  return out;
};
