// A Markdown file as a plain web page of words, for the reader's own page parser (packages/platform-read/src/html.ts),
// which keeps words and what they mean and nothing else. What this writes is never put on a page.
import type { Definition, FootnoteDefinition, Nodes, Parents, PhrasingContent, Root, Table } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

/** Letters read at one go: the parser takes far longer over a long text than over the same text in pieces. */
const PIECE = 60_000;
/** A table takes longer still: its rows are read so many letters at a time. */
const ROWS = 12_000;

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NOTED: Record<string, string> = { NOTE: 'Note', TIP: 'Tip', IMPORTANT: 'Important', WARNING: 'Warning', CAUTION: 'Caution' };

const wordsOf = (node: Nodes): string => ('children' in node ? (node.children as Nodes[]).map(wordsOf).join('') : 'value' in node && node.type !== 'html' ? node.value : node.type === 'image' ? (node.alt ?? '') : '');
/** What a link to a heading is called, as the places where Markdown is read online have it. */
const slug = (words: string): string => words.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '').replace(/ /g, '-');

/** The lines at the top of some files that are for the program that publishes them. */
const FRONT = /^---[ \t]*\r?\n([\s\S]{0,20000}?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

export interface MarkdownPiece {
  text: string;
  /** The first lines of the table it goes on with: `text` holds only more rows of it. */
  head?: string;
}
const ROW = /^ {0,3}\|/;
const isDashes = (line: string): boolean => ROW.test(line) && line.includes('-') && !/[^\s:|-]/.test(line);

/** Where a long file can be cut: before a heading that stands outside a block of code, and between two rows of a table. */
export const markdownPieces = (text: string, size = PIECE, rows = ROWS): MarkdownPiece[] => {
  if (text.length <= Math.min(size, rows)) return [{ text }];
  const pieces: MarkdownPiece[] = [];
  let from = 0;
  let head: string | undefined;
  let table: { head: string; from: number } | null = null;
  let fence = '';
  let before = '';
  let at = 0;
  const cut = (next?: string): void => {
    pieces.push({ text: text.slice(from, at), ...(head ? { head } : {}) });
    from = at;
    head = next;
  };
  for (const line of text.split(/(?<=\n)/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    const blank = !before.trim();
    if (table && !ROW.test(line)) table = null;
    else if (table && at - table.from >= rows) {
      cut(table.head);
      table.from = at;
    } else if (!table && !fence && isDashes(line) && ROW.test(before)) table = { head: before + line, from: at };
    if (mark && !fence) fence = mark;
    else if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length)) fence = '';
    // Past three times the size any line that starts a paragraph will do.
    else if (!fence && blank && at - from >= size && (/^#{1,6}\s/.test(line) || (at - from >= size * 3 && /^[^\s>*+\-\d|<[]/.test(line)))) cut();
    before = line;
    at += line.length;
  }
  cut();
  return pieces;
};

interface Known {
  links: Map<string, Definition>;
  notes: Map<string, FootnoteDefinition>;
  /** Notes in the order they are pointed at. */
  order: string[];
  slugs: Map<string, number>;
}

const write = (node: Nodes, known: Known, above?: Parents): string => {
  const inside = (n: Parents): string => (n.children as Nodes[]).map((c) => write(c, known, n)).join('');
  const link = (url: string, words: string): string => `<a href="${esc(url)}">${words}</a>`;
  const picture = (url: string, alt: string | null | undefined): string => `<img src="${esc(url)}" alt="${esc(alt ?? '')}">`;
  switch (node.type) {
    case 'root':
      return inside(node);
    case 'text':
      return esc(node.value);
    case 'paragraph': {
      const words = inside(node);
      // In a list whose items follow each other closely a paragraph is only the item's words.
      return above?.type === 'listItem' && !above.spread ? `${words}\n` : `<p>${words}</p>`;
    }
    case 'heading': {
      const name = slug(wordsOf(node));
      const seen = known.slugs.get(name) ?? 0;
      known.slugs.set(name, seen + 1);
      return `<h${node.depth} id="${esc(seen ? `${name}-${seen}` : name)}">${inside(node)}</h${node.depth}>`;
    }
    case 'strong':
      return `<b>${inside(node)}</b>`;
    case 'emphasis':
      return `<i>${inside(node)}</i>`;
    case 'delete':
      return `<s>${inside(node)}</s>`;
    case 'inlineCode':
      return `<code>${esc(node.value)}</code>`;
    case 'code':
      return `<pre><code${node.lang ? ` class="language-${esc(node.lang)}"` : ''}>${esc(node.value)}\n</code></pre>`;
    case 'break':
      return '<br>';
    case 'thematicBreak':
      return '<hr>';
    case 'blockquote': {
      const said = inside(node);
      const kind = /^<p>\[!([A-Z]+)\]\s*/.exec(said);
      return `<blockquote>${kind && NOTED[kind[1]] ? `<p><b>${NOTED[kind[1]]}</b></p><p>${said.slice(kind[0].length)}` : said}</blockquote>`;
    }
    case 'list':
      return node.ordered ? `<ol start="${node.start ?? 1}">${inside(node)}</ol>` : `<ul>${inside(node)}</ul>`;
    case 'listItem':
      return `<li>${typeof node.checked === 'boolean' ? `<input type="checkbox"${node.checked ? ' checked' : ''}>` : ''}${inside(node)}</li>`;
    case 'link':
      return link(node.url, inside(node));
    case 'image':
      return picture(node.url, node.alt);
    case 'linkReference': {
      const to = known.links.get(node.identifier);
      return to ? link(to.url, inside(node)) : inside(node);
    }
    case 'imageReference': {
      const to = known.links.get(node.identifier);
      return to ? picture(to.url, node.alt) : esc(node.alt ?? '');
    }
    case 'footnoteReference': {
      if (!known.notes.has(node.identifier)) return '';
      if (!known.order.includes(node.identifier)) known.order.push(node.identifier);
      const n = known.order.indexOf(node.identifier) + 1;
      return `<sup><a href="#user-note-${n}">${n}</a></sup>`;
    }
    case 'table':
      return tableOf(node, known);
    case 'html':
      return node.value;
    default:
      return '';
  }
};
const tableOf = (node: Table, known: Known): string => {
  const rows = node.children.map((row, r) => {
    const tag = r ? 'td' : 'th';
    const cells = row.children.map((cell, c) => {
      const align = node.align?.[c];
      return `<${tag}${align ? ` style="text-align:${align}"` : ''}>${(cell.children as PhrasingContent[]).map((x) => write(x, known, cell)).join('')}</${tag}>`;
    });
    return `<tr>${cells.join('')}</tr>`;
  });
  return `<table><thead>${rows[0] ?? ''}</thead><tbody>${rows.slice(1).join('')}</tbody></table>`;
};

const collect = (node: Nodes, known: Known): void => {
  if (node.type === 'definition' && !known.links.has(node.identifier)) known.links.set(node.identifier, node);
  if (node.type === 'footnoteDefinition' && !known.notes.has(node.identifier)) known.notes.set(node.identifier, node);
  if ('children' in node) for (const child of node.children as Nodes[]) collect(child, known);
};

/** The file as a page. */
export const markdownPage = (raw: string): string => {
  const parser = unified().use(remarkParse).use(remarkGfm);
  const front = FRONT.exec(raw);
  const text = front ? raw.slice(front[0].length) : raw;
  const pieces = markdownPieces(text);
  // What one piece points at may be written down in another: each gets the signs of all, which show nothing by themselves.
  const signs = pieces.length > 1 ? (text.match(/^ {0,3}\[[^\]\n]{1,200}\]:[^\n]*$/gm) ?? []).slice(0, 5000).join('\n\n') : '';
  const known: Known = { links: new Map(), notes: new Map(), order: [], slugs: new Map() };
  const roots: Root[] = [];
  for (const { text: own, head = '' } of pieces) {
    let root = parser.parse(head + own);
    collect(root, known);
    // Only a piece that points at something it does not hold is read once more, with the signs under it.
    if (signs && /\]\[|\[\^|\[[^\][\n]+\](?![(:])/.test(own)) root = parser.parse(`${head}${own}\n\n${signs}`);
    // They are known now, and show nothing where they stand.
    root.children = root.children.filter((c) => c.type !== 'definition' && c.type !== 'footnoteDefinition');
    const [first, last] = [root.children[0], roots[roots.length - 1]?.children.at(-1)];
    // More rows of the table that the piece before ended in.
    if (head && first?.type === 'table' && last?.type === 'table') {
      for (const row of first.children.slice(1)) last.children.push(row);
      root.children.shift();
      if (!root.children.length) continue;
    }
    roots.push(root);
  }
  const title = front ? /^title:(.*)/im.exec(front[1])?.[1].trim().replace(/^["']|["']$/g, '') : undefined;
  const body = roots.map((root) => write(root, known)).join('\n');
  // A note may point at another one: the list grows while it is written.
  let notes = '';
  for (let i = 0; i < known.order.length; i += 1) {
    const note = known.notes.get(known.order[i]) as FootnoteDefinition;
    notes += `<li id="user-note-${i + 1}">${(note.children as Nodes[]).map((c) => write(c, known, note)).join('')}</li>`;
  }
  return `<html><head>${title ? `<title>${esc(title)}</title>` : ''}</head><body>${front?.[1].trim() ? `<pre><code class="language-yaml">${esc(front[1])}</code></pre>` : ''}${body}${notes ? `<hr><ol>${notes}</ol>` : ''}</body></html>`;
};
