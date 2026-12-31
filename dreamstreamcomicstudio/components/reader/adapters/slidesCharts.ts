// The charts of a slide, once the renderer has drawn them: a pie that runs out of its box or under its own list of names is
// made to fit between them, and every chart becomes a picture, which stays sharp when the slide is made larger and leaves
// nothing running behind it.
import { fillNumbers } from '../../../packages/platform-read/src/chartPlain';
import type { Charts } from './slidesBook';

type Chart = Charts extends Set<infer C> ? C : never;
type Side = number | string | undefined;
interface PieOption {
  title?: { text?: string; top?: Side; textStyle?: { fontSize?: number } }[];
  series?: { type?: string; center?: [Side, Side]; radius?: Side | [Side, Side] }[];
}
/** The list of names beside a chart, in the chart's own measure. */
export interface Names {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** One under the other. */
  tall: boolean;
}
const EDGE = 4;
/** Between a pie and its names. */
const APART = 10;
const px = (value: Side, of: number): number | null => {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseFloat(value) * (value.endsWith('%') ? of / 100 : 1) : Number.NaN;
  return Number.isFinite(n) ? n : null;
};

/** Where a pie fits, when it does not where it stands. */
export const pieFits = (option: PieOption, w: number, h: number, names: Names | null): { center: [number, number]; radius: (now: Side | [Side, Side] | undefined) => number | [number, number] } | null => {
  const pie = option.series?.find((s) => s.type === 'pie');
  if (!pie || !option.series?.every((s) => s.type === 'pie') || w < 40 || h < 40) return null;
  const half = Math.min(w, h) / 2;
  const outer = Math.max(...option.series.map((s) => px(Array.isArray(s.radius) ? s.radius[1] : s.radius, half) ?? 0));
  const [cx, cy] = [px(pie.center?.[0], w) ?? w / 2, px(pie.center?.[1], h) ?? h / 2];
  const room = { left: EDGE, right: w - EDGE, top: EDGE, bottom: h - EDGE };
  const title = option.title?.[0];
  if (title?.text && (px(title.top, h) ?? 0) < h / 3) room.top = (px(title.top, h) ?? 0) + (title.textStyle?.fontSize ?? 18) * 1.6 + EDGE;
  if (names?.tall) {
    if (names.left + names.right > w) room.right = Math.min(room.right, names.left - APART);
    else room.left = Math.max(room.left, names.right + APART);
  } else if (names) {
    if (names.top + names.bottom > h) room.bottom = Math.min(room.bottom, names.top - APART);
    else room.top = Math.max(room.top, names.bottom + APART);
  }
  const [width, height] = [room.right - room.left, room.bottom - room.top];
  if (width < 24 || height < 24 || outer <= 0) return null;
  if (cx - outer >= room.left - 1 && cx + outer <= room.right + 1 && cy - outer >= room.top - 1 && cy + outer <= room.bottom + 1) return null;
  const by = Math.min(1, Math.min(width, height) / 2 / outer);
  const now = outer * by;
  const within = (at: number, from: number, to: number): number => Math.min(to - now, Math.max(from + now, at));
  const part = (value: Side): number => (px(value, half) ?? 0) * by;
  return { center: [within(cx, room.left, room.right), within(cy, room.top, room.bottom)], radius: (r) => (Array.isArray(r) ? [part(r[0]), part(r[1])] : part(r)) };
};

const namesOf = (chart: Chart): Names | null => {
  const area = chart.getDom().getBoundingClientRect();
  const list = chart.getDom().parentElement?.querySelector<HTMLElement>('.pptx-chart-custom-legend');
  const box = list?.getBoundingClientRect();
  if (!list || !box?.width || !area.width) return null;
  const by = chart.getWidth() / area.width;
  return { left: (box.left - area.left) * by, right: (box.right - area.left) * by, top: (box.top - area.top) * by, bottom: (box.bottom - area.top) * by, tall: list.style.flexDirection === 'column' };
};

/** The same option with every text it writes put into the file's own formats; null when it writes none. */
export const inFormats = (option: unknown, formats: readonly string[]): object | null => {
  let any = false;
  const walk = (node: unknown, depth: number): unknown => {
    if (depth > 9 || !node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map((n) => walk(n, depth + 1));
    if (Object.getPrototypeOf(node) !== Object.prototype) return node;
    return Object.fromEntries(
      Object.entries(node).map(([key, own]) => {
        if (key !== 'formatter' || typeof own !== 'function') return [key, walk(own, depth + 1)];
        any = true;
        return [key, (...said: unknown[]): unknown => {
          const text: unknown = own(...said);
          return typeof text === 'string' ? fillNumbers(text, formats) : text;
        }];
      })
    );
  };
  const { series, xAxis, yAxis, radar, radiusAxis, angleAxis } = option as Record<string, unknown>;
  const out = Object.fromEntries(Object.entries({ series, xAxis, yAxis, radar, radiusAxis, angleAxis }).filter(([, part]) => part !== undefined).map(([key, part]) => [key, walk(part, 0)]));
  return any && formats.length ? out : null;
};

interface Label {
  show?: boolean;
  position?: string;
}
interface Plot {
  series?: { type?: string; name?: string; stack?: string; radius?: Side | [Side, Side]; label?: Label; labelLine?: object; percentPrecision?: number; data?: unknown[] }[];
  xAxis?: { type?: string; data?: unknown[]; axisLabel?: { show?: boolean; interval?: unknown; rotate?: number; fontSize?: number; fontFamily?: string } }[];
  yAxis?: { type?: string }[];
}
const ACROSS: Readonly<Record<string, string>> = { top: 'outside', insideTop: 'insideRight', insideBottom: 'insideLeft' };
/** Where Office puts the labels of bars that lie, of bars below zero and of rings; null when they are there already. */
export const labelsAsOffice = (option: Plot, formats: readonly string[]): Plot['series'] | null => {
  const lying = option.yAxis?.[0]?.type === 'category';
  let any = false;
  const to = (label: Label): Label => {
    const position = lying ? ACROSS[label.position ?? ''] : label.position === 'top' ? 'outside' : undefined;
    if (!position) return label;
    any = true;
    return { ...label, position };
  };
  const series = option.series?.map((s) => {
    if (s.type === 'bar' && s.label) return { type: s.type, label: to(s.label), data: s.data?.map((d) => (d && typeof d === 'object' && 'label' in d && d.label ? { ...d, label: to(d.label as Label) } : d)) };
    if (s.type !== 'pie' || !s.label?.show) return {};
    any = true;
    const digits = formats.some((f) => /0\.00%/.test(f)) ? 2 : formats.some((f) => /0\.0%/.test(f)) ? 1 : 0;
    const ring = Array.isArray(s.radius) && Number.parseFloat(String(s.radius[0])) > 0;
    return { percentPrecision: digits, ...(ring ? { label: { ...s.label, position: 'inside' }, labelLine: { show: false } } : {}) };
  });
  return any && series ? series : null;
};

/** The list of names beside a stack goes the way the stack does, the last at the top; one above or below goes from the first on. */
export const stackedNames = (series: Plot['series'], lying: boolean, tall: boolean): string[] | null => {
  const names = series?.map((s) => s.name ?? '') ?? [];
  if (names.length < 2 || names.some((n) => !n) || new Set(names).size < names.length || !series?.every((s) => s.stack && (s.type === 'bar' || s.type === 'line'))) return null;
  return tall && !lying ? names.reverse() : names;
};
const orderNames = (chart: Chart, option: Plot): void => {
  const list = chart.getDom().parentElement?.querySelector<HTMLElement>('.pptx-chart-custom-legend');
  const order = list && stackedNames(option.series, option.yAxis?.[0]?.type === 'category', list.style.flexDirection === 'column');
  if (!order || list.children.length !== order.length) return;
  const rows = new Map([...list.children].map((row) => [row.textContent ?? '', row]));
  if (order.every((name) => rows.has(name))) list.append(...order.map((name) => rows.get(name) as Element));
};

/** Names under a chart that run into each other: on more lines when their words fit, else at a slant. */
export const namesFit = (names: readonly string[], room: number, widthOf: (text: string) => number): { width: number; overflow: 'break'; interval: 0 } | { rotate: number; interval: 0 | 'auto' } | null => {
  const wide = (text: string): number => Math.max(0, ...text.split('\n').map(widthOf));
  if (room <= 0 || names.every((n) => wide(n) <= room - 4)) return null;
  const lines = (text: string): number => {
    let count = 1;
    let line = '';
    for (const word of text.split(/\s+/)) {
      if (line && widthOf(`${line} ${word}`) > room - 6) {
        count += 1;
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    return count;
  };
  if (names.every((n) => n.split(/\s+/).every((word) => widthOf(word) <= room - 6) && lines(n) <= 3)) return { width: Math.floor(room - 4), overflow: 'break', interval: 0 };
  return { rotate: 45, interval: room > 14 ? 0 : 'auto' };
};
let pen: CanvasRenderingContext2D | null = null;
const spreadNames = (chart: Chart, option: Plot): void => {
  const axis = option.xAxis?.[0];
  if (axis?.type === 'value') chart.setOption({ xAxis: [{ axisLabel: { hideOverlap: true } }] });
  const names = axis?.data?.map((d) => String((d as { value?: unknown } | null)?.value ?? d ?? ''));
  if (axis?.type !== 'category' || !names || names.length < 2 || axis.axisLabel?.show === false || axis.axisLabel?.rotate) return;
  const at = (i: number): number => Number(chart.convertToPixel({ xAxisIndex: 0 }, i));
  pen ??= document.createElement('canvas').getContext('2d');
  if (!pen) return;
  pen.font = `${axis.axisLabel?.fontSize ?? 12}px ${axis.axisLabel?.fontFamily ?? 'sans-serif'}`;
  const how = namesFit(names, Math.abs(at(1) - at(0)), (text) => pen?.measureText(text).width ?? 0);
  if (how) chart.setOption({ xAxis: [{ axisLabel: how }] } as Parameters<Chart['setOption']>[0]);
};

/** The chart as a picture, `sharp` times as fine as the slide's own size. The chart is gone afterwards. */
export const chartPicture = (chart: Chart, sharp: number, formats: readonly string[] = []): HTMLImageElement => {
  const option = chart.getOption() as PieOption;
  const written = inFormats(option, formats);
  if (written) chart.setOption({ animation: false, ...written } as Parameters<Chart['setOption']>[0]);
  const labels = labelsAsOffice(chart.getOption() as Plot, formats);
  if (labels) chart.setOption({ animation: false, series: labels } as Parameters<Chart['setOption']>[0]);
  const fits = pieFits(option, chart.getWidth(), chart.getHeight(), namesOf(chart));
  chart.setOption({ animation: false, ...(fits ? { series: option.series?.map(({ radius }) => ({ center: fits.center, radius: fits.radius(radius) })) } : {}) } as Parameters<Chart['setOption']>[0]);
  spreadNames(chart, chart.getOption() as Plot);
  orderNames(chart, option as Plot);
  const img = document.createElement('img');
  img.src = chart.getDataURL({ type: 'png', pixelRatio: sharp, backgroundColor: 'transparent' });
  img.style.cssText = 'display:block;width:100%;height:100%';
  chart.dispose();
  return img;
};
