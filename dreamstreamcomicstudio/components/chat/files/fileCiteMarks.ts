// "[Lease.pdf, p. 12]" in an answer becomes a mark that opens the file there. A rehype step that runs after the
// sanitizer, like the source numbers (../answerCites.ts): it only wraps text that is already there. Which file and page
// is meant, and whether there is one, is decided when it is drawn (FileCites.tsx).

import { createContext } from 'react';

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

/** The attribute a possible mark carries: the words between the brackets. */
export const FILE_CITE_ATTR = 'data-file-cite';

/** Drawn for each possible mark. Null where there is no chat with files around: the words are shown as they are. */
export const FileCiteContext = createContext<React.ComponentType<{ words: string; children: React.ReactNode }> | null>(null);

const SKIPPED = new Set(['a', 'code', 'pre', 'sup', 'svg', 'math']);
/** Words, a comma, more words, in one pair of brackets, not the start of a link. */
const MARK = /(?<![ \t])[ \t]*\[([^[\]\n]{2,240}?,\s?[^[\]\n]{1,240})\](?![([])/g;

const split = (value: string): HastNode[] => {
  const out: HastNode[] = [];
  let at = 0;
  for (const m of value.matchAll(MARK)) {
    if (m.index > at) out.push({ type: 'text', value: value.slice(at, m.index) });
    out.push({ type: 'element', tagName: 'sup', properties: { [FILE_CITE_ATTR]: m[1] }, children: [{ type: 'text', value: m[0] }] });
    at = m.index + m[0].length;
  }
  if (!at) return [{ type: 'text', value }];
  if (at < value.length) out.push({ type: 'text', value: value.slice(at) });
  return out;
};

const walk = (node: HastNode): void => {
  if (!node.children) return;
  node.children = node.children.flatMap((child) => {
    if (child.type === 'text' && child.value?.includes('[')) return split(child.value);
    if (child.type === 'element' && !SKIPPED.has(child.tagName ?? '')) walk(child);
    return [child];
  });
};

/** For ReactMarkdown's `rehypePlugins`, after the sanitizer. */
export const rehypeFileCites = () => (tree: unknown): void => walk(tree as HastNode);
