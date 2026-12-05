// @vitest-environment node
/**
 * Spend quote guard (docs/features/cost-optimization.md § Every spend binds its quote).
 *
 * A control that spends sends the price it showed as `quotedUsd`. The tap is the confirmation, and the server's re-gate
 * (server/src/comic/jobs.ts quoteIsStale: a fresh estimate past quoted × 1.15 + $0.01) opens Approve on a stale price
 * instead of spending at a price nobody saw. An action sent without its quote skips that check, so this guard fails on
 * any client literal that builds a priced action without `quotedUsd`.
 *
 * Which actions are priced is READ, never listed: every StudioAction member (shared/comic/ops.ts, through the type
 * checker) that declares `quotedUsd`, plus every SPEND_ACTION_TYPES member. A later release's new spend action, or a
 * new quoted action such as the plan of work's Approve and Resume, is caught without an edit here.
 *
 * What counts as building one: an object literal under the scanned roots (components, App.tsx, qa; tests excluded)
 * whose `type` is a priced type and whose other named properties all belong to that action (a card or a registry
 * entry with the same `type` name, such as the 'handmade_plan' card, names fields the action does not have, so it is
 * not an action). It carries its quote when it names `quotedUsd` (a property or a shorthand), spreads an object that
 * does (`...(usd ? { quotedUsd: usd } : {})`), or is itself spread into a literal that does.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SPEND_ACTION_TYPES } from '../../shared/comic/doc';
import { APP_ROOT, REAL_TREE_TIMEOUT, listScannedFiles, scriptKindOf } from './classLists';

const OPS = path.join(APP_ROOT, 'shared', 'comic', 'ops.ts');

/** Each StudioAction member's `type` and the property names it declares (the type checker's reading of ops.ts). */
export function studioActionMembers(file = OPS): Map<string, Set<string>> {
  const program = ts.createProgram([file], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    noEmit: true,
    skipLibCheck: true,
    strict: true,
    types: []
  });
  const checker = program.getTypeChecker();
  const sf = program.getSourceFile(file);
  if (!sf) throw new Error(`cannot read ${file}`);
  const decl = sf.statements.find((s): s is ts.TypeAliasDeclaration => ts.isTypeAliasDeclaration(s) && s.name.text === 'StudioAction');
  if (!decl) throw new Error('StudioAction is not declared in shared/comic/ops.ts');
  const union = checker.getTypeAtLocation(decl.name);
  const members = union.isUnion() ? union.types : [union];
  const out = new Map<string, Set<string>>();
  for (const member of members) {
    const typeProp = member.getProperty('type');
    if (!typeProp) continue;
    const literal = checker.getTypeOfSymbolAtLocation(typeProp, decl);
    const names = literal.isUnion() ? literal.types : [literal];
    for (const name of names) {
      if (!name.isStringLiteral()) continue;
      const props = out.get(name.value) ?? new Set<string>();
      for (const p of member.getProperties()) props.add(p.getName());
      out.set(name.value, props);
    }
  }
  return out;
}

/** The priced action types: SPEND_ACTION_TYPES and every member that declares `quotedUsd`. */
export function pricedTypes(members: ReadonlyMap<string, ReadonlySet<string>>, spend: Iterable<string> = SPEND_ACTION_TYPES): Set<string> {
  const priced = new Set<string>(spend);
  for (const [type, props] of members) if (props.has('quotedUsd')) priced.add(type);
  return priced;
}

const unwrap = (e: ts.Expression): ts.Expression => {
  let n = e;
  while (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isTypeAssertionExpression(n) || ts.isNonNullExpression(n)) n = n.expression;
  return n;
};

/** The string values an expression can take (a literal, or either side of a ternary). */
const stringsOf = (e: ts.Expression): string[] => {
  const n = unwrap(e);
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return [n.text];
  if (ts.isConditionalExpression(n)) return [...stringsOf(n.whenTrue), ...stringsOf(n.whenFalse)];
  return [];
};

const propName = (p: ts.ObjectLiteralElementLike): string | null => {
  if (ts.isSpreadAssignment(p)) return null;
  const name = p.name;
  if (!name) return null;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) || ts.isPrivateIdentifier(name)) return name.text;
  return null;
};

/** A literal names `quotedUsd` itself, through a spread of an object that does, or is spread into one that does. */
const namesQuote = (lit: ts.ObjectLiteralExpression): boolean =>
  lit.properties.some((p) => propName(p) === 'quotedUsd' || (ts.isSpreadAssignment(p) && spreadNamesQuote(p.expression)));

const spreadNamesQuote = (root: ts.Node): boolean => {
  let found = false;
  const visit = (n: ts.Node) => {
    if (found) return;
    if (ts.isObjectLiteralExpression(n) && n.properties.some((p) => propName(p) === 'quotedUsd')) found = true;
    else ts.forEachChild(n, visit);
  };
  visit(root);
  return found;
};

const spreadIntoQuoted = (lit: ts.ObjectLiteralExpression): boolean => {
  let n: ts.Node = lit;
  while (n.parent && (ts.isParenthesizedExpression(n.parent) || ts.isConditionalExpression(n.parent) || ts.isAsExpression(n.parent) || ts.isSatisfiesExpression(n.parent))) n = n.parent;
  const spread = n.parent;
  return !!spread && ts.isSpreadAssignment(spread) && ts.isObjectLiteralExpression(spread.parent) && namesQuote(spread.parent);
};

export interface UnquotedSpend {
  line: number;
  type: string;
  snippet: string;
}

/** Every priced action literal in a file that is built without its quote. */
export function findUnquotedSpends(source: string, fileName: string, priced: ReadonlySet<string>, members: ReadonlyMap<string, ReadonlySet<string>>): UnquotedSpend[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, scriptKindOf(fileName));
  const hits: UnquotedSpend[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isObjectLiteralExpression(n)) {
      const typeProp = n.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && propName(p) === 'type');
      const types = typeProp ? stringsOf(typeProp.initializer).filter((t) => priced.has(t)) : [];
      for (const type of types) {
        const own = members.get(type);
        // A card or registry entry that shares the name names a field the action does not have.
        const isAction = !own || n.properties.every((p) => {
          const name = propName(p);
          return name === null || own.has(name);
        });
        if (isAction && !namesQuote(n) && !spreadIntoQuoted(n)) {
          const { line } = sf.getLineAndCharacterOfPosition(n.getStart(sf));
          hits.push({ line: line + 1, type, snippet: n.getText(sf).replace(/\s+/g, ' ').slice(0, 120) });
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return hits;
}

/**
 * Priced literals that are not a spend being sent, each pinned by file, type and a piece of its text, with the reason.
 * A pin that no longer matches fails too, so this list only ever shrinks with the code.
 */
const PINNED: ReadonlyArray<{ file: string; type: string; text: string; reason: string }> = [
  {
    file: 'components/comicstudio/testing/qaFixtures.ts',
    type: 'render_pages',
    text: 'pageIds: splitHeldBack(',
    reason: 'the QA open gate exactly as the server stores it (jobs.ts createGate drops the quote: the gate IS the approval)'
  },
  {
    file: 'components/comicstudio/testing/qaFixtures.ts',
    type: 'render_pages',
    text: 'pageIds: doc.pages.filter(',
    reason: 'the QA open gate exactly as the server stores it (jobs.ts createGate drops the quote: the gate IS the approval)'
  }
];

describe('spend quote guard', () => {
  const members = studioActionMembers();
  const priced = pricedTypes(members);

  it('reads the priced actions from the StudioAction union', () => {
    // The union was read (a broken read cannot pass empty).
    expect(members.size).toBeGreaterThan(40);
    // Every spend action can carry its quote, so binding one is always possible.
    for (const type of SPEND_ACTION_TYPES) {
      expect(members.get(type), `${type} is a StudioAction`).toBeDefined();
      expect(members.get(type)!.has('quotedUsd'), `${type} declares quotedUsd`).toBe(true);
    }
    // Quoted actions outside the spend set are found too (the plan of work's Approve and Resume, a model change).
    for (const type of ['approve_work_plan', 'resume_work_plan', 'change_image_model']) expect(priced.has(type), type).toBe(true);
    // Free actions are not priced.
    for (const type of ['approve_gate', 'patch', 'decline_work_plan', 'cancel']) expect(priced.has(type), type).toBe(false);
  }, REAL_TREE_TIMEOUT);

  it('finds a priced action built without its quote, and only that', () => {
    const local = new Map<string, Set<string>>([
      ['render_pages', new Set(['type', 'pageIds', 'force', 'quotedUsd'])],
      ['handmade_plan', new Set(['type', 'pages', 'quotedUsd'])]
    ]);
    const types = pricedTypes(local, []);
    const scan = (src: string) => findUnquotedSpends(src, 'x.tsx', types, local).map((h) => h.type);
    expect(scan(`act({ type: 'render_pages', pageIds: ['p1'] });`)).toEqual(['render_pages']);
    expect(scan(`act({ type: 'render_pages' as const, force: true });`)).toEqual(['render_pages']);
    expect(scan(`act({ type: 'render_pages', pageIds, quotedUsd: usd });`)).toEqual([]);
    expect(scan(`act({ type: 'render_pages', pageIds, quotedUsd });`)).toEqual([]);
    expect(scan(`act({ type: 'render_pages', ...(usd ? { quotedUsd: usd } : {}) });`)).toEqual([]);
    expect(scan(`const base = { quotedUsd: 1 }; act({ ...base, type: 'render_pages' });`)).toEqual(['render_pages']);
    expect(scan(`act({ ...{ type: 'render_pages', pageIds }, quotedUsd: usd });`)).toEqual([]);
    expect(scan(`act({ type: flag ? 'render_pages' : 'patch', pageIds });`)).toEqual(['render_pages']);
    // A card with the same type name is not an action.
    expect(scan(`const card = { id: 'c1', type: 'handmade_plan', pages: 4, words: 120 };`)).toEqual([]);
    expect(scan(`const cards = [{ type: 'handmade_plan', Component: Card }];`)).toEqual([]);
    // A free action is not checked.
    expect(scan(`act({ type: 'approve_gate', gateId });`)).toEqual([]);
  });

  it('every priced action the client builds carries the price it showed', () => {
    const files = listScannedFiles();
    expect(files.length).toBeGreaterThan(300);
    const unquoted: string[] = [];
    const usedPins = new Set<number>();
    for (const rel of files) {
      const source = readFileSync(path.join(APP_ROOT, rel), 'utf8');
      if (!/\btype\s*:/.test(source)) continue;
      for (const hit of findUnquotedSpends(source, rel, priced, members)) {
        const pin = PINNED.findIndex((p) => p.file === rel && p.type === hit.type && hit.snippet.includes(p.text));
        if (pin >= 0) usedPins.add(pin);
        else unquoted.push(`${rel}:${hit.line} ${hit.type}: ${hit.snippet}`);
      }
    }
    expect(unquoted, 'send the shown price as quotedUsd (docs/features/cost-optimization.md § Every spend binds its quote)').toEqual([]);
    expect(PINNED.filter((_, i) => !usedPins.has(i)).map((p) => `${p.file} ${p.text}`), 'a pin that matches nothing any more: remove it').toEqual([]);
  }, REAL_TREE_TIMEOUT);
});
