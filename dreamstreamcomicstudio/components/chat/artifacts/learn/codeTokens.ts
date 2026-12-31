// Just enough reading of JavaScript, Python and SQL to colour what someone is typing. It never decides anything: a
// word it does not know is plain.

export type TokenKind = 'word' | 'key' | 'text' | 'number' | 'call' | 'note' | 'plain';
export interface Token {
  text: string;
  kind: TokenKind;
}
export type CodeLang = 'javascript' | 'python' | 'sql' | 'other';

export const codeLang = (name: string | undefined): CodeLang => {
  const n = (name ?? 'javascript').trim().toLowerCase();
  if (['', 'js', 'javascript', 'node', 'nodejs'].includes(n)) return 'javascript';
  if (['py', 'python', 'python3'].includes(n)) return 'python';
  return ['sql', 'sqlite'].includes(n) ? 'sql' : 'other';
};

const set = (words: string): ReadonlySet<string> => new Set(words.split(' '));
const KEYS: Record<CodeLang, ReadonlySet<string>> = {
  javascript: set('async await break case catch class const continue default delete do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield'),
  python: set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'),
  sql: set('add all alter and as asc avg between by case cast count create cross delete desc distinct drop else end exists from full group having in inner insert integer into is join key left like limit max min not null offset on or order outer primary real references right select set sum table text then union unique update using values view when where with'),
  other: set('')
};
const STRING = String.raw`"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?`;
const REST = String.raw`\b\d[\d_]*(?:\.\d+)?\b|[\p{L}_$][\p{L}\p{N}_$]*|\s+|[^\s\p{L}\p{N}_$"'` + '`' + String.raw`#/-]+|.`;
const RULES: Record<CodeLang, RegExp> = {
  javascript: new RegExp(String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|` + '`(?:\\\\.|[^`\\\\])*`?|' + `${STRING}|${REST}`, 'gu'),
  python: new RegExp(String.raw`#[^\n]*|"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|${STRING}|${REST}`, 'gu'),
  sql: new RegExp(String.raw`--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:''|[^'])*'?|"[^"\n]*"?|${REST}`, 'gu'),
  other: new RegExp(`${STRING}|${REST}`, 'gu')
};
const NOTE: Record<CodeLang, RegExp> = { javascript: /^\/[/*]/, python: /^#/, sql: /^(--|\/\*)/, other: /^$/ };

/** The code in pieces. Together they are the code again, to the letter. */
export const tokens = (code: string, lang: CodeLang): Token[] => {
  const out: Token[] = [];
  for (const m of code.matchAll(RULES[lang])) {
    const text = m[0];
    const word = /^[\p{L}_$]/u.test(text);
    const kind: TokenKind = NOTE[lang].test(text)
      ? 'note'
      : /^["'`]/.test(text)
        ? 'text'
        : /^\d/.test(text)
          ? 'number'
          : !word
            ? 'plain'
            : KEYS[lang].has(lang === 'sql' ? text.toLowerCase() : text)
              ? 'key'
              : code[m.index + text.length] === '('
                ? 'call'
                : 'word';
    const last = out[out.length - 1];
    if (last && last.kind === kind && kind === 'plain') last.text += text;
    else out.push({ text, kind });
  }
  return out;
};

const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
export interface Edit {
  value: string;
  start: number;
  end: number;
}
/** Tab: the lines that are picked move in by one step, or out with Shift. Without a selection it is just the spaces. */
export const indentEdit = (value: string, start: number, end: number, back: boolean, step: string): Edit => {
  if (start === end && !back) return { value: value.slice(0, start) + step + value.slice(end), start: start + step.length, end: start + step.length };
  const from = value.lastIndexOf('\n', start - 1) + 1;
  const lines = value.slice(from, end).split('\n');
  const moved = lines.map((l) => (back ? l.replace(new RegExp(`^ {1,${step.length}}|^\t`), '') : step + l));
  const first = moved[0].length - lines[0].length;
  const all = moved.join('\n').length - lines.join('\n').length;
  return { value: value.slice(0, from) + moved.join('\n') + value.slice(end), start: Math.max(from, start + first), end: end + all };
};
/** Enter keeps the line's own indentation, and goes one step in after an opening bracket or a Python colon. */
export const newlineEdit = (value: string, start: number, end: number, lang: CodeLang, step: string): Edit => {
  const line = value.slice(value.lastIndexOf('\n', start - 1) + 1, start);
  const own = /^[ \t]*/.exec(line)![0];
  const last = line.trimEnd().slice(-1);
  const opens = last in pairs || (lang === 'python' && last === ':');
  const closes = last in pairs && value[end] === pairs[last];
  const put = `\n${own}${opens ? step : ''}`;
  return { value: value.slice(0, start) + put + (closes ? `\n${own}` : '') + value.slice(end), start: start + put.length, end: start + put.length };
};
