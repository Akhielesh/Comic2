/**
 * Split an answer that is still arriving into blocks that cannot change any more and the one still being written, so
 * a long answer is not parsed again from the top for every few words. A block ends at a blank line outside a code
 * fence, unless what follows belongs to it (the next item of a list, or something indented under one).
 */
export interface SplitMarkdown {
  settled: string[];
  tail: string;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s/;
/** Links and footnotes defined elsewhere in the text: only the whole answer can resolve them. */
const NEEDS_WHOLE = /^ {0,3}\[[^\]\n]+\]:\s|\[\^[^\]\n]+\]/m;

export const splitSettledMarkdown = (text: string): SplitMarkdown => {
  if (NEEDS_WHOLE.test(text)) return { settled: [], tail: text };
  const lines = text.split('\n');
  const settled: string[] = [];
  let start = 0;
  let fence: string | null = null;
  let inList = false;
  let blank = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!fence && line.trim() === '') {
      blank = true;
      continue;
    }
    if (blank && !fence && i > start) {
      const belongs = /^\s/.test(line) || (inList && LIST_ITEM.test(line));
      if (!belongs) {
        const block = lines.slice(start, i).join('\n').trimEnd();
        if (block.trim()) settled.push(block);
        start = i;
        inList = false;
      }
    }
    blank = false;
    const mark = FENCE.exec(line)?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null;
    }
    if (!fence && LIST_ITEM.test(line)) inList = true;
  }
  return { settled, tail: lines.slice(start).join('\n') };
};
