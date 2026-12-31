// The charts of a presentation, made plain for a renderer that knows less of Office than a file may use. Three things are
// written out here, before it sees them, because it would otherwise show a chart that says something else than its author
// wrote:
//
//   numbers      "$1,200", "26.1%" (where the % is only a word), "4.5 kg": the renderer writes the bare number, or takes a %
//                for a hundredth. It is asked for a number with an odd count of digits instead, by which `fillNumbers`
//                finds it again in what was drawn and writes it as the file's own format does;
//   names        names of two levels and dates, which it leaves out or writes its own way, become plain words;
//   labels       a pie whose parts all have their label switched off one by one has none.
import { writeWith } from './numberFormat.js';

/** The first count of digits behind the point that stands for a format; one more for each other format of a slide. */
const FIRST = 11;
/** More digits than this no browser of the last years writes. */
const LAST = 20;
const markOf = (code: string, codes: string[]): string | null => {
  let at = codes.indexOf(code);
  if (at < 0) {
    if (codes.length > LAST - FIRST) return null;
    at = codes.push(code) - 1;
  }
  const digits = '0'.repeat(FIRST + at);
  return `0.${digits};-0.${digits}`;
};
const ODD_NUMBER = new RegExp(`-?\\d+\\.(\\d{${FIRST},${LAST}})(?!\\d)`, 'g');
/** The numbers in a text the renderer wrote, as the file's own formats write them. */
export const fillNumbers = (text: string, codes: readonly string[]): string =>
  text.replace(ODD_NUMBER, (all, digits: string) => {
    const code = codes[digits.length - FIRST];
    return code === undefined ? all : writeWith(code, Number(all)).trim();
  });

const said = (xml: string): string => xml.replace(/&(?:lt|gt|quot|apos|amp|#(\d+)|#x([\da-f]+));/gi, (all, ten?: string, hex?: string) => (ten || hex ? String.fromCodePoint(Math.min(0x10ffff, Number.parseInt(ten ?? hex ?? '0', ten ? 10 : 16) || 32)) : ({ '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&amp;': '&' } as Record<string, string>)[all.toLowerCase()]));
const write = (text: string): string => text.replace(/[&<>"\n]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? `&#${c.charCodeAt(0)};`);
const NAME = '(?:[\\w.-]+:)?';
/** Attributes of an element that does not end at once. */
const MORE = '(?:\\s[^>]*[^>/])?';
/** Every element of that name with all that is in it. None of those asked for here holds another of its own name. */
const each = (xml: string, name: string, change: (inside: string) => string): string =>
  xml.replace(new RegExp(`(<${NAME}${name}${MORE}>)([\\s\\S]*?)(</${NAME}${name}>)`, 'g'), (_, open: string, inside: string, close: string) => open + change(inside) + close);
const value = (xml: string, name: string): string | undefined => new RegExp(`<${NAME}${name}\\b[^>]*\\sval="([^"]*)"`).exec(xml)?.[1];
const inside = (xml: string, name: string): string | undefined => new RegExp(`<${NAME}${name}${MORE}>([\\s\\S]*?)</${NAME}${name}>`).exec(xml)?.[1];

const FORMAT_ONCE = new RegExp(`<${NAME}numFmt\\b[^>]*>`);
const FORMAT = new RegExp(FORMAT_ONCE, 'g');
const formatOf = (tag: string | undefined): { code: string; linked: boolean } | null => {
  const code = tag && /\sformatCode="([^"]*)"/.exec(tag)?.[1];
  return code ? { code: said(code), linked: /\ssourceLinked="(?:1|true)"/.test(tag) } : null;
};
const formatIn = (xml: string): { code: string; linked: boolean } | null => formatOf(FORMAT_ONCE.exec(xml)?.[0]);
const cachedCode = (xml: string): string | undefined => {
  const code = inside(xml, 'formatCode');
  return code && code.trim() ? said(code.trim()) : undefined;
};

/** A part of a label that is switched on. */
const SHOWN = /<(?:[\w.-]+:)?show(?:Val|CatName|SerName|Percent|BubbleSize)\b[^>]*\sval="(?:1|true)"/;

type Points = Map<number, string>;
const pointsIn = (xml: string): Points => {
  const out: Points = new Map();
  for (const [, at, words] of xml.matchAll(new RegExp(`<${NAME}pt\\s[^>]*?idx="(\\d+)"(?:[^>]*[^>/])?>\\s*<${NAME}v>([\\s\\S]*?)</${NAME}v>`, 'g'))) out.set(Number(at), said(words));
  return out;
};
const isNumber = (words: string): boolean => words.trim() !== '' && Number.isFinite(Number(words));

/** The names under a chart as plain words. */
const plainNames = (cat: string, axis: { code: string; linked: boolean } | null, date1904: boolean): Points | null => {
  if (/multiLvlStr/.test(cat)) {
    const levels = [...cat.matchAll(new RegExp(`<${NAME}lvl${MORE}>([\\s\\S]*?)</${NAME}lvl>`, 'g'))].map((m) => pointsIn(m[1]));
    const [own, ...above] = levels;
    if (!own) return null;
    // What stands over several names is said once, under the first of them.
    for (const level of above.slice(0, 2)) for (const [at, words] of level) own.set(at, `${own.get(at) ?? ''}\n${words}`);
    return own;
  }
  if (!/num(?:Ref|Lit)/.test(cat)) return null;
  const code = axis && !axis.linked ? axis.code : (cachedCode(cat) ?? 'General');
  const points = pointsIn(cat);
  for (const [at, words] of points) if (isNumber(words)) points.set(at, writeWith(code, Number(words), { date1904 }).trim());
  return points;
};

/** `codes`: the formats of all charts on a slide, which this adds to and `fillNumbers` is given. */
export const plainChart = (xml: string, codes: string[]): string => {
  const date1904 = /^(?:1|true)$/.test(value(xml, 'date1904') ?? '0');
  const p = /<([\w.-]+:)?chartSpace/.exec(xml)?.[1] ?? '';
  const nameAxis = formatIn(inside(xml, 'catAx') ?? inside(xml, 'dateAx') ?? '');
  let first: string | undefined;
  let across: string | undefined;

  let out = each(xml, 'ser', (ser) => {
    const wide = pointsIn(inside(ser, 'val') ?? '').size;
    let own = each(ser, 'cat', (cat) => {
      const names = plainNames(cat, nameAxis, date1904);
      if (!names) return cat;
      const count = Math.max(Number(value(cat, 'ptCount') ?? 0) || 0, wide, ...[...names.keys()].map((n) => n + 1));
      const points = [...names].sort((a, b) => a[0] - b[0]).map(([at, words]) => `<${p}pt idx="${at}"><${p}v>${write(words)}</${p}v></${p}pt>`);
      return `<${p}strRef><${p}strCache><${p}ptCount val="${count}"/>${points.join('')}</${p}strCache></${p}strRef>`;
    });
    own = each(own, '(?:val|yVal)', (values) => {
      const code = cachedCode(values);
      if (!code) return values;
      first ??= code;
      const mark = markOf(code, codes);
      return mark ? values.replace(new RegExp(`(<${NAME}formatCode>)[^<]*`), (_, tag: string) => tag + mark) : values;
    });
    across ??= cachedCode(inside(own, 'xVal') ?? '');
    return each(own, 'dLbls', (labels) => {
      const single = [...labels.matchAll(new RegExp(`<${NAME}dLbl>([\\s\\S]*?)</${NAME}dLbl>`, 'g'))].map((m) => m[1]);
      if (!wide || single.length < wide || !single.every((l) => /^(?:1|true)$/.test(value(l, 'delete') ?? '0') || !SHOWN.test(l))) return labels;
      return labels.replace(new RegExp(SHOWN, 'g'), (tag) => tag.replace(/"(?:1|true)"$/, '"0"'));
    });
  });

  const marked = (part: string, source?: string): string =>
    part.replace(FORMAT, (tag) => {
      const format = formatOf(tag);
      if (!format || (format.linked && !source)) return tag;
      const mark = markOf(format.linked && format.code === 'General' && source ? source : format.code, codes);
      return mark ? tag.replace(/\sformatCode="[^"]*"/, ` formatCode="${mark}"`).replace(/\ssourceLinked="[^"]*"/, ' sourceLinked="0"') : tag;
    });
  out = each(out, 'dLbls', (labels) => marked(labels));
  const points = /<(?:[\w.-]+:)?xVal\b/.test(out);
  out = each(out, 'valAx', (axis) => {
    const source = (points && /^[bt]$/.test(value(axis, 'axPos') ?? '') ? across : first) ?? 'General';
    const mark = FORMAT_ONCE.test(axis) ? null : markOf(source, codes);
    return mark ? `<${p}numFmt formatCode="${mark}" sourceLinked="0"/>${axis}` : marked(axis, source);
  });
  return out;
};

/** The format a series' numbers are written in: that of its labels, of the cells they come from, or of the axis. */
export const seriesFormat = (labels: { code?: string; linked: boolean } | null, cells: string | undefined, axis: { code?: string; linked: boolean } | null): string | undefined => {
  const own = (f: { code?: string; linked: boolean } | null): string | undefined => (f && !f.linked && f.code && f.code !== 'General' ? f.code : undefined);
  return own(labels) ?? (cells && cells !== 'General' ? cells : undefined) ?? own(axis);
};
/** The number of a series at one of its places as the chart writes it, or nothing. */
export const valueSays = ({ values, format }: { values: readonly (number | null)[]; format?: string }, at: number): string => {
  const value = values[at];
  return value === null || value === undefined ? '' : format ? writeWith(format, value).trim() : String(value);
};
