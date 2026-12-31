// @vitest-environment node
/**
 * Everyday words in the chat (docs/features/comic-studio-v4.md § A change reaches its picture): people read "picture",
 * "your book", "your choice" and "changed". The studio's own words for those (sheet, breakdown, locked, out of date)
 * stay in the code, in ids, keys and statuses, and never in a sentence, a label or a name a screen reader says.
 *
 * The words are read from each file's syntax tree, so comments, identifiers and single-word ids never count.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

const FILES = [
  'components/comicstudio/board/SubjectPage.tsx',
  'components/comicstudio/breakdown/BreakdownCard.tsx',
  'components/comicstudio/conversation/DirectorDraftControl.tsx',
  'components/comicstudio/conversation/cards/PlanCard.tsx',
  'components/comicstudio/conversation/cards/recap.ts',
  'components/comicstudio/history/HistoryPanel.tsx',
  'components/comicstudio/refs/RefStrip.tsx',
  'components/comicstudio/refs/RefTile.tsx',
  'components/comicstudio/refs/RefsDrawer.tsx',
  'components/comicstudio/refs/refsModel.ts',
  'server/src/comic/actions/models.ts',
  'server/src/comic/closingSteps.ts',
  'server/src/comic/jobs.ts',
  'server/src/comic/runEnd.ts',
  'server/src/comic/voice/lines/balanced.ts',
  'server/src/comic/voice/lines/simple.ts',
  'server/src/comic/voice/lines/young.ts',
  'shared/comic/chipPolicy.ts',
  'shared/comic/receipt.ts'
];

/** Names other code matches, and lines only the Director reads: a priced part's key, a drawing's name in the ledger, a tool's answer. */
const NOT_SAID = new Set([
  'character sheets',
  'Character sheets',
  'location sheets',
  'Sheet: …',
  "Quoted … for … — the first drawing of this comic waits for the user's approval (the breakdown is shown).",
  'Quoted … for … — the plan is still a draft, so the user reviews it and approves (the breakdown is shown).'
]);

const MACHINE_WORDS = /\b(?:sheets?|breakdown|locked|out of date)\b/i;

/** Attributes that hold a name for code or a style, never words. */
const CODE_ATTRIBUTE = /^(?:className|id|key|data-.+|aria-(?:controls|describedby|labelledby))$/;

/** Every string in the source a person could read: JSX text, and strings and templates of more than one word. */
export function wordsIn(source: string, name = 'x.tsx'): string[] {
  const sf = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: string[] = [];
  const isLog = (n: ts.Node): boolean =>
    ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ts.isIdentifier(n.expression.expression) && n.expression.expression.text === 'console';
  const visit = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isLiteralTypeNode(n) || isLog(n)) return;
    if (ts.isJsxAttribute(n) && CODE_ATTRIBUTE.test(n.name.getText(sf))) return;
    if (ts.isJsxText(n)) out.push(n.text.replace(/\s+/g, ' ').trim());
    else if (ts.isTemplateExpression(n)) out.push([n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join('…'));
    else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) out.push(n.text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  // One lowercase word, or words joined by dots, dashes and underscores, is an id, a status or a key.
  return out.filter((s) => s && !/^[a-z0-9…]+(?:[._:-][a-z0-9…]*)*$/.test(s));
}

const machineWords = (source: string, name?: string): string[] => wordsIn(source, name).filter((s) => MACHINE_WORDS.test(s) && !NOT_SAID.has(s));

describe('the chat speaks in everyday words', () => {
  it.each(FILES)('%s', (file) => {
    expect(machineWords(readFileSync(path.join(ROOT, file), 'utf8'), file)).toEqual([]);
  });

  it('finds the words where people read them, and leaves ids, keys, statuses and comments alone', () => {
    const source = `
      // The sheet is out of date.
      type S = 'locked';
      const a = doc.status === 'locked' ? \`\${name}'s sheet\` : 'comicstudio.breakdown.view';
      const b = <p id="the sheet" data-testid="breakdown held" title="Out of date">Look locked<b className="sheet wide">Fine</b></p>;
      console.warn('sheet failed');
      const c = { label: 'Sheet' };
    `;
    expect(machineWords(source)).toEqual(["…'s sheet", 'Out of date', 'Look locked', 'Sheet']);
  });
});
