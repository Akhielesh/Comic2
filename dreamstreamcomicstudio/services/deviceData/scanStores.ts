// For the test beside it: every place the app's code writes into the browser, read from the code itself. It follows a key
// through constants, templates, imports and the small functions that take a key as an argument, so a new store is found
// wherever it is written. What it cannot follow it says, and the test then asks for the key by hand.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export type Kind = 'web' | 'database' | 'cache';
export interface Found {
  kind: Kind;
  /** The key, ending in '*' when only its beginning is known. */
  key: string;
  at: string;
}

const FOLDERS = ['components', 'services', 'contexts', 'hooks', 'live', 'lib', 'shared', 'public'];
const WRITES = /\.setItem\(|\.open\(/;

const sourcesOf = (root: string): string[] => {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); }
      else if (/\.(?:tsx?|js)$/.test(e.name) && !/\.test\.|\.d\.ts$/.test(e.name)) out.push(p);
    }
  };
  for (const d of FOLDERS) walk(path.join(root, d));
  return [...out, path.join(root, 'App.tsx'), path.join(root, 'index.tsx')];
};

type Part = { text: string; whole: boolean };
type Fn = ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression;
const isFn = (n: ts.Node): n is Fn => ts.isArrowFunction(n) || ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n);
const bare = (n: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isNonNullExpression(n)) n = n.expression;
  return n;
};

export const scanStores = (root: string): { found: Found[]; unread: string[] } => {
  const files = sourcesOf(root);
  const texts = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));
  const trees = new Map<string, ts.SourceFile>();
  const tree = (f: string): ts.SourceFile => {
    let t = trees.get(f);
    if (!t) trees.set(f, (t = ts.createSourceFile(f, texts.get(f) ?? readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)));
    return t;
  };
  const fileOf = (from: string, spec: string): string | null => {
    if (!spec.startsWith('.')) return null;
    const base = path.resolve(path.dirname(from), spec.replace(/\.js$/, ''));
    return ['.ts', '.tsx', '/index.ts'].map((x) => base + x).find((p) => existsSync(p)) ?? null;
  };
  const importOf = (sf: ts.SourceFile, name: string): { file: string; name: string } | null => {
    for (const s of sf.statements) {
      if (!ts.isImportDeclaration(s) || !s.importClause?.namedBindings || !ts.isNamedImports(s.importClause.namedBindings)) continue;
      const e = s.importClause.namedBindings.elements.find((x) => x.name.text === name);
      const file = e && fileOf(sf.fileName, (s.moduleSpecifier as ts.StringLiteral).text);
      if (e && file) return origin(file, (e.propertyName ?? e.name).text);
    }
    return null;
  };
  /** Where a name is written down, through the files that only pass it on (components/ds/index.ts). */
  const origin = (file: string, name: string): { file: string; name: string } => {
    for (const s of tree(file).statements) {
      if (!ts.isExportDeclaration(s) || !s.moduleSpecifier || !s.exportClause || !ts.isNamedExports(s.exportClause)) continue;
      const e = s.exportClause.elements.find((x) => x.name.text === name);
      const next = e && fileOf(file, (s.moduleSpecifier as ts.StringLiteral).text);
      if (e && next) return origin(next, (e.propertyName ?? e.name).text);
    }
    return { file, name };
  };
  /** What a name stands for where it is used: its declaration in the nearest scope, else what is imported. */
  const meaning = (from: ts.Node, name: string): ts.Expression | Fn | 'argument' | null => {
    for (let at: ts.Node | undefined = from.parent; at; at = at.parent) {
      if (isFn(at) && at.parameters.some((p) => ts.isIdentifier(p.name) && p.name.text === name)) return 'argument';
      const body = ts.isBlock(at) || ts.isSourceFile(at) ? at.statements : null;
      for (const s of body ?? []) {
        if (ts.isFunctionDeclaration(s) && s.name?.text === name) return s;
        if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer) return d.initializer;
      }
    }
    const far = importOf(from.getSourceFile(), name);
    if (!far) return null;
    const sf = tree(far.file);
    return meaning(sf.endOfFileToken, far.name) as ts.Expression | Fn | null;
  };
  const returned = (f: Fn): ts.Expression[] => {
    if (f.body && !ts.isBlock(f.body)) return [f.body];
    const out: ts.Expression[] = [];
    const walk = (n: ts.Node) => {
      if (ts.isReturnStatement(n) && n.expression) out.push(n.expression);
      else if (!isFn(n)) ts.forEachChild(n, walk);
    };
    if (f.body) ts.forEachChild(f.body, walk);
    return out;
  };
  const join = (heads: Part[], next: Part[] | null): Part[] => heads.flatMap((h) => (!h.whole ? [h] : next ? next.map((n) => ({ text: h.text + n.text, whole: n.whole })) : [{ text: h.text, whole: false }]));
  const read = (raw: ts.Expression, depth = 0): Part[] | null => {
    const n = bare(raw);
    if (depth > 9) return null;
    const known = (parts: Part[] | null) => (parts?.length && parts.every((p) => p.text) ? parts : null);
    if (ts.isStringLiteralLike(n)) return [{ text: n.text, whole: true }];
    if (ts.isTemplateExpression(n)) return known(n.templateSpans.reduce<Part[]>((heads, s) => join(join(heads, read(s.expression, depth + 1)), [{ text: s.literal.text, whole: true }]), [{ text: n.head.text, whole: true }]));
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = read(n.left, depth + 1);
      return left && known(join(left, read(n.right, depth + 1)));
    }
    if (ts.isConditionalExpression(n)) {
      const [a, b] = [read(n.whenTrue, depth + 1), read(n.whenFalse, depth + 1)];
      return a && b && [...a, ...b];
    }
    if (ts.isIdentifier(n)) {
      const m = meaning(n, n.text);
      return m && m !== 'argument' && !isFn(m) ? read(m, depth + 1) : null;
    }
    if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression)) {
      const m = meaning(n, n.expression.text);
      const o = m && m !== 'argument' && !isFn(m) ? bare(m) : null;
      const p = o && ts.isObjectLiteralExpression(o) ? o.properties.find((x): x is ts.PropertyAssignment => ts.isPropertyAssignment(x) && x.name.getText() === n.name.text) : null;
      return p ? read(p.initializer, depth + 1) : null;
    }
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const m = meaning(n, n.expression.text);
      const parts = m && m !== 'argument' && isFn(m) ? returned(m).map((r) => read(r, depth + 1)) : [];
      return parts.length && parts.every(Boolean) ? parts.flatMap((p) => p!) : null;
    }
    return null;
  };

  const found: Found[] = [];
  const unread: string[] = [];
  const at = (n: ts.Node) => path.relative(root, n.getSourceFile().fileName).split(path.sep).join('/');
  type Writer = { file: string; name: string; index: number; kind: Kind; called?: boolean };
  const writers: Writer[] = [];
  /** `key` is a function's own argument: whoever calls that function says the key. */
  const handed = (key: ts.Expression, kind: Kind): boolean => {
    let name: string | null = null;
    const look = (n: ts.Node) => {
      if (name) return;
      if (ts.isIdentifier(n) && meaning(n, n.text) === 'argument') name = n.text;
      else ts.forEachChild(n, look);
    };
    look(key);
    if (!name) return false;
    for (let f: ts.Node | undefined = key.parent; f; f = f.parent) {
      if (!isFn(f)) continue;
      const index = f.parameters.findIndex((p) => ts.isIdentifier(p.name) && p.name.text === name);
      if (index < 0) continue;
      const own = ts.isFunctionDeclaration(f) ? f.name : ts.isVariableDeclaration(f.parent) && ts.isIdentifier(f.parent.name) ? f.parent.name : null;
      if (!own) return false;
      const w: Writer = { file: f.getSourceFile().fileName, name: own.text, index, kind };
      if (!writers.some((x) => x.file === w.file && x.name === w.name && x.index === index && x.kind === kind)) writers.push(w);
      return true;
    }
    return false;
  };
  const take = (key: ts.Expression | undefined, kind: Kind) => {
    if (!key) return;
    const parts = read(key);
    if (parts) parts.forEach((p) => found.push({ kind, key: p.whole ? p.text : `${p.text}*`, at: at(key) }));
    else if (!handed(key, kind)) unread.push(at(key));
  };
  const callsIn = new Map<string, ts.CallExpression[]>();
  const calls = (f: string): ts.CallExpression[] => {
    let list = callsIn.get(f);
    if (list) return list;
    callsIn.set(f, (list = []));
    const walk = (n: ts.Node) => {
      if (ts.isCallExpression(n)) list!.push(n);
      ts.forEachChild(n, walk);
    };
    walk(tree(f));
    return list;
  };

  for (const f of files) {
    if (!WRITES.test(texts.get(f)!)) continue;
    for (const c of calls(f)) {
      if (!ts.isPropertyAccessExpression(c.expression)) continue;
      const on = c.expression.expression.getText();
      if (c.expression.name.text === 'setItem') take(c.arguments[0], 'web');
      else if (c.expression.name.text === 'open' && /^(?:window\.)?(?:indexedDB|idb|factory)$/.test(on)) take(c.arguments[0], 'database');
      else if (c.expression.name.text === 'open' && on === 'caches') take(c.arguments[0], 'cache');
    }
  }
  // The list grows while it is walked: a function that hands its key on is a writer too.
  for (const w of writers) {
    const asked = new RegExp(`import[^;]*\\b${w.name}\\b`);
    for (const f of files) {
      const near = f === w.file;
      if (!near && !asked.test(texts.get(f)!)) continue;
      const names = new Set(near ? [w.name] : calls(f).flatMap((c) => (ts.isIdentifier(c.expression) ? [c.expression.text] : [])).filter((n) => { const i = importOf(tree(f), n); return i?.file === w.file && i.name === w.name; }));
      if (!names.size) continue;
      for (const c of calls(f)) {
        if (!ts.isIdentifier(c.expression) || !names.has(c.expression.text)) continue;
        w.called = true;
        take(c.arguments[w.index], w.kind);
      }
    }
    // Handed out as part of an object: nobody calls it by its name.
    if (!w.called) unread.push(path.relative(root, w.file).split(path.sep).join('/'));
  }
  return { found, unread: [...new Set(unread)].sort() };
};
