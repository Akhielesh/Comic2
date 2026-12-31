// Rich text (.rtf) as blocks. The format is a stream of words with commands between them and groups that remember what
// was set: it is read once from start to end. What a group is for (the fonts, a picture, a header) decides what becomes
// of its words; a kind nobody here knows and that says it may be skipped is skipped.
import { addRun, Budget, captionsBelow, cleanLanguage, cleanLink, directionOf, evenly, hasWords, headingsByHand, inkColor, isCodeFont, joinCode, mayHead, orEmpty, outlineOf, ownText, pagesText, paperColor, PictureShelf, plainHeading, plural, putCaption, runsText, slugOf, tick, trimRuns, typedItem, type LineLook, type RunLook } from './blocks.js';
import { READ_CAPS, type ReadCaps } from './caps.js';
import { ReadRefusal, type Align, type Block, type Pages, type ReadText, type TableRow, type TextRun } from './contract.js';
import { meaningfulBullet } from './listNumbers.js';
import { ommlText } from './mathText.js';
import { cleanAuthor, cleanTitle } from './officePackage.js';
import { isSignFont, readCodePage, signs, startsPair } from './symbols.js';
import { findNode, type XmlNode } from './xml.js';

/** Windows character sets, as the font table numbers them, to code pages. */
const CHARSETS: Record<number, number> = { 0: 1252, 77: 10000, 128: 932, 129: 949, 130: 1361, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250, 254: 437, 255: 850 };
const LANGUAGES: Record<number, string> = {
  1025: 'ar', 1026: 'bg', 1027: 'ca', 1028: 'zh-TW', 1029: 'cs', 1030: 'da', 1031: 'de', 1032: 'el', 1033: 'en-US', 1034: 'es', 1035: 'fi', 1036: 'fr', 1037: 'he', 1038: 'hu', 1039: 'is', 1040: 'it', 1041: 'ja', 1042: 'ko', 1043: 'nl',
  1044: 'nb', 1045: 'pl', 1046: 'pt-BR', 1048: 'ro', 1049: 'ru', 1050: 'hr', 1051: 'sk', 1053: 'sv', 1054: 'th', 1055: 'tr', 1056: 'ur', 1057: 'id', 1058: 'uk', 1060: 'sl', 1061: 'et', 1062: 'lv', 1063: 'lt', 1065: 'fa', 1066: 'vi',
  1069: 'eu', 1081: 'hi', 2052: 'zh-CN', 2055: 'de-CH', 2057: 'en-GB', 2058: 'es-MX', 2060: 'fr-BE', 2070: 'pt-PT', 2074: 'sr', 3079: 'de-AT', 3081: 'en-AU', 3082: 'es-ES', 3084: 'fr-CA', 4105: 'en-CA'
};
const SIGNS: Record<string, string> = {
  tab: '\t', line: '\n', emdash: '\u2014', endash: '\u2013', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', bullet: '\u2022', lquote: '\u2018', rquote: '\u2019', ldblquote: '\u201c', rdblquote: '\u201d', lbr: '\n',
  zwj: '\u200d', zwnj: '\u200c', ltrmark: '\u200e', rtlmark: '\u200f'
};
/** Groups whose words are not the document's. */
const SILENT = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'listtable', 'listoverridetable', 'revtbl', 'rsidtbl', 'generator', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'filetbl', 'xmlnstbl', 'template', 'pgdsctbl', 'operator',
  'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'ftnsep', 'ftnsepc', 'ftncn', 'aftnsep', 'aftnsepc', 'aftncn', 'nonshppict', 'shprslt', 'objdata', 'objclass', 'objname', 'objalias', 'objsect',
  'bkmkend', 'atnid', 'atnauthor', 'annotation', 'atrfstart', 'atrfend', 'atndate', 'atnref', 'atntime', 'atnparent', 'atnicn', 'pn', 'pnseclvl', 'pntxta', 'pntxtb', 'blipuid', 'picprop', 'formfield', 'ffname', 'falt', 'panose', 'fname',
  'xe', 'tc', 'tcn', 'nonesttables', 'userprops', 'docvar', 'mmathPr', 'background', 'keycode', 'do', 'datafield', 'password', 'passwordhash', 'pgptbl', 'wgrffmtfilter', 'listpicture', 'fchars', 'lchars', 'title', 'author', 'subject', 'keywords', 'comment', 'doccomm',
  'company', 'manager', 'category', 'hlinkbase', 'creatim', 'revtim', 'printim', 'buptim', 'falt', 'leveltext', 'levelnumbers', 'staticval', 'linkval', 'propname', 'private1', 'nextfile', 'gridtbl', 'xmlopen', 'xmlclose', 'moveTo', 'factoidname'
]);
/** Groups that say they may be skipped and are read all the same. */
const READ_ON = new Set(['shppict', 'fldinst', 'bkmkstart', 'nesttableprops', 'shpinst', 'pntext', 'listtext', 'ud', 'shptxt', 'cs', 'dptxbxtext', 'moveTo']);

interface Letters {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  hidden: boolean;
  gone: boolean;
  caps: boolean;
  shift: '' | 'up' | 'down';
  color: number;
  pen: number;
  font: number;
  size: number;
  language: number;
}
const PLAIN: Letters = { bold: false, italic: false, underline: false, strike: false, hidden: false, gone: false, caps: false, shift: '', color: 0, pen: 0, font: -1, size: 24, language: 0 };

interface Para {
  align: Align;
  left: number;
  /** How far the first line stands out to the left: what a list typed by hand looks like. */
  first: number;
  style: number;
  outline: number;
  list: number;
  level: number;
  inTable: boolean;
  nest: number;
  rtl: boolean;
  before: boolean;
}
const PARA: Para = { align: 'start', left: 0, first: 0, style: 0, outline: -1, list: 0, level: 0, inTable: false, nest: 1, rtl: false, before: false };

type Use = 'words' | 'math' | 'silent' | 'mute' | 'fonts' | 'colors' | 'styles' | 'title' | 'author' | 'picture' | 'field' | 'instruction' | 'form' | 'mark' | 'bookmark';
interface Group {
  use: Use;
  letters: Letters;
  skip: number;
  /** What to do when it closes. */
  end?: () => void;
  star?: boolean;
  fresh?: boolean;
}

interface CellSpec {
  right: number;
  across?: 'first' | 'more';
  down?: 'first' | 'more';
  fill: number;
}
interface Nest {
  blocks: Block[];
  cells: Block[][];
  rows: { cells: Block[][]; spec: CellSpec[]; head: boolean; left: number }[];
  spec: CellSpec[];
  next: CellSpec;
  head: boolean;
  left: number;
  id: string;
}
const newNest = (): Nest => ({ blocks: [], cells: [], rows: [], spec: [], next: { right: 0, fill: 0 }, head: false, left: 0, id: '' });

/** Where words go: the document, a note, a box of text. */
interface Stream {
  out: Block[];
  runs: TextRun[];
  after: Block[];
  para: Para;
  nests: Nest[];
  mark: string | null;
  prefix: string;
  count: number;
  note: boolean;
  /** How far in the typed items of the list so far stand. */
  steps: number[];
  /** How the letters of this paragraph are set: their sizes together, how many, and whether all are bold. */
  look: { size: number; bold: boolean; letters: number };
}

class RichText {
  private at = 0;
  private readonly groups: Group[] = [];
  private group: Group = { use: 'words', letters: { ...PLAIN }, skip: 1 };
  private stream: Stream = this.newStream('');
  private readonly streams: Stream[] = [];
  private readonly fonts = new Map<number, { name: string; page: number }>();
  private readonly colors: string[] = [];
  private readonly styles = new Map<number, { name: string; outline: number }>();
  private page = 1252;
  private pageOfFont = 1252;
  private defaultFont = -1;
  private defaultLanguage = 0;
  private bytes: number[] = [];
  private readonly shelf: PictureShelf;
  private readonly budget: Budget;
  private readonly bookmarks = new Map<string, string>();
  private readonly linked = new Map<TextRun, string>();
  private readonly fields: { says: string; link?: string; to?: string; said?: boolean; form?: { type: number; is?: number; list: string[] } }[] = [];
  private readonly notes: Pages['notes'] = {};
  private readonly headings: { title: string; level: number; block: string }[] = [];
  private readonly languages = new Map<number, number>();
  private readonly guesses = new Map<string, LineLook>();
  private readonly sizes = new Map<number, number>();
  private readonly facts: { title: string; author: string } = { title: '', author: '' };
  private comments = 0;
  private readonly changes = new Set<string>();
  private embedded = 0;
  private hasHeads = false;
  private skipping = 0;
  private hex: number[] = [];
  private high = 0;
  private words = '';

  constructor(
    private readonly file: Uint8Array,
    private readonly caps: ReadCaps
  ) {
    this.shelf = new PictureShelf(caps);
    this.budget = new Budget(caps);
  }

  private newStream(prefix: string): Stream {
    return { out: [], runs: [], after: [], para: { ...PARA }, nests: [newNest()], mark: null, prefix, count: 0, note: prefix !== '', steps: [], look: { size: 0, bold: true, letters: 0 } };
  }

  read(): Pages {
    let i = 0;
    while (i < this.file.length && i < 1024 && this.file[i] !== 0x7b) i += 1;
    if (String.fromCharCode(...this.file.slice(i, i + 5)) !== '{\\rtf') throw new ReadRefusal('damaged');
    this.at = i;
    this.scan();
    while (this.streams.length) this.closeStream();
    this.endParagraph(true);
    this.closeTables(0);
    return this.finish();
  }

  // ── The stream of commands ──────────────────────────────────────────────────────────────────────────────────────────

  private scan(): void {
    const { file } = this;
    const end = file.length;
    while (this.at < end) {
      const c = file[this.at];
      if (c === 0x5c) {
        this.command();
        continue;
      }
      this.at += 1;
      if (c === 0x7b) {
        this.settle();
        if (this.groups.length >= 2000) throw new ReadRefusal('unsafe');
        this.groups.push(this.group);
        this.group = { use: this.group.use === 'field' ? 'words' : this.group.use, letters: { ...this.group.letters }, skip: this.group.skip, fresh: true };
        this.skipping = 0;
      } else if (c === 0x7d) {
        this.settle();
        this.skipping = 0;
        this.group.end?.();
        const above = this.groups.pop();
        if (!above) return;
        this.group = above;
        if (!this.groups.length) return;
        this.pageNow();
      } else if (c === 0x0d || c === 0x0a) continue;
      else this.letter(c);
    }
    this.settle();
  }

  private command(): void {
    const { file } = this;
    const c = file[this.at + 1];
    if (c === undefined) {
      this.at += 1;
      return;
    }
    const isLetter = (b: number): boolean => (b >= 0x61 && b <= 0x7a) || (b >= 0x41 && b <= 0x5a);
    if (!isLetter(c)) {
      this.at += 2;
      switch (c) {
        case 0x27: {
          const code = parseInt(String.fromCharCode(file[this.at] ?? 0x20, file[this.at + 1] ?? 0x20), 16);
          this.at += 2;
          if (!Number.isNaN(code)) this.letter(code);
          return;
        }
        case 0x2a:
          this.group.star = true;
          return;
        case 0x7e:
          return this.sign('\u00a0');
        case 0x5f:
          return this.sign('\u2011');
        case 0x2d:
        case 0x3a:
        case 0x7c:
          return;
        case 0x0d:
        case 0x0a:
          return this.paragraphMark();
        default:
          return this.letter(c);
      }
    }
    let to = this.at + 1;
    while (to < file.length && isLetter(file[to]) && to - this.at < 40) to += 1;
    const word = String.fromCharCode(...file.subarray(this.at + 1, to));
    let value: number | undefined;
    const from = to;
    if (file[to] === 0x2d) to += 1;
    while (to < file.length && file[to] >= 0x30 && file[to] <= 0x39 && to - from < 12) to += 1;
    if (to > from && !(to === from + 1 && file[from] === 0x2d)) value = Number(String.fromCharCode(...file.subarray(from, to)));
    if (file[to] === 0x20) to += 1;
    this.at = to;
    if (word === 'bin') {
      // Bytes as they are: braces in them mean nothing.
      const n = Math.max(0, Math.min(value ?? 0, file.length - to));
      if (this.group.use === 'picture' && this.picture) this.picture.raw = file.subarray(to, to + n);
      this.at = to + n;
      return;
    }
    if (word === 'u') return this.unicode(value ?? 0);
    this.act(word, value);
  }

  private unicode(value: number): void {
    this.settleBytes();
    const code = value < 0 ? value + 65536 : value;
    this.skipping = 0;
    if (code >= 0xd800 && code <= 0xdbff) this.high = code;
    else if (code >= 0xdc00 && code <= 0xdfff && this.high) {
      this.say(String.fromCharCode(this.high, code));
      this.high = 0;
    } else if (code >= 0xd800 && code <= 0xdfff) this.say('\ufffd');
    else this.say(code < 0 || code > 0x10ffff ? '\ufffd' : String.fromCodePoint(code));
    this.skipping = this.group.skip;
  }

  /** One byte of the file's own words. */
  private letter(byte: number): void {
    if (this.skipping > 0) {
      this.skipping -= 1;
      return;
    }
    this.group.fresh = false;
    if (this.group.use === 'picture') {
      const digit = byte >= 0x30 && byte <= 0x39 ? byte - 0x30 : byte >= 0x61 && byte <= 0x66 ? byte - 0x57 : byte >= 0x41 && byte <= 0x46 ? byte - 0x37 : -1;
      if (digit >= 0) this.hex.push(digit);
      if (this.hex.length > this.caps.pictureBytes * 2) this.hex.length = 0;
      return;
    }
    this.bytes.push(byte);
    if (this.bytes.length > 4096 && !startsPair(byte, this.pageOfFont)) this.settleBytes();
  }
  private sign(text: string): void {
    if (this.skipping > 0) {
      this.skipping -= 1;
      return;
    }
    this.settleBytes();
    this.say(text);
  }
  private settleBytes(): void {
    if (!this.bytes.length) return;
    const bytes = Uint8Array.from(this.bytes);
    this.bytes = [];
    this.say(isSignFont(this.fonts.get(this.group.letters.font)?.name) ? String.fromCharCode(...bytes) : readCodePage(bytes, this.pageOfFont));
  }
  private settle(): void {
    this.settleBytes();
    this.settleWords();
  }
  private pageNow(): void {
    this.pageOfFont = this.fonts.get(this.group.letters.font)?.page ?? this.page;
  }

  private say(text: string): void {
    switch (this.group.use) {
      case 'words':
        this.words += text;
        return;
      case 'fonts':
      case 'colors':
      case 'styles':
        for (const part of text.split(/(?<=;)/)) {
          this.table += part;
          if (part.endsWith(';')) this.tableEntry();
        }
        return;
      case 'title':
      case 'author':
        this.facts[this.group.use] += text;
        return;
      case 'instruction': {
        const field = this.fields[this.fields.length - 1];
        if (field) field.says += text;
        return;
      }
      case 'math': {
        const node = this.math[this.math.length - 1];
        if (!node) return;
        if (node.name === 'r') node.children.push({ name: 't', full: '', attrs: {}, children: [text] });
        else if (text.trim()) node.attrs.val = (node.attrs.val ?? '') + text.trim();
        return;
      }
      case 'mark':
        this.stream.mark = (this.stream.mark ?? '') + (isSignFont(this.fonts.get(this.group.letters.font)?.name) ? signs(text, this.fonts.get(this.group.letters.font)?.name) : text);
        return;
      case 'bookmark':
        this.name += text;
    }
  }
  /** Words with one look, put into the paragraph. */
  private settleWords(): void {
    if (!this.words) return;
    const raw = this.words;
    this.words = '';
    const { letters } = this.group;
    if (letters.hidden || letters.gone) return;
    const font = this.fonts.get(letters.font)?.name;
    const text = this.budget.words(isSignFont(font) || /[\uf020-\uf0ff]/.test(raw) ? signs(raw, font) : letters.caps ? raw.toLocaleUpperCase() : raw);
    const language = letters.language || this.defaultLanguage;
    if (language) this.languages.set(language, (this.languages.get(language) ?? 0) + text.length);
    const field = [...this.fields].reverse().find((f) => f.link || f.to);
    const color = inkColor(this.colors[letters.color]);
    const pen = letters.pen ? paperColor(this.colors[letters.pen]) : undefined;
    const look: RunLook = {
      ...(letters.bold ? { bold: true } : {}),
      ...(letters.italic ? { italic: true } : {}),
      ...(letters.underline && !field ? { underline: true } : {}),
      ...(letters.strike ? { strike: true } : {}),
      ...(isCodeFont(font) ? { code: true } : {}),
      ...(letters.shift ? { shift: letters.shift } : {}),
      ...(pen ? { mark: pen } : {}),
      ...(color && !field ? { color } : {}),
      ...(field?.link ? { link: field.link } : field?.to ? { to: field.to } : {})
    };
    const { runs, look: line, note } = this.stream;
    const n = text.trim().length;
    line.letters += n;
    line.size += n * letters.size;
    if (n && !letters.bold) line.bold = false;
    if (n && !note) this.sizes.set(letters.size, (this.sizes.get(letters.size) ?? 0) + n);
    addRun(runs, text, look);
    if (this.fields.length && n) this.fields[this.fields.length - 1].said = true;
    if (field?.to && !field.link) this.linked.set(runs[runs.length - 1], field.to);
  }

  private table = '';
  /** An equation on its way: the format writes it with the names Word's own files use, an "m" in front of each. */
  private readonly math: XmlNode[] = [];
  private name = '';
  private styleNow = 0;
  private styleOutline = -1;
  private tableFont = -1;
  private tableCharset = 0;
  private color: [number, number, number] | null = null;

  private tableEntry(): void {
    const entry = this.table.replace(/;[\s\S]*$/, '').trim();
    this.table = '';
    if (this.group.use === 'fonts') {
      if (this.tableFont >= 0 && entry && !this.fonts.has(this.tableFont)) {
        // "Arial CE", "Times New Roman Cyr": the old way of naming a set of letters.
        const set = /\b(CE|Cyr|Greek|Tur|Baltic|\(Hebrew\)|\(Arabic\)|\(Vietnamese\))$/.exec(entry)?.[1];
        const old = set && { CE: 1250, Cyr: 1251, Greek: 1253, Tur: 1254, Baltic: 1257, '(Hebrew)': 1255, '(Arabic)': 1256, '(Vietnamese)': 1258 }[set];
        this.fonts.set(this.tableFont, { name: entry.replace(/(?<!\s)\s+(?:CE|Cyr|Greek|Tur|Baltic|\(\w+\))$/, ''), page: this.tableCharset > 1 ? (CHARSETS[this.tableCharset] ?? this.page) : old ? old : this.page });
      }
    } else if (this.group.use === 'colors') {
      this.colors.push(this.color ? `#${this.color.map((n) => Math.min(255, Math.max(0, n)).toString(16).padStart(2, '0')).join('')}` : '');
      this.color = null;
    } else if (this.group.use === 'styles') {
      this.styles.set(this.styleNow, { name: entry.toLowerCase(), outline: this.styleOutline });
      this.styleNow = 0;
      this.styleOutline = -1;
    }
  }

  // ── What a command does ─────────────────────────────────────────────────────────────────────────────────────────────

  private act(word: string, value: number | undefined): void {
    const { group } = this;
    const sign = SIGNS[word];
    if (sign !== undefined) return this.sign(sign);
    // The first command of a group says what it is for.
    const first = group.fresh;
    group.fresh = false;
    if (group.use === 'fonts' || group.use === 'colors' || group.use === 'styles') this.settleBytes();
    if (first && (group.star || SILENT.has(word) || READ_ON.has(word) || word === 'pict' || word === 'field' || word === 'footnote' || word === 'fldrslt' || word === 'result' || word === 'upr' || word === 'object' || word === 'mmath' || group.use === 'math')) {
      if (this.open(word, group)) return;
      if (group.star) {
        group.use = 'silent';
        return;
      }
    }
    switch (group.use) {
      case 'silent':
      case 'bookmark':
        return;
      case 'form': {
        const field = this.fields[this.fields.length - 1];
        if (!field) return;
        field.form ??= { type: 0, list: [] };
        if (word === 'fftype') field.form.type = value ?? 0;
        // 25: nobody chose, so what it began with holds.
        else if (word === 'ffres' && value !== 25) field.form.is = value ?? 0;
        else if (word === 'ffdefres') field.form.is ??= value ?? 0;
        return;
      }
      case 'fonts':
        if (word === 'f') this.tableFont = value ?? 0;
        else if (word === 'fcharset') this.tableCharset = value ?? 0;
        else if (word === 'cpg' && value) this.tableCharset = Number(Object.entries(CHARSETS).find(([, page]) => page === value)?.[0] ?? 0);
        return;
      case 'colors':
        if (word === 'red' || word === 'green' || word === 'blue') {
          this.color ??= [0, 0, 0];
          this.color[word === 'red' ? 0 : word === 'green' ? 1 : 2] = value ?? 0;
        }
        return;
      case 'styles':
        if (word === 's') this.styleNow = value ?? 0;
        else if (word === 'cs' || word === 'ds' || word === 'ts') this.styleNow = -1 - (value ?? 0);
        else if (word === 'outlinelevel') this.styleOutline = value ?? -1;
        return;
      case 'picture':
        return this.pictureFact(word, value ?? 0);
    }
    if (this.lettersAct(word, value)) return;
    if (group.use === 'math' || group.use === 'mute' || group.use === 'instruction' || group.use === 'mark' || group.use === 'title' || group.use === 'author') return;
    this.paraAct(word, value);
  }

  /** True when the word opened a group of its own kind. */
  private open(word: string, group: Group): boolean {
    const past = group.use;
    if (past === 'silent' && word !== 'title' && word !== 'author') return true;
    if (past === 'math' || word === 'mmath') {
      this.settle();
      if (word === 'mctrlPr' || word === 'mmathPict' || !/^m[a-zA-Z]+$/.test(word)) {
        if (group.star || word === 'mmathPict') group.use = 'silent';
        return group.star || word === 'mmathPict';
      }
      const node: XmlNode = { name: word.slice(1), full: word, attrs: {}, children: [] };
      if (this.math.length >= 200) throw new ReadRefusal('unsafe');
      this.math[this.math.length - 1]?.children.push(node);
      this.math.push(node);
      group.use = 'math';
      group.end = () => {
        this.math.pop();
        if (this.math.length) return;
        const text = this.budget.words(ommlText(node));
        const { runs, after } = this.stream;
        if (!text) return;
        if (findNode(node, 'oMathPara') && !hasWords(runs)) after.push({ id: '', as: 'formula', text });
        else addRun(runs, text);
      };
      return true;
    }
    switch (word) {
      case 'fonttbl':
        group.use = 'fonts';
        this.table = '';
        return true;
      case 'colortbl':
        group.use = 'colors';
        this.table = '';
        return true;
      case 'stylesheet':
        group.use = 'styles';
        this.table = '';
        return true;
      case 'title':
      case 'author':
        group.use = this.facts[word] ? 'silent' : word;
        return true;
      case 'info':
        // Only two of its parts are taken; the rest say what they are and are silent.
        group.use = 'mute';
        return true;
      case 'pict':
        this.settle();
        group.use = 'picture';
        this.picture = { mime: '', width: 0, height: 0, sx: 100, sy: 100, raw: null };
        this.hex = [];
        group.end = () => this.endPicture();
        return true;
      case 'field':
        group.use = 'field';
        this.fields.push({ says: '' });
        group.end = () => {
          const { form, said } = this.fields.pop() ?? {};
          // A box to tick or a choice from a list: what was chosen stands only in its facts.
          const words = form?.type === 1 ? (form.is ? '\u2611' : '\u2610') : form?.type === 2 && !said ? form.list[form.is ?? 0] : '';
          if (words) addRun(this.stream.runs, this.budget.words(words));
        };
        return true;
      case 'formfield':
        group.use = 'form';
        return true;
      case 'ffl':
        group.use = 'bookmark';
        this.name = '';
        group.end = () => void this.fields[this.fields.length - 1]?.form?.list.push(this.name.trim());
        return true;
      case 'fldinst':
        group.use = 'instruction';
        group.end = () => {
          const field = this.fields[this.fields.length - 1];
          if (!field) return;
          const link = /^\s*HYPERLINK\b\s*(?:"([^"]*)"|([^\s\\"]+))?/i.exec(field.says);
          const anchor = /\\l\s+"?([^"\\]+?)"?(?:\s|$)/.exec(field.says)?.[1] ?? /^\s*(?:REF|PAGEREF)\s+([^\s\\]+)/i.exec(field.says)?.[1];
          const url = link && cleanLink(link[1] ?? link[2]);
          if (url) field.link = url;
          else if (link?.[1]?.startsWith('#')) field.to = link[1].slice(1);
          else if (anchor) field.to = anchor;
        };
        return true;
      case 'fldrslt':
      case 'result':
      case 'shppict':
        group.use = 'words';
        return true;
      case 'object':
        this.embedded += 1;
        group.use = 'mute';
        return true;
      case 'footnote': {
        this.settle();
        const n = Object.keys(this.notes).length + 1;
        const key = `f${n}`;
        this.notes[key] = [];
        const { runs } = this.stream;
        // The sign before it was put there as raised letters of its own, or is written by the program.
        const last = runs[runs.length - 1];
        const own = last && last.shift === 'up' && /^\s*[\w*\u2020\u2021\u00a7]{1,4}\s*$/.test(last.text) && !last.note ? runs.pop() : undefined;
        addRun(runs, own ? own.text.trim() : String(n), { shift: 'up', note: key });
        this.streams.push(this.stream);
        this.stream = this.newStream(`${key}.`);
        group.use = 'words';
        group.letters = { ...PLAIN };
        group.end = () => {
          this.notes[key] = this.closeStream();
        };
        return true;
      }
      case 'shpinst':
        group.use = 'mute';
        return true;
      case 'shptxt':
      case 'dptxbxtext': {
        this.settle();
        const above = this.stream;
        this.streams.push(above);
        this.stream = { ...this.newStream(`${above.prefix}${above.count + 1}t${(above.after.length + 1).toString()}.`), note: true };
        group.use = 'words';
        group.end = () => {
          const inside = this.closeStream();
          this.stream.after.push(...inside);
        };
        return true;
      }
      case 'listtext':
      case 'pntext':
        group.use = 'mark';
        this.stream.mark ??= '';
        return true;
      case 'bkmkstart':
        group.use = 'bookmark';
        this.name = '';
        group.end = () => {
          if (this.name.trim()) this.bookmarks.set(this.name.trim(), this.paraId());
        };
        return true;
      case 'nesttableprops':
        group.use = 'words';
        return true;
      case 'upr':
        group.use = 'mute';
        return true;
      case 'ud':
        group.use = 'words';
        return true;
      case 'annotation':
        this.comments += 1;
        group.use = 'silent';
        return true;
    }
    if (!SILENT.has(word)) return false;
    if (/^(?:header|footer)/.test(word)) {
      // Said only when there is something in it: every file from some programs has empty ones.
      let depth = 1;
      let words = 0;
      for (let i = this.at; i < this.file.length && depth && words < 3 && i - this.at < 20_000; i += 1) {
        const c = this.file[i];
        if (c === 0x7b) depth += 1;
        else if (c === 0x7d) depth -= 1;
        else if (c === 0x5c) {
          i += 1;
          while (i + 1 < this.file.length && /[a-z0-9-]/i.test(String.fromCharCode(this.file[i + 1]))) i += 1;
        } else if (c > 0x20) words += 1;
      }
      if (words >= 3) this.hasHeads = true;
    }
    group.use = 'silent';
    return true;
  }

  private lettersAct(word: string, value: number | undefined): boolean {
    const { letters } = this.group;
    const on = value !== 0;
    const set = <K extends keyof Letters>(key: K, to: Letters[K]): true => {
      if (letters[key] !== to) {
        this.settle();
        this.group.letters = { ...this.group.letters, [key]: to };
        if (key === 'font') this.pageNow();
      }
      return true;
    };
    switch (word) {
      case 'plain':
        this.settle();
        this.group.letters = { ...PLAIN, font: this.defaultFont };
        this.pageNow();
        return true;
      case 'b':
        return set('bold', on);
      case 'i':
        return set('italic', on);
      case 'ul':
      case 'uld':
      case 'uldb':
      case 'uldash':
      case 'ulw':
      case 'ulwave':
      case 'ulth':
        return set('underline', on);
      case 'ulnone':
        return set('underline', false);
      case 'strike':
      case 'striked':
        return set('strike', on);
      case 'v':
        return set('hidden', on);
      case 'caps':
        return set('caps', on);
      case 'deleted':
        if (on) this.changes.add(`d${this.changed}`);
        return set('gone', on);
      case 'revised':
        if (on) this.changes.add(`i${this.changed}`);
        return true;
      case 'revdttm':
      case 'revdttmdel':
        this.changed = value ?? 0;
        return true;
      case 'super':
        return set('shift', on ? 'up' : '');
      case 'sub':
        return set('shift', on ? 'down' : '');
      case 'nosupersub':
        return set('shift', '');
      case 'up':
        return set('shift', value ? 'up' : '');
      case 'dn':
        return set('shift', value ? 'down' : '');
      case 'cf':
        return set('color', value ?? 0);
      case 'highlight':
      case 'cb':
      case 'chcbpat':
        return set('pen', value ?? 0);
      case 'f':
        return set('font', value ?? 0);
      case 'fs':
        return set('size', value ?? 24);
      case 'lang':
        return set('language', value === 1024 ? 0 : (value ?? 0));
      case 'uc':
        this.group.skip = Math.max(0, value ?? 1);
        return true;
      case 'ansicpg':
        if (value) this.page = value;
        this.pageNow();
        return true;
      case 'mac':
        this.page = 10000;
        this.pageNow();
        return true;
      case 'pc':
        this.page = 437;
        this.pageNow();
        return true;
      case 'pca':
        this.page = 850;
        this.pageNow();
        return true;
      case 'deff':
        this.defaultFont = value ?? -1;
        if (letters.font < 0) set('font', this.defaultFont);
        return true;
      case 'deflang':
        this.defaultLanguage = value ?? 0;
        return true;
    }
    return false;
  }
  private changed = 0;

  private paraAct(word: string, value: number | undefined): void {
    const { stream } = this;
    const { para } = stream;
    switch (word) {
      case 'pard':
        stream.para = { ...PARA };
        return;
      case 'par':
        return this.paragraphMark();
      case 'sect':
        this.settle();
        this.endParagraph();
        return this.newPage();
      case 'sbknone':
        this.sameSection = true;
        return;
      case 'sectd':
        this.sameSection = false;
        return;
      case 'page':
        this.settle();
        if (hasWords(stream.runs) || stream.after.length) this.endParagraph(true);
        return this.newPage();
      case 'pagebb':
        para.before = value !== 0;
        return;
      case 'ql':
        para.align = 'start';
        return;
      case 'qc':
        para.align = 'center';
        return;
      case 'qr':
        para.align = 'end';
        return;
      case 'qj':
      case 'qd':
        para.align = 'justify';
        return;
      case 'li':
      case 'lin':
        para.left = value ?? 0;
        return;
      case 'fi':
        para.first = value ?? 0;
        return;
      case 's':
        para.style = value ?? 0;
        return;
      case 'outlinelevel':
        para.outline = value ?? -1;
        return;
      case 'ls':
        para.list = value ?? 0;
        return;
      case 'ilvl':
        para.level = Math.min(8, value ?? 0);
        return;
      case 'intbl':
        para.inTable = true;
        return;
      case 'itap':
        para.nest = Math.min(20, value ?? 1);
        if (para.nest > 0) para.inTable = true;
        return;
      case 'rtlpar':
        para.rtl = true;
        return;
      case 'ltrpar':
        para.rtl = false;
        return;
      case 'chftn': {
        // Inside its note the sign is not said again.
        if (stream.note) return;
        this.settle();
        addRun(stream.runs, String(Object.keys(this.notes).length + 1), { shift: 'up' });
        return;
      }
      case 'cell':
      case 'nestcell':
        this.settle();
        if (!para.inTable) para.inTable = true;
        if (word === 'cell') para.nest = 1;
        this.endParagraph(false, true);
        this.closeCell(word === 'cell' ? 1 : Math.max(2, para.nest));
        return;
      case 'row':
        return this.closeRow(1);
      case 'nestrow':
        return this.closeRow(Math.max(2, this.rowNest || para.nest));
      case 'trowd': {
        // The rows of a table in a table are described in a group of their own.
        const n = this.group.star || this.groups.some((g) => g.star && g.use === 'words') ? Math.max(2, para.nest) : 1;
        this.rowNest = n;
        const row = this.nestAt(n);
        row.spec = [];
        row.next = { right: 0, fill: 0 };
        row.head = false;
        row.left = 0;
        return;
      }
      case 'trhdr':
        this.nestAt(this.rowNest).head = true;
        return;
      case 'trleft':
        this.nestAt(this.rowNest).left = value ?? 0;
        return;
      case 'clmgf':
        this.nestAt(this.rowNest).next.across = 'first';
        return;
      case 'clmrg':
        this.nestAt(this.rowNest).next.across = 'more';
        return;
      case 'clvmgf':
        this.nestAt(this.rowNest).next.down = 'first';
        return;
      case 'clvmrg':
        this.nestAt(this.rowNest).next.down = 'more';
        return;
      case 'clcbpat':
        this.nestAt(this.rowNest).next.fill = value ?? 0;
        return;
      case 'cellx': {
        const row = this.nestAt(this.rowNest);
        row.spec.push({ ...row.next, right: value ?? 0 });
        row.next = { right: 0, fill: 0 };
        return;
      }
      case 'brdrb':
        this.lineUnder = true;
        return;
    }
  }
  private rowNest = 1;
  private sameSection = false;
  private lineUnder = false;
  private nestAt(level: number): Nest {
    const { nests } = this.stream;
    while (nests.length <= level) nests.push(newNest());
    return nests[level];
  }

  // ── Paragraphs ──────────────────────────────────────────────────────────────────────────────────────────────────────

  private paraId(): string {
    return `${this.stream.prefix}${this.stream.count + 1}`;
  }
  private paragraphMark(): void {
    this.settle();
    if (this.group.use === 'words') this.endParagraph();
  }
  private push(block: Block): void {
    this.budget.block();
    const { para, out } = this.stream;
    if (para.inTable) {
      const level = Math.max(1, para.nest);
      this.closeTables(level);
      const nest = this.nestAt(level);
      if (!nest.id) nest.id = `${block.id}.t`;
      nest.blocks.push(block);
      return;
    }
    this.closeTables(0);
    out.push(block);
  }
  private newPage(): void {
    const { para, out, note } = this.stream;
    if (this.sameSection) {
      this.sameSection = false;
      return;
    }
    if (note || para.inTable) return;
    this.closeTables(0);
    if (out.length && out[out.length - 1].as !== 'page') this.push({ id: `${this.paraId()}.p`, as: 'page' });
  }

  private endParagraph(only = false, cell = false): void {
    const { stream } = this;
    const { runs, after, para, mark, look: line } = stream;
    const id = this.paraId();
    if (only && !runs.length && !after.length) return;
    stream.count += 1;
    stream.runs = [];
    stream.look = { size: 0, bold: true, letters: 0 };
    stream.after = [];
    stream.mark = null;
    trimRuns(runs);
    const text = runsText(runs);
    const has = text.trim() !== '' || runs.some((r) => r.note);
    if (para.before && has && !para.inTable) this.newPage();
    const style = this.styles.get(para.style);
    const said = /^heading ([1-9])\b/.exec(style?.name ?? '')?.[1];
    const outline = para.outline >= 0 && para.outline < 9 ? para.outline : style && style.outline >= 0 && style.outline < 9 ? style.outline : said ? Number(said) - 1 : -1;
    const isTitle = style?.name === 'title';
    const direction = para.rtl ? { direction: 'rtl' as const } : {};
    const align = para.align !== 'start' ? { align: para.align } : {};
    const typed = has && para.first < 0 && mark === null && outline < 0 && !isTitle ? typedItem(text) : null;
    if (!typed || para.inTable) stream.steps = [];
    if (has) {
      const number = mark?.replace(/\s+/g, ' ').trim();
      if ((outline >= 0 || isTitle) && !para.inTable) {
        const level = Math.min(6, Math.max(1, outline + 1)) as 1 | 2 | 3 | 4 | 5 | 6;
        plainHeading(runs);
        if (number) runs.unshift({ text: `${number} ` });
        this.push({ id, ...direction, as: 'heading', level, runs, ...align });
        if (isTitle && outline < 0) this.facts.title ||= text;
        else if (!stream.note) this.headings.push({ title: runsText(runs), level, block: id });
      } else if (typed) {
        const { steps } = stream;
        while (steps.length && steps[steps.length - 1] > para.left) steps.pop();
        if (steps[steps.length - 1] !== para.left) steps.push(para.left);
        for (let cut = typed.length; cut > 0 && runs.length; ) {
          const take = Math.min(cut, runs[0].text.length);
          runs[0].text = runs[0].text.slice(take);
          cut -= take;
          if (!runs[0].text) runs.shift();
        }
        this.push({ id, ...direction, as: 'item', depth: Math.min(8, steps.length - 1), ordered: typed.ordered, ...tick(typed.ordered ? typed.mark : undefined, runs), runs });
      } else if (mark !== null || para.list > 0) {
        const ordered = Boolean(number && /[\p{L}\p{N}]/u.test(number));
        const sign = ordered ? number : meaningfulBullet(number ?? '');
        this.push({ id, ...direction, as: 'item', depth: para.level, ordered, ...tick(sign, runs), runs });
      } else if (/^(?:(?:intense )?quote|block text|quotations?)$/.test(style?.name ?? '')) this.push({ id, ...direction, as: 'quote', runs });
      else {
        const indent = Math.min(6, Math.max(0, Math.round(para.left / 720)));
        const isCaption = !para.inTable && /caption/.test(style?.name ?? '');
        if (isCaption) this.captions.add(id);
        else if (!para.inTable && !stream.note && !indent && !after.length && mayHead(text.trim())) this.guesses.set(id, { size: line.letters ? line.size / line.letters : 0, bold: line.bold, letters: line.letters });
        if (!isCaption || !putCaption(stream.out, runs)) this.push({ id, ...direction, as: 'text', runs, ...align, ...(indent ? { indent } : {}) });
      }
    } else if (mark && !after.length && outline < 0 && !isTitle && /[\p{L}\p{N}]/u.test(mark)) this.push({ id, ...direction, as: 'item', depth: para.level, ordered: true, ...tick(mark.replace(/\s+/g, ' ').trim(), runs), runs });
    else if (this.lineUnder && !after.length && !cell && !para.inTable) this.push({ id, as: 'rule' });
    this.lineUnder = false;
    after.forEach((block, i) => this.push(block.id ? block : { ...block, id: has || i ? `${id}.${i + 1}` : id }));
    if (!para.inTable && has) this.closeTables(0);
  }

  private closeStream(): Block[] {
    this.settle();
    this.endParagraph(true);
    this.stream.para = { ...PARA };
    this.closeTables(0);
    const { out } = this.stream;
    const above = this.streams.pop();
    if (above) this.stream = above;
    return out;
  }

  // ── Tables ──────────────────────────────────────────────────────────────────────────────────────────────────────────

  private closeCell(level: number): void {
    this.closeTables(level);
    const nest = this.nestAt(level);
    this.budget.cell();
    if (!nest.id) nest.id = `${this.stream.prefix}${this.stream.count}.t`;
    nest.cells.push(nest.blocks);
    nest.blocks = [];
  }
  private closeRow(level: number): void {
    this.settle();
    this.closeTables(level);
    const nest = this.nestAt(level);
    if (nest.cells.length) nest.rows.push({ cells: nest.cells, spec: nest.spec, head: nest.head, left: nest.left });
    nest.cells = [];
    nest.blocks = [];
  }
  /** Tables deeper than `level` are over: each goes into the cell it stands in. */
  private closeTables(level: number): void {
    const { nests, out } = this.stream;
    for (let at = nests.length - 1; at > level; at -= 1) {
      const nest = nests[at];
      if (nest.blocks.length || nest.cells.length) {
        // A row that never closed is still a row.
        if (nest.blocks.length) nest.cells.push(nest.blocks);
        nest.rows.push({ cells: nest.cells, spec: nest.spec, head: nest.head, left: nest.left });
      }
      nests.length = at;
      if (!nest.rows.length) continue;
      const block = this.tableOf(nest);
      if (!block) continue;
      this.budget.block();
      if (at > 1) this.nestAt(at - 1).blocks.push(block);
      else {
        const before = out[out.length - 1];
        if (before?.as === 'text' && this.captions.has(before.id)) block.caption = evenly((out.pop() as typeof before).runs);
        out.push(block);
      }
    }
  }
  private readonly captions = new Set<string>();
  private tableOf(nest: Nest): Extract<Block, { as: 'table' }> | null {
    // Columns are where cells end, in all rows together; edges a hair apart are one.
    const edges: number[] = [];
    for (const right of nest.rows.flatMap((r) => [r.left, ...r.spec.map((s) => s.right)]).sort((a, b) => a - b)) if (!edges.length || right - edges[edges.length - 1] > 30) edges.push(right);
    const column = (right: number): number => {
      let best = 0;
      edges.forEach((e, i) => {
        if (Math.abs(e - right) < Math.abs(edges[best] - right)) best = i;
      });
      return best;
    };
    const reaching = new Map<number, TableRow['cells'][number]>();
    const rows: TableRow[] = [];
    for (const row of nest.rows) {
      const cells: TableRow['cells'] = [];
      let from = column(row.left);
      let last: TableRow['cells'][number] | null = null;
      row.cells.forEach((blocks, i) => {
        const spec = row.spec[i];
        const to = spec ? Math.max(from + 1, column(spec.right)) : from + 1;
        const across = to - from;
        const start = from;
        from = to;
        if (spec?.across === 'more' && last) {
          last.across = (last.across ?? 1) + across;
          return;
        }
        const above = reaching.get(start);
        if (spec?.down === 'more' && above) {
          above.down = (above.down ?? 1) + 1;
          last = null;
          return;
        }
        const fill = spec?.fill ? paperColor(this.colors[spec.fill]) : undefined;
        last = { blocks, ...(across > 1 ? { across } : {}), ...(fill ? { fill } : {}) };
        cells.push(last);
        if (spec?.down === 'first') reaching.set(start, last);
        else reaching.delete(start);
      });
      if (cells.length) rows.push({ ...(row.head ? { head: true } : {}), cells });
    }
    if (!rows.some((r) => r.cells.some((c) => c.blocks.length))) return null;
    if (rows.length === 1) delete rows[0].head;
    if (rows.length > 1 && !rows[0].head && rows[0].cells.length > 1 && rows[0].cells.every((c) => c.blocks.length && c.blocks.every((b) => 'runs' in b && b.runs.every((r) => r.bold || !r.text.trim())))) rows[0].head = true;
    for (const r of rows) if (r.head) for (const c of r.cells) for (const b of c.blocks) if ('runs' in b) for (const run of b.runs) delete run.bold;
    const widths = edges.slice(1).map((e, i) => Math.round((e - edges[i]) / 15));
    return { id: nest.id, as: 'table', rows, ...(widths.length > 1 && widths.every((w) => w > 0) ? { widths } : {}) };
  }

  // ── Pictures ────────────────────────────────────────────────────────────────────────────────────────────────────────

  private picture: { mime: string; width: number; height: number; sx: number; sy: number; raw: Uint8Array | null } | null = null;
  private pictures = 0;

  private pictureFact(word: string, value: number): void {
    const p = this.picture;
    if (!p) return;
    if (word === 'picwgoal') p.width = value;
    else if (word === 'pichgoal') p.height = value;
    else if (word === 'picscalex') p.sx = value || 100;
    else if (word === 'picscaley') p.sy = value || 100;
    else if (/^(?:pngblip|jpegblip|emfblip|wmetafile|pmmetafile|dibitmap|wbitmap|macpict)$/.test(word)) p.mime = word;
  }
  private endPicture(): void {
    const p = this.picture;
    this.picture = null;
    if (!p) return;
    const key = `picture-${(this.pictures += 1)}`;
    const digits = this.hex;
    this.hex = [];
    const look = this.shelf.add(key, () => {
      if (p.raw) return p.raw.slice();
      const bytes = new Uint8Array(digits.length >> 1);
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = (digits[i * 2] << 4) | digits[i * 2 + 1];
      return bytes;
    });
    const [width, height] = p.width && p.height ? [Math.round((p.width / 15) * (p.sx / 100)), Math.round((p.height / 15) * (p.sy / 100))] : [look?.width, look?.height];
    const block: Block = look ? { id: '', as: 'picture', picture: key, ...(width && height ? { width, height } : {}) } : { id: '', as: 'missing', what: /metafile|emf/.test(p.mime) ? 'A Windows drawing' : 'A picture' };
    // A second form of the same picture, for older programs, is not a second picture.
    if (!look && !digits.length && !p.raw) return;
    this.stream.after.push(block);
  }

  // ── At the end ──────────────────────────────────────────────────────────────────────────────────────────────────────

  private finish(): Pages {
    const moved = new Map<string, string>();
    const made = headingsByHand(joinCode(captionsBelow(this.stream.out, this.captions, moved), moved), this.guesses, this.sizes, this.headings.length > 0);
    const out = made.blocks;
    this.headings.push(...made.headings);
    this.facts.title ||= made.title ?? '';
    while (out.length && out[out.length - 1].as === 'page') out.pop();
    const ids = new Set(out.map((b) => b.id));
    const order = out.map((b) => b.id);
    for (const [run, to] of this.linked) {
      const named = this.bookmarks.get(to) ?? this.headings.find((h) => slugOf(h.title) === to)?.block;
      const at = named && (moved.get(named) ?? named);
      const found = at && (ids.has(at) ? at : order.find((id) => parseInt(id, 10) >= parseInt(at, 10)));
      if (found) run.to = found;
      else delete run.to;
    }
    const words = out.slice(0, 400).map(ownText).join(' ');
    const direction = directionOf(words);
    const title = cleanTitle(this.facts.title);
    const author = cleanAuthor(this.facts.author);
    const spoken = [...this.languages].sort((a, b) => b[1] - a[1])[0]?.[0];
    const language = cleanLanguage(spoken === undefined ? undefined : LANGUAGES[spoken]);
    const left: string[] = [];
    if (this.changes.size) left.push(`${plural(this.changes.size, 'tracked change')}, shown as accepted`);
    if (this.comments) left.push(plural(this.comments, 'comment'));
    if (this.embedded) left.push(plural(this.embedded, 'embedded file'));
    if (this.hasHeads) left.push('page headers and footers');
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
}

/** A rich text file (.rtf) as blocks. */
export const readRtf = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): Pages => new RichText(bytes, caps).read();

export const rtfText = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS): ReadText => pagesText(readRtf(bytes, caps), caps);
