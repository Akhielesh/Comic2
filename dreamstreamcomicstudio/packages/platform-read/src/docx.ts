// A Word file as blocks. What Word shows is what is read: styles through their chain, lists counted as Word counts them,
// tracked changes as the final text. What cannot be drawn here is said in words, and nothing is claimed that only Word
// knows (page numbers). The story is read one paragraph or table at a time, so a long one costs no more than a short one.
import { addRun, Budget, captionsBelow, cleanAlt, cleanLanguage, cleanLink, directionOf, evenly, hasWords, headingsByHand, inkColor, isCodeFont, joinCode, mayHead, orEmpty, outlineOf, ownText, pagesText, paperColor, PictureShelf, plainHeading, plural, putCaption, runsText, slugOf, tick, trimRuns, withoutPage, type LineLook, type RunLook } from './blocks.js';
import { READ_CAPS, type ReadCaps } from './caps.js';
import { seriesFormat } from './chartPlain.js';
import { ReadRefusal, type Align, type Block, type Pages, type ReadText, type TableRow, type TextRun } from './contract.js';
import { readHtmlWords } from './html.js';
import { ListCounter, meaningfulBullet, numberIn, type ListLevel } from './listNumbers.js';
import { ommlText } from './mathText.js';
import { writeWith } from './numberFormat.js';
import { cleanAuthor, cleanTitle, eachPart, relationsOf, type Relation } from './officePackage.js';
import { isSignFont, signs } from './symbols.js';
import { childOf, childrenOf, findNode, textOf, xmlTree, type XmlNode } from './xml.js';
import { openZip, type Zip } from './zip.js';

const TWIP = 1 / 15;
const EMU = 1 / 9525;

interface ParaLook {
  align?: Align;
  left?: number;
  outline?: number;
  list?: string;
  level?: number;
  pageBefore?: boolean;
  rtl?: boolean;
}
interface LetterLook {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  caps?: boolean;
  hidden?: boolean;
  underline?: boolean;
  shift?: 'up' | 'down' | 'none';
  mark?: string;
  color?: string;
  font?: string;
  size?: number;
  language?: string;
  rtl?: boolean;
}
interface Style {
  id: string;
  kind: string;
  name: string;
  base?: string;
  para: ParaLook;
  letters: LetterLook;
  firstRow: boolean;
}

const on = (node: XmlNode | undefined): boolean | undefined => (node ? !/^(?:0|false|off|none)$/i.test(node.attrs.val ?? 'true') : undefined);
/** Twentieths of a point; the strict form of the format writes "36pt". */
const twips = (raw: string | undefined): number | undefined => {
  const n = raw === undefined ? NaN : parseFloat(raw);
  return Number.isFinite(n) ? (/pt$/.test(raw as string) ? n * 20 : /in$/.test(raw as string) ? n * 1440 : /cm$/.test(raw as string) ? n * 567 : /mm$/.test(raw as string) ? n * 56.7 : n) : undefined;
};
const alignOf = (raw: string | undefined): Align | undefined =>
  raw === 'center' ? 'center' : raw === 'right' || raw === 'end' ? 'end' : raw === 'both' || raw === 'distribute' ? 'justify' : raw === 'left' || raw === 'start' ? 'start' : undefined;

/** Word's named highlighter pens. */
const PENS: Record<string, string> = {
  yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', blue: '#0000ff', red: '#ff0000', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000',
  darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000000'
};

const definedOf = <T extends object>(look: T): T => {
  for (const k of Object.keys(look) as (keyof T)[]) if (look[k] === undefined) delete look[k];
  return look;
};
const paraLook = (node: XmlNode | undefined): ParaLook => {
  if (!node) return {};
  const [num, indent] = [childOf(node, 'numPr'), childOf(node, 'ind')];
  const outline = childOf(node, 'outlineLvl')?.attrs.val;
  const level = childOf(num, 'ilvl')?.attrs.val;
  return definedOf<ParaLook>({
    align: alignOf(childOf(node, 'jc')?.attrs.val),
    left: twips(indent?.attrs.start ?? indent?.attrs.left),
    outline: outline === undefined ? undefined : Number(outline),
    list: childOf(num, 'numId')?.attrs.val,
    level: level === undefined ? undefined : Math.min(8, Math.max(0, Number(level) || 0)),
    pageBefore: on(childOf(node, 'pageBreakBefore')),
    rtl: on(childOf(node, 'bidi'))
  });
};
const letterLook = (node: XmlNode | undefined): LetterLook => {
  if (!node) return {};
  const rtl = on(childOf(node, 'rtl'));
  const either = (name: string): boolean | undefined => (rtl ? (on(childOf(node, `${name}Cs`)) ?? on(childOf(node, name))) : on(childOf(node, name)));
  const [line, raised, pen, shade, color, fonts, size, language] = ['u', 'vertAlign', 'highlight', 'shd', 'color', 'rFonts', 'sz', 'lang'].map((n) => childOf(node, n)?.attrs);
  const strikes = [on(childOf(node, 'strike')), on(childOf(node, 'dstrike'))];
  return definedOf<LetterLook>({
    bold: either('b'),
    italic: either('i'),
    strike: strikes[0] === undefined && strikes[1] === undefined ? undefined : Boolean(strikes[0] || strikes[1]),
    caps: on(childOf(node, 'caps')),
    hidden: on(childOf(node, 'vanish')),
    underline: line ? (line.val ?? 'single') !== 'none' : undefined,
    shift: raised ? (raised.val === 'superscript' ? 'up' : raised.val === 'subscript' ? 'down' : 'none') : undefined,
    mark: pen ? (PENS[pen.val ?? ''] ?? '') : shade ? (paperColor(shade.fill) ?? '') : undefined,
    color: color ? (inkColor(color.val) ?? '') : undefined,
    font: fonts?.ascii ?? fonts?.hAnsi ?? fonts?.cs ?? fonts?.eastAsia,
    size: size?.val ? Number(size.val) / 2 : undefined,
    language: (rtl ? language?.bidi : undefined) ?? language?.val,
    rtl
  });
};

/** Styles that mean something by their name, whatever language Word was in: the built-in names stay English in the file. */
const headingLevel = (name: string): number | undefined => {
  const m = /^heading ([1-9])$/.exec(name);
  return m ? Number(m[1]) - 1 : undefined;
};

class Styles {
  private readonly styles = new Map<string, Style>();
  private readonly paras = new Map<string, ParaLook>();
  private readonly letters = new Map<string, LetterLook>();
  readonly plain: { para: ParaLook; letters: LetterLook } = { para: {}, letters: {} };
  readonly asian?: string;
  readonly bidi?: string;
  private readonly usual = new Map<string, string>();

  constructor(tree: XmlNode | undefined) {
    const defaults = childOf(tree, 'docDefaults');
    this.plain.para = paraLook(childOf(childOf(defaults, 'pPrDefault'), 'pPr'));
    const letters = childOf(childOf(defaults, 'rPrDefault'), 'rPr');
    this.plain.letters = letterLook(letters);
    this.asian = childOf(letters, 'lang')?.attrs.eastAsia;
    this.bidi = childOf(letters, 'lang')?.attrs.bidi;
    for (const s of childrenOf(tree, 'style')) {
      const id = s.attrs.styleId ?? '';
      const kind = s.attrs.type ?? 'paragraph';
      if (!id) continue;
      if (/^(?:1|true|on)$/.test(s.attrs.default ?? '')) this.usual.set(kind, id);
      this.styles.set(id, {
        id,
        kind,
        name: (childOf(s, 'name')?.attrs.val ?? id).toLowerCase(),
        base: childOf(s, 'basedOn')?.attrs.val,
        para: paraLook(childOf(s, 'pPr')),
        letters: letterLook(childOf(s, 'rPr')),
        firstRow: childrenOf(s, 'tblStylePr').some((p) => p.attrs.type === 'firstRow')
      });
    }
  }

  /** The style and what it is based on, the nearest first. A circle ends where it started. */
  private chain(id: string | undefined): Style[] {
    const out: Style[] = [];
    for (let s = this.styles.get(id ?? ''); s && !out.includes(s) && out.length < 32; s = this.styles.get(s.base ?? '')) out.push(s);
    return out;
  }

  usualFor(kind: string): string | undefined {
    return this.usual.get(kind);
  }
  names(id: string | undefined): string[] {
    return this.chain(id).map((s) => s.name);
  }
  para(id: string | undefined): ParaLook {
    let look = this.paras.get(id ?? '');
    if (!look) {
      look = Object.assign({}, this.plain.para, ...this.chain(id).reverse().map((s) => s.para)) as ParaLook;
      if (look.outline === undefined) look.outline = this.names(id).map(headingLevel).find((l) => l !== undefined);
      this.paras.set(id ?? '', look);
    }
    return look;
  }
  lettersOf(id: string | undefined): LetterLook {
    let look = this.letters.get(id ?? '');
    if (!look) {
      look = Object.assign({}, ...this.chain(id).reverse().map((s) => s.letters)) as LetterLook;
      this.letters.set(id ?? '', look);
    }
    return look;
  }
  headRow(id: string | undefined): boolean {
    return this.chain(id).some((s) => s.firstRow);
  }
}

interface ListUse {
  shared: string;
  levels: (ListLevel | undefined)[];
  over: Map<number, number>;
  /** Levels a paragraph style stands for, by the style's id. */
  byStyle: Map<string, number>;
  /** How far in each level stands, in twentieths of a point. */
  left: (number | undefined)[];
}

class Lists {
  private readonly uses = new Map<string, ListUse>();
  readonly counter = new ListCounter();

  constructor(tree: XmlNode | undefined) {
    const kinds = new Map<string, { levels: Map<number, XmlNode>; link?: string; name?: string }>();
    for (const a of childrenOf(tree, 'abstractNum'))
      kinds.set(a.attrs.abstractNumId ?? '', {
        levels: new Map(childrenOf(a, 'lvl').map((l) => [Number(l.attrs.ilvl), l])),
        link: childOf(a, 'numStyleLink')?.attrs.val,
        name: childOf(a, 'styleLink')?.attrs.val
      });
    for (const n of childrenOf(tree, 'num')) {
      const id = n.attrs.numId ?? '';
      let shared = childOf(n, 'abstractNumId')?.attrs.val ?? '';
      const link = kinds.get(shared)?.link;
      if (link) shared = [...kinds].find(([, k]) => k.name === link)?.[0] ?? shared;
      const levels: (ListLevel | undefined)[] = [];
      const byStyle = new Map<string, number>();
      const over = new Map<number, number>();
      const left: (number | undefined)[] = [];
      const put = (level: number, node: XmlNode): void => {
        if (!(level >= 0 && level < 9)) return;
        const style = childOf(node, 'pStyle')?.attrs.val;
        if (style) byStyle.set(style, level);
        left[level] = paraLook(childOf(node, 'pPr')).left;
        const restart = childOf(node, 'lvlRestart')?.attrs.val;
        // Newer formats stand in a choice, with an older one for programs that do not know them.
        const format = childOf(node, 'numFmt') ?? findNode(childOf(childOf(node, 'AlternateContent'), 'Fallback'), 'numFmt');
        levels[level] = {
          start: Number(childOf(node, 'start')?.attrs.val ?? 1),
          format: format?.attrs.val ?? 'decimal',
          text: childOf(node, 'lvlText')?.attrs.val ?? '',
          ...(restart === undefined ? {} : { restart: Number(restart) }),
          ...(on(childOf(node, 'isLgl')) ? { legal: true } : {}),
          font: letterLook(childOf(node, 'rPr')).font
        };
      };
      kinds.get(shared)?.levels.forEach((node, level) => put(level, node));
      for (const o of childrenOf(n, 'lvlOverride')) {
        const level = Number(o.attrs.ilvl);
        const own = childOf(o, 'lvl');
        if (own) put(level, own);
        const start = childOf(o, 'startOverride')?.attrs.val;
        if (start !== undefined && levels[level]) {
          over.set(level, Number(start));
          levels[level] = { ...(levels[level] as ListLevel), start: Number(start) };
        }
      }
      this.uses.set(id, { shared, levels, over, byStyle, left });
    }
  }

  use(id: string | undefined): ListUse | undefined {
    return id === undefined || id === '0' ? undefined : this.uses.get(id);
  }
  next(id: string, use: ListUse, level: number): { ordered: boolean; mark?: string } {
    const own = use.levels[level];
    const said = this.counter.next(use.shared, id, level, use.levels, use.over.get(level));
    if (!own || own.format === 'bullet') {
      const sign = own ? meaningfulBullet(signs(own.text, own.font)) : undefined;
      return { ordered: false, ...(sign ? { mark: sign } : {}) };
    }
    const mark = said.trim();
    // A list whose numbers are switched off is only set in; one without a sign at all is an item without a mark.
    return mark ? { ordered: own.format !== 'none', mark } : { ordered: false };
  }
}

/** A field on its way ({ PAGEREF _Toc1 \h }): what it says it is, then what it shows. */
interface Field {
  says: string;
  showing: boolean;
  link?: string;
  to?: string;
  hidden?: boolean;
}
const fieldLink = (says: string): Pick<Field, 'link' | 'to'> => {
  const link = /^\s*HYPERLINK\b\s*(?:"([^"]*)"|([^\s\\"]+))?/i.exec(says);
  if (link) {
    const [address, anchor] = [link[1] ?? link[2], /\\l\s+"?([^"\\]+?)"?(?:\s|$)/.exec(says)?.[1]];
    const url = cleanLink(address);
    return url ? { link: url } : anchor ? { to: anchor } : address?.startsWith('#') ? { to: address.slice(1) } : {};
  }
  const ref = /^\s*(?:REF|PAGEREF|NOTEREF)\s+"?([^\s"\\]+)"?/i.exec(says);
  return ref && /\\h\b/.test(says) ? { to: ref[1] } : {};
};

/** What a paragraph is made of on the way: its words, and what stands on its own between them. */
type Piece = { runs: TextRun[] } | { block: Block } | { page: true };

/** One story of the package: the document itself, or its notes. */
interface Story {
  part: string;
  relations: Map<string, Relation>;
  /** Block ids of this story start with it. */
  ids: () => string;
  /** Inside a cell that one from above covers: it is not shown. */
  covered?: true;
}

/** The cells of a table that was made here, not read: named after it. */
const nameCells = (block: Block): Block => {
  if (block.as !== 'table') return block;
  return { ...block, rows: block.rows.map((row, r) => ({ ...row, cells: row.cells.map((cell, c) => ({ ...cell, blocks: cell.blocks.map((b) => (b.id ? b : { ...b, id: `${block.id}.${r}.${c}` })) })) })) };
};

/** Of one chart. */
const MOST_POINTS = 60;
const THROUGH = new Set(['document', 'body', 'sdt', 'sdtContent', 'customXml', 'smartTag']);

class WordReader {
  private readonly styles: Styles;
  private readonly lists: Lists;
  private readonly shelf: PictureShelf;
  private readonly steps = new WeakMap<Block[], number[]>();
  private readonly budget: Budget;
  private readonly bookmarks = new Map<string, string>();
  private readonly moved = new Map<string, string>();
  private readonly linked = new Set<TextRun>();
  private readonly fields: Field[] = [];
  private readonly noteNumbers = new Map<string, string>();
  private readonly noteNodes: Record<'f' | 'e', Map<string, XmlNode>> = { f: new Map(), e: new Map() };
  private readonly notes: Pages['notes'] = {};
  private readonly headings: { title: string; level: number; block: string }[] = [];
  private readonly guesses = new Map<string, LineLook>();
  private readonly sizes = new Map<number, number>();
  private readonly languages = new Map<string, number>();
  private readonly captions = new Set<string>();
  private readonly changes = new Set<string>();
  private comments = 0;
  private count = 0;
  private rtlWords = 0;
  private noteFormats = { f: 'decimal', e: 'lowerRoman' };
  /** Runs of a paragraph whose end was deleted: they go on in the next one. */
  private carried: { id: string; pieces: Piece[] } | null = null;
  private webPictures = 0;
  private headTitle?: string;
  private readonly charts = new Map<string, Block[]>();

  constructor(
    private readonly zip: Zip,
    private readonly caps: ReadCaps,
    private readonly depth: number
  ) {
    this.shelf = new PictureShelf(caps);
    this.budget = new Budget(caps);
    this.main = this.mainPart();
    this.relations = relationsOf(zip, this.main, caps);
    this.styles = new Styles(this.tree('styles'));
    this.lists = new Lists(this.tree('numbering'));
  }
  private readonly main: string;
  private readonly relations: Map<string, Relation>;

  private mainPart(): string {
    const target = [...relationsOf(this.zip, '', this.caps).values()].find((r) => r.type === 'officeDocument' && !r.outside)?.target;
    const found = target && this.zip.has(target) ? target : 'word/document.xml';
    if (!this.zip.has(found)) throw new ReadRefusal('damaged');
    return found;
  }
  private partOf(type: string): string | undefined {
    const found = [...this.relations.values()].find((r) => r.type === type && !r.outside)?.target;
    return found && this.zip.has(found) ? found : undefined;
  }
  /** A small part as a tree. One that is missing or broken costs what it would have said, not the document. */
  private tree(type: string): XmlNode | undefined {
    const part = this.partOf(type);
    if (!part) return undefined;
    try {
      return xmlTree(this.zip.text(part), { caps: this.caps });
    } catch (error) {
      if (error instanceof ReadRefusal && error.code !== 'damaged') throw error;
      return undefined;
    }
  }

  read(): Pages {
    const settings = this.tree('settings');
    for (const [kind, name] of [['f', 'footnotePr'], ['e', 'endnotePr']] as const) this.noteFormats[kind] = childOf(childOf(settings, name), 'numFmt')?.attrs.val ?? this.noteFormats[kind];
    const notesOf = (kind: 'f' | 'e', type: string, name: string): string | undefined => {
      const part = this.partOf(type);
      if (!part) return undefined;
      eachPart(this.zip, part, this.caps, new Set([type]), (node) => {
        if (node.name === name && node.attrs.id !== undefined && !(node.attrs.type && node.attrs.type !== 'normal')) this.noteNodes[kind].set(node.attrs.id, node);
      });
      return part;
    };
    const parts = { f: notesOf('f', 'footnotes', 'footnote'), e: notesOf('e', 'endnotes', 'endnote') };

    const story: Story = { part: this.main, relations: this.relations, ids: () => String((this.count += 1)) };
    const blocks: Block[] = [];
    eachPart(this.zip, this.main, this.caps, THROUGH, (node) => this.block(node, story, blocks));
    this.flush(story, blocks);

    for (const [key, number] of [...this.noteNumbers]) {
      const kind = key[0] as 'f' | 'e';
      const node = this.noteNodes[kind].get(key.slice(1));
      const part = parts[kind];
      if (!node || !part || !number) continue;
      let n = 0;
      const inside: Story = { part, relations: relationsOf(this.zip, part, this.caps), ids: () => `${kind}${key.slice(1).replace(/[^\w-]/g, '')}.${(n += 1)}` };
      const out: Block[] = [];
      for (const child of childrenOf(node)) this.block(child, inside, out);
      this.flush(inside, out);
      if (out.length) this.notes[key] = out;
    }

    const pages = this.finish(blocks);
    return this.depth ? pages : orEmpty(pages);
  }

  // ── Blocks ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  private block(node: XmlNode, story: Story, out: Block[], inTable = false): void {
    switch (node.name) {
      case 'p':
        return this.paragraph(node, story, out, inTable);
      case 'tbl':
        this.flush(story, out);
        return this.table(node, story, out);
      case 'sdt':
        return this.blocks(childOf(node, 'sdtContent'), story, out, inTable);
      case 'customXml':
      case 'smartTag':
        return this.blocks(node, story, out, inTable);
      case 'ins':
      case 'moveTo':
        this.change(node);
        return this.blocks(node, story, out, inTable);
      case 'del':
      case 'moveFrom':
        return this.change(node);
      case 'AlternateContent':
        return this.blocks(this.choose(node), story, out, inTable);
      case 'altChunk':
        return this.chunk(node, story, out);
      case 'oMathPara':
      case 'oMath':
        return this.formula(node, story.ids(), out);
      case 'bookmarkStart':
        // A mark between two paragraphs points at the next one.
        if (node.attrs.name) this.bookmarks.set(node.attrs.name, `next:${this.count + 1}`);
    }
  }
  private blocks(node: XmlNode | undefined, story: Story, out: Block[], inTable = false): void {
    for (const child of childrenOf(node)) this.block(child, story, out, inTable);
  }
  private push(out: Block[], block: Block): void {
    this.budget.block();
    out.push(block);
  }
  private change(node: XmlNode): void {
    // One change is often cut into many pieces: who and when tells them apart.
    this.changes.add(`${node.name.slice(0, 3)}|${node.attrs.author ?? ''}|${node.attrs.date ?? node.attrs.id ?? ''}`);
  }
  /** Of the forms an element is given in, the one that is understood here. */
  private choose(node: XmlNode): XmlNode | undefined {
    const known = childrenOf(node, 'Choice').find((c) => /^(?:wps|wpg|wpc|w14|w15|w16\w*|wp14|a14|m|c14|v|o|am3d|asvg)(?:\s|$)/.test(c.attrs.Requires ?? '') && !findNode(c, 'contentPart'));
    return known ?? childOf(node, 'Fallback') ?? childOf(node, 'Choice');
  }

  private paragraph(node: XmlNode, story: Story, out: Block[], inTable: boolean): void {
    const props = childOf(node, 'pPr');
    const styleId = childOf(props, 'pStyle')?.attrs.val ?? this.styles.usualFor('paragraph');
    const names = this.styles.names(styleId);
    const named = (re: RegExp): boolean => names.some((n) => re.test(n));
    const own = paraLook(props);
    const look: ParaLook = { ...this.styles.para(styleId), ...own };
    const id = story.ids();
    const isList = this.listOf(look, styleId);
    // Counted even where nothing is drawn: a number Word skipped over is a number.
    const toc = named(/^toc \d$/);
    const heading = toc || named(/^toc heading$/) ? undefined : look.outline !== undefined && look.outline >= 0 && look.outline < 9 ? look.outline : undefined;
    const isTitle = heading === undefined && named(/^title$/);

    const pieces: Piece[] = this.carried?.pieces ?? [];
    const at = this.carried?.id ?? id;
    this.carried = null;
    const letters = { size: 0, bold: true, count: 0 };
    this.inline(node, story, { pieces, id: at, para: this.styles.lettersOf(styleId), toc, letters });

    const mark = childOf(props, 'rPr');
    const ended = childOf(mark, 'del') ?? childOf(mark, 'moveFrom');
    if (ended) this.change(ended);
    if (childOf(mark, 'ins')) this.change(childOf(mark, 'ins') as XmlNode);
    if (ended && !inTable) {
      this.carried = { id: at, pieces };
      return;
    }

    if (look.pageBefore && !inTable) this.newPage(out, `${at}.0`);
    const words = pieces.flatMap((p) => ('runs' in p ? p.runs : []));
    const worded = hasWords(words) || words.some((r) => r.note);
    // An empty line of a list has its number too: a form to fill in, the first column of a table. Not where nothing of the
    // paragraph is seen: its end is hidden, only a section ends there, or a cell from above covers it.
    const unseen = !worded && !pieces.some((p) => 'block' in p) && (story.covered || Boolean(childOf(props, 'sectPr')) || on(childOf(mark, 'vanish')));
    const list = isList && !unseen ? this.lists.next(isList.id, isList.use, isList.level) : undefined;
    const base = { ...(look.rtl ? { direction: 'rtl' as const } : {}) };
    const align = look.align && look.align !== 'start' ? { align: look.align } : {};
    if (look.rtl) this.rtlWords += letters.count;

    let part = 0;
    let first = true;
    let captioned: string | null = null;
    const nextId = (): string => (part++ === 0 ? at : `${at}.${part - 1}`);
    const say = (runs: TextRun[]): void => {
      if (toc) this.tocLine(runs);
      trimRuns(runs);
      if (!runs.length) return;
      const blockId = nextId();
      const text = runsText(runs);
      if (heading !== undefined || isTitle) {
        plainHeading(runs);
        if (list?.mark && first) runs.unshift({ text: `${list.mark} ` });
        const level = Math.min(6, (heading ?? 0) + 1) as 1 | 2 | 3 | 4 | 5 | 6;
        this.push(out, { id: blockId, ...base, as: 'heading', level, runs, ...align });
        if (story.part === this.main && !inTable) {
          if (isTitle) this.headTitle ??= text;
          else this.headings.push({ title: runsText(runs), level, block: blockId });
        }
      } else if (list && first) this.push(out, { id: blockId, ...base, as: 'item', depth: isList ? this.depthOf(out, isList.level, own.left ?? (own.list === undefined ? look.left : undefined) ?? isList.use.left[isList.level] ?? look.left ?? 0) : 0, ordered: list.ordered, ...tick(list.mark, runs), runs });
      else if (named(/^(?:intense )?quote$|^block text$/)) this.push(out, { id: blockId, ...base, as: 'quote', runs });
      else if (!inTable && named(/^(?:caption|table caption|image caption)$/) && (captioned = putCaption(out, runs))) this.moved.set(blockId, captioned);
      else {
        if (named(/^(?:caption|table caption)$/)) this.captions.add(blockId);
        const indent = isList ? isList.level + 1 : toc ? Math.max(0, Number(/\d/.exec(names.find((n) => /^toc \d$/.test(n)) ?? '')?.[0] ?? 1) - 1) : Math.min(6, Math.max(0, Math.round((look.left ?? 0) / 720)));
        this.push(out, { id: blockId, ...base, as: 'text', runs, ...align, ...(indent ? { indent } : {}) });
        if (!inTable && !toc && story.part === this.main && !indent && mayHead(text)) this.guesses.set(blockId, { size: letters.count ? letters.size / letters.count : 0, bold: letters.bold, letters: letters.count });
      }
      first = false;
    };

    // Pictures and other things that stand in the middle of a sentence follow the paragraph: a sentence is never cut.
    let runs: TextRun[] = [];
    let after: Block[] = [];
    /** What came out of a text box has a name of its own; the rest is a part of this paragraph. */
    const put = (block: Block): void => this.push(out, block.id && block.id !== at ? block : nameCells({ ...block, id: nextId() }));
    const settle = (): void => {
      say(runs);
      for (const b of after) put(b);
      runs = [];
      after = [];
    };
    for (const piece of pieces) {
      if ('runs' in piece) runs.push(...piece.runs);
      else if ('page' in piece) {
        settle();
        if (!inTable) this.newPage(out, nextId());
      } else if (hasWords(runs)) after.push(piece.block);
      else {
        for (const b of after) put(b);
        after = [piece.block];
        settle();
      }
    }
    settle();
    if (list?.mark && list.ordered && part === 0 && heading === undefined && !isTitle) this.push(out, { id: nextId(), ...base, as: 'item', depth: this.depthOf(out, isList?.level ?? 0, own.left ?? look.left ?? 0), ordered: true, mark: list.mark, runs: [] });

    if (!worded && !pieces.some((p) => 'block' in p) && childOf(childOf(props, 'pBdr'), 'bottom') && childOf(childOf(props, 'pBdr'), 'bottom')?.attrs.val !== 'nil' && !inTable) this.push(out, { id: nextId(), as: 'rule' });
    const section = childOf(props, 'sectPr');
    if (section && !inTable && !/^(?:continuous|nextColumn)$/.test(childOf(section, 'type')?.attrs.val ?? '')) this.newPage(out, `${at}.s`);
  }

  private newPage(out: Block[], id: string): void {
    if (out.length && out[out.length - 1].as !== 'page') this.push(out, { id, as: 'page' });
  }
  /** What is left of a paragraph whose end was deleted when nothing follows it. */
  private flush(story: Story, out: Block[]): void {
    if (!this.carried) return;
    this.paragraph({ name: 'p', full: 'w:p', attrs: {}, children: [] }, { ...story, ids: () => '' }, out, false);
  }
  private listOf(look: ParaLook, styleId: string | undefined): { id: string; use: ListUse; level: number } | undefined {
    const use = this.lists.use(look.list);
    return use ? { id: look.list as string, use, level: look.level ?? use.byStyle.get(styleId ?? '') ?? 0 } : undefined;
  }
  /**
   * How deep an item stands. Many files nest a list by setting another one further in ("List Bullet 2"), which has no
   * level of its own: there the room at its side tells.
   */
  private depthOf(out: Block[], level: number, left: number): number {
    const before = out[out.length - 1];
    const steps = (before && (before.as === 'item' || (before.as === 'text' && before.indent)) && this.steps.get(out)) || [];
    while (steps.length && left < steps[steps.length - 1] - 200) steps.pop();
    if (!steps.length || left > steps[steps.length - 1] + 200) steps.push(left);
    this.steps.set(out, steps);
    return Math.min(8, Math.max(level, steps.length - 1));
  }
  private tocLine(runs: TextRun[]): void {
    const last = runs[runs.length - 1];
    if (last) last.text = withoutPage(last.text);
    for (const run of runs) run.text = run.text.replace(/\t+/g, ' ');
  }

  // ── Words ───────────────────────────────────────────────────────────────────────────────────────────────────────────

  private inline(
    node: XmlNode,
    story: Story,
    into: { pieces: Piece[]; id: string; para: LetterLook; toc: boolean; letters: { size: number; bold: boolean; count: number } },
    link: { link?: string; to?: string } = {}
  ): void {
    const { pieces } = into;
    const runs = (): TextRun[] => {
      const last = pieces[pieces.length - 1];
      if (last && 'runs' in last) return last.runs;
      const fresh: TextRun[] = [];
      pieces.push({ runs: fresh });
      return fresh;
    };
    const add = (raw: string, letters: LetterLook, extra: RunLook = {}): void => {
      const field = this.fields[this.fields.length - 1];
      if (this.fields.some((f) => !f.showing || f.hidden) || letters.hidden) return;
      const reached = link.link || link.to ? link : ([...this.fields].reverse().find((f) => f.link || f.to) ?? field ?? {});
      const text = this.budget.words(letters.caps ? raw.toLocaleUpperCase() : raw);
      if (!text) return;
      const linked = Boolean(reached.link || reached.to);
      const n = text.trim().length;
      into.letters.count += n;
      into.letters.size += n * (letters.size ?? 0);
      if (n && !letters.bold) into.letters.bold = false;
      if (letters.language) this.languages.set(letters.language, (this.languages.get(letters.language) ?? 0) + n);
      if (letters.size) this.sizes.set(letters.size, (this.sizes.get(letters.size) ?? 0) + n);
      const list = runs();
      addRun(list, text, {
        ...(letters.bold ? { bold: true } : {}),
        ...(letters.italic ? { italic: true } : {}),
        ...(letters.underline && !linked ? { underline: true } : {}),
        ...(letters.strike ? { strike: true } : {}),
        ...(isCodeFont(letters.font) ? { code: true } : {}),
        ...(letters.shift === 'up' || letters.shift === 'down' ? { shift: letters.shift } : {}),
        ...(letters.mark ? { mark: letters.mark } : {}),
        ...(letters.color && !linked ? { color: letters.color } : {}),
        ...(reached.link ? { link: reached.link } : reached.to ? { to: reached.to } : {}),
        ...extra
      });
      if (reached.to) this.linked.add(list[list.length - 1]);
    };

    for (const child of childrenOf(node)) {
      switch (child.name) {
        case 'r':
          this.run(child, story, into, add);
          break;
        case 'hyperlink': {
          const relation = story.relations.get(child.attrs['r:id'] ?? child.attrs.id ?? '');
          const anchor = child.attrs.anchor;
          const url = relation?.outside ? cleanLink(relation.target + (anchor && !relation.target.includes('#') ? `#${anchor}` : '')) : undefined;
          this.inline(child, story, into, url ? { link: url } : anchor ? { to: anchor } : {});
          break;
        }
        case 'fldSimple':
          this.fields.push({ says: child.attrs.instr ?? '', showing: true, ...fieldLink(child.attrs.instr ?? ''), ...(into.toc && /^\s*PAGEREF/i.test(child.attrs.instr ?? '') ? { hidden: true } : {}) });
          this.inline(child, story, into, link);
          this.fields.pop();
          break;
        case 'ins':
        case 'moveTo':
          this.change(child);
          this.inline(child, story, into, link);
          break;
        case 'del':
        case 'moveFrom':
          this.change(child);
          break;
        case 'sdt':
          this.inline(childOf(child, 'sdtContent') ?? child, story, into, link);
          break;
        case 'smartTag':
        case 'customXml':
        case 'dir':
        case 'bdo':
          this.inline(child, story, into, link);
          break;
        case 'AlternateContent': {
          const chosen = this.choose(child);
          if (chosen) this.inline(chosen, story, into, link);
          break;
        }
        case 'bookmarkStart':
          if (child.attrs.name && story.part === this.main) this.bookmarks.set(child.attrs.name, into.id);
          break;
        case 'oMathPara': {
          const out: Block[] = [];
          this.formula(child, into.id, out);
          for (const block of out) pieces.push({ block });
          break;
        }
        case 'oMath': {
          // Alone in its paragraph it is a formula; among words it is part of the sentence.
          const text = ommlText(child);
          if (!text) break;
          if (childrenOf(node).some((c) => (c.name === 'r' || c.name === 'hyperlink') && textOf(c).trim())) add(text, {});
          else pieces.push({ block: { id: into.id, as: 'formula', text } });
        }
      }
    }
  }

  private run(node: XmlNode, story: Story, into: { pieces: Piece[]; id: string; para: LetterLook; toc: boolean }, add: (text: string, look: LetterLook, extra?: RunLook) => void): void {
    const props = childOf(node, 'rPr');
    const look = this.lettersFor(props, into.para);
    const { pieces } = into;
    for (const child of childrenOf(node)) {
      switch (child.name) {
        case 't': {
          const text = textOf(child);
          add(isSignFont(look.font) || /[\uf020-\uf0ff]/.test(text) ? signs(text, look.font) : text.replace(/\u00ad/g, ''), look);
          break;
        }
        case 'tab':
        case 'ptab':
          add('\t', look);
          break;
        case 'cr':
          add('\n', look);
          break;
        case 'br':
          if (child.attrs.type === 'page') {
            if (!this.fields.some((f) => !f.showing)) pieces.push({ page: true });
          } else if (child.attrs.type !== 'column') add('\n', look);
          break;
        case 'noBreakHyphen':
          add('\u2011', look);
          break;
        case 'sym':
          add(signs(String.fromCharCode(parseInt(child.attrs.char ?? '', 16) || 0x20), child.attrs.font), look);
          break;
        case 'fldChar':
          this.fieldChar(child, into.toc, add, look);
          break;
        case 'instrText': {
          const field = this.fields[this.fields.length - 1];
          if (field && !field.showing) field.says += textOf(child);
          break;
        }
        case 'footnoteReference':
        case 'endnoteReference':
          this.noteSign(child, child.name === 'footnoteReference' ? 'f' : 'e', node, add);
          break;
        case 'commentReference':
          this.comments += 1;
          break;
        case 'ruby':
          add(textOf(childOf(child, 'rubyBase')), look, { over: textOf(childOf(child, 'rt')) });
          break;
        case 'drawing':
        case 'pict':
        case 'object':
          for (const block of this.drawing(child, story, into.id)) pieces.push({ block });
          break;
        case 'AlternateContent': {
          const chosen = this.choose(child);
          if (chosen) this.run({ ...chosen, children: [...(props ? [props] : []), ...chosen.children] }, story, into, add);
        }
      }
    }
  }

  /** What is on in both the paragraph's style and the letters' own is off again: that is Word's rule for bold in bold. */
  private lettersFor(props: XmlNode | undefined, para: LetterLook): LetterLook {
    const direct = letterLook(props);
    const style = this.styles.lettersOf(childOf(props, 'rStyle')?.attrs.val);
    const base = this.styles.plain.letters;
    const toggle = (k: 'bold' | 'italic' | 'strike' | 'caps' | 'hidden'): boolean => direct[k] ?? (base[k] || Boolean(para[k]) !== Boolean(style[k]));
    return {
      ...base,
      ...para,
      ...style,
      ...direct,
      bold: toggle('bold'),
      italic: toggle('italic'),
      strike: toggle('strike'),
      caps: toggle('caps'),
      hidden: toggle('hidden'),
      // The colour of a style is the look of the document, which the reader sets itself; a colour given by hand means something.
      color: direct.color ?? style.color
    };
  }

  private fieldChar(node: XmlNode, toc: boolean, add: (text: string, look: LetterLook) => void, look: LetterLook): void {
    const kind = node.attrs.fldCharType;
    if (kind === 'begin') {
      const box = findNode(childOf(node, 'ffData'), 'checkBox');
      if (box) add(on(childOf(box, 'checked') ?? childOf(box, 'default')) ? '\u2611' : '\u2610', { ...look, hidden: false });
      const list = findNode(childOf(node, 'ffData'), 'ddList');
      if (list) add(childrenOf(list, 'listEntry')[Number((childOf(list, 'result') ?? childOf(list, 'default'))?.attrs.val ?? 0)]?.attrs.val ?? '', look);
      this.fields.push({ says: '', showing: false, ...(box || list ? { hidden: true } : {}) });
    } else if (kind === 'separate') {
      const field = this.fields[this.fields.length - 1];
      if (!field) return;
      field.showing = true;
      Object.assign(field, fieldLink(field.says));
      if (toc && /^\s*PAGEREF/i.test(field.says)) field.hidden = true;
    } else if (kind === 'end') this.fields.pop();
  }

  private noteSign(node: XmlNode, kind: 'f' | 'e', run: XmlNode, add: (text: string, look: LetterLook, extra?: RunLook) => void): void {
    const key = `${kind}${node.attrs.id ?? ''}`;
    if (!this.noteNodes[kind].has(node.attrs.id ?? '')) return;
    let sign = this.noteNumbers.get(key);
    if (sign === undefined) {
      const own = on(node.attrs.customMarkFollows ? { name: '', full: '', attrs: { val: node.attrs.customMarkFollows }, children: [] } : undefined) ? textOf(run).trim() : '';
      const count = [...this.noteNumbers].filter(([k, s]) => k[0] === kind && !/[*†‡§]/.test(s)).length + 1;
      sign = own || numberIn(count, this.noteFormats[kind]);
      this.noteNumbers.set(key, sign);
      if (own) for (const t of childrenOf(run, 't')) t.children = [];
    }
    add(sign, {}, { shift: 'up', note: key });
  }

  private formula(node: XmlNode, id: string, out: Block[]): void {
    const text = ommlText(node);
    if (text) this.push(out, { id, as: 'formula', text: this.budget.words(text) });
  }

  // ── Pictures and what else is drawn ─────────────────────────────────────────────────────────────────────────────────

  private drawing(node: XmlNode, story: Story, id: string): Block[] {
    const out: Block[] = [];
    const frame = childOf(node, 'inline') ?? childOf(node, 'anchor');
    const props = childOf(frame, 'docPr');
    if (on(childOf(node, 'hidden')) || props?.attrs.hidden === '1') return out;
    const extent = childOf(frame, 'extent');
    const size = { width: Math.round(Number(extent?.attrs.cx) * EMU) || undefined, height: Math.round(Number(extent?.attrs.cy) * EMU) || undefined };
    const alt = cleanAlt(props?.attrs.descr) ?? cleanAlt(props?.attrs.title);
    let pictures = 0;
    const walk = (at: XmlNode): void => {
      for (const child of childrenOf(at)) {
        if (child.name === 'blip') {
          const key = child.attrs['r:embed'] ?? child.attrs.embed;
          if (key) {
            pictures += 1;
            // A group gives one size for all it holds; then each picture keeps its own.
            const own = pictures === 1 ? size : {};
            const cNv = findNode(at.name === 'blipFill' ? undefined : at, 'cNvPr');
            this.picture(story.relations.get(key), id, { ...own, alt: alt ?? cleanAlt(cNv?.attrs.descr) }, out);
          } else if (child.attrs['r:link'] ?? child.attrs.link) this.fromWeb(alt, id, out);
        } else if (child.name === 'imagedata') {
          const relation = story.relations.get(child.attrs['r:id'] ?? child.attrs.id ?? '');
          const css = (name: string): number | undefined => {
            const m = new RegExp(`(?:^|;)\\s*${name}:\\s*([\\d.]+)(pt|in|px|cm|mm)?`).exec(at.attrs.style ?? '');
            return m ? Math.round(Number(m[1]) * ({ pt: 96 / 72, in: 96, px: 1, cm: 37.8, mm: 3.78 }[m[2] ?? 'px'] ?? 1)) || undefined : undefined;
          };
          if (relation) this.picture(relation, id, { width: css('width'), height: css('height'), alt: cleanAlt(at.attrs.alt) }, out);
        } else if (child.name === 'rect' && /^(?:t|true|1)$/.test(child.attrs['o:hr'] ?? '')) out.push({ id, as: 'rule' });
        else if (child.name === 'txbxContent') {
          const inside: Block[] = [];
          this.blocks(child, story, inside);
          this.flush(story, inside);
          out.push(...inside.filter((b) => b.as !== 'page'));
        } else if (child.name === 'chart' && (child.attrs['r:id'] ?? child.attrs.id)) out.push(...this.chart(story.relations.get(child.attrs['r:id'] ?? child.attrs.id ?? ''), id));
        else if (child.name === 'relIds') out.push(...this.diagram(story.relations.get(child.attrs['r:dm'] ?? child.attrs.dm ?? ''), id));
        else if (child.name === 'AlternateContent') {
          const chosen = this.choose(child);
          if (chosen) walk(chosen);
        } else if (child.name === 'OLEObject') {
          if (!out.length) out.push({ id, as: 'missing', what: 'An embedded file' });
        } else walk(child);
      }
    };
    walk(node);
    return out;
  }
  private picture(relation: Relation | undefined, id: string, how: { width?: number; height?: number; alt?: string }, out: Block[]): void {
    if (!relation) return;
    if (relation.outside) return this.fromWeb(how.alt, id, out);
    const key = relation.target;
    const look = this.shelf.add(key, () => this.zip.bytes(key));
    if (!look) {
      out.push({ id, as: 'missing', what: `${/\.(?:emf|wmf)$/i.test(key) ? 'A Windows drawing' : 'A picture'}${how.alt ? ` (${how.alt})` : ''}` });
      return;
    }
    const [width, height] = how.width && how.height ? [how.width, how.height] : [look.width, look.height];
    out.push({ id, as: 'picture', picture: key, ...(how.alt ? { alt: how.alt } : {}), ...(width && height ? { width, height } : {}) });
  }
  private fromWeb(alt: string | undefined, id: string, out: Block[]): void {
    this.webPictures += 1;
    out.push({ id, as: 'missing', what: `A picture kept on the web${alt ? ` (${alt})` : ''}` });
  }

  /** A chart is not drawn, but its title is said and its numbers are shown: Word keeps them in the file. */
  private chart(relation: Relation | undefined, id: string): Block[] {
    const known = relation && this.charts.get(relation.target);
    if (known) return known.map((b) => ({ ...b, id }));
    let title = '';
    let rows: TableRow[] = [];
    try {
      if (!relation || relation.outside || !this.zip.has(relation.target)) return [{ id, as: 'missing', what: 'A chart' }];
      const root = xmlTree(this.zip.text(relation.target), { caps: this.caps });
      const chart = findNode(root, 'chart');
      const date1904 = Boolean(on(childOf(root, 'date1904')));
      const letters = (node: XmlNode | undefined): string => (node ? childrenOf(node).map((c) => (c.name === 't' || c.name === 'v' ? textOf(c) : letters(c))).join('') : '');
      title = letters(childOf(chart, 'title')).replace(/\s+/g, ' ').trim();
      const plot = childOf(chart, 'plotArea');
      const series = childrenOf(plot).flatMap((kind) => childrenOf(kind, 'ser'));
      const points = (node: XmlNode | undefined): Map<number, string> => {
        const cache = node && (findNode(node, 'numCache') ?? findNode(node, 'strCache') ?? findNode(node, 'lvl'));
        return new Map(childrenOf(cache, 'pt').map((p) => [Number(p.attrs.idx), letters(p).trim()]));
      };
      // 45292 is January 2024 and 0.125 is 12.5%, when the chart writes them so.
      const formatOf = (node: XmlNode | undefined): { code?: string; linked: boolean } | null => {
        const own = childOf(node, 'numFmt')?.attrs;
        return own ? { code: own.formatCode, linked: own.sourceLinked === '1' || own.sourceLinked === 'true' } : null;
      };
      const cellsSay = (node: XmlNode | undefined): string | undefined => textOf(childOf(node && findNode(node, 'numCache'), 'formatCode')).trim() || undefined;
      const written = (raw: string, format: string | undefined): string => (raw && format && format !== 'General' && Number.isFinite(Number(raw)) ? writeWith(format, Number(raw), { date1904 }).trim() : number(raw));
      const names = series.map((s) => letters(childOf(s, 'tx')).trim());
      const named = childOf(series[0], 'cat') ?? childOf(series[0], 'xVal');
      const nameAxis = formatOf(childOf(plot, 'catAx') ?? childOf(plot, 'dateAx'));
      const nameFormat = named && findNode(named, 'numCache') ? ((nameAxis && !nameAxis.linked ? nameAxis.code : undefined) ?? cellsSay(named)) : undefined;
      const labels = points(named);
      const values = series.map((s) => points(childOf(s, 'val') ?? childOf(s, 'yVal')));
      const formats = series.map((s) => seriesFormat(formatOf(childOf(s, 'dLbls')), cellsSay(childOf(s, 'val') ?? childOf(s, 'yVal')), formatOf(childOf(plot, 'valAx'))));
      let count = 0;
      for (const v of [labels, ...values]) for (const at of v.keys()) if (at >= count) count = at + 1;
      const cell = (text: string, bold = false): TableRow['cells'][number] => ({ blocks: text ? [{ id: '', as: 'text', runs: [{ text, ...(bold ? { bold: true } : {}) }] }] : [] });
      // 0.30000000000000004 is 0.3; the figures before the point all stay.
      const number = (raw: string): string => {
        if (!/^-?\d+\.\d{6,}(?:e[-+]?\d+)?$/i.test(raw)) return raw;
        const n = Number(raw);
        return String(Number(Math.abs(n) < 1 ? n.toPrecision(6) : n.toFixed(6)));
      };
      const row = (i: number): TableRow => ({ cells: [cell(labels.has(i) ? written(labels.get(i) ?? '', nameFormat) : String(i + 1)), ...values.map((v, s) => cell(written(v.get(i) ?? '', formats[s])))] });
      if (series.length && count > 0 && series.length <= 12) {
        rows = [{ head: true, cells: [cell(''), ...names.map((n) => cell(n))] }, ...Array.from({ length: Math.min(count, MOST_POINTS) }, (_, i) => row(i))];
        // Of a long line the first stretch and the last point, and how many stand between them.
        if (count > MOST_POINTS) rows.push(...(count > MOST_POINTS + 1 ? [{ cells: [cell(`${plural(count - MOST_POINTS - 1, 'more point')}, not shown`), ...values.map(() => cell(''))] }] : []), row(count - 1));
      }
    } catch (error) {
      if (error instanceof ReadRefusal && error.code !== 'damaged') throw error;
    }
    const out: Block[] = [{ id, as: 'missing', what: `A chart${title ? `: ${title}` : ''}${rows.length ? '. Its numbers are in the table below' : ''}` }];
    if (rows.length) out.push({ id, as: 'table', rows });
    if (relation) this.charts.set(relation.target, out);
    return out;
  }
  /** The words of a diagram (SmartArt), as a list. */
  private diagram(relation: Relation | undefined, id: string): Block[] {
    const out: Block[] = [{ id, as: 'missing', what: 'A diagram' }];
    try {
      if (!relation || relation.outside || !this.zip.has(relation.target)) return out;
      const points = childrenOf(findNode({ name: '', full: '', attrs: {}, children: [xmlTree(this.zip.text(relation.target), { caps: this.caps })] }, 'ptLst'), 'pt');
      for (const point of points) {
        const letters = (node: XmlNode): string => childrenOf(node).map((c) => (c.name === 't' && c.full.startsWith('a:') ? textOf(c) : letters(c))).join('');
        const text = letters(point).trim();
        if (text) out.push({ id, as: 'item', depth: 0, ordered: false, runs: [{ text }] });
      }
      if (out.length > 1) out[0] = { id, as: 'missing', what: 'A diagram. Its words are in the list below' };
    } catch (error) {
      if (error instanceof ReadRefusal && error.code !== 'damaged') throw error;
    }
    return out;
  }

  /** Another document put inside this one: a web page, plain words or a Word file. */
  private chunk(node: XmlNode, story: Story, out: Block[]): void {
    const relation = story.relations.get(node.attrs['r:id'] ?? node.attrs.id ?? '');
    const id = story.ids();
    const inside: Block[] = [];
    if (relation && !relation.outside && this.zip.has(relation.target) && this.depth === 0) {
      const bytes = this.zip.bytes(relation.target);
      try {
        if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
          const pages = new WordReader(openZip(bytes, this.caps), this.caps, 1).read();
          for (const key of Object.keys(pages.pictures)) this.shelf.put(`${relation.target}/${key}`, pages.pictures[key].bytes, pages.pictures[key]);
          inside.push(...pages.chapters.flatMap((c) => c.blocks).map((b) => (b.as === 'picture' ? { ...b, picture: `${relation.target}/${b.picture}` } : b)));
        } else if (/\.(?:x?html?|txt)$/i.test(relation.target)) inside.push(...readHtmlWords(bytes, /\.txt$/i.test(relation.target), this.caps));
      } catch (error) {
        if (error instanceof ReadRefusal && error.code !== 'damaged' && error.code !== 'empty') throw error;
      }
    }
    if (!inside.length) return this.push(out, { id, as: 'missing', what: 'Another document, placed inside this one' });
    const rename = (block: Block): Block => {
      const renamed = { ...block, id: `${id}.${block.id}` } as Block;
      if ('runs' in renamed) renamed.runs = renamed.runs.map(({ to: _to, note: _note, ...run }) => run);
      if (renamed.as === 'table') renamed.rows = renamed.rows.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, blocks: c.blocks.map(rename) })) }));
      return renamed;
    };
    for (const block of inside) {
      const own = rename(block);
      this.push(out, own);
      if (own.as === 'heading') this.headings.push({ title: runsText(own.runs), level: own.level, block: own.id });
    }
  }

  // ── Tables ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  private table(node: XmlNode, story: Story, out: Block[]): void {
    const id = story.ids();
    const props = childOf(node, 'tblPr');
    const styleId = childOf(props, 'tblStyle')?.attrs.val ?? this.styles.usualFor('table');
    const looks = childOf(props, 'tblLook')?.attrs;
    const styledHead = this.styles.headRow(styleId) && (looks?.firstRow ? /^(?:1|true|on)$/.test(looks.firstRow) : (parseInt(looks?.val ?? '0', 16) & 0x20) !== 0);
    const widths = childrenOf(childOf(node, 'tblGrid'), 'gridCol').map((c) => Math.round((twips(c.attrs.w) ?? 0) * TWIP));
    const rows: TableRow[] = [];
    /** Cells that reach down, by the column they start in. */
    const reaching = new Map<number, { cell: TableRow['cells'][number]; across: number }>();

    const take = (parent: XmlNode): void => {
      for (const child of childrenOf(parent)) {
        if (child.name === 'sdt') take(childOf(child, 'sdtContent') ?? child);
        else if (child.name === 'customXml' || child.name === 'ins' || child.name === 'moveTo') take(child);
        else if (child.name === 'tr') row(child);
      }
    };
    const cellsOf = (parent: XmlNode): XmlNode[] => childrenOf(parent).flatMap((c) => (c.name === 'tc' ? [c] : c.name === 'sdt' ? cellsOf(childOf(c, 'sdtContent') ?? c) : c.name === 'customXml' ? cellsOf(c) : []));
    const row = (tr: XmlNode): void => {
      const trPr = childOf(tr, 'trPr');
      const gone = childOf(trPr, 'del');
      if (gone) return this.change(gone);
      if (childOf(trPr, 'ins')) this.change(childOf(trPr, 'ins') as XmlNode);
      if (on(childOf(trPr, 'hidden'))) return;
      const cells: TableRow['cells'] = [];
      let column = Number(childOf(trPr, 'gridBefore')?.attrs.val ?? 0) || 0;
      if (column > 0) cells.push({ blocks: [], ...(column > 1 ? { across: column } : {}) });
      for (const tc of cellsOf(tr)) {
        this.budget.cell();
        const tcPr = childOf(tc, 'tcPr');
        const across = Math.min(200, Math.max(1, Number(childOf(tcPr, 'gridSpan')?.attrs.val ?? 1) || 1));
        const down = childOf(tcPr, 'vMerge');
        const above = reaching.get(column);
        if (down && (down.attrs.val ?? 'continue') !== 'restart' && above) {
          above.cell.down = (above.cell.down ?? 1) + 1;
          column += across;
          // What an app left in a covered cell is not shown, but it was counted: ids stay the same either way.
          this.blocks(tc, { ...story, ids: story.ids, covered: true }, [], true);
          continue;
        }
        const blocks: Block[] = [];
        this.blocks(tc, story, blocks, true);
        const fill = paperColor(childOf(tcPr, 'shd')?.attrs.fill);
        const cell: TableRow['cells'][number] = { blocks, ...(across > 1 ? { across } : {}), ...(fill ? { fill } : {}) };
        cells.push(cell);
        if (down) reaching.set(column, { cell, across });
        else reaching.delete(column);
        column += across;
      }
      if (!cells.length) return;
      const said = on(childOf(trPr, 'tblHeader'));
      rows.push({ ...(said || (!rows.length && styledHead) ? { head: true } : {}), cells });
    };
    take(node);
    if (!rows.length) return;
    if (rows.length === 1) delete rows[0].head;
    // A first row that is bold from end to end is a head, whatever the file calls it.
    if (rows.length > 1 && !rows[0].head && rows[0].cells.length > 1) {
      const runs = rows[0].cells.map((c) => c.blocks.flatMap((b) => ('runs' in b ? b.runs : [])));
      if (runs.every((r) => r.length && r.every((x) => x.bold || !x.text.trim())) && !rows.slice(1).every((r) => r.cells.every((c) => c.blocks.every((b) => 'runs' in b && b.runs.every((x) => x.bold))))) rows[0].head = true;
    }
    for (const r of rows) if (r.head) for (const c of r.cells) for (const b of c.blocks) if ('runs' in b) for (const run of b.runs) delete run.bold;
    const block: Extract<Block, { as: 'table' }> = { id, as: 'table', rows, ...(widths.length > 1 && widths.every((w) => w > 0) ? { widths } : {}) };
    // "Table 1: …" stands above its table.
    const before = out[out.length - 1];
    if (before?.as === 'text' && ownText(before).length < 400 && (this.captions.has(before.id) || (/^\s*(?:table|tabelle|tableau|tabla|tabella|tabela|tabel|таблица|表)\s*\d/i.test(ownText(before)) && !before.runs.every((r) => r.code)))) {
      out.pop();
      block.caption = evenly(before.runs);
      this.moved.set(before.id, id);
    }
    this.push(out, block);
  }

  // ── At the end ──────────────────────────────────────────────────────────────────────────────────────────────────────

  private finish(blocks: Block[]): Pages {
    while (blocks.length && blocks[blocks.length - 1].as === 'page') blocks.pop();
    let merged = joinCode(captionsBelow(blocks, this.captions, this.moved), this.moved);
    if (!this.depth) {
      const made = headingsByHand(merged, this.guesses, this.sizes, this.headings.length > 0);
      merged = made.blocks;
      this.headings.push(...made.headings);
      this.headTitle ??= made.title;
    }

    const ids = new Set<string>();
    const all = (list: readonly Block[]): void => {
      for (const b of list) {
        ids.add(b.id);
        if (b.as === 'table') for (const r of b.rows) for (const c of r.cells) all(c.blocks);
      }
    };
    all(merged);
    const order = [...ids];
    const places = new Map(order.map((id, i) => [id, i]));
    const resolve = (name: string): string | undefined => {
      if (/^_top$/i.test(name)) return order[0];
      let at = this.bookmarks.get(name) ?? this.headings.find((h) => slugOf(h.title) === name)?.block;
      if (at?.startsWith('next:')) {
        const from = Number(at.slice(5));
        at = order.find((id) => parseInt(id, 10) >= from);
      }
      at = at && (this.moved.get(at) ?? at);
      if (!at || ids.has(at)) return at;
      // The paragraph itself was empty: the next thing there is.
      const from = parseInt(at, 10);
      return order.find((id) => parseInt(id, 10) >= from);
    };
    for (const run of this.linked) {
      const to = run.to && resolve(run.to);
      if (to) run.to = to;
      else delete run.to;
    }

    const props = this.tree2('core-properties');
    const embedded = this.zip.names.filter((n) => /^word\/embeddings\//i.test(n) && !this.zip.names.some((c) => /^word\/charts\//i.test(c) && /\.xlsx$/i.test(n))).length;
    const words = merged.slice(0, 400).map(ownText).join(' ');
    const direction = directionOf(words);
    const spoken = [...this.languages].sort((a, b) => b[1] - a[1])[0]?.[0];
    const asian = /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(words) && (words.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length ?? 0) * 4 > words.replace(/\s/g, '').length;
    const language = cleanLanguage(asian ? (this.styles.asian ?? (/[\u3040-\u30ff]/.test(words) ? 'ja' : /[\uac00-\ud7af]/.test(words) ? 'ko' : 'zh')) : direction === 'rtl' ? (this.styles.bidi ?? spoken) : spoken);
    const title = cleanTitle(textOf(childOf(props, 'title'))) ?? cleanTitle(this.headTitle);
    const author = cleanAuthor(textOf(childOf(props, 'creator')));
    const left: string[] = [];
    if (this.changes.size) left.push(`${plural(this.changes.size, 'tracked change')}, shown as accepted`);
    if (this.comments) left.push(plural(this.comments, 'comment'));
    if (embedded) left.push(plural(embedded, 'embedded file'));
    if (this.webPictures) left.push(plural(this.webPictures, 'picture from the web', 'pictures from the web'));
    if (this.zip.names.some((n) => /vbaProject\.bin$/i.test(n))) left.push('macros');
    if (this.hasHeads()) left.push('page headers and footers');
    return {
      ...(title ? { title } : {}),
      ...(author ? { author } : {}),
      ...(language ? { language } : {}),
      ...(direction ? { direction } : {}),
      chapters: [{ id: '1', title: title ?? '', blocks: merged }],
      outline: outlineOf(this.headings.sort((a, b) => (places.get(a.block) ?? 0) - (places.get(b.block) ?? 0))),
      notes: this.notes,
      pictures: this.shelf.pictures,
      left
    };
  }
  private tree2(type: string): XmlNode | undefined {
    const part = [...relationsOf(this.zip, '', this.caps).values()].find((r) => r.type === type)?.target ?? 'docProps/core.xml';
    try {
      return this.zip.has(part) ? xmlTree(this.zip.text(part), { caps: this.caps }) : undefined;
    } catch {
      return undefined;
    }
  }
  private hasHeads(): boolean {
    return [...this.relations.values()].some((r) => {
      if ((r.type !== 'header' && r.type !== 'footer') || r.outside || !this.zip.has(r.target) || this.zip.size(r.target) > 1024 * 1024) return false;
      return /<w:t[\s>]/.test(this.zip.text(r.target));
    });
  }
}

/** A Word file (.docx, .docm, .dotx) as blocks. */
export const readDocx = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): Pages => new WordReader(openZip(bytes, caps), caps, 0).read();

/** Its words, for the assistant and for the library. */
export const docxText = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): ReadText => pagesText(readDocx(bytes, caps), caps);

