import { place, SLASH, struck, struckSolid } from './draw';
import { ICONS, type IconName } from './registry';
import type { IconMotion } from './types';

// An icon as layers, and as a string of SVG for the places React does not reach: map pins, the clipboard, emails.

/** The line on the 24 unit grid. */
export const STROKE = 1.75;
/** How strong the two-tone part is. */
export const TONE_OPACITY = 0.16;

/**
 * The same line looks heavy when it is drawn large, so it thins a little from 28 px and again from 44 px. Pass the size
 * in pixels; a size that only CSS knows ("1em", a class) keeps the everyday line.
 */
export const strokeFor = (size?: number | string): number => {
  const px = typeof size === 'number' ? size : /^\d+(\.\d+)?(px)?$/.test(size ?? '') ? parseFloat(size as string) : 0;
  return px >= 44 ? 1.25 : px >= 28 ? 1.5 : STROKE;
};

export interface IconLayers {
  fill?: string;
  line: string;
  solid: string;
  /** Only when the icon can move. Its paths are not in `line` and `solid`. */
  move?: { as: IconMotion; fill?: string; line: string; solid: string; at?: readonly [number, number]; dash?: readonly [number, number] };
}

const crossedOut = /* @__PURE__ */ new Map<IconName, IconLayers>();

/** The paths of an icon. `off` crosses it out: no pets, no parking, sound off. */
export const layersOf = (name: IconName, off = false): IconLayers | undefined => {
  const drawing = ICONS[name];
  if (!drawing) return undefined;
  const { line = '', solid = '', fill, move } = drawing;
  if (off) {
    let layers = crossedOut.get(name);
    if (!layers) {
      layers = { fill, line: struck(line + (move?.line ?? '')) + SLASH, solid: struckSolid(solid + (move?.solid ?? '')) };
      crossedOut.set(name, layers);
    }
    return layers;
  }
  if (!move) return { fill, line, solid };
  const { as, at, dash } = move;
  return move.whole
    ? { line: '', solid: '', move: { as, at, dash, fill, line: line + (move.line ?? ''), solid: solid + (move.solid ?? '') } }
    : { fill, line, solid, move: { as, at, dash, line: move.line ?? '', solid: move.solid ?? '' } };
};

const attr = (text: string): string => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
const named = (title?: string): string => (title ? ` role="img" aria-label="${attr(title)}"` : ' aria-hidden="true"');

const paths = (layers: IconLayers, tone: boolean): string => {
  const { move } = layers;
  const fill = layers.fill ?? move?.fill;
  const line = layers.line + (move && !move.dash ? move.line : '');
  const solid = layers.solid + (move?.solid ?? '');
  return [
    tone && fill ? `<path d="${fill}" fill="currentColor" fill-opacity="${TONE_OPACITY}" stroke="none"/>` : '',
    line ? `<path d="${line}"/>` : '',
    move?.dash ? `<path d="${move.line}" stroke-dasharray="${move.dash.join(' ')}"/>` : '',
    solid ? `<path d="${solid}" fill="currentColor" stroke="none"/>` : ''
  ].join('');
};

export interface IconSvgOptions {
  size?: number;
  strokeWidth?: number;
  tone?: boolean;
  off?: boolean;
  /** What a screen reader says. Without it the picture is decoration. */
  title?: string;
}

/** An icon as a string of SVG, in the colour of the text around it. An unknown name is an empty string. */
export const iconSvg = (name: IconName, { size = 24, strokeWidth = strokeFor(size), tone = false, off = false, title }: IconSvgOptions = {}): string => {
  const layers = layersOf(name, off);
  if (!layers) return '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${named(title)}>${paths(layers, tone)}</svg>`;
};

/** A map pin's body: a 28 unit head on a point, in a box of 32 by 40. Its tip is the middle of the bottom edge. */
export const PIN_BOX = { width: 32, height: 40 } as const;
export const PIN_BODY = 'M16 38.4C7.4 29.6 2 23 2 16a14 14 0 0 1 28 0c0 7-5.4 13.6-14 22.4z';

/** An icon's paths moved into the head of a pin. */
export const inPin = (name: IconName): { line: string; solid: string } | undefined => {
  const layers = layersOf(name);
  if (!layers) return undefined;
  const into = (path: string): string => (path ? place(path, { scale: 0.7, x: 4, y: 4 }) : '');
  return { line: into(layers.line + (layers.move?.line ?? '')), solid: into(layers.solid + (layers.move?.solid ?? '')) };
};

export interface PinSvgOptions {
  /** Height in pixels. The width follows. */
  size?: number;
  /** Any CSS colour or token for the pin itself. */
  color?: string;
  /** The icon inside it. */
  ink?: string;
  /** The thin edge that lifts the pin off the map. */
  edge?: string;
  title?: string;
}

/** A map pin with an icon in it, as a string, for map libraries that take HTML. Put its bottom middle on the place. */
export const pinSvg = (
  name: IconName,
  { size = 40, color = 'var(--ds-ink)', ink = 'var(--ds-canvas)', edge = 'var(--ds-canvas)', title }: PinSvgOptions = {}
): string => {
  const icon = inPin(name);
  const width = Math.round((size * PIN_BOX.width) / PIN_BOX.height);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${size}" viewBox="0 0 ${PIN_BOX.width} ${PIN_BOX.height}" fill="none" stroke-linecap="round" stroke-linejoin="round"${named(title)}><path d="${PIN_BODY}" style="fill:${attr(color)};stroke:${attr(edge)}" stroke-width="1.5"/>${icon ? `<g style="stroke:${attr(ink)}" stroke-width="${STROKE}"><path d="${icon.line}"/><path d="${icon.solid}" style="fill:${attr(ink)}" stroke="none"/></g>` : ''}</svg>`;
};
