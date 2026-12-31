// A layout composed for one answer, read into a tree that is safe to draw. Everything in it is untrusted: unknown blocks
// are marked, values are coerced and bounded, picture sources are allowlisted, and caps on depth and size stop a tree that
// would never end. Then: what the layout says in a glance, and which of its parts are one comparison.
import type { ChartArtifact, DataOrigin, DataTableArtifact, GenerativeUIArtifact } from '../../../../apiTypes';

const MAX_DEPTH = 6;
const MAX_NODES = 200;

// ---- normalized tree (adds an internal placeholder kind the public union lacks) ----
export type NormBlock = NormalizedUIBlock | { kind: '_invalid' };
export type NormalizedUIBlock =
  | { kind: 'stack'; gap: number; align: string; children: NormBlock[] }
  | { kind: 'row'; gap: number; align: string; wrap: boolean; children: NormBlock[] }
  | { kind: 'grid'; columns: number; gap: number; children: NormBlock[] }
  | { kind: 'section'; title?: string; accent?: string; children: NormBlock[] }
  | { kind: 'divider' }
  | { kind: 'heading'; text: string; level: number }
  | { kind: 'text'; text: string; tone: string; align: string }
  | { kind: 'badge'; text: string; tone: string }
  | { kind: 'pill'; label?: string; change?: number; changePercent?: number }
  | { kind: 'keyValue'; items: { label: string; value: string }[] }
  | { kind: 'callout'; tone: string; title?: string; text: string }
  | { kind: 'image'; src: string; alt?: string; caption?: string; ratio: string }
  | { kind: 'progress'; value: number; max: number; label?: string; color?: string }
  | { kind: 'metric'; label: string; value: string | number; unit?: string; delta?: number; deltaPercent?: number; spark?: number[] }
  | { kind: 'sparkline'; values: number[]; color?: string }
  | { kind: 'timeline'; items: { title: string; time?: string; text?: string; accent?: string }[] }
  | { kind: 'rating'; value: number; max: number; count?: number; label?: string }
  | { kind: 'tags'; items: string[] }
  | { kind: 'gauge'; value: number; max: number; label?: string; unit?: string; color?: string }
  | { kind: 'bars'; items: { label: string; value: number; color?: string }[]; max?: number }
  | { kind: 'steps'; items: { title: string; text?: string }[] }
  | { kind: 'quote'; text: string; author?: string }
  | { kind: 'map'; markers: { lat: number; lng: number; label: string; category?: string; color?: string }[]; connect: boolean }
  | { kind: 'chart'; chart: ChartArtifact }
  | { kind: 'table'; table: DataTableArtifact };

export interface NormalizedGenerativeUI {
  title?: string;
  subtitle?: string;
  accent?: string;
  palette?: string;
  source?: DataOrigin;
  root: NormBlock;
}

// ---- coercion helpers (treat all model output as untrusted) ----
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 4000): string | undefined => (typeof v === 'string' && v.length > 0 ? v.slice(0, max) : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback);
const clampInt = (v: unknown, lo: number, hi: number, fallback: number): number => {
  const n = num(v);
  return n === undefined ? fallback : Math.max(lo, Math.min(hi, Math.round(n)));
};
const numArray = (v: unknown, max = 200): number[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out = v.map(num).filter((n): n is number => n !== undefined).slice(0, max);
  return out.length ? out : undefined;
};
// Only allow https images and inline image data URIs — never javascript:, data:text/html, etc.
const safeSrc = (v: unknown): string | undefined => {
  const s = str(v, 8000);
  if (!s) return undefined;
  return /^https:\/\//i.test(s) || /^data:image\//i.test(s) ? s : undefined;
};

const ALIGNS = ['start', 'center', 'end', 'stretch', 'baseline'] as const;
const TEXT_ALIGNS = ['left', 'center', 'right'] as const;
const TONES = ['neutral', 'good', 'warn', 'bad', 'info'] as const;
const CALLOUT_TONES = ['info', 'good', 'warn', 'bad'] as const;
const TEXT_TONES = ['default', 'muted', 'strong'] as const;
const RATIOS = ['1:1', '4:3', '16:9'] as const;

const normChildren = (v: unknown, depth: number, ctx: { n: number }): NormBlock[] => {
  if (!Array.isArray(v)) return [];
  const out: NormBlock[] = [];
  for (const child of v) {
    if (ctx.n >= MAX_NODES) break;
    const nb = normBlock(child, depth + 1, ctx);
    if (nb) out.push(nb);
  }
  return out;
};

function normBlock(raw: unknown, depth: number, ctx: { n: number }): NormBlock | null {
  if (depth > MAX_DEPTH || ctx.n >= MAX_NODES) return null;
  if (!isObj(raw) || typeof raw.kind !== 'string') return null;
  ctx.n += 1;
  const kind = raw.kind;
  switch (kind) {
    case 'stack':
      return { kind, gap: clampInt(raw.gap, 0, 4, 2), align: oneOf(raw.align, ALIGNS, 'stretch'), children: normChildren(raw.children, depth, ctx) };
    case 'row':
      return { kind, gap: clampInt(raw.gap, 0, 4, 2), align: oneOf(raw.align, ALIGNS, 'center'), wrap: raw.wrap !== false, children: normChildren(raw.children, depth, ctx) };
    case 'grid':
      return { kind, columns: clampInt(raw.columns, 1, 4, 2), gap: clampInt(raw.gap, 0, 4, 2), children: normChildren(raw.children, depth, ctx) };
    case 'section':
      return { kind, title: str(raw.title, 200), accent: str(raw.accent, 16), children: normChildren(raw.children, depth, ctx) };
    case 'divider':
      return { kind };
    case 'heading': {
      const text = str(raw.text, 400);
      return text ? { kind, text, level: clampInt(raw.level, 1, 3, 2) } : { kind: '_invalid' };
    }
    case 'text': {
      const text = str(raw.text, 8000);
      return text ? { kind, text, tone: oneOf(raw.tone, TEXT_TONES, 'default'), align: oneOf(raw.align, TEXT_ALIGNS, 'left') } : { kind: '_invalid' };
    }
    case 'badge': {
      const text = str(raw.text, 80);
      return text ? { kind, text, tone: oneOf(raw.tone, TONES, 'neutral') } : { kind: '_invalid' };
    }
    case 'pill':
      return { kind, label: str(raw.label, 80), change: num(raw.change), changePercent: num(raw.changePercent) };
    case 'keyValue': {
      const items = Array.isArray(raw.items)
        ? raw.items
            .filter(isObj)
            .map((it) => ({ label: str(it.label, 200) ?? '', value: str(it.value, 400) ?? '' }))
            .filter((it) => it.label || it.value)
            .slice(0, 50)
        : [];
      return items.length ? { kind, items } : { kind: '_invalid' };
    }
    case 'callout': {
      const text = str(raw.text, 4000);
      return text ? { kind, tone: oneOf(raw.tone, CALLOUT_TONES, 'info'), title: str(raw.title, 200), text } : { kind: '_invalid' };
    }
    case 'image': {
      const src = safeSrc(raw.src);
      return src ? { kind, src, alt: str(raw.alt, 200), caption: str(raw.caption, 400), ratio: oneOf(raw.ratio, RATIOS, '16:9') } : { kind: '_invalid' };
    }
    case 'progress': {
      const value = num(raw.value);
      return value === undefined ? { kind: '_invalid' } : { kind, value, max: num(raw.max) ?? 100, label: str(raw.label, 200), color: str(raw.color, 16) };
    }
    case 'metric': {
      const label = str(raw.label, 200);
      const value = typeof raw.value === 'number' ? raw.value : str(raw.value, 80);
      return label && value !== undefined
        ? { kind, label, value, unit: str(raw.unit, 24), delta: num(raw.delta), deltaPercent: num(raw.deltaPercent), spark: numArray(raw.spark) }
        : { kind: '_invalid' };
    }
    case 'sparkline': {
      const values = numArray(raw.values);
      return values && values.length > 1 ? { kind, values, color: str(raw.color, 16) } : { kind: '_invalid' };
    }
    case 'timeline': {
      const items = Array.isArray(raw.items)
        ? raw.items
            .filter(isObj)
            .map((it) => ({ title: str(it.title, 200) ?? '', time: str(it.time, 80), text: str(it.text, 1000), accent: str(it.accent, 16) }))
            .filter((it) => it.title || it.text)
            .slice(0, 40)
        : [];
      return items.length ? { kind, items } : { kind: '_invalid' };
    }
    case 'rating': {
      const value = num(raw.value);
      return value === undefined ? { kind: '_invalid' } : { kind, value: Math.max(0, value), max: clampInt(raw.max, 1, 10, 5), count: num(raw.count), label: str(raw.label, 80) };
    }
    case 'tags': {
      const items = Array.isArray(raw.items) ? raw.items.map((t) => str(t, 60)).filter((t): t is string => !!t).slice(0, 40) : [];
      return items.length ? { kind, items } : { kind: '_invalid' };
    }
    case 'gauge': {
      const value = num(raw.value);
      return value === undefined ? { kind: '_invalid' } : { kind, value, max: num(raw.max) ?? 100, label: str(raw.label, 80), unit: str(raw.unit, 24), color: str(raw.color, 16) };
    }
    case 'bars': {
      const items = Array.isArray(raw.items)
        ? raw.items
            .filter(isObj)
            .map((it) => ({ label: str(it.label, 120) ?? '', value: num(it.value) ?? 0, color: str(it.color, 16) }))
            .filter((it) => it.label)
            .slice(0, 40)
        : [];
      return items.length ? { kind, items, max: num(raw.max) } : { kind: '_invalid' };
    }
    case 'steps': {
      const items = Array.isArray(raw.items)
        ? raw.items
            .filter(isObj)
            .map((it) => ({ title: str(it.title, 200) ?? '', text: str(it.text, 1000) }))
            .filter((it) => it.title || it.text)
            .slice(0, 30)
        : [];
      return items.length ? { kind, items } : { kind: '_invalid' };
    }
    case 'quote': {
      const text = str(raw.text, 2000);
      return text ? { kind, text, author: str(raw.author, 120) } : { kind: '_invalid' };
    }
    case 'map': {
      const markers = Array.isArray(raw.markers)
        ? raw.markers
            .filter(isObj)
            .map((m) => ({ lat: num(m.lat), lng: num(m.lng), label: str(m.label, 120) ?? '', category: str(m.category, 40), color: str(m.color, 16) }))
            .filter((m) => m.lat !== undefined && m.lng !== undefined)
            .map((m) => ({ lat: m.lat as number, lng: m.lng as number, label: m.label, category: m.category, color: m.color }))
            .slice(0, 40)
        : [];
      return markers.length ? { kind, markers, connect: raw.connect === true } : { kind: '_invalid' };
    }
    case 'chart':
      return isObj(raw.chart) && Array.isArray((raw.chart as Record<string, unknown>).series)
        ? { kind, chart: raw.chart as unknown as ChartArtifact }
        : { kind: '_invalid' };
    case 'table':
      return isObj(raw.table) && Array.isArray((raw.table as Record<string, unknown>).columns)
        ? { kind, table: raw.table as unknown as DataTableArtifact }
        : { kind: '_invalid' };
    default:
      return { kind: '_invalid' };
  }
}

/** Validate + bound an untrusted `generative_ui` payload into a render-safe tree. */
export function normalizeGenerativeUI(raw: GenerativeUIArtifact | unknown): NormalizedGenerativeUI | null {
  if (!isObj(raw)) return null;
  const ctx = { n: 0 };
  const root = normBlock(raw.root, 0, ctx);
  if (!root || root.kind === '_invalid') return null;
  return {
    title: str(raw.title, 200),
    subtitle: str(raw.subtitle, 400),
    accent: str(raw.accent, 16),
    palette: str(raw.palette, 24),
    source: isObj(raw.source) && str(raw.source.name, 160) ? { name: str(raw.source.name, 160)!, url: str(raw.source.url, 500), asOf: str(raw.source.asOf, 60) } : undefined,
    root
  };
}


// ── What it says ────────────────────────────────────────────────────────────

type Of<K extends NormalizedUIBlock['kind']> = Extract<NormalizedUIBlock, { kind: K }>;
const inside = (b: NormBlock): NormBlock[] => ('children' in b ? b.children : []);
export const flatten = (b: NormBlock): NormBlock[] => [b, ...inside(b).flatMap(flatten)];
const first = <K extends NormalizedUIBlock['kind']>(blocks: readonly NormBlock[], kind: K): Of<K> | undefined => blocks.find((b): b is Of<K> => b.kind === kind);

/** The first sentence, or the first two when both are short. */
export const opening = (text: string): string => {
  const sentences = text.trim().split(/(?<=[.!?。？！])\s+|\n+/).filter(Boolean);
  const two = sentences.slice(0, 2).join(' ');
  return two.length <= 170 ? two : sentences[0] ?? '';
};

/** What the layout is for in one sentence: its conclusion, or what it says in bold, or how it opens. */
export const sayOf = (ui: NormalizedGenerativeUI): string => {
  const all = flatten(ui.root);
  const loud = all.find((b): b is Of<'text'> => b.kind === 'text' && b.tone === 'strong');
  const callout = first(all, 'callout');
  return opening((callout && (callout.title ? `${callout.title.replace(/[.\s]+$/, '')}. ${callout.text}` : callout.text)) ?? loud?.text ?? ui.subtitle ?? first(all, 'text')?.text ?? '');
};

export interface Compared {
  names: string[];
  /** What stands under each name before the rows: a line of text, a rating. */
  heads: NormBlock[][];
  rows: { label: string; values: (string | null)[]; numbers: (number | null)[] | null }[];
}

const textOf = (v: string | number, unit?: string): string => {
  const t = typeof v === 'number' ? v.toLocaleString(undefined, { maximumFractionDigits: 4 }) : v;
  return !unit ? t : unit === '%' ? `${t}%` : /^[$€£¥₹₩]$/.test(unit) ? `${unit}${t}` : `${t} ${unit}`;
};
/** "$1,299" and "$999", "14 h" and "9.5 h": the numbers when every one is written the same way. */
const sameMeasure = (values: readonly (string | null)[]): (number | null)[] | null => {
  const read = values.map((v) => (v === null ? null : /^([^\d.,+-]{0,4})\s?(\d[\d,]*(?:\.\d+)?)\s?(\D{0,12})$/.exec(v.trim())));
  if (read.some((m, i) => values[i] !== null && !m)) return null;
  const found = read.filter((m): m is RegExpExecArray => m !== null);
  if (found.length < 2 || new Set(found.map((m) => `${m[1].trim()}|${m[3].trim().toLowerCase()}`)).size > 1) return null;
  return read.map((m) => (m ? Number(m[2].replace(/,/g, '')) : null));
};

/** Two to four named groups that give the same facts are one comparison, read across and not down. */
export const compareOf = (blocks: readonly NormBlock[]): Compared | null => {
  if (blocks.length < 2 || blocks.length > 4) return null;
  const columns = blocks.map((b) => {
    if (b.kind !== 'section' && b.kind !== 'stack') return null;
    const kids = b.children;
    const heading = b.kind === 'section' ? b.title : kids[0]?.kind === 'heading' ? kids[0].text : undefined;
    const rest = b.kind === 'stack' && kids[0]?.kind === 'heading' ? kids.slice(1) : kids;
    const facts = new Map<string, string>();
    const head: NormBlock[] = [];
    for (const k of rest) {
      if (k.kind === 'keyValue') k.items.forEach((it) => facts.set(it.label, it.value));
      else if (k.kind === 'metric') facts.set(k.label, textOf(k.value, k.unit));
      else if (['text', 'badge', 'rating', 'image', 'tags', 'pill'].includes(k.kind)) head.push(k);
      else return null;
    }
    return heading && facts.size ? { heading, facts, head } : null;
  });
  if (columns.some((c) => !c)) return null;
  const cols = columns as NonNullable<(typeof columns)[number]>[];
  const labels = [...new Set(cols.flatMap((c) => [...c.facts.keys()]))];
  if (labels.filter((l) => cols.every((c) => c.facts.has(l))).length < 2) return null;
  return {
    names: cols.map((c) => c.heading),
    heads: cols.map((c) => c.head),
    rows: labels.map((label) => {
      const values = cols.map((c) => c.facts.get(label) ?? null);
      return { label, values, numbers: sameMeasure(values) };
    })
  };
};
export const findCompared = (b: NormBlock): Compared | null => {
  if ((b.kind === 'grid' || b.kind === 'row' || b.kind === 'stack') && b.children.length) {
    const own = compareOf(b.children);
    if (own) return own;
  }
  for (const c of inside(b)) {
    const found = findCompared(c);
    if (found) return found;
  }
  return null;
};
