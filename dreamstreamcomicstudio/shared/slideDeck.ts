// Slides inside a chat answer. The model writes a deck as one ```slides block of plain Markdown, one slide after
// another between --- lines, and this file lays it out: every element gets its place here, so nothing can overlap and
// the PowerPoint file can always be made. The words stay in the answer, so "make slide 3 shorter" has them to work on.
// A picture of the chat is named by its address (pagePictures.ts) and handed in by whoever has it.
//
// The looks are adapted from the deck templates of nexu-io/codex-slides at f33cb5d54bd2 (src/lib/templates.ts, MIT,
// © 2026 Nexu and Codex Slides contributors): their palettes, renamed, with the text, panel and three of the accent
// colours set so words stay readable (slideDeck.test.ts). Attribution: docs/chat/CREDITS-OPEN-DESIGN.md.

import { DECK_LIMITS, type ChartType, type DeckElement, type DeckImage, type DeckParagraph, type DeckRect, type DeckSpec, type Slide, type TextRole } from '../packages/platform-core/src/contract/deck.js';
import { MODEL_LIMITS, SCHEMA_LIMITS } from '../packages/platform-core/src/contract/schema.js';
import { decodeBase64, imageSize, sniffImage } from '../packages/platform-render/src/imageSize.js';
import { mostlyFromTheRight, textOn } from '../packages/platform-render/src/style.js';
import { fencesIn, type Fence } from './websitePage.js';

/** The fence language of a deck. */
export const SLIDES_LANG = 'slides';

/** The last deck in the text, or null. */
export const lastSlidesIn = (text: string): Fence | null => fencesIn(text).filter((f) => f.lang === SLIDES_LANG).at(-1) ?? null;

/** The newest deck of a text that stops in the middle of it: the block was never closed. Null when it is whole. */
export const cutSlidesIn = (text: string): Fence | null => {
  const last = lastSlidesIn(text);
  return last && !last.closed ? last : null;
};

/** The line between two slides. */
const BETWEEN = /^[ \t]*-{3,}[ \t]*$/m;

/** A ``` line, or null: its mark, its language, and whether it stands where a block may start or end (websitePage.ts, fencesIn). */
const fenceOf = (row: string): { mark: string; lang: string; outer: boolean } | null => {
  const [, indent = '', mark = '', info = ''] = /^([ \t]*)(`{3,}|~{3,})([^]*)$/.exec(row) ?? [];
  if (!mark || (mark[0] === '`' && info.includes('`'))) return null;
  return { mark, lang: info.trim().split(/\s+/)[0].toLowerCase(), outer: /^ {0,3}$/.test(indent) };
};
/** What follows a bare fence that does not end the deck: the next slide, or the fence that does. */
const DECK_GOES_ON = /^\s*(?:-{3,}[ \t\r]*\n\s*(?:#|>|!\[|(?:stat|when|chart|statement):)|`{3,}[ \t\r]*(?:\n|$))/i;

/** A line of code as `code` on a slide; one that holds a ` stands between two of them, as Markdown has it. */
const asCode = (row: string): string => {
  const code = row.trimEnd();
  if (!code.trim() || code.includes('``')) return row;
  return code.includes('`') ? `\`\` ${code} \`\`` : `\`${code}\``;
};

/**
 * The text with the code blocks inside its decks taken apart. A deck ends at the first bare ``` line, so one of code on
 * a slide would end it there. The fence lines go, and each line of the code becomes `code` of its own, so that
 * "# a comment" is not read as a heading. A --- line starts the next slide, also when the code before it never ended,
 * unless the code goes on behind it, as in a YAML file.
 */
export const withoutInnerFences = (text: string): string => {
  const rows = (text || '').split('\n');
  const fences = rows.map(fenceOf);
  const out: string[] = [];
  let block: { mark: string; deck: boolean } | null = null;
  /** The fence that opened the code we are in. */
  let code = '';
  /** Where the last code of this slide ended. */
  let ended = -1;
  let found = false;
  let ahead = 0;
  /** The lines after the next fence, when that one is bare. */
  const afterNext = (i: number): string => {
    ahead = Math.max(ahead, i + 1);
    while (ahead < rows.length && !fences[ahead]) ahead += 1;
    return fences[ahead] && !fences[ahead]?.lang ? rows.slice(ahead + 1, ahead + 6).join('\n') : '';
  };
  rows.forEach((row, i) => {
    const fence = fences[i];
    if (BETWEEN.test(row)) {
      const next = code ? afterNext(i) : '';
      if (!DECK_GOES_ON.test(next) && !MARKED.test(next)) {
        code = '';
        ended = -1;
      }
    }
    if (code) {
      if (fence?.mark.startsWith(code) && !fence.lang) {
        code = '';
        ended = out.length;
      } else out.push(asCode(row));
      return;
    }
    if (fence && block?.deck && (fence.lang ? fence.lang !== SLIDES_LANG : DECK_GOES_ON.test(afterNext(i)))) {
      code = fence.mark;
      found = true;
      return;
    }
    if (fence?.outer) {
      if (!block) block = { mark: fence.mark, deck: fence.lang === SLIDES_LANG };
      else if (fence.mark.startsWith(block.mark) && !fence.lang) block = null;
    }
    out.push(row);
  });
  const last = block as { mark: string; deck: boolean } | null;
  // One fence closed both the code and the deck: nothing of the slide follows it.
  if (last?.deck && ended >= 0 && !out[ended]?.trim() && !MARKED.test(out.slice(ended, ended + 6).join('\n'))) out.splice(ended, 0, last.mark);
  return found ? out.join('\n') : text;
};

export interface DeckLook {
  name: string;
  /** The codex-slides template its palette comes from. */
  source: string;
  /** What it suits, for the model's choice. */
  suits: string;
  bg: string;
  text: string;
  accent: string;
  /** Panels behind words. */
  tint: string;
  /** What is drawn beside the title of the cover, and of the end. */
  cover: 'rings' | 'block' | 'circles' | 'bars' | 'rules' | 'sun' | 'orbit';
}

export const DECK_LOOKS: readonly DeckLook[] = [
  { name: 'Boardroom', source: 'strategy-boardroom-slate', suits: 'business reviews, strategy, plans', bg: '#F5F7FA', text: '#0D1B2A', accent: '#1F6FEB', tint: '#E3EAF4', cover: 'rings' },
  { name: 'Swiss', source: 'craft-swiss-international', suits: 'product, design, anything plain and exact', bg: '#FFFFFF', text: '#111111', accent: '#E4002B', tint: '#F3F4F6', cover: 'block' },
  { name: 'Editorial', source: 'pitch-editorial-story', suits: 'stories, brands, talks', bg: '#F7F3EC', text: '#141414', accent: '#CB4519', tint: '#EDE4D6', cover: 'sun' },
  { name: 'Midnight', source: 'pitch-midnight-traction', suits: 'space, science, night, launches, investor pitches', bg: '#0E1A2B', text: '#EAF0FF', accent: '#F4B400', tint: '#1B2A44', cover: 'orbit' },
  { name: 'Terminal', source: 'data-terminal-dark', suits: 'technology, data, markets', bg: '#0B0F19', text: '#E2E8F0', accent: '#22D3EE', tint: '#182234', cover: 'bars' },
  { name: 'Executive', source: 'strategy-executive-warm', suits: 'proposals, consulting, health', bg: '#FBFAF7', text: '#10231F', accent: '#0F766E', tint: '#E6EFEA', cover: 'circles' },
  { name: 'Mono', source: 'strategy-mono-authority', suits: 'formal reports, law, policy', bg: '#FFFFFF', text: '#111827', accent: '#111827', tint: '#F0F1F3', cover: 'rules' },
  { name: 'Journal', source: 'acad-journal-clean', suits: 'research, classes, theses', bg: '#FFFFFF', text: '#0B1220', accent: '#1E3A8A', tint: '#E9EDF7', cover: 'rules' },
  { name: 'Workbook', source: 'train-workbook', suits: 'training, workshops, how-tos', bg: '#FFFBEB', text: '#1C1917', accent: '#B45309', tint: '#FBEFC9', cover: 'block' },
  { name: 'Civic', source: 'gov-civic-clean', suits: 'nature, community, charities', bg: '#F8FAFC', text: '#0C1F1B', accent: '#047857', tint: '#E2F0EA', cover: 'circles' },
  { name: 'Momentum', source: 'sales-momentum-bold', suits: 'sales, sport, energy', bg: '#FFFFFF', text: '#1A1A1A', accent: '#C94A09', tint: '#FFF1E8', cover: 'block' },
  { name: 'Scrapbook', source: 'life-scrapbook-warm', suits: 'families, birthdays, travel, hobbies', bg: '#FFF1F2', text: '#1C1917', accent: '#E11D48', tint: '#FDDFE3', cover: 'circles' }
];

// ── Reading the text ─────────────────────────────────────────────────────────

/** Finds a picture of the chat by its id (pagePictures.ts): its data address, or undefined when it is not there. */
export type PictureOf = (id: string) => string | undefined;

interface Picture {
  url: string;
  /** Its width over its height. */
  shape: number;
  alt: string;
}

interface Item {
  text: string;
  bullet: boolean;
  indent: number;
  /** "1. Mix": its number stays in the text. */
  step?: true;
}

interface Column {
  head: string;
  items: Item[];
}

interface SlideText {
  title: string;
  /** Written with a single #: the cover, a new part, or the last word. */
  big: boolean;
  items: Item[];
  columns: Column[];
  table: string[][];
  chart: ChartType | null;
  quote: string[];
  stats: { value: string; label: string }[];
  /** Moments from left to right. */
  times: { when: string; what: string }[];
  /** One sentence alone on a slide in the accent colour. */
  statement: string;
  pictures: Picture[];
  /** Pictures that could not be put in: their descriptions stand there instead. */
  lost: number;
  source: string;
  notes: string[];
}

const emptySlide = (): SlideText => ({ title: '', big: false, items: [], columns: [], table: [], chart: null, quote: [], stats: [], times: [], statement: '', pictures: [], lost: 0, source: '', notes: [] });

/** How many things other than a title, plain words and a picture it holds. */
const blocksIn = (s: SlideText): number => [s.columns, s.table, s.quote, s.stats, s.times, s.statement].filter((b) => b.length).length;
const hasContent = (s: SlideText): boolean => Boolean(s.title || s.items.length || s.pictures.length || blocksIn(s));

const line = (text: string): Item => ({ text, bullet: false, indent: 0 });

/** Characters a deck may not hold (platform-core's schema/check.ts): controls, bidi overrides, half letters. */
// eslint-disable-next-line no-control-regex
const REFUSED = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]|\p{Cs}/gu;

/** "| a | b |" as its cells; a \| inside a cell is a plain bar. */
const cellsOf = (row: string): string[] =>
  row.replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, ' ').trim());

/** "Note：" as a Chinese or Japanese keyboard writes it. */
const WIDE_COLON = /^(\s*[*_]{0,2}(?:theme|look|size|title|(?:speaker )?notes?|sources?|stat|when|chart|statement)\s*)：/i;
/** Lines that belong to the slide even when they come after its notes. */
const NOT_A_NOTE = /^(?:[*_]{0,2}sources?\s*:|(?:stat|when):.*\||statement:|chart:\s*(?:bar|column|line|pie|donut)\b|\|)/i;
/** A line that starts something: a heading, a point, a row, a picture or a word like "stat:". */
const MARKED = /^\s*(?:#|>|\||!\[|(?:[-*+•]|\d{1,2}[.)])\s|[*_]{0,2}(?:theme|look|size|title|(?:speaker )?notes?|sources?|stat|when|chart|statement)\s*[:：])/i;
const POINT = /^(?:[-*+•]|\d{1,2}[.)])\s+(.+)$/;
/** What becomes something else than words: a picture, and a <br>. Inside `code` they are words. */
const PICTURE = /(`[^`]*`)|<br\s*\/?>|!\[([^\]]*)\]\(\s*(?:picture:([0-9a-f]{8})\b)?[^)]*\)/gi;

/** A picture the file can hold (PNG, JPEG or WebP, up to 5 MB), with the shape its first bytes tell. */
const pictureFrom = (url: string | undefined, alt: string): Picture | null => {
  const head = /^data:(image\/\w+);base64,/.exec(url ?? '');
  if (!url || !head || url.length * 0.75 > SCHEMA_LIMITS.assetDataMaxBytes) return null;
  const from = head[0].length;
  const first = decodeBase64(url.slice(from, from + 200_000));
  const type = first && sniffImage(first);
  const size = first && type && imageSize(first, type);
  // The file is refused when an address names another type than its picture has.
  return size ? { url: type === head[1] ? url : `data:${type};base64,${url.slice(from)}`, shape: size.width / size.height, alt } : null;
};

/** A heading with more words than a title has room for is read as words. */
const isParagraph = (heading: string): boolean => linesOf(measure(line(heading), true), MIN_TITLE, WIDTH * SLIDE_PT['16:9'].w) > 4;

const readSlide = (lines: string[], pictureOf?: PictureOf): SlideText => {
  const s = emptySlide();
  let inNotes = false;
  for (const raw of lines) {
    // A picture that cannot be put in leaves its description.
    const text = raw.trim().replace(PICTURE, (_, code?: string, alt?: string, id?: string) => {
      if (code !== undefined || alt === undefined) return code ?? ' ';
      const picture = id ? pictureFrom(pictureOf?.(id.toLowerCase()), alt) : null;
      if (picture) s.pictures.push(picture);
      else s.lost += 1;
      return picture ? '' : alt;
    }).trim();
    // "Note: say this" right under a title: the points after it are the slide's, unless the note leads up to them.
    const said = s.notes.filter(Boolean);
    if (inNotes && s.title && !s.big && !s.items.length && !blocksIn(s) && said.length === 1 && !said[0].endsWith(':') && POINT.test(text)) inNotes = false;
    if (inNotes && !NOT_A_NOTE.test(text)) {
      s.notes.push(plain(text));
      continue;
    }
    if (!text || /^[-*+•]$/.test(text)) continue;
    const into = s.columns.at(-1)?.items ?? s.items;
    let m: RegExpExecArray | null;
    if ((m = /^\*{0,2}(?:speaker )?notes?\s*:\*{0,2}\s*(.*)$/i.exec(text))) {
      inNotes = true;
      s.notes.push(plain(m[1]));
    } else if ((m = /^(#{1,6})\s+(.+?)\s*#*$/.exec(text))) {
      if (!s.title && isParagraph(m[2])) into.push(line(m[2]));
      else if (!s.title && m[1].length <= 2) {
        s.title = m[2];
        s.big = m[1].length === 1;
      } else s.columns.push({ head: m[2], items: [] });
    } else if ((m = /^chart:\s*(bar|column|line|pie|donut)\b/i.exec(text))) {
      const kind = m[1].toLowerCase();
      s.chart = kind === 'line' ? 'line' : kind === 'pie' || kind === 'donut' ? 'pie' : 'bar';
    } else if ((m = /^stat:\s*(.+?)\s*(?:\|\s*(.*))?$/i.exec(text))) s.stats.push({ value: m[1], label: m[2] ?? '' });
    // Without its bar it is a line of an invitation: "When: Friday at six".
    else if ((m = /^when:\s*(.+?)\s*\|\s*(.*)$/i.exec(text))) s.times.push({ when: m[1], what: m[2] });
    else if ((m = /^statement:\s*(.+)$/i.exec(text))) s.statement = `${s.statement} ${m[1]}`.trim();
    else if (/^[*_]{0,2}sources?\s*:/i.test(text)) {
      const source = text.replace(/^[*_]+|[*_]+$/g, '');
      s.source = s.source ? `${s.source} · ${source}` : source;
    } else if (text.startsWith('|')) {
      const cells = cellsOf(text);
      if (!cells.every((c) => /^:?-+:?$/.test(c))) s.table.push(cells);
    } else if ((m = /^>\s?(.*)$/.exec(text))) {
      if (m[1].trim()) s.quote.push(m[1].trim());
    } else if ((m = POINT.exec(text))) {
      const indent = /^(?: {2,}|\t)/.test(raw) ? 1 : 0;
      into.push(/^\d/.test(text) ? { text, bullet: false, indent, step: true } : { text: m[1], bullet: true, indent });
    } else into.push(line(text));
  }
  return s;
};

/**
 * A slide holds one table. When there are more, each gets a slide of its own under the same title, with the heading or
 * the line that stands above it: the prices of two plans would otherwise become one table of mixed rows.
 */
const tablesApart = (lines: string[]): string[][] => {
  const bar = (i: number): boolean => (lines[i] ?? '').trim().startsWith('|');
  const rule = (i: number): boolean => bar(i) && cellsOf(lines[i].trim()).every((c) => /^:?-+:?$/.test(c));
  const heads: number[] = [];
  // Further down in a table a line of dashes sets off its total. Only the same head again starts another one there.
  lines.forEach((l, i) => {
    if (rule(i + 1) && bar(i) && !rule(i) && (!bar(i - 1) || l.trim() === lines[heads[0]]?.trim())) heads.push(i);
  });
  if (heads.length < 2) return [lines];
  const headings = lines.map((l) => /^\s*(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l));
  const titleAt = headings.findIndex((h) => h && h[1].length <= 2);
  const title = headings[titleAt];
  /** The line above this one, blank ones aside. */
  const over = (i: number): number => {
    let at = i - 1;
    while (at >= 0 && !lines[at].trim()) at -= 1;
    return at;
  };
  const starts = heads.map((head) => {
    const at = /^\s*chart\s*:/i.test(lines[over(head)] ?? '') ? over(head) : head;
    let own = at - 1;
    while (own >= 0 && !bar(own) && (own === titleAt || !headings[own])) own -= 1;
    if (own >= 0 && !bar(own)) return { at: own, own };
    const above = over(at);
    // "Before", but not a sentence that ends the table over it.
    const caption = above >= 0 && !bar(above) && !MARKED.test(lines[above]) && (above === at - 1 || (!bar(above - 1) && !/[.!?。！？]\s*$/.test(lines[above])));
    return { at: caption ? above : at, own: -1 };
  });
  const named = (own: number, part: string[]): string[] => {
    const heading = headings[own];
    const under = heading && title && heading[1].length <= title[1].length ? null : title;
    const name = [under?.[2], heading?.[2]].filter(Boolean).join(': ');
    return name ? [`## ${name}`, ...part] : part;
  };
  const between = (from: number, to: number, own: number): string[] => lines.slice(from, to).filter((_, n) => from + n !== titleAt && from + n !== own);
  const before = between(0, starts[0].at, -1);
  // Columns that stand before the first table are a slide of their own; a line or a point goes with the table.
  const apart = before.some((l) => /^\s*#/.test(l));
  return [
    ...(apart ? [named(-1, before)] : []),
    ...starts.map(({ at, own }, i) => named(own, [...(i || apart ? [] : before), ...between(at, starts[i + 1]?.at ?? lines.length, own)]))
  ];
};

export interface SlidesText {
  look: DeckLook;
  size: '16:9' | '4:3';
  slides: SlideText[];
}

export const readSlides = (code: string, pictureOf?: PictureOf): SlidesText => {
  const meta: Record<string, string> = {};
  const parts: string[][] = [[]];
  for (const written of (code || '').replace(/\r\n?|\u2028|\u2029/g, '\n').replace(REFUSED, '').split('\n')) {
    const row = written.replace(WIDE_COLON, '$1:');
    if (BETWEEN.test(row)) {
      parts.push([]);
      continue;
    }
    // "theme: Midnight" above the first slide.
    const key = parts.length <= 2 && parts.every((p) => p.every((l) => !l.trim())) ? /^\s*(theme|look|size|title)\s*:\s*(.+?)\s*$/i.exec(row) : null;
    if (key) meta[key[1].toLowerCase()] = key[2];
    else parts[parts.length - 1].push(row);
  }
  const wanted = (meta.theme || meta.look || '').toLowerCase();
  const slides: SlideText[] = [];
  for (const s of parts.flatMap(tablesApart).map((p) => readSlide(p, pictureOf))) {
    if (hasContent(s)) slides.push(s);
    // A note alone between two lines belongs to the slide above it.
    else slides.at(-1)?.notes.push(...s.notes);
  }
  if (meta.title && slides.length && !slides[0].title) slides[0].title = meta.title;
  return { look: DECK_LOOKS.find((l) => wanted.includes(l.name.toLowerCase())) ?? DECK_LOOKS[0], size: meta.size === '4:3' ? '4:3' : '16:9', slides };
};

/** The lines about the whole deck, above its first slide: "theme: Midnight", "size: 4:3". */
const headOf = (code: string): string => (/^(?:(?:[ \t]*(?:-{3,}[ \t]*)?\n)*[ \t]*(?:theme|look|size|title)[ \t]*:.*(?:\n|$))+/i.exec(code)?.[0] ?? '').trim();

/**
 * A deck that was cut, with what was sent for its end. That should be the slide that was cut, whole, and the ones after
 * it. Where the model went on from the word it had reached, or with the next slide, what was already there stays too: only
 * a last line that was never finished goes. A rest that names its theme is the whole deck again, and takes its place.
 */
export const joinSlides = (cut: string, rest: string): string => {
  const [first] = readSlides(rest).slides;
  if (!first) return cut;
  if (/^\s*(?:theme|look)\s*:/im.test(headOf(rest))) return rest;
  const parts = cut.split(BETWEEN);
  // "Costs" and "**costs**" are one title.
  const nameOf = (title: string): string => plain(title).toLowerCase().replace(/[\s.:]+$/, '');
  const titles = parts.map((p) => nameOf(readSlide(p.split('\n')).title));
  const next = nameOf(first.title);
  const same = next ? titles.lastIndexOf(next) : -1;
  const kept = parts.slice(0, same >= 0 ? same : -1);
  let more = rest.trim().replace(/^(?:-{3,}\s*\n)+/, '');
  if (same < 0) {
    const title = titles[titles.length - 1];
    const lines = parts[parts.length - 1].split('\n');
    const half = lines.pop() ?? '';
    const row = half.trim().startsWith('|');
    const finished = row ? /\|\s*$/.test(half) && cellsOf(half.trim()).length === cellsOf((lines[lines.length - 1] ?? '').trim()).length : /[.!?。！？]\s*$/.test(half);
    if (finished) lines.push(half);
    // "Costs (continued)", "Costs, continued", and not "Costs (2025)"
    const continued = Boolean(title) && next.startsWith(title) && /^\s*(?:\((?!\d{4})[^)]*\)|[,:–—-]\s*cont(?:['’]?d|inu\p{L}*)?)$/u.test(next.slice(title.length));
    if (continued || (!next && !/^\s*-{3,}/.test(rest))) {
      if (continued) more = more.replace(/^.*\n?/, '');
      const [head] = more.split('\n');
      const again = lines.findIndex((l) => l.trim() && l.trim() === head.trim());
      // "- Sal" and "aries come second" are one line.
      const goesOn = again < 0 && !finished && half.trim() && !MARKED.test(head);
      more = [...(again < 0 ? lines : lines.slice(0, again)), goesOn ? `${half}${rest.replace(/^\s*\n/, '')}` : more].join('\n').trim();
    } else {
      const done = readSlide(lines);
      const last = lines.map((l) => l.trim()).filter(Boolean).at(-1);
      const again = !hasContent({ ...done, title: '' }) || more.split(BETWEEN)[0].split('\n').some((l) => l.trim() === last);
      // Half of a name, or the same lines under a longer one: the slide was sent again.
      const sentAgain = title && next && (next.startsWith(title) || title.startsWith(next)) && again;
      // A slide that was cut inside its title has nothing to keep. A full-page title is a slide without anything under it.
      const holds = hasContent({ ...readSlide([...lines, half]), title: '' }) || (done.big && !half.trim());
      if (!sentAgain && holds) kept.push(lines.join('\n'));
    }
  }
  const whole = kept.map((p) => p.trim()).filter(Boolean);
  // The cut slide was the first one: the lines above it went with it.
  if (!whole.length) return [more.startsWith(headOf(cut)) ? '' : headOf(cut), more].filter(Boolean).join('\n');
  return [...whole, more].join('\n---\n');
};

// ── Words ────────────────────────────────────────────────────────────────────

const INLINE = /\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|__(.+?)__|\*(\S(?:.*?\S)?)\*|(?<![\p{L}\p{N}_])_(\S(?:.*?\S)?)_(?![\p{L}\p{N}_])|(?<!`)`` ?(.+?) ?``(?!`)|`([^`]+)`|\[([^\]]+)\]\(((?:[^\s()]|\([^\s()]*\))+)(?:\s+"[^"]*")?\)/gu;

/** The links a deck may hold (platform-core's isSafeHref): a plain web or mail address, with no name before an @. */
const HOST = '[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+';
const LINK = new RegExp(`^(?:https://${HOST}(?::\\d{1,4})?(?:[/?#](?:[\\w\\-.~:/?#@!$&'()*+,;=]|%[0-9a-f]{2})*)?|mailto:[\\w+-]+(?:\\.[\\w+-]+)*@${HOST})$`, 'i');

/** At most `max` characters, never half a letter. */
const cut = (text: string, max: number): string => text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');

/** Bold, italic, code and links inside a line. */
const runsOf = (text: string): DeckParagraph['runs'] => {
  const runs: DeckParagraph['runs'] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    // The deck format's cap: the rest of the line follows as plain words.
    if (runs.length >= DECK_LIMITS.runsPerParagraph - 2) break;
    if (m.index > at) runs.push({ text: text.slice(at, m.index) });
    const [, both, strong, strongToo, soft, softToo, codeToo, code, name, href] = m;
    if (both) runs.push({ text: both, marks: ['b', 'i'] });
    else if (strong ?? strongToo) runs.push({ text: strong ?? strongToo, marks: ['b'] });
    else if (soft ?? softToo) runs.push({ text: soft ?? softToo, marks: ['i'] });
    else if (code ?? codeToo) runs.push({ text: code ?? codeToo, marks: ['code'] });
    else runs.push(LINK.test(href) && href.length <= 2000 ? { text: name, link: { href: href.replace(/^\w+:/, (x) => x.toLowerCase()) } } : { text: name });
    at = m.index + m[0].length;
  }
  if (at < text.length) runs.push({ text: text.slice(at) });
  return runs.map((r) => ({ ...r, text: cut(r.text, 4000) }));
};

const plain = (text: string): string => runsOf(text).map((r) => r.text).join('');

/** Slides are measured in points: 10 inches wide, whatever their shape. */
const SLIDE_PT = { '16:9': { w: 720, h: 405 }, '4:3': { w: 720, h: 540 } } as const;
const LINE = 1.22;
/** What the renderer leaves free inside a text box, on each side (platform-render's pptx.ts). */
const INSET = 4 / 720;
const BULLET_PT = 27;

/** East Asian letters and pictographs are as wide as they are tall. */
const WIDE_LETTERS = 'ᄀ-ᇿ⺀-鿿가-힯豈-﫿︰-﹏＀-｠\\p{Extended_Pictographic}';
const WIDE = new RegExp(`[${WIDE_LETTERS}]`, 'u');
/** A line never ends with these, or starts with those: they go with the letter beside them. */
const OPENS = '「『（【〈《〔［｛“‘(';
const CLOSES = '、。，．・：；？！ー々」』）】〉》〕］｝”’ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ.,:;!?)%…';
/** What a line may break between: words with the spaces after them, or single East Asian letters with their marks. */
const WORDS = new RegExp(`[${OPENS}]*[${WIDE_LETTERS}][${CLOSES}]*\\s*|[^\\s${WIDE_LETTERS}]+\\s*|\\s+`, 'gu');

const widthOf = (letter: string): number => {
  // A little more than its square: a browser rounds the width of every letter to whole pixels.
  if (WIDE.test(letter)) return 1.03;
  const small = letter === letter.toLowerCase();
  if (/\p{Script=Cyrillic}/u.test(letter)) return /[жмфшщыю]/i.test(letter) ? 0.86 : small ? 0.59 : 0.7;
  if (/\p{Script=Hebrew}/u.test(letter)) return /[גוזינן]/.test(letter) ? 0.42 : 0.68;
  if (/\p{Script=Armenian}/u.test(letter)) return 0.75;
  // Ü, Σ
  if (!small && letter > '~') return 0.72;
  if (/[\sijlI'’.,:;!|]/.test(letter)) return 0.29;
  if (/[frt()[\]/\\1-]/.test(letter)) return 0.39;
  if (/[mwMW%@—…]/.test(letter)) return 0.92;
  return /[A-Z0-9#$&+<=>~€£]/.test(letter) ? 0.66 : 0.56;
};
/** Asked for every letter each time a line arrives. */
const EMS = new Map<string, number>();
/** About how wide a letter of a sans face is, in ems. */
const emsOf = (letter: string): number => {
  const known = EMS.get(letter);
  if (known !== undefined) return known;
  const ems = widthOf(letter);
  EMS.set(letter, ems);
  return ems;
};

/** A line's words as their widths, without and with the space after them. */
interface Measured {
  words: [number, number][];
  /** Points its bullet takes from the line. */
  hang: number;
}

const measure = (item: Item, bold: boolean): Measured => {
  // In a line of code every letter is as wide as the next.
  const code = /^(?:`[^`]+`|`` .+ ``)$/.test(item.text);
  const width = (t: string) => [...t].reduce((n, c) => n + (code ? Math.max(0.61, emsOf(c)) : emsOf(c)), 0) * (bold ? 1.03 : 1);
  return {
    words: (plain(item.text).match(WORDS) ?? []).map((w): [number, number] => [width(w.trimEnd()), width(w)]),
    hang: item.bullet ? BULLET_PT * (1 + item.indent) : 0
  };
};

const linesOf = ({ words, hang }: Measured, size: number, widthPt: number): number => {
  const room = Math.max(1, (widthPt - hang) / size);
  let lines = 1;
  let used = 0;
  for (const [word, spaced] of words) {
    if (used && used + word > room) {
      lines += 1;
      used = 0;
    }
    // A word longer than the line is broken.
    lines += word > room ? Math.floor(word / room) : 0;
    used += word > room ? word % room : spaced;
  }
  return lines;
};

/** The space between two points. */
const spaceAt = (size: number): number => Math.round(size * 0.4);

const heightAt = (lines: readonly Measured[], size: number, widthPt: number, spaced: boolean): number =>
  lines.reduce((n, l) => n + linesOf(l, size, widthPt) * size * LINE, 0) + (spaced ? Math.max(0, lines.length - 1) * spaceAt(size) : 0) + 6;

interface Figure {
  value: number;
  /** $, €, £, ¥, ₹ or nothing. */
  money: string;
  /** %, K, M, B, T or nothing. */
  unit: string;
}

/** "1,240", "$3.5M", "42%", "3,5": the number and its unit, or null when the cell is not one, or could be two. */
const numberIn = (cell: string): Figure | null => {
  const m = /^\(?\s*([-−+]?)\s*([$€£¥₹]?)\s*([-−+]?)(\d[\d,\s]*(?:\.\d+)?|\.\d+)\s*(%|millions?|billions?|[kmb]n?|bn|tn?)?\s*([$€£¥₹]?)\s*\)?$/i.exec(plain(cell).trim());
  if (!m) return null;
  const digits = m[4].replace(/\s/g, '');
  // 1.200 is twelve hundred in half of the world, and 1.2 in the other half.
  if (/^[1-9]\d{0,2}\.\d{3}$/.test(digits)) return null;
  // One comma that does not stand before three digits is a decimal one: 3,5.
  const n = Number(/^\d+,(?:\d{1,2}|\d{4,})$/.test(digits) ? digits.replace(',', '.') : digits.replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  const minus = /[-−]/.test(m[1] + m[3]) || /^\(.*\)$/.test(cell.trim());
  return { value: minus ? -n : n, money: m[2] || m[6], unit: (m[5] ?? '')[0]?.toUpperCase() ?? '' };
};

/** "4 kg", "-4 °C", "12 people": the words after a number that ends in a digit. "120+" says no exact number. */
const UNIT_AFTER = /\d\s*([°\p{L}][^\d\n]{0,20}[²³]?)$/u;

const TIMES: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

/** The table's numbers as chart series; null when one of them is missing or not a number (it is then shown as a table). */
const seriesOf = (table: string[][]): { categories: string[]; series: { name: string; values: number[] }[] } | null => {
  const [head, ...rows] = table;
  if (!head || head.length < 2 || !rows.length || rows.some((r) => r.length !== head.length)) return null;
  if (head.length - 1 > DECK_LIMITS.chartSeries || rows.length > DECK_LIMITS.chartCategories) return null;
  /** What every cell of a column has after its number, as in "4 kg", or nothing. */
  const units = head.slice(1).map((_, i) => {
    const [unit, ...others] = rows.map((r) => (numberIn(r[i + 1]) ? '' : UNIT_AFTER.exec(plain(r[i + 1]).trim())?.[1] ?? ''));
    return others.every((u) => u === unit) ? unit : '';
  });
  const read = rows.map((r) => r.slice(1).map((c, i) => numberIn(units[i] ? plain(c).trim().slice(0, -units[i].length) : c)));
  if (read.some((r) => r.some((c) => !c))) return null;
  const mixed = new Set(read.flat().map((c) => c!.unit)).size > 1;
  // One unit for all stays as written (42 for 42%); mixed ones (900K beside 1.2M) are put on one scale.
  const scale = (c: Figure) => (mixed ? c.value * (TIMES[c.unit] ?? 1) : c.value);
  const name = (text: string) => cut(plain(text), DECK_LIMITS.label);
  /** The chart shows bare numbers, so what all of a series share goes into its name: "Revenue ($M)". */
  const unitOf = (figures: Figure[], heading: string): string => {
    const shared = (of: 'money' | 'unit') => (figures.every((c) => c[of] === figures[0][of]) ? figures[0][of] : '');
    const [money, unit] = [shared('money'), shared('unit')];
    const letter = mixed && unit !== '%' ? '' : unit;
    const named = (money && heading.includes(money)) || (letter && new RegExp(`(?<!\\p{L})${letter}(?!\\p{L})`, 'iu').test(heading));
    return (money || letter) && !named ? ` (${money}${letter})` : '';
  };
  return {
    categories: rows.map((r) => name(r[0])),
    series: head.slice(1).map((h, i) => {
      const figures = read.map((r) => r[i]!);
      const heading = plain(h) || `Series ${i + 1}`;
      const unit = units[i] ? (heading.includes(units[i]) ? '' : ` (${units[i]})`) : unitOf(figures, heading);
      return { name: cut(`${heading}${unit}`, DECK_LIMITS.label), values: figures.map(scale) };
    })
  };
};

// ── Laying it out ────────────────────────────────────────────────────────────

/** The words of a slide start here, whatever its layout. */
const LEFT = 0.06;
const WIDTH = 0.88;
const TOP = 0.29;
/** The height a slide's content may take, between its title and its foot. */
const ROOM = 0.6;
/** Points and words beside a block are never smaller than this. */
const MIN_BODY = 14;
const MIN_ASIDE = 12;
const MIN_TITLE = 12;
const GAP = 0.02;
/** From here a picture is wide: it stands under the title, or behind it. A square or tall one takes the right side. */
const WIDE_PICTURE = 1.2;
/** The most panels, numbers and moments that can stand beside each other. */
const MOST_ACROSS = 4;
const MOST_TIMES = 5;

/** Words with the size they are set in and the height they then take. */
interface Fitted {
  items: readonly Item[];
  role: TextRole;
  size: number;
  width: number;
  tall: number;
}

/** Where they stand in the sky of the cover, and how wide they are; the largest is a moon. */
const STARS = [[0.625, 0.09, 0.005], [0.705, 0.17, 0.004], [0.79, 0.06, 0.004], [0.885, 0.12, 0.013], [0.955, 0.27, 0.004], [0.59, 0.25, 0.004], [0.965, 0.05, 0.005]] as const;

/** A colour on the way from one to the other. */
const blend = (from: string, to: string, part: number): string =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(from.slice(i, i + 2), 16) * (1 - part) + parseInt(to.slice(i, i + 2), 16) * part).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

class SlideMaker {
  readonly elements: DeckElement[] = [];
  /** Something did not fit at its smallest size: the slide has to become more than one (pagesOf). */
  overflows = false;
  /** The colour of every word on a slide that is filled with another. */
  ink: string | undefined;
  readonly page: { w: number; h: number };

  constructor(
    private readonly id: string,
    private readonly look: DeckLook,
    size: '16:9' | '4:3'
  ) {
    this.page = SLIDE_PT[size];
  }

  private next(): string {
    return `${this.id}-${this.elements.length + 1}`;
  }

  shape(rect: DeckRect, fill: string, shape: 'rect' | 'ellipse' = 'rect'): void {
    this.elements.push({ kind: 'shape', id: this.next(), rect, layer: 'background', shape, fill });
  }

  /** The largest size, from `max` down to `min` points, at which the words fit; all of `oneLine` words in one line. */
  fit(items: readonly Item[], role: TextRole, width: number, room: number, max: number, min: number, oneLine = false): Fitted {
    const lines = items.map((i) => measure(i, role === 'title' || role === 'subtitle'));
    const at = (size: number) => heightAt(lines, size, width * this.page.w, role === 'body') / this.page.h;
    // Large words get smaller before one of them is broken.
    const breaks = (size: number) => lines.some((l) => l.words.some(([word]) => word * size > width * this.page.w));
    let size = max;
    while (size > min && (at(size) > room || (role === 'title' && breaks(size)) || (oneLine && lines.some((l) => linesOf(l, size, width * this.page.w) > 1)))) size -= 1;
    // A number may stand on two lines, "12" over "million", but it is not broken inside a word.
    while (oneLine && size > 20 && breaks(size)) size -= 1;
    if (at(size) > room || (oneLine && breaks(size))) this.overflows = true;
    return { items, role, size, width, tall: Math.min(room, at(size)) };
  }

  /** Words that stand beside each other, all in the size the longest of them needs; how tall the tallest is. */
  even(groups: readonly (readonly Item[])[], role: TextRole, width: number, room: number, max: number, min: number, oneLine = false): { each: Fitted[]; tall: number } {
    const size = Math.min(...groups.map((g) => this.fit(g, role, width, room, max, min, oneLine).size));
    const each = groups.map((g) => this.fit(g, role, width, room, size, size));
    return { each, tall: Math.max(...each.map((f) => f.tall)) };
  }

  place(words: Fitted, x: number, y: number, { align = 'left' as 'left' | 'right', color = this.ink } = {}): void {
    if (!words.items.length) return;
    this.elements.push({
      kind: 'text',
      id: this.next(),
      // The box is wider than its words by what the renderer keeps free inside it, so they line up with the panels.
      rect: [x - INSET, y, words.width + 2 * INSET, words.tall],
      layer: 'content',
      role: words.role,
      align,
      fontSize: words.size,
      ...(color ? { color } : {}),
      ...(words.role === 'body' && words.items.length > 1 ? { spaceAfter: spaceAt(words.size) } : {}),
      paragraphs: words.items.slice(0, DECK_LIMITS.paragraphs).map((i) => ({ runs: runsOf(i.text), ...(i.bullet ? { bullet: true } : {}), ...(i.indent ? { indent: i.indent } : {}) }))
    });
  }

  /** The title of a slide; where its content may start. */
  heading(title: string, width = WIDTH, room = 0.17): number {
    this.shape([LEFT, 0.075, 0.05, 0.012], this.look.accent);
    if (!title) return TOP;
    const { overflows } = this;
    const words = this.fit([line(title)], 'title', width, room, 30, MIN_TITLE);
    this.place(words, LEFT, 0.105);
    // More slides would not make a title shorter.
    this.overflows = overflows;
    return Math.max(TOP, 0.105 + words.tall + 0.03);
  }

  /** `cover` fills the place and loses its edges; `contain` shows the picture whole. */
  picture({ url, alt }: Picture, rect: DeckRect, fit: 'cover' | 'contain', layer: DeckImage['layer']): void {
    this.elements.push({ kind: 'image', id: this.next(), rect, layer, ref: { kind: 'data', dataUri: url }, alt: cut(plain(alt), MODEL_LIMITS.alt), fit });
  }

  /** What stands beside the title of the cover, in the look's own way; the width it leaves for the words. */
  cover(): number {
    const { accent, bg, text, tint } = this.look;
    const tall = (w: number): number => (w * this.page.w) / this.page.h;
    const circle = (x: number, y: number, w: number, fill: string): void => this.shape([x, y, w, tall(w)], fill, 'ellipse');
    switch (this.look.cover) {
      case 'rules':
        this.shape([LEFT, 0.09, WIDTH, 0.03], accent);
        this.shape([LEFT, 0.9, WIDTH, 0.003], accent);
        return 0.86;
      case 'block':
        this.shape([0.64, 0, 0.36, 0.68], accent);
        this.shape([0.64, 0.68, 0.12, 0.32], text);
        this.shape([0.76, 0.68, 0.24, 0.32], tint);
        return 0.54;
      case 'circles': {
        const top = 0.5 - tall(0.34) / 2;
        circle(0.63, top, 0.34, accent);
        circle(0.6, top + tall(0.22), 0.14, text);
        circle(0.86, top - tall(0.02), 0.09, tint);
        return 0.52;
      }
      case 'bars':
        [0.2, 0.32, 0.27, 0.48, 0.63, 0.86].forEach((high, i, all) => this.shape([0.64 + i * 0.054, 1 - high, 0.042, high], i === all.length - 1 ? accent : tint));
        return 0.55;
      case 'sun':
        // Half of it stands above the ground.
        this.shape([0.6, 0, 0.4, 1], tint);
        circle(0.65, 0.7 - tall(0.3) / 2, 0.3, accent);
        this.shape([0.6, 0.7, 0.4, 0.3], text);
        return 0.5;
      case 'orbit': {
        // The far side of a planet: its dark disc covers all of the light but a thin arc.
        const [x, size] = [0.578, 0.4];
        const y = 0.96 - tall(size);
        const disc = (moved: number, less: number, fill: string): void => circle(x - moved, y + tall(moved + less / 2), size - less, fill);
        circle(x - 0.02, y - tall(0.02), size + 0.04, blend(bg, tint, 0.6));
        disc(0, 0, accent);
        disc(0.006, 0.001, blend(tint, text, 0.22));
        disc(0.0095, 0.002, blend(bg, '#000000', 0.4));
        for (const [sx, sy, w] of STARS) circle(sx, sy, w, w < 0.005 ? blend(bg, text, 0.55) : w < 0.01 ? text : accent);
        return 0.49;
      }
      default:
        // Rings around the one thing that counts.
        this.shape([0.64, 0, 0.36, 1], text);
        for (const [w, light] of [[0.3, 0.1], [0.21, 0.22], [0.12, 0.38]]) circle(0.82 - w / 2, 0.5 - tall(w) / 2, w, blend(text, bg, light));
        circle(0.8, 0.5 - tall(0.02), 0.04, accent);
        return 0.54;
    }
  }

  /** The table, as tall as its rows need; where it ends. */
  table(rows: string[][], x: number, y: number, width: number, room: number): number {
    const cols = Math.min(DECK_LIMITS.tableCols, Math.max(...rows.map((r) => r.length)));
    // The renderer's sizes and cell margins (platform-render's pptx.ts).
    const size = rows.length > 10 ? 11 : 14;
    const needs = rows.map((r, n) => Math.max(...Array.from({ length: cols }, (_, i) => linesOf(measure(line(r[i] ?? ''), n === 0), size, (width / cols) * this.page.w - 15))) * size * LINE + 8);
    const total = (each: number) => needs.reduce((n, need) => n + Math.max(need, each), 0) / this.page.h;
    // Rows share the height evenly and grow where their words need more.
    const each = [32, 28].find((pt) => total(pt) <= room) ?? Math.min(...needs);
    if (total(each) > room || rows.length > DECK_LIMITS.tableRows || rows.some((r) => r.length > cols)) this.overflows = true;
    this.elements.push({
      kind: 'table',
      id: this.next(),
      rect: [x, y, width, Math.min(room, (each * rows.length) / this.page.h)],
      layer: 'content',
      header: rows.length > 1,
      rows: rows.slice(0, DECK_LIMITS.tableRows).map((r) => ({ cells: Array.from({ length: cols }, (_, i) => ({ runs: runsOf(r[i] ?? '') })) }))
    });
    return y + total(each);
  }

  chart(chart: ChartType, data: NonNullable<ReturnType<typeof seriesOf>>, rect: DeckRect): void {
    // A pie shows one set of parts of a whole; anything else is compared in bars.
    const kind = chart === 'pie' && (data.series.length > 1 || data.series[0].values.some((v) => v < 0)) ? 'bar' : chart;
    this.elements.push({
      kind: 'chart',
      id: this.next(),
      rect,
      layer: 'content',
      chart: kind,
      ...(data.series.length === 1 ? { title: data.series[0].name } : {}),
      ...data
    });
  }
}

/** Panels side by side in the slide's width: how wide each is, and where the n-th starts. */
const acrossOf = (count: number) => {
  const w = (WIDTH - GAP * (count - 1)) / count;
  return { w, left: (i: number) => LEFT + i * (w + GAP) };
};

interface Drawn {
  slide: Slide;
  overflows: boolean;
}

/** A square or tall picture, whole, against the right edge and as tall as leaves the words their room. */
const sideOf = (shape: number, page: { w: number; h: number }): DeckRect => {
  const w = Math.min(0.46, (shape * page.h) / page.w);
  const h = (w * page.w) / page.h / shape;
  return [1 - w, (1 - h) / 2, w, h];
};

/** A wide picture, whole, under the title: with words beside it, against the right edge. */
const underTitle = (shape: number, page: { w: number; h: number }, beside: boolean): DeckRect => {
  const w = Math.min(beside ? 0.54 : WIDTH, (ROOM * shape * page.h) / page.w);
  return [beside ? 1 - w : LEFT, TOP, w, (w * page.w) / page.h / shape];
};

/** One slide, everything on it in its place. */
const draw = (s: SlideText, index: number, count: number, look: DeckLook, size: '16:9' | '4:3'): Drawn => {
  const id = `s${index + 1}`;
  const make = new SlideMaker(id, look, size);
  const [picture] = s.pictures;
  let words = s.items;
  let layout: Slide['layout'] = 'content';
  let foot: { width: number; source: string } | null = { width: 0.78, source: s.source };
  if (s.big && picture && (!s.title || picture.shape >= WIDE_PICTURE)) {
    // The picture is the slide; the words stand on a panel in its corner.
    layout = index === 0 ? 'title' : 'image-full';
    foot = null;
    make.picture(picture, [0, 0, 1, 1], picture.shape >= WIDE_PICTURE ? 'cover' : 'contain', 'background');
    if (s.source) words = [...words, line(s.source)];
    if (s.title || words.length) {
      const title = make.fit(s.title ? [line(s.title)] : [], 'title', 0.48, 0.36, 40, 16);
      const under = make.fit(words, 'subtitle', 0.48, 0.24, 18, MIN_ASIDE);
      const tall = title.tall + under.tall + 0.1;
      make.shape([0, 1 - tall, 0.58, tall], look.bg);
      make.shape([0, 1 - tall, 0.58, 0.014], look.accent);
      make.place(title, LEFT, 1 - tall + 0.045);
      make.place(under, LEFT, 1 - tall + 0.05 + title.tall);
    }
  } else if (s.big) {
    layout = index === 0 ? 'title' : index === count - 1 ? 'end' : 'section';
    // The end is drawn like the cover, so the deck closes the way it opened.
    const framed = !picture && layout !== 'section';
    if (picture) make.picture(picture, [0.54, 0, 0.46, 1], 'cover', 'background');
    else if (!framed) make.shape([0, 0, 1, 1], look.tint);
    const width = picture ? 0.43 : framed ? make.cover() : WIDTH;
    foot.width = Math.min(foot.width, width);
    // The title and the words under it are one group in the middle of the slide.
    const title = make.fit([line(s.title)], 'title', width, 0.56, 72, 16);
    const under = make.fit(words, 'subtitle', width, 0.26, 20, MIN_ASIDE);
    const top = (0.94 - title.tall - (words.length ? under.tall + 0.02 : 0)) / 2;
    if (!framed || look.cover !== 'rules') make.shape([LEFT, top - 0.03, 0.07, 0.014], look.accent);
    make.place(title, LEFT, top);
    make.place(under, LEFT, top + title.tall + 0.02);
  } else if (s.statement) {
    layout = 'section';
    make.shape([0, 0, 1, 1], look.accent);
    make.ink = `#${textOn(look.accent.slice(1))}`;
    if (s.title) make.place(make.fit([line(s.title)], 'subtitle', 0.8, 0.1, 16, MIN_ASIDE), LEFT, 0.09);
    const said = make.fit([line(s.statement)], 'title', WIDTH, 0.62, 88, 26);
    const under = make.fit(words, 'subtitle', 0.7, 0.14, 20, 14);
    // It stands at the foot of the slide, like the words of a poster.
    const top = (s.source ? 0.89 : 0.92) - said.tall - (words.length ? under.tall + 0.02 : 0);
    make.place(said, LEFT, top);
    make.place(under, LEFT, top + said.tall + 0.02);
  } else if (s.quote.length) {
    layout = 'section';
    const headed = Boolean(s.title);
    if (headed) make.heading(s.title);
    const by = make.fit(words, 'body', 0.76, 0.16, 16, MIN_ASIDE);
    const quote = make.fit(s.quote.map(line), 'quote', 0.76, headed ? 0.4 : 0.56, headed ? 32 : 46, MIN_BODY);
    const top = (headed ? TOP + ROOM / 2 : 0.48) - (quote.tall + 0.03 + by.tall) / 2;
    // Its mark stands a little higher in its line than the words do in theirs.
    make.place(make.fit([line('“')], 'subtitle', 0.1, 0.4, 120, 120), LEFT, top - 0.045, { color: look.accent });
    make.place(quote, 0.18, top);
    make.place(by, 0.18, top + quote.tall + 0.03);
  } else {
    /** A square or tall picture of a slide that holds nothing else: whole, at the right edge, the words beside it. */
    const side = picture && !blocksIn(s) && picture.shape < WIDE_PICTURE ? sideOf(picture.shape, make.page) : null;
    const textWidth = side ? side[0] - LEFT - 0.04 : WIDTH;
    const start = make.heading(s.title, textWidth, side ? 0.3 : 0.17);
    // Numbers, charts, tables and pictures keep the room they need; the words beside or under them take the rest.
    const under = (y: number) => {
      if (words.length) make.place(make.fit(words, 'body', WIDTH, Math.max(0.01, TOP + ROOM - y), 18, MIN_ASIDE), LEFT, y);
    };
    if (s.stats.length === 1) {
      // One number is the slide.
      const [{ value, label }] = s.stats;
      const number = make.fit([line(value)], 'title', WIDTH, words.length ? 0.38 : 0.48, DECK_LIMITS.fontSizeMax, 40, true);
      const means = make.fit(label ? [line(label)] : [], 'subtitle', 0.76, words.length ? 0.2 : 0.14, 28, 16);
      const tall = number.tall + means.tall;
      const top = words.length ? TOP : TOP + Math.max(0, (ROOM - tall) / 2 - 0.02);
      make.place(number, LEFT, top, { color: look.accent });
      make.place(means, LEFT, top + number.tall);
      under(top + tall + 0.03);
    } else if (s.stats.length) {
      const { w, left } = acrossOf(s.stats.length);
      const inner = w - 0.04;
      const values = make.even(s.stats.map((x) => [line(x.value)]), 'title', inner, 0.24, 72, 20, true);
      const labels = make.even(s.stats.map((x) => [line(x.label)]), 'body', inner, 0.24, 18, MIN_ASIDE);
      const tall = Math.max(words.length ? 0.3 : 0.36, 0.03 + values.tall + labels.tall + 0.03);
      s.stats.forEach((x, i) => {
        make.shape([left(i), TOP, w, tall], look.tint);
        make.place({ ...values.each[i], tall: values.tall }, left(i) + 0.02, TOP + 0.03);
        if (x.label) make.place(labels.each[i], left(i) + 0.02, TOP + 0.03 + values.tall);
      });
      under(TOP + tall + 0.04);
    } else if (s.times.length) {
      const { w, left } = acrossOf(s.times.length);
      const whens = make.even(s.times.map((t) => [line(t.when)]), 'title', w, 0.16, 28, MIN_BODY, true);
      const whats = make.even(s.times.map((t) => [line(t.what)]), 'body', w, ROOM - whens.tall - 0.08, 18, MIN_ASIDE);
      const tall = whens.tall + 0.08 + whats.tall;
      const top = words.length ? TOP : TOP + Math.max(0, (ROOM - tall) / 3);
      const y = top + whens.tall + 0.03;
      const dot = 0.02;
      const round = (dot * make.page.w) / make.page.h;
      // The line runs off the slide: time goes on.
      make.shape([LEFT, y - 0.003, 1 - LEFT, 0.006], look.accent);
      s.times.forEach((t, i) => {
        make.shape([left(i), y - round / 2, dot, round], look.accent, 'ellipse');
        make.place(whens.each[i], left(i), top, { color: look.accent });
        if (t.what) make.place(whats.each[i], left(i), y + 0.05);
      });
      under(top + tall + 0.04);
    } else if (s.table.length) {
      const data = s.chart ? seriesOf(s.table) : null;
      // A chart or a narrow table has the words beside it; a wide table, under it.
      const beside = words.length > 0 && (data !== null || Math.max(...s.table.map((r) => r.length)) <= 3);
      const width = beside ? (data ? 0.56 : 0.54) : WIDTH;
      if (data) make.chart(s.chart!, data, [LEFT, TOP, width, ROOM]);
      // Rows come closer together when words have to stand under them.
      const spare = words.length && !beside ? make.fit(words, 'body', WIDTH, ROOM, MIN_BODY, MIN_BODY).tall + 0.04 : 0;
      const end = data ? TOP + ROOM : make.table(s.table, LEFT, TOP, width, Math.max(0.1, ROOM - spare));
      if (beside) {
        layout = 'two-col';
        make.place(make.fit(words, 'body', WIDTH - width - 0.04, ROOM, 18, MIN_ASIDE), LEFT + width + 0.04, TOP);
      } else under(end + 0.04);
    } else if (s.columns.length) {
      layout = 'two-col';
      const intro = make.fit(words, 'body', WIDTH, 0.2, 18, MIN_ASIDE);
      const top = TOP + (words.length ? intro.tall + 0.02 : 0);
      make.place(intro, LEFT, TOP);
      const { w, left } = acrossOf(s.columns.length);
      const inner = w - 0.04;
      const heads = make.even(s.columns.map((c) => [line(c.head)]), 'title', inner, 0.14, 20, MIN_ASIDE);
      const bodies = make.even(s.columns.map((c) => c.items), 'body', inner, TOP + ROOM - top - heads.tall - 0.065, 20, MIN_ASIDE);
      const tall = Math.min(TOP + ROOM - top, Math.max(0.36, heads.tall + bodies.tall + 0.065));
      s.columns.forEach((_, i) => {
        make.shape([left(i), top, w, tall], look.tint);
        make.shape([left(i), top, w, 0.01], look.accent);
        make.place({ ...heads.each[i], tall: heads.tall }, left(i) + 0.02, top + 0.025);
        make.place(bodies.each[i], left(i) + 0.02, top + 0.035 + heads.tall);
      });
    } else if (picture) {
      layout = 'two-col';
      const place = side ?? underTitle(picture.shape, make.page, words.length > 0);
      make.picture(picture, place, 'contain', 'content');
      make.place(make.fit(words, 'body', side ? textWidth : place[0] - LEFT - 0.04, TOP + ROOM - start, 20, MIN_ASIDE), LEFT, start);
      foot.width = Math.min(foot.width, textWidth);
    } else make.place(make.fit(words, 'body', WIDTH, ROOM, words.length <= 4 ? 24 : 20, MIN_BODY), LEFT, TOP);
    // A tall picture stands where the number would.
    if (!side || side[1] + side[3] < 0.91) make.place(make.fit([line(String(index + 1))], 'caption', 0.06, 0.06, 10, 10), 0.88, 0.91, { align: 'right' });
  }
  if (foot?.source) make.place(make.fit([line(foot.source)], 'caption', foot.width, 0.08, 10, 8), LEFT, 0.91);
  const notes = cut(s.notes.join('\n').trim(), DECK_LIMITS.notes);
  return { slide: { id, layout, ...(notes ? { notes } : {}), elements: make.elements }, overflows: make.overflows };
};

/** A list in even parts of at most `most`. */
const inParts = <T>(list: readonly T[], most: number): T[][] => {
  const parts = Math.ceil(list.length / most);
  return Array.from({ length: parts }, (_, i) => list.slice(Math.round((i * list.length) / parts), Math.round(((i + 1) * list.length) / parts)));
};

/** A slide as as many as its content needs: nothing is cut, and nothing is smaller than can be read. */
const pagesOf = (s: SlideText, first: boolean, look: DeckLook, size: '16:9' | '4:3'): SlideText[] => {
  // One picture a slide: the ones after it follow under the same title.
  if (s.pictures.length > 1) {
    const [one, ...more] = s.pictures;
    return [...pagesOf({ ...s, pictures: [one] }, first, look, size), ...more.map((p) => ({ ...emptySlide(), title: s.title, pictures: [p] }))];
  }
  // Drawn as a slide inside the deck, or as its first: only that one can be a cover.
  const fits = (page: SlideText): boolean => !draw(page, first ? 0 : 1, 3, look, size).overflows;
  const blockCount = blocksIn(s);
  const poster = s.pictures.length > 0 && !s.title && !s.items.length;
  const opens = s.title && (s.big || (first && !s.items.some((i) => i.bullet || i.step)));
  if (!blockCount && s.items.length <= 3 && (opens || poster) && fits({ ...s, big: true })) return [{ ...s, big: true }];
  const few = s.columns.length <= MOST_ACROSS && s.stats.length <= MOST_ACROSS && s.times.length <= MOST_TIMES;
  if (few && blockCount + s.pictures.length <= 1 && fits({ ...s, big: false })) return [{ ...s, big: false }];

  const bare: SlideText = { ...emptySlide(), title: s.title, source: s.source };
  /** Points in as few pages as they need, evenly filled. */
  const points = (items: readonly Item[], title = s.title): SlideText[] => {
    const whole = (list: Item[]): SlideText => ({ ...bare, title, items: list });
    // A paragraph longer than a slide goes on on the next one.
    const pieces = items.flatMap((item) => {
      const parts = item.text.match(WORDS) ?? [];
      const upTo = (n: number): Item => ({ ...item, text: parts.slice(0, n).join('').trim() });
      const out: Item[] = [];
      while (parts.length && !fits(whole([upTo(parts.length)]))) {
        let some = 1;
        let tooMany = parts.length;
        while (tooMany - some > 1) {
          const n = (some + tooMany) >> 1;
          if (fits(whole([upTo(n)]))) some = n;
          else tooMany = n;
        }
        out.push(upTo(some));
        parts.splice(0, some);
      }
      return parts.length ? [...out, upTo(parts.length)] : out;
    });
    for (let most = Math.min(pieces.length, 16); most > 1; most -= 1) {
      const pages = inParts(pieces, most);
      if (pages.every((p) => fits(whole(p)))) return pages.map(whole);
    }
    return pieces.map((p) => whole([p]));
  };
  /** A table in parts that fit, each with the heads again (and with its first column, when it is too wide). */
  const tables = (table: string[][]): string[][][] => {
    const cols = Math.max(...table.map((r) => r.length));
    if (cols > DECK_LIMITS.tableCols) {
      const rest = Array.from({ length: cols - 1 }, (_, i) => i + 1);
      return inParts(rest, DECK_LIMITS.tableCols - 1).flatMap((part) => tables(table.map((r) => [r[0] ?? '', ...part.map((c) => r[c] ?? '')])));
    }
    if (fits({ ...bare, table })) return [table];
    const [head, ...rows] = table;
    for (let most = Math.min(rows.length - 1, DECK_LIMITS.tableRows - 1); most > 1; most -= 1) {
      const parts = inParts(rows, most).map((part) => [head, ...part]);
      if (parts.every((part) => fits({ ...bare, table: part }))) return parts;
    }
    return rows.map((r) => [head, r]);
  };

  /** Things that stand beside each other, as many to a slide as can be read. */
  const across = <T>(list: readonly T[], most: number, page: (part: T[]) => SlideText): SlideText[] => {
    for (let n = most; n > 1; n -= 1) {
      const pages = inParts(list, n).map(page);
      if (pages.every(fits)) return pages;
    }
    return inParts(list, 1).map(page);
  };

  const quote = { ...bare, quote: s.quote };
  const statement = { ...bare, statement: s.statement };
  const chart = s.chart && seriesOf(s.table);
  const blocks: SlideText[] = [
    ...(!s.statement ? [] : fits(statement) ? [statement] : points([line(s.statement)])),
    ...(!s.quote.length ? [] : fits(quote) ? [quote] : points(s.quote.map(line))),
    ...across(s.stats, MOST_ACROSS, (stats) => ({ ...bare, stats })),
    ...across(s.times, MOST_TIMES, (times) => ({ ...bare, times })),
    ...(!s.table.length ? [] : chart ? [{ ...bare, table: s.table, chart: s.chart }] : tables(s.table).map((table) => ({ ...bare, table }))),
    ...inParts(s.columns, MOST_ACROSS).flatMap((columns) => {
      const page = { ...bare, columns };
      // Columns that do not fit beside each other are slides of their own.
      return fits(page) ? [page] : columns.flatMap((c) => points(c.items, [s.title, c.head].filter(Boolean).join(': ')));
    }),
    ...s.pictures.map((p) => ({ ...bare, pictures: [p] }))
  ];
  const joined = blocks.length > 0 && !blocks[0].items.length && { ...blocks[0], items: s.items };
  const pages = joined && fits(joined) ? [joined, ...blocks.slice(1)] : s.columns.length ? [...points(s.items), ...blocks] : [...blocks, ...points(s.items)];
  const same = pages.filter((p) => p.title === s.title);
  return pages.map((p, i) => ({
    ...p,
    title: s.title && same.length > 1 && p.title === s.title ? `${s.title} (${same.indexOf(p) + 1}/${same.length})` : p.title,
    notes: i ? [] : s.notes
  }));
};

/** Most letters of the deck are of a script that runs from right to left. */
const readsFromTheRight = (slides: readonly Slide[]): boolean =>
  mostlyFromTheRight(slides.flatMap((s) => s.elements.flatMap((el) => (el.kind === 'text' ? el.paragraphs : el.kind === 'table' ? el.rows.flatMap((r) => r.cells) : []))).flatMap((p) => p.runs.map((r) => r.text)).join(''));

/** The slide in a mirror: what stood at the left, where reading starts, stands at the right. */
const mirrored = (slide: Slide): Slide => ({
  ...slide,
  elements: slide.elements.map((el) => {
    const [x, y, w, h] = el.rect;
    const rect: DeckRect = [Math.max(0, 1 - x - w), y, w, h];
    return el.kind === 'text' ? { ...el, rect, align: el.align === 'right' ? 'left' : 'right' } : { ...el, rect };
  })
});

export interface SlidesDeck {
  deck: DeckSpec;
  /** Slides past the most a file may hold. */
  leftOut: number;
  /** Pictures that could not be put in: their descriptions stand there instead. */
  lost: number;
}

/** The deck, ready for the card and the PowerPoint file; null when the block holds no slide. */
export const slidesDeck = (code: string, pictureOf?: PictureOf): SlidesDeck | null => {
  const { look, size, slides } = readSlides(code, pictureOf);
  if (!slides.length) return null;
  const most = DECK_LIMITS.slides;
  const all = slides.slice(0, most).flatMap((s, i) => pagesOf(s, i === 0, look, size));
  const pages = all.slice(0, most);
  const drawn = pages.map((s, i) => draw(s, i, pages.length, look, size).slide);
  return {
    deck: {
      v: 1,
      title: cut(plain(slides.find((s) => s.title)?.title || 'Slides'), DECK_LIMITS.title),
      size,
      theme: { preset: 'light', background: look.bg, text: look.text, accent: look.accent },
      slides: readsFromTheRight(drawn) ? drawn.map(mirrored) : drawn
    },
    leftOut: Math.max(0, slides.length - most) + all.length - pages.length,
    lost: slides.reduce((n, s) => n + s.lost, 0)
  };
};

export const deckFromSlides = (code: string, pictureOf?: PictureOf): DeckSpec | null => slidesDeck(code, pictureOf)?.deck ?? null;
