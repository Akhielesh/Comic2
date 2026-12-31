/**
 * A `Scene` is one finished slide: every item with its box in points, its face, size and colour. The screen, the
 * PowerPoint file and the PDF are all drawn from it, so they show the same slide.
 *
 * Points are 1/72 inch and a slide is 10 inches wide: 720 by 405 (16:9) or 720 by 540 (4:3). `back` items may lie
 * under others; `front` items never touch each other (`sceneOverlaps` answers any that do, and the tests keep it
 * empty).
 */
import type { SlideKind } from './story.js';
import type { FaceId } from './measure.js';
import type { Ink } from './looks.js';

/** `[x, y, w, h]` in points. */
export type Box = [number, number, number, number];

export type SceneLayer = 'back' | 'front';

interface Base {
  id: string;
  box: Box;
  layer: SceneLayer;
}

export interface SceneText extends Base {
  kind: 'text';
  text: string;
  face: FaceId;
  bold: boolean;
  size: number;
  /** The height of a line, in points. */
  line: number;
  ink: Ink;
  align: 'left' | 'center' | 'right';
  valign: 'top' | 'middle' | 'bottom';
  rtl: boolean;
  /** The words of the story this shows (`points.2.text`), so they can be edited where they stand. */
  field?: string;
  role?: 'title' | 'words' | 'small' | 'mark';
  href?: string;
}

export interface SceneShape extends Base {
  kind: 'shape';
  /** `quarter` is a quarter of an ellipse; its square corner is `corner`. */
  shape: 'rect' | 'round' | 'ellipse' | 'quarter';
  fill: Ink;
  corner?: 'tl' | 'tr' | 'bl' | 'br';
  /** Corner radius of `round`, in points. */
  radius?: number;
}

export interface ScenePicture extends Base {
  kind: 'picture';
  url: string;
  thumb?: string;
  alt: string;
  /** The picture's own size, when known; it is cut to fill its box from the middle. */
  width?: number;
  height?: number;
}

export interface SceneCell {
  text: string;
  bold: boolean;
  ink: Ink;
  align: 'left' | 'center' | 'right';
  rtl: boolean;
  field?: string;
}

export interface SceneTable extends Base {
  kind: 'table';
  face: FaceId;
  size: number;
  line: number;
  /** Space above and below the words of a row, and left and right of a cell. */
  pad: [number, number];
  cols: number[];
  /** Row heights, the head first. */
  heights: number[];
  rows: SceneCell[][];
  rule: Ink;
  headRule: Ink;
}

export interface NumberShape {
  before: string;
  after: string;
  decimals: number;
  /** Each figure is written with the decimals it has itself, not with those of the longest. */
  own?: boolean;
  /** Figures are shown divided by this, with `short` after them. */
  per: 1 | 1000 | 1000000 | 1000000000;
  short: string;
}

export interface SceneChart extends Base {
  kind: 'chart';
  type: 'bar' | 'line' | 'share';
  /** Bars that run sideways. */
  across: boolean;
  stacked: boolean;
  labels: string[];
  series: { name: string; values: number[]; ink: Ink }[];
  /** One colour per label (a single series of bars, or a share). */
  inks?: Ink[];
  axis: { min: number; max: number; step: number };
  showAxis: boolean;
  showValues: boolean;
  /** Every how many labels one is written. */
  every: number;
  /** Where the bars, lines or ring stand, in points inside `box`. */
  plot: Box;
  /** The space between bars, as a part of a bar's width. */
  gap: number;
  face: FaceId;
  size: number;
  ink: Ink;
  soft: Ink;
  rule: Ink;
  paper: Ink;
  number: NumberShape;
}

export type SceneItem = SceneText | SceneShape | ScenePicture | SceneTable | SceneChart;

export interface Scene {
  /** Unique in the deck: the slide's id, and the part when a slide runs over more than one. */
  id: string;
  /** The slide of the story this shows. */
  of: string;
  kind: SlideKind;
  part: number;
  parts: number;
  /** Its place in the deck, counted as PowerPoint counts: a slide left out of the show has a number too. */
  number: number;
  title: string;
  notes: string;
  hidden: boolean;
  paper: Ink;
  items: SceneItem[];
}

export interface DeckScenes {
  title: string;
  width: number;
  height: number;
  rtl: boolean;
  /** The display face and the body face, for a file's own theme. */
  faces: { display: FaceId; body: FaceId };
  /** The colours of the look's ordinary slides, for a file's own theme. */
  inks: { paper: Ink; ink: Ink; soft: Ink; panel: Ink; accent: Ink; series: Ink[] };
  scenes: Scene[];
}

export interface SceneOverlap {
  scene: string;
  a: string;
  b: string;
}

/** Front items whose boxes share an area, and items that leave the slide (`b` is then `edge`). */
export const sceneOverlaps = (scene: Scene, width: number, height: number): SceneOverlap[] => {
  const out: SceneOverlap[] = [];
  const near = 0.01;
  const front = scene.items.filter((i) => i.layer === 'front');
  scene.items.forEach((i) => {
    const [x, y, w, h] = i.box;
    if (x < -near || y < -near || w < 0 || h < 0 || x + w > width + near || y + h > height + near) out.push({ scene: scene.id, a: i.id, b: 'edge' });
  });
  for (let i = 0; i < front.length; i++) {
    for (let j = i + 1; j < front.length; j++) {
      const a = front[i].box;
      const b = front[j].box;
      const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
      const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
      if (w > near && h > near) out.push({ scene: scene.id, a: front[i].id, b: front[j].id });
    }
  }
  return out;
};
