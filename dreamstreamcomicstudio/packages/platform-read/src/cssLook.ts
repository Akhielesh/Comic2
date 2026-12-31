// The few things a book's or a page's own style sheet says that change what the words mean to a reader: slanted, bold,
// struck, raised, centred, hidden, a new page. Everything else in it is the reader's to decide and is not kept.
import { cleanColor, inkColor, isCodeFont, paperColor } from './blocks.js';
import type { Align } from './contract.js';

export interface CssLook {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  shift?: 'up' | 'down' | 'none';
  align?: Align;
  hidden?: boolean;
  /** Starts on a new page. */
  page?: boolean;
  color?: string;
  mark?: string;
  /** Capitals are how it is shown, not how it is written. */
  caps?: boolean;
  /** Spaces and line ends count. */
  keep?: boolean;
  /** A list without its bullets: a contents page, a poem. */
  bare?: boolean;
}

interface Simple {
  tag?: string;
  id?: string;
  classes: string[];
}
interface Rule {
  /** The last one is the element itself; those before it stand somewhere above. */
  path: Simple[];
  weight: number;
  look: CssLook;
}

const MOST_RULES = 5000;

/** What `a: b; c: d` says, or null when it says nothing kept here. */
export const cssLook = (body: string): CssLook | null => {
  const look: CssLook = {};
  let moved = '';
  let small = false;
  let lift = 0;
  for (const part of body.split(';')) {
    const colon = part.indexOf(':');
    if (colon < 1) continue;
    const name = part.slice(0, colon).trim().toLowerCase();
    const value = part.slice(colon + 1).replace(/!important/i, '').trim().toLowerCase();
    switch (name) {
      case 'font-style':
        look.italic = /italic|oblique/.test(value);
        break;
      case 'font-weight':
        look.bold = value === 'bold' || value === 'bolder' || Number(value) >= 600;
        break;
      case 'font':
        if (/\b(?:italic|oblique)\b/.test(value)) look.italic = true;
        if (/\bbold\b/.test(value)) look.bold = true;
        break;
      case 'font-family':
        look.code = isCodeFont(value.split(',')[0]);
        break;
      case 'text-decoration':
      case 'text-decoration-line':
        // A line through or under words also goes through what stands inside them: only "on" is said.
        if (value.includes('underline')) look.underline = true;
        if (value.includes('line-through')) look.strike = true;
        break;
      case 'position':
        moved = value;
        break;
      case 'top':
        lift = /(?:em|ex|px|pt|%)$/.test(value) ? parseFloat(value) : 0;
        break;
      case 'font-size':
        small = /^0?\.\d+r?em$|^[1-8]\d%$|^(?:smaller|x-small|xx-small)$/.test(value);
        break;
      case 'text-align':
        look.align = value === 'center' || value === '-webkit-center' ? 'center' : value === 'right' || value === 'end' ? 'end' : value === 'justify' ? 'justify' : 'start';
        break;
      case 'vertical-align':
        look.shift = value === 'super' || value === 'text-top' || /^[\d.]+(?:em|ex|px|pt|%)$/.test(value) && parseFloat(value) > 0 ? 'up' : value === 'sub' || /^-[\d.]+(?:em|ex|px|pt|%)$/.test(value) ? 'down' : 'none';
        break;
      case 'display':
        look.hidden = value === 'none';
        break;
      case 'visibility':
        if (value === 'hidden') look.hidden = true;
        break;
      case 'page-break-before':
      case 'break-before':
        look.page = /^(?:always|page|left|right|recto|verso)$/.test(value);
        break;
      case 'text-transform':
        look.caps = value === 'uppercase';
        break;
      case 'color': {
        const color = inkColor(value);
        if (color || cleanColor(value)) look.color = color ?? '';
        break;
      }
      case 'background-color':
      case 'background': {
        const color = paperColor(value.split(/\s+/)[0]);
        if (color) look.mark = color;
        break;
      }
      case 'list-style':
      case 'list-style-type':
        look.bare = /\bnone\b/.test(value);
        break;
      case 'white-space':
        look.keep = value.startsWith('pre') || value === 'break-spaces';
    }
  }
  // Raised by hand: smaller letters moved up or down in their line.
  if (moved === 'relative' && small && lift) look.shift = lift < 0 ? 'up' : 'down';
  return Object.keys(look).length ? look : null;
};

/** `p.note`, `#cover`, `.calibre3 span`. Null for what is not understood: a rule is left out rather than guessed at. */
const pathOf = (selector: string): Simple[] | null => {
  const steps = selector.trim().replace(/>/g, ' ').split(/\s+/);
  if (!steps[0] || steps.length > 4) return null;
  const path: Simple[] = [];
  for (const step of steps) {
    const m = /^([a-z][\w-]*|\*)?((?:[.#][\w-]+)*)$/i.exec(step);
    if (!m || !step) return null;
    const simple: Simple = { classes: [] };
    if (m[1] && m[1] !== '*') simple.tag = m[1].toLowerCase();
    for (const piece of m[2].match(/[.#][\w-]+/g) ?? []) piece[0] === '.' ? simple.classes.push(piece.slice(1)) : (simple.id = piece.slice(1));
    path.push(simple);
  }
  return path;
};

export interface CssElement {
  name: string;
  id?: string;
  classes: readonly string[];
}
const fits = (s: Simple, e: CssElement): boolean => (!s.tag || s.tag === e.name) && (!s.id || s.id === e.id) && s.classes.every((c) => e.classes.includes(c));

export class CssSheet {
  private readonly byKey = new Map<string, Rule[]>();
  private count = 0;

  /** Add the rules of one sheet. Those for print and for certain screens are left out. */
  add(css: string): void {
    const text = css.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/<!--|-->/g, ' ');
    let at = 0;
    while (at < text.length && this.count < MOST_RULES) {
      const open = text.indexOf('{', at);
      if (open === -1) return;
      const head = text.slice(at, open).slice(text.slice(at, open).lastIndexOf(';') + 1).trim();
      let depth = 1;
      let end = open + 1;
      while (end < text.length && depth) {
        const c = text[end];
        if (c === '{') depth += 1;
        else if (c === '}') depth -= 1;
        end += 1;
      }
      at = end;
      if (!head || head[0] === '@') continue;
      const look = cssLook(text.slice(open + 1, end - 1));
      if (!look) continue;
      for (const selector of head.split(',')) {
        const path = pathOf(selector);
        if (!path) continue;
        const last = path[path.length - 1];
        const key = last.id ? `#${last.id}` : last.classes.length ? `.${last.classes[0]}` : (last.tag ?? '*');
        const weight = path.reduce((n, s) => n + (s.id ? 1e6 : 0) + s.classes.length * 1e3 + (s.tag ? 1 : 0), 0);
        const rules = this.byKey.get(key);
        const rule = { path, weight: weight + (this.count += 1) / 1e5, look };
        if (rules) rules.push(rule);
        else this.byKey.set(key, [rule]);
      }
    }
  }

  get empty(): boolean {
    return this.count === 0;
  }

  /** What the sheet says of an element; `above` are the elements it stands in, the outermost first. */
  lookOf(element: CssElement, above: readonly CssElement[]): CssLook | null {
    if (!this.count) return null;
    const found: Rule[] = [];
    for (const key of [`#${element.id ?? ''}`, ...element.classes.map((c) => `.${c}`), element.name, '*'])
      for (const rule of this.byKey.get(key) ?? []) {
        if (!fits(rule.path[rule.path.length - 1], element) || found.includes(rule)) continue;
        let i = above.length - 1;
        let step = rule.path.length - 2;
        for (; step >= 0 && i >= 0; i -= 1) if (fits(rule.path[step], above[i])) step -= 1;
        if (step < 0) found.push(rule);
      }
    if (!found.length) return null;
    return Object.assign({}, ...found.sort((a, b) => a.weight - b.weight).map((r) => r.look)) as CssLook;
  }
}
