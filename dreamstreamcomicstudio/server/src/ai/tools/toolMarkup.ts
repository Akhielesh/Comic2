// Some models write a tool call as text instead of making it: <tool_call><function=get_news>…, <tool_calls:opensource>…,
// <|tool_calls_begin|>…. No provider turns that into a call, so it reached people as the answer. It is taken out of
// the text here; the turn then asks for words when nothing else is left (ai/chat.ts). An answer that only speaks of
// such a tag keeps it: a tag is a call when a call follows it.

import { fencesIn } from '../../../../shared/websitePage.js';

const NAME = '(tool_calls?|function_calls?|tool_code|tool_use|invoke|function(?==))';
/** Code in a sentence, or a tag: `<tool_call>`, `<tool_calls:opensource>`, `<ns:invoke name="x">`, `<function=x>`, `[TOOL_CALLS]`, `<|tool_calls_begin|>`, `<｜tool▁calls▁begin｜>`. */
const MARKS = new RegExp(`(\`{1,3})[^\`\\n]*\\1|<(?:[a-z]{1,20}:)?${NAME}(?:[:=][\\w.-]+)?(?:\\s[^<>]*)?>|(\\[TOOL_CALLS\\])|(<[|｜]\\s{0,3}tool[_▁ ]?calls?[^<>]{0,40}[|｜]>)`, 'gi');
/** What a call goes on with: a tag, JSON, or the name of a tool and its arguments. */
const CALL = /\s*(?:<(?!\/)|[{[]|[\w.:-]{1,80}[<({])/y;
/** The end of a call that takes no arguments: `<function=get_time></function>`. */
const NO_ARGUMENTS = /\s*<\//y;

const follows = (mark: RegExp, text: string, at: number): boolean => {
  mark.lastIndex = at;
  return mark.test(text);
};

/** Tells for places asked in rising order whether they stand in a code block. */
const inCodeBlock = (text: string): ((at: number) => boolean) => {
  const blocks = fencesIn(text);
  let i = 0;
  return (at) => {
    while (blocks[i] && blocks[i].end <= at) i++;
    return Boolean(blocks[i]) && at >= blocks[i].start;
  };
};

/** Where the call that opens at `at` ends: after its own closing tag (calls nest), or with the text when it has none. */
const endOfCall = (text: string, at: number, name: string): number => {
  const tags = new RegExp(`<(/)?(?:[a-z]{1,20}:)?${name}(?![\\w-])[^<>]*>`, 'gi');
  tags.lastIndex = at;
  let depth = 0;
  let last = text.length;
  for (let m = tags.exec(text); m; m = tags.exec(text)) {
    depth += m[1] ? -1 : 1;
    if (m[1]) last = tags.lastIndex;
    if (depth <= 0) break;
  }
  return last;
};

/** The answer without tool calls written as text. Code is left alone: an answer may be about such markup. */
export const stripToolMarkup = (text: string): string => {
  const answer = text || '';
  const inCode = inCodeBlock(answer);
  const marks = new RegExp(MARKS);
  const words: string[] = [];
  let from = 0;
  for (let m = marks.exec(answer); m; m = marks.exec(answer)) {
    const [tag, , name, list, toEnd] = m;
    const after = marks.lastIndex;
    if (!(name || list || toEnd) || inCode(m.index)) continue;
    const isCall = toEnd || follows(CALL, answer, after) || (/=/.test(tag) && follows(NO_ARGUMENTS, answer, after));
    if (!isCall) continue;
    words.push(answer.slice(from, m.index));
    from = name ? endOfCall(answer, m.index, name) : answer.length;
    marks.lastIndex = from;
  }
  if (!from) return answer;
  return [...words, answer.slice(from)].map((part) => part.trim()).filter(Boolean).join('\n\n');
};

/** One pair of brackets may stand in the file's name: "chart(1).png". */
const SANDBOX_LINK = /(!?)\[([^[\]\n]*)\]\(\s*<?(?:sandbox:|file:\/\/)?\/(?:output|input|tmp|mnt\/data)\/(?:[^()\n]|\([^()\n]*\))*\)/g;

/** Links to files of the Python sandbox open nothing: the words stay, and the files themselves are shown with the answer. */
export const stripSandboxLinks = (text: string): string => {
  if (!text) return '';
  const inCode = inCodeBlock(text);
  return text.replace(SANDBOX_LINK, (whole, picture: string, label: string, at: number) => (inCode(at) ? whole : picture ? '' : label));
};
