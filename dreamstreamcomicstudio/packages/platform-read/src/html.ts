// A web page, or a chapter of a book, as blocks. The page comes as a tree (htmlTree.ts for a page, the XML reader for a
// book); this walks it and writes down words and what they mean. No tag, style or script survives.
import { addRun, Budget, cleanAlt, cleanLanguage, cleanLink, directionOf, hasWords, orEmpty, outlineOf, ownText, pagesText, paperColor, PictureShelf, plural, runsText, tick, trimRuns, type PictureLook, type RunLook } from './blocks.js';
import { READ_CAPS, type ReadCaps } from './caps.js';
import type { Align, Block, Pages, ReadText, TableRow, TextRun } from './contract.js';
import { cssLook, CssSheet, type CssElement, type CssLook } from './cssLook.js';
import { decodeWords } from './decode.js';
import { htmlTree } from './htmlTree.js';
import { letters, meaningfulBullet, numberIn } from './listNumbers.js';
import { mathmlText } from './mathText.js';
import { cleanAuthor, cleanTitle } from './officePackage.js';
import { rebuildSvg } from './svgPicture.js';
import { childOf, childrenOf, findNode, textOf, type XmlNode } from './xml.js';

/** Words that stand on their own; everything else goes on in the sentence. */
const BLOCK = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'center', 'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'header', 'hgroup', 'hr', 'html', 'legend', 'li', 'main', 'menu', 'nav', 'ol', 'p', 'pre', 'search', 'section', 'summary', 'table', 'ul', 'caption', 'tbody', 'thead', 'tfoot', 'tr', 'td', 'th', 'optgroup', 'option'
]);
const SILENT = new Set(['script', 'style', 'noscript', 'template', 'head', 'title', 'meta', 'link', 'base', 'select', 'textarea', 'button', 'datalist', 'progress', 'meter', 'col', 'colgroup', 'rp', 'area', 'map', 'param', 'source', 'track', 'annotation']);
/** Tags a browser adds by itself: they are not counted, so the same page gets the same ids whoever read it. */
const UNCOUNTED = new Set(['html', 'head', 'body', 'tbody', 'colgroup']);
const PLAYED: Record<string, string> = { video: 'video', audio: 'sound', iframe: 'embedded page', embed: 'embedded file', object: 'embedded file', canvas: 'live drawing', applet: 'embedded file' };

/** Letters a run of digits, a star or a dagger makes: what a note's sign looks like. */
const NOTE_SIGN = /^[\s\u00a0]*[[(]?(?:\d{1,4}|[*†‡§¶]{1,3}|[a-z]|[ivxl]{1,6})[\])]?[\s\u00a0]*$/i;

export interface HtmlHost {
  budget: Budget;
  shelf: PictureShelf;
  /** Ids of this page's blocks start with it: "12." for the twelfth part of a book. */
  prefix: string;
  /** What this page is called when something points into it: a file's path in a book. */
  page: string;
  /** Where things with a name are: "page#name" to a block. Shared by all pages of a book. */
  anchors: Map<string, string>;
  /** Links into a page, to be settled when all are read. */
  pending: Map<TextRun, string>;
  /** Signs that lead to a note, with what they point at. */
  noted: { run: TextRun; to: string }[];
  notes: Pages['notes'];
  /** A picture's bytes by its address; 'web' when it is somewhere else, null when it is not there. */
  picture(src: string): { key: string; bytes(): Uint8Array } | 'web' | null;
  /** An address inside the file as "page#name"; null for one that leads out of it. */
  inside(href: string): string | null;
  sheet: CssSheet;
  /** A chapter of a book: its contents list and side notes belong to it. */
  book: boolean;
  /** How many of what was left out. */
  left: Map<string, number>;
  languages: Map<string, number>;
}

interface ListState {
  ordered: boolean;
  type?: string;
  next: number;
  by: number;
  bare: boolean;
}
interface State {
  look: RunLook;
  caps?: boolean;
  keep?: boolean;
  align?: Align;
  direction?: 'ltr' | 'rtl';
  quote?: boolean;
  indent: number;
  lists: readonly ListState[];
  item?: { taken: boolean; mark?: string; ordered: boolean };
  /** The address or the place words here lead to. */
  link?: string;
  to?: string;
  asNote?: boolean;
  heading?: number;
  language?: string;
  code?: boolean;
  above: readonly CssElement[];
}
/** A paragraph on its way. */
interface Para {
  id: string;
  runs: TextRun[];
  state: State;
  after: Block[];
}

class HtmlWriter {
  out: Block[] = [];
  private para: Para | null = null;
  private count = 0;
  /** The element the words that follow stand in, and the last one that gave a name. */
  private start = 0;
  private last = 0;
  private readonly used = new Set<string>();
  private names = new Set<string>();
  readonly headings: { title: string; level: number; block: string }[] = [];
  private inTable = 0;

  constructor(private readonly host: HtmlHost) {}

  // ── Ids and names ───────────────────────────────────────────────────────────────────────────────────────────────────

  private nextId(at = this.count): string {
    this.last = at;
    const base = `${this.host.prefix}${at}`;
    let id = base;
    for (let n = 1; this.used.has(id); n += 1) id = `${base}.${n}`;
    this.used.add(id);
    for (const name of this.names) this.host.anchors.set(name, id);
    this.names.clear();
    return id;
  }
  private name(name: string | undefined): void {
    if (!name) return;
    const key = `${this.host.page}#${name}`;
    if (this.host.anchors.has(key)) return;
    if (this.para) this.host.anchors.set(key, this.para.id);
    else this.names.add(key);
  }
  /** Names at the end of a page point at the last thing in it. */
  finish(): void {
    this.flush();
    const last = this.out[this.out.length - 1];
    if (last) for (const name of this.names) this.host.anchors.set(name, last.id);
    this.names.clear();
  }

  // ── Paragraphs ──────────────────────────────────────────────────────────────────────────────────────────────────────

  private open(state: State): Para {
    // Named after the element it stands in, unless something in there was named before it.
    if (!this.para) this.para = { id: this.nextId(this.last > this.start ? this.count : this.start), runs: [], state, after: [] };
    return this.para;
  }
  private push(block: Block): void {
    this.host.budget.block();
    this.out.push(block);
  }
  private flush(): void {
    const para = this.para;
    this.para = null;
    if (!para) return;
    const { state, runs, after, id } = para;
    trimRuns(runs);
    // A space before the end of a line is not there on a page.
    for (const run of runs) run.text = run.text.replace(/(?<! ) +\n/g, '\n');
    // "Left to right" is said only where the letters alone would say something else.
    const base = state.direction === 'rtl' || (state.direction && directionOf(runsText(runs)) === 'rtl') ? { direction: state.direction } : {};
    const align = state.align && state.align !== 'start' && state.align !== 'justify' ? { align: state.align } : {};
    if (runsText(runs).trim() || runs.some((r) => r.note)) {
      if (state.heading) {
        const level = state.heading as 1 | 2 | 3 | 4 | 5 | 6;
        for (const run of runs) {
          delete run.bold;
          delete run.color;
        }
        this.push({ id, ...base, as: 'heading', level, runs, ...align });
        if (!this.inTable) this.headings.push({ title: runsText(runs), level, block: id });
      } else if (state.item && !state.item.taken) {
        state.item.taken = true;
        this.push({ id, ...base, as: 'item', depth: Math.max(0, state.lists.length - 1), ordered: state.item.ordered, ...tick(state.item.mark, runs), runs });
      } else if (state.quote && !state.lists.length) this.push({ id, ...base, as: 'quote', runs });
      else this.push({ id, ...base, as: 'text', runs, ...align, ...(state.indent + state.lists.length ? { indent: Math.min(8, state.indent + state.lists.length) } : {}) });
    } else this.used.delete(id);
    for (const block of after) this.push(block);
  }

  private words(text: string, state: State): void {
    let words = state.keep ? text.replace(/\r\n?/g, '\n') : text.replace(/[ \t\r\n\f]+/g, ' ');
    if (!state.keep) {
      const runs = this.para?.runs;
      const last = runs?.length ? runs[runs.length - 1].text : '';
      if (!last || /[ \n\t]$/.test(last)) words = words.replace(/^ /, '');
    }
    words = words.replace(/[\u00ad\u200b\ufeff]/g, '');
    if (!words) return;
    const para = this.open(state);
    // A sheet that is so large that nobody reads on is cut, not refused.
    const text2 = this.host.budget.words(state.caps ? words.toLocaleUpperCase() : words);
    if (state.language) this.host.languages.set(state.language, (this.host.languages.get(state.language) ?? 0) + text2.length);
    const linked = Boolean(state.link || state.to);
    const { underline, color, ...rest } = state.look;
    const look: RunLook = { ...rest, ...(underline && !linked ? { underline } : {}), ...(color && !linked ? { color } : {}), ...(state.link ? { link: state.link } : state.to ? { to: state.to } : {}) };
    addRun(para.runs, text2, look);
    if (state.to) {
      this.host.pending.set(para.runs[para.runs.length - 1], state.to);
    }
  }

  // ── The walk ────────────────────────────────────────────────────────────────────────────────────────────────────────

  walk(node: XmlNode, state: State): void {
    for (const child of node.children) {
      if (typeof child === 'string') this.words(child, state);
      else this.element(child, state);
    }
  }

  private element(node: XmlNode, outer: State): void {
    const name = node.name.toLowerCase();
    if (!UNCOUNTED.has(name)) this.count += 1;
    if (SILENT.has(name)) return;
    const { attrs } = node;
    const kind = attrs['epub:type'] ?? '';
    const role = attrs.role ?? '';
    const element: CssElement = { name, id: attrs.id, classes: (attrs.class ?? '').split(/\s+/).filter(Boolean) };
    const css: CssLook = { ...(this.host.sheet.lookOf(element, outer.above) ?? {}), ...(attrs.style ? (cssLook(attrs.style) ?? {}) : {}) };

    // A kept page runs no scripts, so what its style sheet hides until one opens it (a fold, a tab) is shown: the person sees
    // every word the assistant is given. A book has no such parts, and what an element hides of itself stays hidden.
    if (this.hides(attrs, css) || (attrs['aria-hidden'] === 'true' && name !== 'img' && name !== 'svg')) {
      // What is hidden is not shown, and a link to it still has to lead somewhere.
      this.name(attrs.id);
      return;
    }
    // The number of the printed page this comes from: not a word of the book.
    if (/\bpagebreak\b/.test(kind) || role === 'doc-pagebreak') return this.name(attrs.id);
    if (!this.host.book && (name === 'nav' || (name === 'aside' && !/note|reference/i.test(`${role} ${attrs.id ?? ''} ${attrs.class ?? ''}`)) || role === 'navigation' || role === 'complementary' || role === 'search')) {
      if (textOf(node).trim()) this.leave('menus and side columns');
      return;
    }

    const isBlock = BLOCK.has(name);
    if (isBlock) {
      this.flush();
      this.start = this.count;
    }
    this.name(attrs.id);
    if (name === 'a') this.name(attrs.name);

    if (name === 'aside' && this.host.book && (/\b(?:foot|end|rear)?notes?\b/.test(kind) || /^doc-(?:foot|end)note$/.test(role)) && attrs.id) return this.sideNote(node, outer, attrs.id);
    if (css.page && isBlock && this.out.length && this.out[this.out.length - 1].as !== 'page' && !this.inTable) this.push({ id: this.nextId(), as: 'page' });

    const state: State = {
      ...outer,
      above: outer.above.length < 24 && !this.host.sheet.empty ? [...outer.above, element] : outer.above,
      look: this.lookOf(name, css, outer.look, isBlock),
      ...(css.caps !== undefined ? { caps: css.caps } : {}),
      ...(css.keep !== undefined ? { keep: css.keep } : {}),
      ...(css.align ? { align: css.align } : attrs.align && isBlock ? { align: cssLook(`text-align:${attrs.align}`)?.align } : name === 'center' ? { align: 'center' as const } : {}),
      ...(attrs.dir === 'rtl' || attrs.dir === 'ltr' ? { direction: attrs.dir } : {}),
      ...(attrs.lang ?? attrs['xml:lang'] ? { language: cleanLanguage(attrs.lang ?? attrs['xml:lang']) ?? outer.language } : {})
    };

    switch (name) {
      case 'br': {
        const runs = this.para?.runs;
        const before = runs?.length ? runs[runs.length - 1].text : '';
        // Two in a row are the end of a paragraph, made by hand.
        if (/\n *$/.test(before) && !state.keep) this.flush();
        else if (before) addRun((this.para as Para).runs, '\n', { ...state.look });
        return;
      }
      case 'wbr':
        return;
      case 'hr':
        return this.push({ id: this.nextId(), as: 'rule' });
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6':
        this.walk(node, { ...state, heading: Number(name[1]) });
        return this.flush();
      case 'a':
        return this.link(node, state, kind, role);
      case 'img':
      case 'image':
        return this.picture(attrs.src ?? attrs.href ?? attrs['xlink:href'], attrs.alt, attrs.width, attrs.height, state);
      case 'svg':
        return this.drawing(node, state);
      case 'math': {
        const text = this.host.budget.words(mathmlText(node) || (attrs.alttext ?? '').trim());
        if (!text) return;
        if (attrs.display === 'block' && !hasWords(this.para?.runs)) {
          this.flush();
          return this.push({ id: this.nextId(), as: 'formula', text });
        }
        addRun(this.open(state).runs, text, state.look);
        return;
      }
      case 'ruby':
        return this.ruby(node, state);
      case 'q':
        this.words('\u201c', state);
        this.walk(node, state);
        return this.words('\u201d', state);
      case 'ul':
      case 'ol':
      case 'menu':
      case 'dir': {
        const ordered = name === 'ol';
        const by = ordered && attrs.reversed !== undefined ? -1 : 1;
        const items = childrenOf(node, 'li').length;
        const start = Number(attrs.start);
        const list: ListState = { ordered, type: attrs.type, by, next: ordered && attrs.start && Number.isFinite(start) ? Math.trunc(start) : by < 0 ? items : 1, bare: Boolean(css.bare) };
        this.walk(node, { ...state, item: undefined, lists: [...state.lists, list] });
        return this.flush();
      }
      case 'li': {
        const list = state.lists[state.lists.length - 1];
        const value = Number(attrs.value);
        if (list?.ordered && attrs.value && Number.isFinite(value)) list.next = Math.trunc(value);
        const n = list?.next ?? 1;
        if (list) list.next += list.by;
        const type = attrs.type ?? list?.type;
        const mark = !list?.ordered || list.bare ? undefined : `${n < 1 ? n : type === 'a' ? letters(n) : type === 'A' ? letters(n, 'A') : type === 'i' ? numberIn(n, 'lowerRoman') : type === 'I' ? numberIn(n, 'upperRoman') : n}.`;
        const lists = state.lists.length ? state.lists : [{ ordered: false, next: 1, by: 1, bare: false }];
        // Without its bullets it is only set in, unless each line has a box to tick.
        if (list?.bare && !childrenOf(node).some((c) => c.name === 'input' || childOf(c, 'input'))) this.walk(node, { ...state, lists: state.lists.slice(0, -1), indent: state.indent + state.lists.length - 1, item: undefined });
        else {
          const item = { taken: false, ordered: Boolean(list?.ordered), ...(mark ? { mark } : {}) };
          this.walk(node, { ...state, lists, item });
          this.flush();
          // An empty line of a list keeps its number, and a list inside it its place.
          if (item.ordered && !item.taken && !childrenOf(node).length) this.push({ id: this.nextId(), as: 'item', depth: Math.max(0, lists.length - 1), ...item, runs: [] });
        }
        return this.flush();
      }
      case 'dt':
        this.walk(node, { ...state, look: { ...state.look, bold: true } });
        return this.flush();
      case 'dd':
        this.walk(node, { ...state, indent: state.indent + 1 });
        return this.flush();
      case 'summary':
      case 'legend':
        this.walk(node, { ...state, look: { ...state.look, bold: true } });
        return this.flush();
      case 'blockquote':
        this.walk(node, { ...state, quote: true });
        return this.flush();
      case 'pre':
        return this.pre(node, state);
      case 'table':
        return this.table(node, state);
      case 'figure':
        return this.figure(node, state);
      case 'input':
        if (/^(?:checkbox|radio)$/i.test(attrs.type ?? '')) this.checkbox(attrs.checked !== undefined, state);
        return;
      case 'video':
      case 'audio':
      case 'iframe':
      case 'embed':
      case 'object':
      case 'canvas':
      case 'applet':
        this.leave(PLAYED[name]);
        // What it holds is for whoever cannot play it.
        if (name === 'object') this.walk(node, state);
        return;
      default:
        this.walk(node, state);
        if (isBlock) this.flush();
    }
  }

  private hides(attrs: XmlNode['attrs'], css: CssLook): boolean {
    return attrs.hidden !== undefined || Boolean(css.hidden && (this.host.book || attrs.style));
  }
  /** The look of a row or a cell. */
  private cssOf({ name, attrs }: XmlNode): CssLook {
    return { ...(this.host.sheet.lookOf({ name, id: attrs.id, classes: (attrs.class ?? '').split(/\s+/) }, []) ?? {}), ...(cssLook(attrs.style ?? '') ?? {}) };
  }

  private lookOf(name: string, css: CssLook, outer: RunLook, isBlock: boolean): RunLook {
    const look: RunLook = { ...outer };
    if (name === 'b' || name === 'strong') look.bold = true;
    else if (name === 'i' || name === 'em' || name === 'cite' || name === 'dfn' || name === 'var') look.italic = true;
    else if (name === 'u' || name === 'ins') look.underline = true;
    else if (name === 's' || name === 'strike' || name === 'del') look.strike = true;
    else if (name === 'code' || name === 'kbd' || name === 'samp' || name === 'tt') look.code = true;
    else if (name === 'sup') look.shift = 'up';
    else if (name === 'sub') look.shift = 'down';
    else if (name === 'mark') look.mark = '#fff3a3';
    const set = (key: 'bold' | 'italic', on: boolean | undefined): void => {
      if (on) look[key] = true;
      else if (on === false) delete look[key];
    };
    set('bold', css.bold);
    set('italic', css.italic);
    if (css.underline) look.underline = true;
    if (css.strike) look.strike = true;
    if (css.code && !isBlock) look.code = true;
    if ((css.shift === 'up' || css.shift === 'down') && !isBlock) look.shift = css.shift;
    if (css.color === '') delete look.color;
    else if (css.color) look.color = css.color;
    if (css.mark && !isBlock) look.mark = css.mark;
    return look;
  }

  private leave(what: string): void {
    this.host.left.set(what, (this.host.left.get(what) ?? 0) + 1);
  }

  // ── Links and notes ─────────────────────────────────────────────────────────────────────────────────────────────────

  private link(node: XmlNode, state: State, kind: string, role: string): void {
    const href = node.attrs.href ?? node.attrs['xlink:href'];
    if (!href) return this.walk(node, state);
    const outside = cleanLink(href);
    if (outside) return this.walk(node, { ...state, link: outside, to: undefined });
    const to = this.host.inside(href.trim());
    if (!to) return this.walk(node, { ...state, link: undefined, to: undefined });
    const sign = textOf(node);
    const says = /\bnoteref\b/.test(kind) || role === 'doc-noteref';
    // At the start of a paragraph it is the note's own number, and leads back.
    const back = !says && (state.asNote || !hasWords(this.para?.runs));
    const raised = state.look.shift === 'up' || Boolean(findNode(node, 'sup'));
    if (!back && (says || raised || /^[\s\u00a0]*\[\d{1,4}\][\s\u00a0]*$/.test(sign)) && to.includes('#') && !to.endsWith('#') && NOTE_SIGN.test(sign) && !/backlink/.test(`${kind}${role}${node.attrs.class ?? ''}`)) {
      const run: TextRun = { text: sign.trim().replace(/^[[(]|[\])]$/g, ''), shift: 'up' };
      this.open(state).runs.push(run);
      this.count += childrenDeep(node);
      this.host.noted.push({ run, to });
      return;
    }
    this.walk(node, { ...state, link: undefined, to });
  }

  /** A note written beside the text: kept as a note, not in the middle of the page. */
  private sideNote(node: XmlNode, state: State, id: string): void {
    const [out, names] = [this.out, this.names];
    this.out = [];
    this.names = new Set();
    this.walk(node, { ...state, lists: [], item: undefined, quote: false, indent: 0, asNote: true });
    this.flush();
    this.host.notes[`${this.host.page}#${id}`] = this.out;
    this.out = out;
    names.delete(`${this.host.page}#${id}`);
    this.names = names;
  }

  private ruby(node: XmlNode, state: State): void {
    let under: XmlNode['children'] = [];
    const settle = (over?: string): void => {
      const words = under.map((c) => (typeof c === 'string' ? c : textOf(c))).join('').replace(/\s+/g, ' ');
      under = [];
      if (!words.trim()) return;
      if (over) addRun(this.open(state).runs, words, { ...state.look, over });
      else this.words(words, state);
    };
    const bases: string[] = [];
    for (const child of node.children) {
      if (typeof child === 'string') under.push(child);
      else if (child.name === 'rt') settle(bases.length ? undefined : textOf(child).trim());
      else if (child.name === 'rtc' || child.name === 'rp') continue;
      else under.push(child);
    }
    settle();
    this.count += childrenDeep(node);
  }

  private checkbox(on: boolean, state: State): void {
    const sign = on ? '\u2611' : '\u2610';
    if (state.item && !state.item.taken && !state.item.ordered && !hasWords(this.para?.runs)) state.item.mark = meaningfulBullet(sign);
    else this.words(`${sign} `, state);
  }

  // ── Things that stand on their own ──────────────────────────────────────────────────────────────────────────────────

  private pre(node: XmlNode, state: State): void {
    const code = childOf(node, 'code');
    const said = `${node.attrs.class ?? ''} ${code?.attrs.class ?? ''} ${node.attrs['data-lang'] ?? node.attrs['data-language'] ?? ''}`;
    const language = /\b(?:lang(?:uage)?|highlight(?:-source)?|brush:?)[-: ]([a-z0-9+#]+)/i.exec(said)?.[1]?.toLowerCase();
    const lines = (n: XmlNode): string => n.children.map((c) => (typeof c === 'string' ? c : c.name === 'br' ? '\n' : SILENT.has(c.name) ? '' : lines(c) + (c.name === 'div' || c.name === 'p' ? '\n' : ''))).join('');
    const text = this.host.budget.words(lines(node).replace(/\r\n?/g, '\n').replace(/^\n/, '').trimEnd());
    this.count += childrenDeep(node);
    if (text.trim()) this.push({ id: this.nextId(), as: 'code', text, ...(language && language !== 'text' && language !== 'plaintext' ? { language } : {}), ...(state.direction ? { direction: state.direction } : {}) });
  }

  private picture(src: string | undefined, rawAlt: string | undefined, w: string | undefined, h: string | undefined, state: State): void {
    const alt = cleanAlt(rawAlt);
    if (!src) return;
    const found = this.host.picture(src.trim());
    if (found === 'web') {
      this.leave('picture from the web');
      if (alt && alt.length > 3) this.stand({ id: '', as: 'missing', what: `A picture kept on the web (${alt})` });
      return;
    }
    const look: PictureLook | null = found ? this.host.shelf.add(found.key, found.bytes) : null;
    if (!found || !look) {
      if (!found && !this.host.book) this.leave('picture that did not come with the page');
      if (alt) this.stand({ id: '', as: 'missing', what: `A picture (${alt})` });
      return;
    }
    const [width, height] = this.size(w, h, look);
    // A letter drawn as a picture, a small sign in a sentence: its words stand in for it.
    const busy = hasWords(this.para?.runs);
    if (alt && alt.length <= 40 && height && height <= 40 && busy) return this.words(alt, state);
    this.stand({ id: '', as: 'picture', picture: found.key, ...(alt ? { alt } : {}), ...(width && height ? { width, height } : {}) });
  }
  private size(w: string | undefined, h: string | undefined, look: PictureLook): [number | undefined, number | undefined] {
    const px = (raw: string | undefined): number | undefined => (raw && /^\s*\d+(?:\.\d+)?(?:px)?\s*$/.test(raw) ? Math.round(parseFloat(raw)) || undefined : undefined);
    const [width, height] = [px(w), px(h)];
    if (width && height) return [width, height];
    if (!look.width || !look.height) return [undefined, undefined];
    if (width) return [width, Math.round((width * look.height) / look.width)];
    if (height) return [Math.round((height * look.width) / look.height), height];
    return [look.width, look.height];
  }
  /** Before the paragraph when it has no words yet, after it otherwise: a sentence is never cut in two. */
  private stand(block: Block): void {
    const own = { ...block, id: this.nextId() };
    if (this.para && hasWords(this.para.runs)) this.para.after.push(own);
    else this.push(own);
  }

  private drawing(node: XmlNode, state: State): void {
    const inside = childrenDeep(node);
    this.count += inside;
    const drawn = rebuildSvg(node);
    // A cover is often one picture in a drawing's clothes.
    const image = drawn ? undefined : findNode(node, 'image');
    const src = image && (image.attrs.href ?? image.attrs['xlink:href']);
    if (src) {
      return this.picture(src, textOf(childOf(node, 'title')) || node.attrs['aria-label'], undefined, undefined, state);
    }
    if (!this.host.book && node.attrs['aria-hidden'] === 'true') return;
    // A sign the size of a letter says nothing to a reader without its page.
    if (!drawn || ((drawn.height ?? 100) <= 32 && !drawn.title)) return;
    const key = `drawing-${this.host.prefix}${this.count}.svg`;
    this.host.shelf.put(key, new TextEncoder().encode(drawn.svg), { mime: 'image/svg+xml', width: drawn.width, height: drawn.height });
    const alt = node.attrs['aria-label'] ?? drawn.title;
    this.stand({ id: '', as: 'picture', picture: key, ...(alt ? { alt } : {}), ...(drawn.width && drawn.height ? { width: Math.round(drawn.width), height: Math.round(drawn.height) } : {}) });
  }

  private figure(node: XmlNode, state: State): void {
    const captions: TextRun[] = [];
    const from = this.out.length;
    for (const child of node.children) {
      if (typeof child !== 'string' && child.name === 'figcaption') {
        const main = this.out;
        this.out = [];
        this.element(child, { ...state, item: undefined, align: undefined });
        this.flush();
        for (const b of this.out) if ('runs' in b) captions.push(...(captions.length ? [{ text: ' ' }] : []), ...b.runs);
        this.out = main;
      } else if (typeof child === 'string') this.words(child, state);
      else this.element(child, state);
    }
    this.flush();
    if (!captions.length) return;
    for (let i = this.out.length - 1; i >= from; i -= 1) {
      const b = this.out[i];
      if ((b.as === 'picture' || b.as === 'table') && !b.caption) {
        b.caption = captions;
        return;
      }
    }
    this.push({ id: this.nextId(), as: 'text', runs: captions, align: 'center' });
  }

  private table(node: XmlNode, state: State): void {
    const rows: { node: XmlNode; head: boolean }[] = [];
    const take = (parent: XmlNode, head: boolean): void => {
      for (const child of childrenOf(parent)) {
        if (this.hides(child.attrs, this.cssOf(child))) continue;
        if (child.name === 'tr') rows.push({ node: child, head });
        else if (child.name === 'thead' || child.name === 'tbody' || child.name === 'tfoot') take(child, child.name === 'thead');
      }
    };
    take(node, false);
    const cellsOf = (row: XmlNode): XmlNode[] => childrenOf(row).filter((c) => (c.name === 'td' || c.name === 'th') && !this.hides(c.attrs, this.cssOf(c)));
    // One column is a frame around ordinary text, and so is a table that says it is only there for its looks.
    if (/^(?:presentation|none)$/.test(node.attrs.role ?? '') || rows.every((r) => cellsOf(r.node).length <= 1)) {
      this.walk(node, state);
      return this.flush();
    }
    const id = this.nextId();
    const clean: State = { ...state, lists: [], item: undefined, quote: false, indent: 0, heading: undefined };
    let caption: TextRun[] | undefined;
    const captured = (cell: XmlNode, how: State): Block[] => {
      const main = this.out;
      this.out = [];
      this.element(cell, how);
      this.flush();
      const blocks = this.out;
      this.out = main;
      return blocks;
    };
    this.inTable += 1;
    const said = childOf(node, 'caption');
    if (said) caption = captured(said, clean).flatMap((b, i) => ('runs' in b ? [...(i ? [{ text: ' ' }] : []), ...b.runs] : []));
    const made: TableRow[] = [];
    for (const { node: row, head } of rows) {
      this.count += 1;
      const cells = cellsOf(row);
      const isHead = head || (cells.length > 1 && cells.every((c) => c.name === 'th'));
      const out: TableRow['cells'] = [];
      for (const cell of cells) {
        this.host.budget.cell();
        const css = this.cssOf(cell);
        const fill = paperColor(cell.attrs.bgcolor) ?? css.mark;
        const [across, down] = [Number(cell.attrs.colspan), Number(cell.attrs.rowspan)];
        const blocks = captured(cell, cell.name === 'th' && !isHead ? { ...clean, look: { ...clean.look, bold: true } } : clean);
        out.push({ blocks, ...(across > 1 ? { across: Math.min(200, Math.trunc(across)) } : {}), ...(down > 1 ? { down: Math.min(5000, Math.trunc(down)) } : {}), ...(fill ? { fill } : {}) });
      }
      if (out.length) made.push({ ...(isHead ? { head: true } : {}), cells: out });
    }
    this.inTable -= 1;
    if (made.some((r) => r.cells.some((c) => c.blocks.length))) this.push({ id, as: 'table', rows: made, ...(caption?.length ? { caption } : {}) });
  }
}

const childrenDeep = (node: XmlNode): number => {
  let n = 0;
  for (const child of childrenOf(node)) n += 1 + childrenDeep(child);
  return n;
};

const FIRST: State = { look: {}, indent: 0, lists: [], above: [] };

export interface HtmlRead {
  blocks: Block[];
  headings: { title: string; level: number; block: string }[];
}
/** Walk one page. Links into the file and note signs are left in `host` for whoever knows the whole file (`settleLinks`). */
export const htmlBlocks = (root: XmlNode, host: HtmlHost): HtmlRead => {
  const writer = new HtmlWriter(host);
  const language = cleanLanguage(root.attrs.lang ?? root.attrs['xml:lang']);
  const holder: XmlNode = { name: '', full: '', attrs: {}, children: [root] };
  writer.walk(holder, { ...FIRST, ...(language ? { language } : {}), ...(root.attrs.dir === 'rtl' ? { direction: 'rtl' as const } : {}) });
  writer.finish();
  return { blocks: writer.out, headings: writer.headings };
};

/** How much of what follows a note's name still belongs to it. */
const NOTE_BLOCKS = 6;
/**
 * Now that every page is read: links lead to blocks, and a sign that leads to a note carries the note. `order` is every
 * block of the file in reading order.
 */
export const settleLinks = (host: HtmlHost, order: readonly Block[]): void => {
  const at = new Map(order.map((b, i) => [b.id, i]));
  // In a book a name that is not there still says which page was meant.
  const find = (to: string): string | undefined => host.anchors.get(to) ?? (host.book ? host.anchors.get(`${to.slice(0, to.indexOf('#'))}#`) : undefined);
  const targets = new Set(host.noted.map((n) => host.anchors.get(n.to)).filter((id): id is string => id !== undefined));
  for (const { run, to } of host.noted) {
    const known = host.notes[to];
    const block = host.anchors.get(to);
    if (!known?.length && block !== undefined) {
      const from = at.get(block);
      if (from !== undefined) {
        const note: Block[] = [];
        for (let i = from; i < order.length && note.length < NOTE_BLOCKS; i += 1) {
          const b = order[i];
          if (i > from && (targets.has(b.id) || b.as === 'heading' || b.as === 'page' || b.as === 'rule' || b.as === 'item')) break;
          // A sign that leads to a heading or to a whole table is a link like any other.
          if (b.as === 'heading' || b.as === 'table') break;
          note.push(b);
        }
        if (note.length) host.notes[to] = note;
      }
    }
    if (host.notes[to]?.length) {
      run.note = to;
      if (block !== undefined) run.to = block;
    } else {
      const place = find(to);
      if (place) run.to = place;
    }
  }
  for (const [run, to] of host.pending) {
    const place = find(to);
    if (place) run.to = place;
    else delete run.to;
  }
  const signs = new Map<string, string>();
  for (const { run, to } of host.noted) if (!signs.has(to)) signs.set(to, run.text.replace(/[\s[\]().:]/g, ''));
  for (const [key, sign] of signs) if (host.notes[key]) host.notes[key] = bareNote(host.notes[key], sign);
};

const isSpace = (s: string): boolean => !s.trim();
/** A note without its own number and without the way back to where it was asked for: both belong to the page it stood on. */
const bareNote = (blocks: readonly Block[], sign: string): Block[] =>
  blocks.flatMap((block, at): Block[] => {
    if (!('runs' in block)) return [block];
    let runs = block.runs.filter((r) => !(r.to && /^[\s\u00a0]*[\u21a9\u2191\u23ce\u21b5\u21d1\u2190^][\s\ufe0e\ufe0f\u00a0]*$/.test(r.text))).map((r) => ({ ...r }));
    if (at === 0) {
      const first = runs.findIndex((r) => !isSpace(r.text));
      if (first >= 0 && (runs[first].to || runs[first].shift === 'up') && NOTE_SIGN.test(runs[first].text)) {
        runs = runs.slice(first + 1);
        if (runs[0]) runs[0].text = runs[0].text.replace(/^[\s.):\]]+/, '');
      } else if (first >= 0 && sign) {
        // Typed in front of it by hand: "1. ", "[1] ", "* ".
        const typed = /^[\s\u00a0]*[[(]?([^\s.):\]]{1,5})(?:[.):\]]+[\s\u00a0]+|(?<=[*\u2020\u2021\u00a7])[\s\u00a0]*)/.exec(runs[first].text);
        if (typed?.[1] === sign) runs[first].text = runs[first].text.slice(typed[0].length);
      }
    }
    trimRuns(runs);
    if (!runs.length) return [];
    return [block.as === 'item' ? { id: block.id, as: 'text', runs } : { ...block, runs }];
  });

/** Bytes of a picture written into the page itself (`data:image/png;base64,…`). */
const written = (src: string): Uint8Array | null => {
  const m = /^data:image\/[\w.+-]+((?:;[\w=-]+)*),/i.exec(src);
  if (!m) return null;
  const body = src.slice(m[0].length);
  try {
    const text = /;base64/i.test(m[1]) ? atob(decodeURIComponent(body).replace(/\s+/g, '')) : decodeURIComponent(body);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
};

const newHost = (caps: ReadCaps, prefix = ''): HtmlHost => {
  let pictures = 0;
  const known = new Map<string, string>();
  return {
    budget: new Budget(caps),
    shelf: new PictureShelf(caps),
    prefix,
    page: '',
    anchors: new Map(),
    pending: new Map(),
    noted: [],
    notes: {},
    picture(src) {
      if (/^(?:https?:)?\/\//i.test(src)) return 'web';
      if (!/^data:/i.test(src)) return null;
      let key = known.get(src);
      if (!key) known.set(src, (key = `picture-${(pictures += 1)}`));
      return { key, bytes: () => written(src) ?? new Uint8Array(0) };
    },
    inside: (href) => (href.startsWith('#') ? href : null),
    sheet: new CssSheet(),
    book: false,
    left: new Map(),
    languages: new Map()
  };
};

/** What was left out, in words. */
export const leftWords = (left: ReadonlyMap<string, number>): string[] =>
  [...left].map(([what, n]) => (what === 'menus and side columns' ? what : what === 'sound' ? plural(n, 'sound') : what === 'picture from the web' ? plural(n, what, 'pictures from the web') : what === 'picture that did not come with the page' ? plural(n, what, 'pictures that did not come with the page') : plural(n, what)));

/** The part of a saved page somebody came for: the one main part or article that holds most of its words. */
const mainOf = (root: XmlNode): XmlNode => {
  const found: { node: XmlNode; n: number }[] = [];
  const size = (node: XmlNode, inArticle: boolean, silent: boolean): number => {
    let n = 0;
    for (const c of node.children) {
      if (typeof c === 'string') {
        n += c.trim().length;
        continue;
      }
      const at = !inArticle && (c.name === 'main' || c.name === 'article' || c.attrs.role === 'main') ? found.push({ node: c, n: 0 }) - 1 : -1;
      const quiet = silent || SILENT.has(c.name);
      const own = size(c, inArticle || c.name === 'article', quiet);
      if (at >= 0) found[at].n = own;
      if (!quiet) n += own;
    }
    return n;
  };
  const all = size(root, false, false);
  const best = found.filter(({ n }) => n > 200 && n > all * 0.4);
  return best.length ? best.reduce((a, b) => (b.n > a.n || (b.n >= a.n * 0.9 && b.node.name === 'article') ? b : a)).node : root;
};

/** A web page kept as a file. `parse`: for whoever changes something in the page's tree before it is read. */
export const readHtml = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS, parse?: (html: string) => XmlNode): Pages => {
  const html = decodeWords(bytes).text.replace(/^\ufeff/, '');
  const root = parse ? parse(html) : htmlTree(html, caps);
  const host = newHost(caps);
  const head = findNode({ name: '', full: '', attrs: {}, children: [root] }, 'head') ?? root;
  const sheets = (node: XmlNode): void => {
    for (const child of childrenOf(node)) {
      if (child.name === 'style' && !/\bprint\b/.test(child.attrs.media ?? '')) host.sheet.add(textOf(child));
      else sheets(child);
    }
  };
  sheets(root);
  const main = mainOf(root);
  if (main !== root) host.left.set('menus and side columns', 1);
  const { blocks, headings } = htmlBlocks(main === root ? root : { ...main, attrs: { ...main.attrs, lang: main.attrs.lang ?? root.attrs.lang, dir: main.attrs.dir ?? root.attrs.dir } }, host);
  const first = blocks[0];
  if (first) host.anchors.set('#', first.id).set('#top', host.anchors.get('#top') ?? first.id);
  settleLinks(host, blocks);
  const meta = (name: string): string | undefined => childrenOf(head, 'meta').find((m) => (m.attrs.name ?? m.attrs.property ?? '').toLowerCase() === name)?.attrs.content;
  const title = cleanTitle(textOf(findNode(head, 'title')));
  const author = cleanAuthor(meta('author'));
  const language = cleanLanguage(root.attrs.lang ?? root.attrs['xml:lang']) ?? [...host.languages].sort((a, b) => b[1] - a[1])[0]?.[0];
  const direction = root.attrs.dir === 'rtl' ? 'rtl' : directionOf(blocks.slice(0, 200).map(ownText).join(' '));
  return orEmpty({
    ...(title ? { title } : {}),
    ...(author ? { author } : {}),
    ...(language ? { language } : {}),
    ...(direction ? { direction } : {}),
    chapters: [{ id: '1', title: title ?? '', blocks }],
    outline: outlineOf(headings),
    notes: host.notes,
    pictures: host.shelf.pictures,
    left: leftWords(host.left)
  });
};

export const htmlText = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS, parse?: (html: string) => XmlNode): ReadText => pagesText(readHtml(bytes, caps, parse), caps);

/** A page or plain words that somebody put inside another document: its blocks alone, without pictures. */
export const readHtmlWords = (bytes: Uint8Array, plain: boolean, caps: ReadCaps): Block[] => {
  const text = decodeWords(bytes).text.replace(/^\ufeff/, '');
  if (plain) return text.split(/\r?\n\s*\n/).flatMap((p, i): Block[] => (p.trim() ? [{ id: String(i + 1), as: 'text', runs: [{ text: p.trim() }] }] : []));
  const host = { ...newHost(caps), picture: () => 'web' as const };
  const { blocks } = htmlBlocks(htmlTree(text, caps), host);
  settleLinks(host, blocks);
  return blocks;
};
