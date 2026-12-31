// Plain words: text, Markdown and data. Sections follow the document's own headings where it has them and otherwise fall
// at a paragraph near a page's length. A place is `c:<character>` in the text. Every other kind of file has an extractor
// of its own (services/library/text.ts).
import { namesApart } from '../../../packages/platform-read/src/blocks';
import { decodeWords, ENCODINGS } from '../../../packages/platform-read/src/decode';
import type { DocText, OutlineEntry, TextExtractor, TextSection } from '../text';

/** About a printed page. */
const PAGE_CHARS = 3000;

interface Piece {
  title?: string;
  depth?: number;
  start: number;
}

/** Cut the text at the given headings, and long stretches again at a paragraph. */
const sectionsOf = (text: string, headings: readonly Piece[], numbered: string): { sections: TextSection[]; outline: OutlineEntry[] } => {
  const outline = headings.filter((h) => h.title).map((h) => ({ title: h.title!, at: `c:${h.start}`, depth: Math.max(0, h.depth ?? 0) }));
  const starts = [...new Set([0, ...headings.map((h) => h.start)])].sort((a, b) => a - b);
  const titles = new Map<number, string | undefined>();
  const names = namesApart(headings.map((h) => ({ title: h.title ?? '', depth: h.depth ?? 0 })));
  headings.forEach((h, i) => {
    if (!titles.has(h.start)) titles.set(h.start, h.title && names[i]);
  });
  const sections: TextSection[] = [];
  let title = '';
  starts.forEach((start, i) => {
    const end = starts[i + 1] ?? text.length;
    title = titles.get(start) ?? (start === 0 ? '' : title);
    for (let at = start; at < end; ) {
      let stop = Math.min(end, at + PAGE_CHARS);
      if (stop < end) {
        // Only this page is searched: a table may have no empty line from its first row to its last.
        const page = text.slice(at, stop + 2);
        const near = at + Math.max(page.lastIndexOf('\n\n', stop - at), page.lastIndexOf('\n', stop - at - PAGE_CHARS / 3));
        const word = at + page.lastIndexOf(' ', stop - at);
        stop = near > at + PAGE_CHARS / 3 ? near + 1 : word > at ? word + 1 : stop;
      }
      const part = text.slice(at, stop);
      if (part.trim()) sections.push({ index: sections.length, label: title || `${numbered} ${sections.length + 1}`, at: `c:${at}`, text: part.trim() });
      at = stop;
    }
  });
  return { sections, outline };
};

const HEADING = /^(#{1,6})[ \t]+(\S.*)$/;
/** A heading's words: without the marks that may close the line, or the marks for bold, code and links. */
const headingWords = (line: string): string => {
  let end = Math.min(line.length, 300);
  while (/[#\s]/.test(line[end - 1] ?? '')) end -= 1;
  return line.slice(0, end).replace(/[*_`]|\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
};
const markdownHeadings = (text: string): Piece[] => {
  const out: Piece[] = [];
  let at = 0;
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s{0,3}(?:```|~~~)/.test(line)) fenced = !fenced;
    const m = fenced ? null : HEADING.exec(line.replace(/\r$/, ''));
    if (m) out.push({ title: headingWords(m[2]), depth: m[1].length - 1, start: at });
    at += line.length + 1;
  }
  return out;
};
const underlined = (text: string): Piece[] =>
  [...text.matchAll(/^(?:chapter|part|book|act|section)\s+(?:[ivxlcdm]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b.{0,80}$/gim)].map((m) => ({ title: m[0].trim(), depth: 0, start: m.index }));

export const extractWords: TextExtractor = async (file, doc, range) => {
  const { text: words, encoding, guessed } = decodeWords(new Uint8Array(await file.arrayBuffer()), doc.readAs?.encoding);
  const source = words.replace(/^\uFEFF/, '');
  const text = source.replace(/\r\n?/g, '\n');
  const headings = doc.kind === 'md' ? markdownHeadings(text) : doc.kind === 'txt' ? underlined(text) : [];
  const { sections, outline } = sectionsOf(text, headings, doc.kind === 'csv' ? 'Rows, part' : 'Part');
  const out: DocText = {
    sections: sections.slice(range?.from ?? 0, range?.to === undefined ? undefined : range.to + 1),
    total: sections.length,
    outline,
    ...(guessed ? { guessed: ENCODINGS.find((e) => e.encoding === encoding)?.label ?? encoding } : {})
  };
  return out;
};
