// Conditional formats: the colours, bars and looks a sheet puts on a cell because of what is in it. Only rules that can be
// told from the cells themselves are followed; one that a formula decides is not, because no formula is ever worked out.
import { inArea, KIND, MOST_COLUMNS, type Area, type SheetCells } from './cells.js';
import type { CellLook } from './contract.js';

/** Where a bar or a colour begins: the smallest number, a number, a share of the way, or a share of the numbers. */
export interface Threshold {
  at: 'min' | 'max' | 'number' | 'percent' | 'percentile';
  value: number;
}
type Operand = number | string;
export type RuleKind =
  | { as: 'bar'; from: Threshold; to: Threshold; colour: string; alone?: true }
  | { as: 'scale'; stops: { at: Threshold; colour: string }[] }
  | { as: 'compare'; op: string; a: Operand; b?: Operand }
  | { as: 'words'; how: 'has' | 'has-not' | 'begins' | 'ends'; text: string }
  | { as: 'top'; count: number; percent?: true; bottom?: true }
  | { as: 'average'; below?: true; equal?: true }
  | { as: 'same'; unique?: true }
  | { as: 'state'; is: 'empty' | 'filled' | 'error' | 'fine' };
export interface SheetRule {
  areas: Area[];
  /** Index into the book's `ruleLooks`. */
  look?: number;
  stop?: true;
  rule: RuleKind;
}

/** What the rules put on one cell. */
export interface Paint {
  look?: CellLook;
  fill?: string;
  /** From where to where across the cell, 0 to 1. `alone`: the number itself is not shown. */
  bar?: { from: number; to: number; colour: string; negative?: true; alone?: true };
}

interface Facts {
  /** Sorted. */
  numbers: Float64Array;
  mean: number;
  counts?: Map<string, number>;
}
/** Past this many cells a rule is not worked out: it would hold up the page. */
const MOST = 300_000;

const mix = (a: string, b: string, t: number): string => {
  const n = (c: string, i: number): number => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(n(a, i) + (n(b, i) - n(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
};

export class RulePainter {
  private facts = new Map<SheetRule, Facts>();
  private kept = new Map<number, Paint | null>();
  readonly any: boolean;

  constructor(private readonly sheet: SheetCells) {
    this.any = Boolean(sheet.foot?.rules.length);
  }

  private each(rule: SheetRule, on: (kind: number, number: number, words: () => string) => void): void {
    let seen = 0;
    const { sheet } = this;
    for (const area of rule.areas)
      for (const part of sheet.parts) {
        const from = Math.max(area.row, part.from);
        const to = Math.min(area.row + area.rows, part.from + part.rows);
        for (let row = from; row < to; row += 1)
          for (let i = part.at[row - part.from]; i < part.at[row - part.from + 1]; i += 1) {
            const column = part.columns[i];
            if (column < area.column || column >= area.column + area.columns) continue;
            if ((seen += 1) > MOST) return;
            on(part.kinds[i], part.numbers[i], () => sheet.shown({ part, i }));
          }
      }
  }

  private factsOf(rule: SheetRule): Facts {
    let facts = this.facts.get(rule);
    if (!facts) {
      const numbers: number[] = [];
      const counts = rule.rule.as === 'same' ? new Map<string, number>() : undefined;
      let sum = 0;
      this.each(rule, (kind, number, words) => {
        if (kind === KIND.number || kind === KIND.date) {
          numbers.push(number);
          sum += number;
        }
        if (counts && kind !== KIND.empty) {
          const key = words().toLowerCase();
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      });
      facts = { numbers: Float64Array.from(numbers).sort(), mean: numbers.length ? sum / numbers.length : 0, ...(counts ? { counts } : {}) };
      this.facts.set(rule, facts);
    }
    return facts;
  }

  private level(at: Threshold, { numbers }: Facts): number {
    const [low, high] = [numbers[0] ?? 0, numbers[numbers.length - 1] ?? 0];
    switch (at.at) {
      case 'min': return low;
      case 'max': return high;
      case 'percent': return low + ((high - low) * at.value) / 100;
      case 'percentile': {
        const place = ((numbers.length - 1) * at.value) / 100;
        const i = Math.max(0, Math.min(numbers.length - 1, Math.floor(place)));
        return numbers.length ? numbers[i] + ((numbers[i + 1] ?? numbers[i]) - numbers[i]) * (place - i) : 0;
      }
      default: return at.value;
    }
  }

  private fits(rule: SheetRule, kind: number, number: number | null, words: string): boolean {
    const r = rule.rule;
    switch (r.as) {
      case 'compare': {
        if (kind === KIND.empty || kind === KIND.error) return false;
        // A number against a number, words against words; one against the other is only ever "not the same".
        const sides = (o: Operand | undefined): [number, number] | null => (typeof o === 'number' ? (number === null ? null : [number, o]) : o === undefined || number !== null ? null : [words.toLowerCase().localeCompare(o.toLowerCase()), 0]);
        const [a, b] = [sides(r.a), sides(r.b)];
        if (!a) return r.op === 'notEqual';
        const near = Math.abs(a[0] - a[1]) < 1e-12;
        switch (r.op) {
          case 'equal': return near;
          case 'notEqual': return !near;
          case 'greaterThan': return a[0] > a[1];
          case 'greaterThanOrEqual': return a[0] >= a[1];
          case 'lessThan': return a[0] < a[1];
          case 'lessThanOrEqual': return a[0] <= a[1];
          case 'between': return Boolean(b) && a[0] >= Math.min(a[1], b![1]) && a[0] <= Math.max(a[1], b![1]);
          case 'notBetween': return Boolean(b) && (a[0] < Math.min(a[1], b![1]) || a[0] > Math.max(a[1], b![1]));
          default: return false;
        }
      }
      case 'words': {
        const [has, text] = [words.toLowerCase(), r.text.toLowerCase()];
        if (r.how === 'has-not') return !has.includes(text);
        if (kind === KIND.empty) return false;
        return r.how === 'has' ? has.includes(text) : r.how === 'begins' ? has.startsWith(text) : has.endsWith(text);
      }
      case 'state':
        return r.is === 'error' ? kind === KIND.error : r.is === 'fine' ? kind !== KIND.error : (r.is === 'empty') === (kind === KIND.empty || !words.trim());
      case 'same': {
        const count = kind === KIND.empty ? 0 : (this.factsOf(rule).counts?.get(words.toLowerCase()) ?? 0);
        return r.unique ? count === 1 : count > 1;
      }
      case 'top': {
        const { numbers } = this.factsOf(rule);
        if (number === null || !numbers.length) return false;
        const n = Math.max(1, Math.min(numbers.length, r.percent ? Math.floor((numbers.length * r.count) / 100) : r.count));
        return r.bottom ? number <= numbers[n - 1] : number >= numbers[numbers.length - n];
      }
      case 'average': {
        const { mean } = this.factsOf(rule);
        return number !== null && ((r.equal && number === mean) || (r.below ? number < mean : number > mean));
      }
      default: return false;
    }
  }

  at(row: number, column: number): Paint | null {
    if (!this.any) return null;
    const key = row * MOST_COLUMNS + column;
    const known = this.kept.get(key);
    if (known !== undefined) return known;
    const paint: Paint = {};
    let state: { kind: number; number: number | null; words: string } | null = null;
    for (const rule of this.sheet.foot?.rules ?? []) {
      if (!rule.areas.some((a) => inArea(a, row, column))) continue;
      if (!state) {
        const spot = this.sheet.spot(row, column);
        const kind: number = spot ? spot.part.kinds[spot.i] : KIND.empty;
        state = { kind, number: spot && (kind === KIND.number || kind === KIND.date) ? spot.part.numbers[spot.i] : null, words: spot ? this.sheet.shown(spot) : '' };
      }
      const r = rule.rule;
      if (r.as === 'bar') {
        if (state.number === null || paint.bar) continue;
        const facts = this.factsOf(rule);
        // The smallest number has a bar too, unless every one is above nothing: then bars start at nothing.
        let low = this.level(r.from, facts);
        const high = this.level(r.to, facts);
        if (r.from.at === 'min' && low > 0) low = 0;
        if (!(high > low)) continue;
        const share = (n: number): number => Math.max(0, Math.min(1, (n - low) / (high - low)));
        const zero = low < 0 ? share(0) : 0;
        const end = share(state.number);
        paint.bar = { from: Math.min(zero, end), to: Math.max(zero, end), colour: r.colour, ...(state.number < 0 ? { negative: true as const } : {}), ...(r.alone ? { alone: true as const } : {}) };
      } else if (r.as === 'scale') {
        if (state.number === null || paint.fill) continue;
        const facts = this.factsOf(rule);
        const stops = r.stops.map((s) => ({ at: this.level(s.at, facts), colour: s.colour }));
        let i = 0;
        while (i < stops.length - 2 && state.number > stops[i + 1].at) i += 1;
        const [a, b] = [stops[i], stops[i + 1]];
        paint.fill = mix(a.colour, b.colour, b.at > a.at ? Math.max(0, Math.min(1, (state.number - a.at) / (b.at - a.at))) : state.number >= b.at ? 1 : 0);
      } else if (this.fits(rule, state.kind, state.number, state.words)) {
        const look = rule.look === undefined ? undefined : this.sheet.book.head.ruleLooks[rule.look];
        // The first rule that fits wins where two of them say something.
        if (look) paint.look = { ...look, ...paint.look };
        if (rule.stop) break;
      }
    }
    if (this.kept.size > 50_000) this.kept.clear();
    const found = paint.look || paint.fill || paint.bar ? paint : null;
    this.kept.set(key, found);
    return found;
  }
}
