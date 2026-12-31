// The sums behind a picture that is moved and made larger. `scale` is how many CSS px one pixel of the picture takes, and
// `x`, `y` is how far its middle stands from the middle of the stage. Pure, so it can be tested without a browser.
import type { Point, Size } from '../../ds/panZoom';

export interface PictureSpot extends Point {
  scale: number;
}
export type Quarter = 0 | 1 | 2 | 3;

/** Small pictures are shown at most this much larger than they are, until somebody asks for more. */
const MOST_FITTED = 2;
const MOST = 8;

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));

export const turned = (size: Size, quarter: Quarter): Size => (quarter % 2 ? { width: size.height, height: size.width } : size);

/** The whole picture inside of the stage. */
export const fitWhole = (stage: Size, picture: Size, drawing = false): number => {
  const k = Math.min(stage.width / picture.width, stage.height / picture.height);
  return k > 0 && Number.isFinite(k) ? Math.min(k, drawing ? Infinity : MOST_FITTED) : 1;
};
export const fitAcross = (stage: Size, picture: Size, drawing = false): number => {
  const k = stage.width / picture.width;
  return k > 0 && Number.isFinite(k) ? Math.min(k, drawing ? Infinity : MOST_FITTED) : 1;
};

export const scaleLimits = (stage: Size, picture: Size, drawing = false): readonly [number, number] => {
  const whole = fitWhole(stage, picture, drawing);
  return [Math.min(1, whole), Math.max(MOST, whole * (drawing ? 20 : 6))];
};

/** Its edges are never pulled in past the edges of the stage, and what is smaller than the stage stands in its middle. */
export const holdIn = (spot: PictureSpot, stage: Size, picture: Size): PictureSpot => {
  const room = (side: 'width' | 'height'): number => Math.max(0, (picture[side] * spot.scale - stage[side]) / 2);
  return { scale: spot.scale, x: clamp(spot.x, -room('width'), room('width')) + 0, y: clamp(spot.y, -room('height'), room('height')) + 0 };
};

/** Another size, with what is under `from` ending under `to`. */
export const resize = (spot: PictureSpot, scale: number, from: Point = { x: 0, y: 0 }, to: Point = from): PictureSpot => {
  const k = scale / spot.scale;
  return { scale, x: to.x - (from.x - spot.x) * k, y: to.y - (from.y - spot.y) * k };
};

/** A picture this much longer than the stage (a long screenshot, a strip) is read down, not looked at whole. */
export const isStrip = (stage: Size, picture: Size): boolean => stage.width > 0 && picture.height / picture.width > (stage.height / stage.width) * 2.5 && picture.height / picture.width > 2.5;
