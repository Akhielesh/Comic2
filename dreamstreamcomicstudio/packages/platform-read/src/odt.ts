// OpenDocument text (LibreOffice, OpenOffice, Google Docs) as blocks, on the same rules as the Word reader: styles
// through their parents, lists counted as the file counts them, changes shown as the final text.
import { addRun, Budget, captionsBelow, cleanAlt, cleanLanguage, cleanLink, directionOf, evenly, hasWords, inkColor, isCodeFont, joinCode, orEmpty, outlineOf, ownText, pagesText, paperColor, PictureShelf, plainHeading, plural, putCaption, runsText, slugOf, tick, trimRuns, withoutPage, type RunLook } from './blocks.js';
import { READ_CAPS, type ReadCaps } from './caps.js';
import { ReadRefusal, type Align, type Block, type Pages, type ReadText, type TableRow, type TextRun } from './contract.js';
import { letters as lettersIn, meaningfulBullet, numberIn } from './listNumbers.js';
import { mathmlText } from './mathText.js';
import { cleanAuthor, cleanTitle, eachPart } from './officePackage.js';
import { isSignFont, signs } from './symbols.js';
import { childOf, childrenOf, findNode, textOf, xmlTree, type XmlNode } from './xml.js';
import { openZip, type Zip } from './zip.js';

interface Look {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  hidden?: boolean;
  caps?: boolean;
  shift?: 'up' | 'down' | 'none';
  color?: string;
  mark?: string;
  font?: string;
  language?: string;
}
interface Style {
  name: string;
  shown: string;
  parent?: string;
  letters: Look;
  align?: Align;
  left?: number;
  before?: boolean;
  after?: boolean;
  rtl?: boolean;
  list?: string;
  outline?: number;
  fill?: string;
  width?: number;
  hidden?: boolean;
}
interface Level {
  bullet?: string;
  format: string;
  prefix: string;
  suffix: string;
  start: number;
  shows: number;
}
interface ListAt {
  style?: string;
  counts: number[];
  depth: number;
}

/** "2.54cm" in CSS pixels. */
const pixels = (raw: string | undefined): number | undefined => {
  const m = /^(-?[\d.]+)(cm|mm|in|pt|pc|px)$/.exec(raw ?? '');
  return m ? Number(m[1]) * { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, pc: 16, px: 1 }[m[2] as 'cm'] : undefined;
};
const defined = <T extends object>(look: T): T => {
  for (const k of Object.keys(look) as (keyof T)[]) if (look[k] === undefined) delete look[k];
  return look;
};
const lookOf = (p: XmlNode | undefined): Look => {
  if (!p) return {};
  const a = p.attrs;
  const position = a['style:text-position'];
  const lift = position && /^-?\d/.test(position) ? parseFloat(position) : undefined;
  return defined<Look>({
    bold: a['fo:font-weight'] ? a['fo:font-weight'] === 'bold' || Number(a['fo:font-weight']) >= 600 : undefined,
    italic: a['fo:font-style'] ? a['fo:font-style'] !== 'normal' : undefined,
    underline: a['style:text-underline-style'] ? a['style:text-underline-style'] !== 'none' : undefined,
    strike: (a['style:text-line-through-style'] ?? a['style:text-line-through-type']) ? (a['style:text-line-through-style'] ?? a['style:text-line-through-type']) !== 'none' : undefined,
    hidden: a['text:display'] ? a['text:display'] === 'none' : undefined,
    caps: a['fo:text-transform'] ? a['fo:text-transform'] === 'uppercase' : undefined,
    shift: position ? (position.startsWith('super') || (lift ?? 0) > 0 ? 'up' : position.startsWith('sub') || (lift ?? 0) < 0 ? 'down' : 'none') : undefined,
    color: a['fo:color'] ? (inkColor(a['fo:color']) ?? '') : undefined,
    mark: a['fo:background-color'] ? (paperColor(a['fo:background-color']) ?? '') : undefined,
    font: a['style:font-name'] ?? a['fo:font-family'],
    language: a['fo:language'] && a['fo:language'] !== 'none' ? `${a['fo:language']}${a['fo:country'] && a['fo:country'] !== 'none' ? `-${a['fo:country']}` : ''}` : undefined
  });
};
const alignOf = (raw: string | undefined): Align | undefined => (raw === 'center' ? 'center' : raw === 'end' || raw === 'right' ? 'end' : raw === 'justify' ? 'justify' : raw === 'start' || raw === 'left' ? 'start' : undefined);

type Piece = { text: string; look: RunLook } | { block: Block };

class OpenDocument {
  private readonly styles = new Map<string, Style>();
  private readonly lists = new Map<string, (Level | undefined)[]>();
  private outlineLevels: (Level | undefined)[] = [];
  private readonly outlineCounts: number[] = [];
  private readonly shelf: PictureShelf;
  private readonly budget: Budget;
  private readonly bookmarks = new Map<string, string>();
  private readonly linked = new Map<TextRun, string>();
  private readonly notes: Pages['notes'] = {};
  private readonly headings: { title: string; level: number; block: string }[] = [];
  private readonly languages = new Map<string, number>();
  private readonly byId = new Map<string, number[]>();
  private readonly byStyle = new Map<string, number[]>();
  private count = 0;
  private prefix = '';
  private inTable = 0;
  private comments = 0;
  private changes = 0;
  private embedded = 0;
  private web = 0;
  private inContents = 0;
  private title?: string;
  private rtl = 0;

  constructor(
    private readonly zip: Zip,
    private readonly caps: ReadCaps
  ) {
    this.shelf = new PictureShelf(caps);
    this.budget = new Budget(caps);
  }

  read(): Pages {
    if (!this.zip.has('content.xml')) throw new ReadRefusal('damaged');
    if (this.zip.has('META-INF/manifest.xml') && /<(?:\w+:)?encryption-data\b/.test(this.zip.text('META-INF/manifest.xml'))) throw new ReadRefusal('password');
    const common = this.zip.has('styles.xml') ? xmlTree(this.zip.text('styles.xml'), { caps: this.caps }) : undefined;
    for (const part of childrenOf(common)) this.learn(part);
    let out: Block[] = [];
    eachPart(this.zip, 'content.xml', this.caps, new Set(['document-content', 'body', 'text']), (node) => {
      if (/^(?:automatic-styles|styles|font-face-decls)$/.test(node.name)) this.learn(node);
      else this.block(node, out, []);
    });
    while (out.length && out[out.length - 1].as === 'page') out.pop();
    out = joinCode(captionsBelow(out, this.captions, this.moved), this.moved);
    const first = out[0]?.id;
    for (const [run, to] of this.linked) {
      const at = this.bookmarks.get(to) ?? this.bookmarks.get(to.replace(/\|.*$/, '')) ?? this.headings.find((h) => h.title === to.replace(/\|outline$/, '').replace(/^[\d.]+\s*/, ''))?.block ?? this.headings.find((h) => slugOf(h.title) === to)?.block ?? (to === 'top' ? first : undefined);
      if (at) run.to = this.moved.get(at) ?? at;
      else delete run.to;
    }
    const facts = this.zip.has('meta.xml') ? childOf(xmlTree(this.zip.text('meta.xml'), { caps: this.caps, forgive: true }), 'meta') : undefined;
    const title = cleanTitle(textOf(childOf(facts, 'title'))) ?? cleanTitle(this.title);
    const author = cleanAuthor(textOf(childOf(facts, 'initial-creator')) || textOf(childOf(facts, 'creator')));
    const words = out.slice(0, 400).map(ownText).join(' ');
    const direction = directionOf(words);
    const language = cleanLanguage([...this.languages].sort((a, b) => b[1] - a[1])[0]?.[0] ?? this.styles.get('paragraph/')?.letters.language);
    const left: string[] = [];
    if (this.changes) left.push(`${plural(this.changes, 'tracked change')}, shown as accepted`);
    if (this.comments) left.push(plural(this.comments, 'comment'));
    if (this.embedded) left.push(plural(this.embedded, 'embedded file'));
    if (this.web) left.push(plural(this.web, 'picture from the web', 'pictures from the web'));
    if (this.zip.names.some((n) => /^(?:Basic|Scripts)\//.test(n))) left.push('macros');
    if (childrenOf(childOf(common, 'master-styles'), 'master-page').some((m) => childrenOf(m).some((c) => /^(?:header|footer)/.test(c.name) && textOf(c).trim()))) left.push('page headers and footers');
    return orEmpty({
      ...(title ? { title } : {}),
      ...(author ? { author } : {}),
      ...(language ? { language } : {}),
      ...(direction ? { direction } : {}),
      chapters: [{ id: '1', title: title ?? '', blocks: out }],
      outline: outlineOf(this.headings),
      notes: this.notes,
      pictures: this.shelf.pictures,
      left
    });
  }

  // ── Styles ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  private learn(part: XmlNode): void {
    for (const node of childrenOf(part)) {
      if (node.name === 'style' || node.name === 'default-style') {
        const family = node.attrs['style:family'] ?? '';
        const name = node.attrs['style:name'] ?? '';
        const para = childOf(node, 'paragraph-properties')?.attrs ?? {};
        const section = childOf(node, 'section-properties')?.attrs;
        const outline = node.attrs['style:default-outline-level'];
        const style: Style = defined<Style>({
          name,
          shown: (node.attrs['style:display-name'] ?? name.replace(/_20_/g, ' ')).toLowerCase(),
          parent: node.attrs['style:parent-style-name'],
          letters: lookOf(childOf(node, 'text-properties')),
          align: alignOf(para['fo:text-align']),
          left: pixels(para['fo:margin-left']),
          before: para['fo:break-before'] === 'page' || Boolean(node.attrs['style:master-page-name'] && family === 'paragraph') || undefined,
          after: para['fo:break-after'] === 'page' || undefined,
          rtl: para['style:writing-mode'] ? /^rl/.test(para['style:writing-mode']) : undefined,
          list: node.attrs['style:list-style-name'],
          outline: outline ? Number(outline) : undefined,
          fill: paperColor(childOf(node, 'table-cell-properties')?.attrs['fo:background-color']),
          width: pixels(childOf(node, 'table-column-properties')?.attrs['style:column-width']),
          hidden: section?.['text:display'] === 'none' || undefined
        });
        this.styles.set(`${family}/${name}`, style);
      } else if (node.name === 'list-style') this.lists.set(node.attrs['style:name'] ?? '', this.levels(node));
      else if (node.name === 'outline-style') this.outlineLevels = this.levels(node);
    }
  }
  private levels(node: XmlNode): (Level | undefined)[] {
    const out: (Level | undefined)[] = [];
    for (const level of childrenOf(node)) {
      const a = level.attrs;
      const at = Number(a['text:level']) - 1;
      if (!(at >= 0 && at < 10)) continue;
      const font = childOf(level, 'text-properties')?.attrs;
      out[at] = {
        ...(level.name === 'list-level-style-bullet' ? { bullet: signs(a['text:bullet-char'] ?? '', font?.['style:font-name'] ?? font?.['fo:font-family']) } : level.name === 'list-level-style-image' ? { bullet: '\u2022' } : {}),
        format: a['style:num-format'] ?? '',
        prefix: a['style:num-prefix'] ?? '',
        suffix: a['style:num-suffix'] ?? '',
        start: Number(a['text:start-value'] ?? 1),
        shows: Math.max(1, Number(a['text:display-levels'] ?? 1))
      };
    }
    return out;
  }
  private chain(family: string, name: string | undefined): Style[] {
    const out: Style[] = [];
    for (let s = name === undefined ? undefined : this.styles.get(`${family}/${name}`); s && !out.includes(s) && out.length < 32; s = s.parent === undefined ? undefined : this.styles.get(`${family}/${s.parent}`)) out.push(s);
    return out;
  }
  private say(level: Level | undefined, levels: readonly (Level | undefined)[], counts: readonly number[], at: number): string {
    if (!level || level.bullet !== undefined || !level.format) return '';
    const write = (n: number, format: string): string => (format === 'a' ? lettersIn(n) : format === 'A' ? lettersIn(n, 'A') : format === 'i' ? numberIn(n, 'lowerRoman') : format === 'I' ? numberIn(n, 'upperRoman') : String(n));
    const parts: string[] = [];
    for (let i = Math.max(0, at - level.shows + 1); i <= at; i += 1) if (levels[i]?.format || i === at) parts.push(write(counts[i] ?? levels[i]?.start ?? 1, levels[i]?.format ?? '1'));
    return `${level.prefix}${parts.join('.')}${level.suffix}`.trim();
  }

  // ── Blocks ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  private push(out: Block[], block: Block): void {
    this.budget.block();
    out.push(block);
  }
  private nextId(): string {
    return `${this.prefix}${(this.count += 1)}`;
  }
  private blocks(node: XmlNode, out: Block[], lists: readonly ListAt[]): void {
    for (const child of childrenOf(node)) this.block(child, out, lists);
  }

  private block(node: XmlNode, out: Block[], lists: readonly ListAt[], mark?: { ordered: boolean; mark?: string }): void {
    switch (node.name) {
      case 'h':
      case 'p':
        return this.paragraph(node, out, lists, mark);
      case 'list':
        return this.list(node, out, lists);
      case 'numbered-paragraph':
        return this.blocks(node, out, lists);
      case 'table':
        return this.table(node, out);
      case 'tracked-changes':
        this.changes += childrenOf(node, 'changed-region').length;
        return;
      case 'section':
        if (node.attrs['text:display'] === 'none' || this.chain('section', node.attrs['text:style-name'])[0]?.hidden) return;
        return this.blocks(node, out, lists);
      case 'table-of-content':
      case 'illustration-index':
      case 'table-index':
      case 'alphabetical-index':
      case 'user-index':
      case 'object-index':
        this.inContents += 1;
        this.blocks(childOf(node, 'index-body') ?? node, out, lists);
        this.inContents -= 1;
        return;
      case 'index-title':
      case 'bibliography':
      case 'index-body':
        return this.blocks(node, out, lists);
      case 'frame':
      case 'g':
      case 'custom-shape':
      case 'rect':
        for (const b of this.frame(node, this.nextId())) this.push(out, b);
        return;
      case 'bookmark':
      case 'bookmark-start':
        this.bookmarks.set(node.attrs['text:name'] ?? '', `${this.prefix}${this.count + 1}`);
        return;
      case 'soft-page-break':
        return;
    }
  }

  private list(node: XmlNode, out: Block[], above: readonly ListAt[]): void {
    const depth = above.length;
    const style = node.attrs['text:style-name'] ?? above[depth - 1]?.style;
    const levels = this.lists.get(style ?? '') ?? [];
    const id = node.attrs['xml:id'] ?? node.attrs['text:id'];
    const goesOn = node.attrs['text:continue-list'];
    let counts = above[depth - 1]?.counts;
    if (!counts) {
      counts = (goesOn ? this.byId.get(goesOn) : node.attrs['text:continue-numbering'] === 'true' ? this.byStyle.get(style ?? '') : undefined) ?? [];
      if (style) this.byStyle.set(style, counts);
    }
    if (id) this.byId.set(id, counts);
    if (depth > 0) counts.length = Math.min(counts.length, depth);
    const at: ListAt = { style, counts, depth };
    const lists = [...above, at];
    for (const item of childrenOf(node)) {
      if (item.name !== 'list-item' && item.name !== 'list-header') continue;
      let first = item.name === 'list-item';
      const start = item.attrs['text:start-value'];
      for (const child of childrenOf(item)) {
        if (child.name === 'list') {
          this.block(child, out, lists);
          first = false;
          continue;
        }
        if (!first || (child.name !== 'p' && child.name !== 'h')) {
          this.block(child, out, lists);
          continue;
        }
        first = false;
        // Its paragraph may name a list of its own, which then says how it looks.
        const own = this.chain('paragraph', child.attrs['text:style-name']).find((s) => s.list !== undefined)?.list;
        const shape = (own && !node.attrs['text:style-name'] && this.lists.get(own)) || levels;
        const level = shape[depth];
        counts[depth] = start !== undefined ? Number(start) : counts[depth] === undefined ? (level?.start ?? 1) : counts[depth] + 1;
        counts.length = depth + 1;
        const said = this.say(level, shape, counts, depth);
        const sign = level?.bullet === undefined ? undefined : meaningfulBullet(level.bullet);
        this.block(child, out, lists, said ? { ordered: true, mark: said } : { ordered: false, ...(sign ? { mark: sign } : {}) });
      }
    }
  }

  private paragraph(node: XmlNode, out: Block[], lists: readonly ListAt[], item?: { ordered: boolean; mark?: string }): void {
    const id = this.nextId();
    const chain = this.chain('paragraph', node.attrs['text:style-name']);
    const pick = <K extends keyof Style>(k: K): Style[K] | undefined => chain.find((s) => s[k] !== undefined)?.[k];
    const called = (node.attrs['text:style-name'] ?? '').replace(/_20_/g, ' ').toLowerCase();
    const named = (re: RegExp): boolean => (chain.length ? chain.some((s) => re.test(s.shown)) : re.test(called));
    const base = this.lettersOf(chain);
    if (base.hidden) return;
    const isTitle = named(/^title$/);
    const heading = isTitle ? undefined : node.name === 'h' ? Number(node.attrs['text:outline-level'] ?? 1) : undefined;
    const pieces: Piece[] = [];
    this.inline(node, base, {}, id, pieces);
    const align = pick('align');
    const look = { ...(align && align !== 'start' ? { align } : {}) };
    const direction = pick('rtl') ? { direction: 'rtl' as const } : {};
    // A break of the page belongs to the style made for this one paragraph, or to its parent, never to the default.
    if (pick('before') && !this.inTable && !this.prefix && out.length && out[out.length - 1].as !== 'page') this.push(out, { id: `${id}.0`, as: 'page' });

    const runs: TextRun[] = [];
    const after: Block[] = [];
    const before: Block[] = [];
    let captioned: string | null = null;
    for (const piece of pieces) {
      if ('block' in piece) (hasWords(runs) ? after : before).push(piece.block);
      else {
        const run = { ...piece.look };
        const to = run.to;
        addRun(runs, piece.text, run);
        if (to) this.linked.set(runs[runs.length - 1], to);
      }
    }
    if (this.inContents) {
      const last = runs[runs.length - 1];
      if (last) last.text = withoutPage(last.text);
      for (const run of runs) run.text = run.text.replace(/\t+/g, ' ');
    }
    trimRuns(runs);
    if (heading !== undefined || isTitle) plainHeading(runs);
    let part = 0;
    const put = (block: Block, own = false): void => this.push(out, own ? block : { ...block, id: part++ === 0 && !runs.length ? id : `${id}.${part}` });
    for (const block of before) put(block, block.id !== id);
    const text = runsText(runs);
    if (text.trim() || runs.some((r) => r.note)) {
      if (heading !== undefined || isTitle) {
        const level = Math.min(6, Math.max(1, heading ?? 1)) as 1 | 2 | 3 | 4 | 5 | 6;
        let number = item?.mark;
        if (heading !== undefined && !item && node.attrs['text:is-list-header'] !== 'true') {
          const at = level - 1;
          const own = this.outlineLevels[at];
          this.outlineCounts[at] = this.outlineCounts[at] === undefined ? (own?.start ?? 1) : this.outlineCounts[at] + 1;
          this.outlineCounts.length = at + 1;
          number = this.say(own, this.outlineLevels, this.outlineCounts, at);
        }
        if (number) runs.unshift({ text: `${number} ` });
        this.push(out, { id, ...direction, as: 'heading', level, runs, ...look });
        if (isTitle) this.title ??= text;
        else if (!this.inTable && !this.prefix) this.headings.push({ title: runsText(runs), level, block: id });
      } else if (item) this.push(out, { id, ...direction, as: 'item', depth: Math.max(0, lists.length - 1), ordered: item.ordered, ...tick(item.mark, runs), runs });
      else if (named(/^(?:quotations?|quote|block quotation|block text)$/)) this.push(out, { id, ...direction, as: 'quote', runs });
      else if (named(/^(?:caption|image caption|illustration|figure|drawing|text)$/) && (captioned = putCaption(out, runs))) this.moved.set(id, captioned);
      else {
        if (named(/^(?:table caption|caption|table)$/)) this.captions.add(id);
        const indent = Math.min(8, lists.length || Math.max(0, Math.round((pick('left') ?? 0) / 48)));
        this.push(out, { id, ...direction, as: 'text', runs, ...look, ...(indent ? { indent } : {}) });
      }
      if (direction.direction) this.rtl += text.length;
    } else if (item?.ordered && !before.length && !after.length) this.push(out, { id, ...direction, as: 'item', depth: Math.max(0, lists.length - 1), ordered: true, ...tick(item.mark, runs), runs });
    else if (!before.length && !after.length && named(/^horizontal line$/)) this.push(out, { id, as: 'rule' });
    for (const block of after) put(block, block.id !== id);
    if (pick('after') && !this.inTable && !this.prefix) this.push(out, { id: `${id}.p`, as: 'page' });
  }
  private readonly moved = new Map<string, string>();
  private readonly captions = new Set<string>();

  private lettersOf(chain: readonly Style[]): Look {
    return Object.assign({}, this.styles.get('paragraph/')?.letters, ...[...chain].reverse().map((s) => s.letters)) as Look;
  }

  // ── Words ───────────────────────────────────────────────────────────────────────────────────────────────────────────

  private inline(node: XmlNode, look: Look, link: { link?: string; to?: string }, id: string, out: Piece[]): void {
    const add = (raw: string, extra: RunLook = {}): void => {
      if (!raw || look.hidden) return;
      const text = this.budget.words(look.caps ? raw.toLocaleUpperCase() : isSignFont(look.font) ? signs(raw, look.font) : raw.replace(/\u00ad/g, ''));
      if (look.language) this.languages.set(look.language, (this.languages.get(look.language) ?? 0) + text.length);
      const linked = Boolean(link.link || link.to);
      out.push({
        text,
        look: {
          ...(look.bold ? { bold: true as const } : {}),
          ...(look.italic ? { italic: true as const } : {}),
          ...(look.underline && !linked ? { underline: true as const } : {}),
          ...(look.strike ? { strike: true as const } : {}),
          ...(isCodeFont(look.font) ? { code: true as const } : {}),
          ...(look.shift === 'up' || look.shift === 'down' ? { shift: look.shift } : {}),
          ...(look.color && !linked ? { color: look.color } : {}),
          ...(look.mark ? { mark: look.mark } : {}),
          ...link,
          ...extra
        }
      });
    };
    for (const child of node.children) {
      if (typeof child === 'string') {
        // Spaces beyond the first are written as elements; line ends are only the file's own.
        const last = out[out.length - 1];
        const words = child.replace(/[ \t\r\n]+/g, ' ');
        add(last && 'text' in last && last.text.endsWith(' ') && !last.look.note ? words.replace(/^ /, '') : words);
        continue;
      }
      const a = child.attrs;
      switch (child.name) {
        case 's':
          add('\u00a0'.repeat(Math.min(200, Math.max(1, Number(a['text:c'] ?? 1) || 1))).replace(/^\u00a0/, ' '));
          break;
        case 'tab':
          add('\t');
          break;
        case 'line-break':
          add('\n');
          break;
        case 'span': {
          const chain = this.chain('text', a['text:style-name']);
          this.inline(child, { ...look, ...(Object.assign({}, ...[...chain].reverse().map((s) => s.letters)) as Look) }, link, id, out);
          break;
        }
        case 'a': {
          const href = a['xlink:href'] ?? '';
          const url = cleanLink(href);
          this.inline(child, look, url ? { link: url } : href.startsWith('#') ? { to: href.slice(1) } : {}, id, out);
          break;
        }
        case 'bookmark':
        case 'bookmark-start':
        case 'reference-mark':
        case 'reference-mark-start':
          this.bookmarks.set(a['text:name'] ?? '', id);
          break;
        case 'bookmark-ref':
        case 'reference-ref':
          this.inline(child, look, a['text:ref-name'] ? { to: a['text:ref-name'] } : link, id, out);
          break;
        case 'note':
          this.note(child, add);
          break;
        case 'annotation':
          this.comments += 1;
          break;
        case 'annotation-end':
        case 'soft-page-break':
        case 'bookmark-end':
        case 'reference-mark-end':
        case 'change':
        case 'change-start':
        case 'change-end':
        case 'script':
        case 'forms':
          break;
        case 'fieldmark': {
          // A box to tick or a choice from a list, as a form has them: what was chosen stands only in its facts.
          const facts = (name: string): string[] => childrenOf(child, 'param').filter((p) => p.attrs['field:name'] === name).map((p) => p.attrs['field:value'] ?? '');
          if (/FORMCHECKBOX$/.test(a['field:type'] ?? '')) add(facts('Checkbox_Checked')[0] === 'true' ? '\u2611' : '\u2610');
          else if (/FORMDROPDOWN$/.test(a['field:type'] ?? '')) add(facts('Dropdown_ListEntry')[Number(facts('Dropdown_Selected')[0] ?? 0)] ?? '');
          break;
        }
        case 'ruby':
          add(textOf(childOf(child, 'ruby-base')), { over: textOf(childOf(child, 'ruby-text')).trim() });
          break;
        case 'frame':
        case 'g':
        case 'custom-shape':
        case 'rect':
        case 'ellipse':
        case 'line':
        case 'connector':
        case 'path': {
          const found = this.frame(child, id);
          const maths = found.length === 1 && found[0].as === 'formula' ? found[0].text : undefined;
          if (maths && textOf(node).trim()) add(maths);
          else for (const block of found) out.push({ block });
          break;
        }
        default:
          this.inline(child, look, link, id, out);
      }
    }
  }

  private note(node: XmlNode, add: (text: string, extra?: RunLook) => void): void {
    const kind = node.attrs['text:note-class'] === 'endnote' ? 'e' : 'f';
    const key = `${kind}${Object.keys(this.notes).length + 1}`;
    const [count, prefix] = [this.count, this.prefix];
    this.count = 0;
    this.prefix = `${key}.`;
    const inside: Block[] = [];
    const body = childOf(node, 'note-body');
    if (body) this.blocks(body, inside, []);
    this.count = count;
    this.prefix = prefix;
    this.notes[key] = inside;
    add(textOf(childOf(node, 'note-citation')).trim() || String(Object.keys(this.notes).length), { shift: 'up', note: key });
  }

  // ── Frames and tables ───────────────────────────────────────────────────────────────────────────────────────────────

  private frame(node: XmlNode, id: string): Block[] {
    const out: Block[] = [];
    const words = (name: string): string | undefined => textOf(childOf(node, name)).replace(/\s+/g, ' ').trim() || undefined;
    const alt = cleanAlt(words('desc')) ?? cleanAlt(words('title'));
    const size = { width: Math.round(pixels(node.attrs['svg:width']) ?? 0), height: Math.round(pixels(node.attrs['svg:height']) ?? 0) };
    let drawn = false;
    let missing: string | undefined;
    for (const child of childrenOf(node)) {
      if (child.name === 'object' || child.name === 'object-ole') {
        const path = (child.attrs['xlink:href'] ?? '').replace(/^\.\//, '').replace(/\/$/, '');
        const own = childOf(child, 'math');
        let tree = own;
        if (!tree && child.name === 'object' && path && this.zip.has(`${path}/content.xml`)) {
          try {
            tree = xmlTree(this.zip.text(`${path}/content.xml`), { caps: this.caps });
          } catch (error) {
            if (error instanceof ReadRefusal && error.code !== 'damaged') throw error;
          }
        }
        if (tree?.name === 'math') {
          const text = mathmlText(tree);
          if (text) return [{ id, as: 'formula', text: this.budget.words(text) }];
        }
        const chart = tree && findNode(tree, 'chart');
        const title = chart && findNode(chart, 'title');
        missing = chart ? `A chart${title && textOf(title).trim() ? `: ${textOf(title).replace(/\s+/g, ' ').trim()}` : ''}` : 'An embedded file';
        if (!chart) this.embedded += 1;
      } else if (child.name === 'image' && !drawn) {
        const href = (child.attrs['xlink:href'] ?? '').replace(/^\.\//, '');
        if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
          this.web += 1;
          missing = `A picture kept on the web${alt ? ` (${alt})` : ''}`;
          continue;
        }
        const look = href && this.zip.has(href) ? this.shelf.add(href, () => this.zip.bytes(href)) : null;
        if (look) {
          drawn = true;
          const [width, height] = size.width && size.height ? [size.width, size.height] : [look.width, look.height];
          out.push({ id, as: 'picture', picture: href, ...(alt ? { alt } : {}), ...(width && height ? { width, height } : {}) });
        } else missing ??= `A picture${alt ? ` (${alt})` : ''}`;
      } else if (child.name === 'text-box') this.inTableless(() => this.blocks(child, out, []));
      else if (child.name === 'p' || child.name === 'list') this.inTableless(() => this.block(child, out, []));
      else if (child.name === 'frame' || child.name === 'g' || child.name === 'custom-shape' || child.name === 'rect') out.push(...this.frame(child, id));
    }
    if (!drawn && missing) out.unshift({ id, as: 'missing', what: missing });
    return out;
  }
  /** Inside a frame there are no pages. */
  private inTableless(run: () => void): void {
    this.inTable += 1;
    run();
    this.inTable -= 1;
  }

  private table(node: XmlNode, out: Block[]): void {
    const id = this.nextId();
    const widths: number[] = [];
    const rows: TableRow[] = [];
    const take = (parent: XmlNode, head: boolean): void => {
      for (const child of childrenOf(parent)) {
        const times = Math.min(200, Math.max(1, Number(child.attrs['table:number-columns-repeated'] ?? child.attrs['table:number-rows-repeated'] ?? 1) || 1));
        if (child.name === 'table-column') for (let i = 0; i < times; i += 1) widths.push(Math.round(this.chain('table-column', child.attrs['table:style-name'])[0]?.width ?? 0));
        else if (child.name === 'table-columns' || child.name === 'table-header-columns' || child.name === 'table-column-group') take(child, head);
        else if (child.name === 'table-header-rows') take(child, true);
        else if (child.name === 'table-rows' || child.name === 'table-row-group') take(child, head);
        else if (child.name === 'table-row') {
          const cells: TableRow['cells'] = [];
          for (const cell of childrenOf(child)) {
            if (cell.name !== 'table-cell') continue;
            const again = Math.min(100, Math.max(1, Number(cell.attrs['table:number-columns-repeated'] ?? 1) || 1));
            for (let i = 0; i < again; i += 1) {
              this.budget.cell();
              const blocks: Block[] = [];
              this.inTableless(() => this.blocks(cell, blocks, []));
              const [across, down] = [Number(cell.attrs['table:number-columns-spanned'] ?? 1), Number(cell.attrs['table:number-rows-spanned'] ?? 1)];
              const fill = this.chain('table-cell', cell.attrs['table:style-name']).find((s) => s.fill)?.fill;
              cells.push({ blocks, ...(across > 1 ? { across: Math.min(200, across) } : {}), ...(down > 1 ? { down: Math.min(5000, down) } : {}), ...(fill ? { fill } : {}) });
            }
          }
          if (cells.length) rows.push({ ...(head ? { head: true } : {}), cells });
        }
      }
    };
    take(node, false);
    if (!rows.length) return;
    if (rows.length === 1) delete rows[0].head;
    if (rows.length > 1 && !rows[0].head && rows[0].cells.length > 1) {
      const runs = rows[0].cells.map((c) => c.blocks.flatMap((b) => ('runs' in b ? b.runs : [])));
      if (runs.every((r) => r.length && r.every((x) => x.bold || !x.text.trim()))) rows[0].head = true;
    }
    for (const r of rows) if (r.head) for (const c of r.cells) for (const b of c.blocks) if ('runs' in b) for (const run of b.runs) delete run.bold;
    const before = out[out.length - 1];
    const caption = before?.as === 'text' && this.captions.has(before.id) ? before.runs : undefined;
    if (caption) this.moved.set((out.pop() as Block).id, id);
    this.push(out, { id, as: 'table', rows, ...(caption ? { caption: evenly(caption) } : {}), ...(widths.length > 1 && widths.every((w) => w > 0) ? { widths } : {}) });
  }
}

/** An OpenDocument text (.odt, .ott) as blocks. */
export const readOdt = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): Pages => new OpenDocument(openZip(bytes, caps), caps).read();

export const odtText = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): ReadText => pagesText(readOdt(bytes, caps), caps);
