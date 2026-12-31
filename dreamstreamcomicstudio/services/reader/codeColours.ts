// Which words of a file of code are what: keywords, names, words in quotes, comments. Worked out in the reader's worker and
// given back as numbers, never as markup: the page draws the file's own letters and only gives them a class
// (components/reader/lines/LinesView.tsx).
import { createLowlight, type LanguageFn } from 'lowlight';
import { CODE_PARTS, type CodeColours, type CodePart } from './codeParts';

/** Longer than this it stays in one colour: the first screen matters more than the last keyword. */
export const MOST_COLOURED = 1_500_000;

const PART: Record<string, CodePart> = {
  keyword: 'word', 'selector-tag': 'word', tag: '', name: 'word', 'built_in': 'type', type: 'type', class: 'type',
  literal: 'number', number: 'number', symbol: 'number', bullet: 'number', link: 'text',
  string: 'text', regexp: 'text', 'char': 'text', template_variable: 'field', 'template-variable': 'field', 'template-tag': 'word', addition: 'added', deletion: 'removed',
  comment: 'comment', quote: 'comment', doctag: 'comment', meta: 'meta', 'meta-keyword': 'meta', 'meta-string': 'text',
  title: 'name', function: 'name', section: 'title', attr: 'field', attribute: 'field', property: 'field', variable: 'field',
  'selector-id': 'name', 'selector-class': 'name', 'selector-attr': 'field', 'selector-pseudo': 'field', strong: 'strong', emphasis: 'comment', subst: '', params: '', operator: '', punctuation: '', code: 'text', formula: 'text'
};

type Node = { type: string; value?: string; children?: Node[]; properties?: { className?: unknown } };

const partOf = (node: Node): number | null => {
  const names = node.properties?.className;
  if (!Array.isArray(names)) return null;
  const first = String(names[0] ?? '').replace(/^hljs-/, '');
  // "title class_" and "variable constant_" say it finer.
  const part = names.includes('class_') && first === 'title' ? 'type' : names.includes('function_') ? 'name' : PART[first];
  return part === undefined ? null : CODE_PARTS.indexOf(part);
};

const hasLanguage = (grammars: Record<string, LanguageFn>, language: string): boolean => Object.hasOwn(grammars, language);

export const colourCode = async (text: string, language: string): Promise<CodeColours> => {
  const none = { stretches: new Uint32Array(0) };
  if (!text || text.length > MOST_COLOURED) return none;
  let { grammars } = await import('./grammars.common');
  if (!hasLanguage(grammars, language)) ({ grammars } = await import('./grammars.all'));
  if (!hasLanguage(grammars, language)) return none;
  const lowlight = createLowlight(grammars);
  const out: number[] = [];
  let at = 0;
  const walk = (node: Node, part: number): void => {
    if (node.type === 'text') {
      const to = at + (node.value?.length ?? 0);
      if (part && to > at) {
        const last = out.length - 3;
        if (last >= 0 && out[last + 1] === at && out[last + 2] === part) out[last + 1] = to;
        else out.push(at, to, part);
      }
      at = to;
      return;
    }
    const own = partOf(node) ?? part;
    for (const child of node.children ?? []) walk(child, own);
  };
  walk(lowlight.highlight(language, text) as Node, 0);
  // The tree must hold the file's letters, all of them: else every colour after the gap would stand beside its word.
  return at === text.length ? { stretches: Uint32Array.from(out) } : none;
};
