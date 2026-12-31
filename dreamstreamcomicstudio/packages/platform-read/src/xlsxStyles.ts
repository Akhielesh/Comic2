// How a workbook looks: its theme's colours, its styles, and the looks its rules put on cells. A cell names one line of
// `cellXfs`, and that line names a font, a fill, borders and a number format; here each line becomes one `CellLook`.
import { builtInFormat } from './numberFormat.js';
import type { CellLook } from './contract.js';
import { childOf, childrenOf, findNode, type XmlNode } from './xml.js';

const PALETTE =
  '000000ffffffff000000ff000000ffffff00ff00ff00ffff000000ffffffff000000ff000000ffffff00ff00ff00ffff800000008000000080808000800080008080c0c0c08080809999ff993366ffffccccffff660066ff80800066ccccccff000080ff00ffffff0000ffff800080800000008080' +
  '0000ff00ccffccffffccffccffff9999ccffff99cccc99ffffcc993366ff33cccc99cc00ffcc00ff9900ff6600666699969696003366339966003300333300993300993366333399333333';
/** What a workbook without a theme of its own is coloured with. */
const OFFICE = ['#ffffff', '#000000', '#e7e6e6', '#44546a', '#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47', '#0563c1', '#954f72'];

const clamp = (n: number): number => Math.max(0, Math.min(1, n));
/** Lighter (up to 1) or darker (down to -1), as a theme colour's `tint` says it. */
export const tinted = (hex: string, tint: number): string => {
  if (!tint) return hex;
  const [r, g, b] = [0, 1, 2].map((i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255);
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const light = (max + min) / 2;
  const span = max - min;
  const strong = span === 0 ? 0 : span / (light > 0.5 ? 2 - max - min : max + min);
  const hue = span === 0 ? 0 : max === r ? ((g - b) / span + 6) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4;
  const l = clamp(tint < 0 ? light * (1 + tint) : light * (1 - tint) + tint);
  const c = (1 - Math.abs(2 * l - 1)) * strong;
  const x = c * (1 - Math.abs((hue % 2) - 1));
  const rgb = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(hue) % 6];
  return `#${rgb.map((v) => Math.round(clamp(v + l - c / 2) * 255).toString(16).padStart(2, '0')).join('')}`;
};

export type ColourOf = (node: XmlNode | undefined) => string | undefined;

/** Reads `<color rgb|theme|indexed tint/>` with the book's own theme and palette. */
export const colourReader = (theme: XmlNode | null, styles: XmlNode | null): ColourOf => {
  const scheme = theme ? findNode(theme, 'clrScheme') : undefined;
  const themed = [...OFFICE];
  if (scheme) {
    // The file writes dark before light, and a colour names light before dark.
    ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].forEach((name, i) => {
      const one = childrenOf(childOf(scheme, name))[0];
      const hex = one?.attrs.lastClr ?? one?.attrs.val;
      if (hex && /^[0-9a-f]{6}$/i.test(hex)) themed[i] = `#${hex.toLowerCase()}`;
    });
  }
  const own = childrenOf(childOf(childOf(styles ?? undefined, 'colors'), 'indexedColors'), 'rgbColor').map((n) => n.attrs.rgb);
  const indexed = (i: number): string | undefined => {
    const hex = own[i]?.slice(-6) ?? PALETTE.slice(i * 6, i * 6 + 6);
    return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex.toLowerCase()}` : undefined;
  };
  return (node) => {
    if (!node || node.attrs.auto === '1') return undefined;
    const { rgb, theme: t, indexed: i, tint } = node.attrs;
    const base = rgb && /^(?:[0-9a-f]{2})?[0-9a-f]{6}$/i.test(rgb) ? `#${rgb.slice(-6).toLowerCase()}` : t !== undefined ? themed[Number(t)] : i !== undefined ? indexed(Number(i)) : undefined;
    return base && tinted(base, Math.max(-1, Math.min(1, Number(tint) || 0)));
  };
};

const on = (parent: XmlNode | undefined, name: string): boolean => {
  const node = childOf(parent, name);
  return Boolean(node && node.attrs.val !== '0' && node.attrs.val !== 'false' && node.attrs.val !== 'none');
};
const POINT = 4 / 3;

interface FontLook extends CellLook {
  points?: number;
}
export const fontLook = (font: XmlNode | undefined, colour: ColourOf): FontLook => {
  const color = colour(childOf(font, 'color'));
  const points = Number(childOf(font, 'sz')?.attrs.val);
  return {
    ...(on(font, 'b') ? { bold: true as const } : {}),
    ...(on(font, 'i') ? { italic: true as const } : {}),
    ...(on(font, 'u') ? { underline: true as const } : {}),
    ...(on(font, 'strike') ? { strike: true as const } : {}),
    // Black is what words are anyway; the page has its own ink for that.
    ...(color && color !== '#000000' ? { color } : {}),
    ...(points > 0 ? { points } : {})
  };
};
const fillOf = (fill: XmlNode | undefined, colour: ColourOf, inRule = false): string | undefined => {
  const pattern = childOf(fill, 'patternFill');
  if (pattern) {
    const kind = pattern.attrs.patternType;
    if (kind === 'none' || (!kind && !inRule)) return undefined;
    // A rule keeps its one colour where a style keeps the one behind the pattern.
    if (inRule) return colour(childOf(pattern, 'bgColor')) ?? colour(childOf(pattern, 'fgColor'));
    if (kind === 'solid') return colour(childOf(pattern, 'fgColor'));
    return colour(childOf(pattern, 'bgColor')) ?? (kind === 'gray125' ? '#e6e6e6' : '#d9d9d9');
  }
  const stops = childrenOf(childOf(fill, 'gradientFill'), 'stop');
  return colour(childOf(stops[stops.length - 1], 'color'));
};
const lineOf = (border: XmlNode | undefined): CellLook['line'] => {
  const has = (name: string): boolean => {
    const style = childOf(border, name)?.attrs.style;
    return Boolean(style && style !== 'none');
  };
  const [top, bottom] = [has('top'), has('bottom')];
  return top || bottom ? { ...(top ? { top: true as const } : {}), ...(bottom ? { bottom: true as const } : {}) } : undefined;
};

export interface BookStyles {
  looks: CellLook[];
  formats: string[];
  ruleLooks: CellLook[];
  /** The usual size of its letters, in points. */
  points: number;
}

export const readStyles = (root: XmlNode | null, colour: ColourOf): BookStyles => {
  if (!root) return { looks: [{}], formats: ['General'], ruleLooks: [], points: 11 };
  const codes = new Map<number, string>();
  for (const n of childrenOf(childOf(root, 'numFmts'), 'numFmt')) codes.set(Number(n.attrs.numFmtId), n.attrs.formatCode ?? 'General');
  const fonts = childrenOf(childOf(root, 'fonts'), 'font').map((f) => fontLook(f, colour));
  const fills = childrenOf(childOf(root, 'fills'), 'fill').map((f) => fillOf(f, colour));
  const lines = childrenOf(childOf(root, 'borders'), 'border').map(lineOf);
  const points = fonts[0]?.points ?? 11;
  const looks: CellLook[] = [];
  const formats: string[] = [];
  for (const xf of childrenOf(childOf(root, 'cellXfs'), 'xf').slice(0, 65_535)) {
    const { points: size, ...font } = fonts[Number(xf.attrs.fontId)] ?? {};
    const fill = fills[Number(xf.attrs.fillId)];
    const line = lines[Number(xf.attrs.borderId)];
    const a = childOf(xf, 'alignment')?.attrs ?? {};
    const across = a.horizontal;
    const align = across === 'left' || across === 'fill' || across === 'justify' ? 'start' : across === 'right' ? 'end' : across === 'center' || across === 'centerContinuous' || across === 'distributed' ? 'center' : undefined;
    const indent = Math.min(15, Number(a.indent) || 0);
    looks.push({
      ...font,
      ...(fill ? { fill } : {}),
      ...(line ? { line } : {}),
      ...(align ? { align } : {}),
      ...(a.wrapText === '1' || a.wrapText === 'true' ? { wrap: true as const } : {}),
      ...(indent ? { indent } : {}),
      ...(size && size !== points ? { size: Math.round(size * POINT * 10) / 10 } : {}),
      ...(a.vertical === 'top' ? { up: 'top' as const } : a.vertical === 'center' || a.vertical === 'distributed' || a.vertical === 'justify' ? { up: 'middle' as const } : {})
    });
    const id = Number(xf.attrs.numFmtId) || 0;
    formats.push(codes.get(id) ?? builtInFormat(id));
  }
  const ruleLooks = childrenOf(childOf(root, 'dxfs'), 'dxf').map((d): CellLook => {
    const { points: _, ...font } = fontLook(childOf(d, 'font'), colour);
    const fill = fillOf(childOf(d, 'fill'), colour, true);
    const line = lineOf(childOf(d, 'border'));
    return { ...font, ...(fill ? { fill } : {}), ...(line ? { line } : {}) };
  });
  return { looks: looks.length ? looks : [{}], formats: formats.length ? formats : ['General'], ruleLooks, points };
};
