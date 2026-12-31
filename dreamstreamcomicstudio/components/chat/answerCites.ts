// The source numbers in an answer ("… at 05:05 [2].") become marks that open the source. A rehype step that runs after
// the sanitizer: it only wraps text that is already there, and what a number means is decided when it is drawn
// (AnswerLink.tsx): a number no source answers to is shown as the text it was.
import { numberMarks } from '../../shared/citations';

/** The little of a hast tree this reads. */
interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

/** The attribute a mark carries, on an element the Markdown renderer hands to CiteMark. */
export const CITE_ATTR = 'data-cite';

const SKIPPED = new Set(['a', 'code', 'pre', 'sup', 'svg', 'math']);

const cite = (numbers: readonly number[], said: string): HastNode => ({
  type: 'element',
  tagName: 'sup',
  properties: { [CITE_ATTR]: numbers.join(',') },
  children: [{ type: 'text', value: said }]
});

const splitText = (value: string, atStart: boolean): HastNode[] => {
  const marks = numberMarks(value).filter((m) => {
    // "[1] Title" at the start of a line is an entry of the answer's own list, not a mark after a fact.
    const before = value.slice(0, m.at).replace(/[ \t]+$/, '');
    return before ? !before.endsWith('\n') : !atStart;
  });
  if (!marks.length) return [{ type: 'text', value }];
  // "[1][2]" and "[1], [2]" are one mark: two targets a finger's width apart help nobody.
  const groups: { at: number; end: number; numbers: number[] }[] = [];
  for (const m of marks) {
    const last = groups.at(-1);
    if (last && /^[\s,;]{0,2}$/.test(value.slice(last.end, m.at))) {
      last.end = m.end;
      last.numbers = [...new Set([...last.numbers, ...m.numbers])];
    } else groups.push({ ...m });
  }
  const out: HastNode[] = [];
  let at = 0;
  for (const g of groups) {
    // The space before it goes with the mark: a mark sits right after the word, the text it was keeps its space.
    const from = at + value.slice(at, g.at).replace(/[ \t]+$/, '').length;
    if (from > at) out.push({ type: 'text', value: value.slice(at, from) });
    out.push(cite(g.numbers, value.slice(from, g.end)));
    at = g.end;
  }
  if (at < value.length) out.push({ type: 'text', value: value.slice(at) });
  return out;
};

const walk = (node: HastNode): void => {
  if (!node.children) return;
  node.children = node.children.flatMap((child, i, all) => {
    if (child.type === 'text' && child.value?.includes('[')) {
      const before = all[i - 1];
      return splitText(child.value, !before || before.tagName === 'br');
    }
    if (child.type === 'element' && !SKIPPED.has(child.tagName ?? '')) walk(child);
    return [child];
  });
};

/** For ReactMarkdown's `rehypePlugins`, after the sanitizer. */
export const rehypeCites = () => (tree: unknown): void => walk(tree as HastNode);
