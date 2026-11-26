/**
 * Static analysis for the sleepability guard (tests/config/sleepabilityGuard.test.ts; fx-sleep).
 *
 * The backend container sleeps 15 minutes after the last request and bills only while awake, so nothing in the
 * browser may call /api on a timer (CLAUDE.md "Keep it sleepable", docs/infrastructure/COST_RUNBOOK.md §2.0). This
 * finds TIMER CHAINS whose callback can reach an /api call:
 *
 *   - a `setInterval(cb)` (it repeats by itself), or a `setTimeout(cb)` that re-arms: the call sits inside a function
 *     `cb` reaches (`schedule()` → `setTimeout(check)` → `check()` → `finally { schedule() }`, or `setTimeout(tick)`
 *     inside `tick`), or it sits in a React effect (`useEffect` / `useLayoutEffect`) whose dependency list names a state
 *     that `cb` sets (`useEffect(() => { const t = setTimeout(load, 30_000); … }, [data])` where `load` calls `setData`,
 *     or a `useReducer` state whose `dispatch` it reaches): the timer's own answer runs the effect again. A one-shot
 *     debounce (an effect re-armed by what the person types), a retry sleep or an idle watchdog is not a chain.
 *   - "reach" follows the names the callback uses, inside the file with lexical scoping (a parameter or an inner
 *     `const` shadows an outer function of the same name): functions, `useCallback(fn)` / `useMemo(() => fn)`, a
 *     `const` alias such as `const read = deps.read ?? loadRevision`, `this.method()`; and across files through
 *     imports.
 *   - an /api call is a call of apiClient's request functions (`get`, `post`, `put`, `patch`, `del`, `postStream`),
 *     `fetch` / `sendBeacon` / `new EventSource` / `xhr.open` with an argument that names `/api` or `buildApiUrl`, or a
 *     function another scanned module exports that reaches one (to a fixpoint), a member of such a module's namespace
 *     import, or a property call with the same name as an imported one (`transportOf(deps).loadStudioProject()`).
 *   - a callback handed in: when a chain inside an exported function calls one of its parameters (directly, or as
 *     `ref.current.<param>()` after `ref.current = { <param> }`), every call site in the tree that passes an
 *     /api-reaching function for that parameter makes it a chain to /api (the old usePrivateUrlRenewal, fed
 *     `requestSign` by useStudio and `load` by the owner preview).
 *
 * It reads syntax only (TypeScript's parser): names are matched, not types, so it may over-approximate a little; the
 * guard's allowlist pins each current offender with its reason, and it only shrinks. Not a test file (no `.test.` in
 * the name), so vitest does not collect it; the typecheck covers it.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { scriptKindOf } from './classLists';

/** apiClient's request functions (services/apiClient.ts): each one is an /api request. */
export const API_CLIENT_CALLS: ReadonlySet<string> = new Set(['get', 'post', 'put', 'patch', 'del', 'postStream']);
export const API_CLIENT_MODULE = 'services/apiClient';

export interface SleepHit {
  file: string;
  line: number;
  /** setInterval or setTimeout. */
  timer: string;
  /** The function the timer sits in (or `(module)`). */
  within: string;
  /** How it reaches /api (the first /api name found, or the caller that feeds it one). */
  via: string;
  /** Why it is a chain: `repeats` (setInterval), or the names from the callback to the function that re-arms it. */
  loop: string;
}

type Ref =
  | { kind: 'name'; name: string; at: ts.Node }
  | { kind: 'member'; object: string; prop: string; at: ts.Node }
  | { kind: 'prop'; prop: string }
  | { kind: 'this'; prop: string };

/** A lexical binding: a function or alias expression to follow, or a parameter / destructured name (node null). */
interface Binding {
  name: string;
  node: ts.Node | null;
  scope: ts.Node;
  /** `const { x } = await import('./m')`: the name a dynamic import gave it. */
  imported?: { from: string; name: string };
}

interface ModuleInfo {
  rel: string;
  sf: ts.SourceFile;
  /** local name → where it comes from. */
  imports: Map<string, { from: string; name: string }>;
  bindings: Map<string, Binding[]>;
  /** Methods and function-valued properties (followed through `this.x`). */
  members: Map<string, ts.Node[]>;
  /** exported name → local name. */
  exports: Map<string, string>;
  reExports: { from: string; name: string; as: string }[];
  starFrom: string[];
  facts: Map<ts.Node, { refs: Ref[]; sink: string | null }>;
}

const FN_KINDS = new Set([
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.FunctionExpression,
  ts.SyntaxKind.ArrowFunction,
  ts.SyntaxKind.MethodDeclaration,
  ts.SyntaxKind.GetAccessor,
  ts.SyntaxKind.SetAccessor,
  ts.SyntaxKind.Constructor
]);
const isFn = (n: ts.Node): n is ts.FunctionLikeDeclaration => FN_KINDS.has(n.kind);
const HOOK_WRAPPERS = new Set(['useCallback', 'useMemo']);
/** Effects re-run when a dependency changes; the state hooks whose setter (second element) changes one. */
const EFFECT_HOOKS = new Set(['useEffect', 'useLayoutEffect']);
const STATE_HOOKS = new Set(['useState', 'useReducer']);
const TIMERS = new Set(['setTimeout', 'setInterval']);
const GLOBALS = new Set(['window', 'globalThis', 'self']);

const unwrap = (e: ts.Expression): ts.Expression => {
  let x = e;
  while (ts.isParenthesizedExpression(x) || ts.isAsExpression(x) || ts.isSatisfiesExpression(x) || ts.isNonNullExpression(x) || ts.isTypeAssertionExpression(x)) x = x.expression;
  return x;
};

/** The function a `const x = …` binds: the function itself, or the one useCallback / useMemo wraps. */
const boundFunction = (init: ts.Expression): ts.Node | null => {
  const e = unwrap(init);
  if (isFn(e)) return e;
  if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && HOOK_WRAPPERS.has(e.expression.text) && e.arguments[0]) {
    const a = unwrap(e.arguments[0]);
    if (isFn(a)) {
      if (e.expression.text === 'useMemo' && a.body && !ts.isBlock(a.body) && isFn(unwrap(a.body))) return unwrap(a.body);
      return a;
    }
  }
  return null;
};

const scopeOf = (n: ts.Node): ts.Node => {
  for (let p = n.parent; p; p = p.parent) if (isFn(p) || ts.isSourceFile(p)) return p;
  return n.getSourceFile();
};
const contains = (outer: ts.Node, inner: ts.Node): boolean => ts.isSourceFile(outer) || (inner.pos >= outer.pos && inner.end <= outer.end);

const calleeName = (e: ts.Expression): string | null => {
  const x = unwrap(e);
  if (ts.isIdentifier(x)) return x.text;
  if (ts.isPropertyAccessExpression(x) && ts.isIdentifier(x.expression) && GLOBALS.has(x.expression.text)) return x.name.text;
  return null;
};

const isDeclarationName = (id: ts.Identifier): boolean => {
  const p = id.parent;
  if (!p) return false;
  const named = p as { name?: ts.Node };
  if (
    (ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isParameter(p) || ts.isClassDeclaration(p) ||
      ts.isClassExpression(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p) || ts.isPropertyAssignment(p) || ts.isBindingElement(p) ||
      ts.isPropertySignature(p) || ts.isMethodSignature(p) || ts.isEnumMember(p) || ts.isEnumDeclaration(p) || ts.isGetAccessor(p) || ts.isSetAccessor(p)) &&
    named.name === id
  ) return true;
  if (ts.isBindingElement(p) && p.propertyName === id) return true;
  if (ts.isImportSpecifier(p) || ts.isImportClause(p) || ts.isNamespaceImport(p) || ts.isExportSpecifier(p)) return true;
  if ((ts.isJsxAttribute(p) && p.name === id) || ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p)) return true;
  return false;
};

function parseModule(rel: string, source: string): ModuleInfo {
  const sf = ts.createSourceFile(rel, source, ts.ScriptTarget.Latest, true, scriptKindOf(rel));
  const info: ModuleInfo = { rel, sf, imports: new Map(), bindings: new Map(), members: new Map(), exports: new Map(), reExports: [], starFrom: [], facts: new Map() };
  const bind = (name: string, node: ts.Node | null, scope: ts.Node, imported?: Binding['imported']) => {
    const list = info.bindings.get(name) ?? [];
    list.push({ name, node, scope, ...(imported ? { imported } : {}) });
    info.bindings.set(name, list);
  };
  /** `import('./m')` (awaited or not): the specifier. */
  const dynamicImport = (e: ts.Expression | undefined): string | null => {
    if (!e) return null;
    let x = unwrap(e);
    if (ts.isAwaitExpression(x)) x = unwrap(x.expression);
    return ts.isCallExpression(x) && x.expression.kind === ts.SyntaxKind.ImportKeyword && x.arguments[0] && ts.isStringLiteral(x.arguments[0]) ? x.arguments[0].text : null;
  };
  const member = (name: string, node: ts.Node) => info.members.set(name, [...(info.members.get(name) ?? []), node]);
  const bindPattern = (name: ts.BindingName, scope: ts.Node) => {
    if (ts.isIdentifier(name)) bind(name.text, null, scope);
    else for (const el of name.elements) if (!ts.isOmittedExpression(el)) bindPattern(el.name, scope);
  };
  const modifiers = (n: ts.Node) => (ts.canHaveModifiers(n) ? ts.getModifiers(n) ?? [] : []);
  const exported = (n: ts.Node) => modifiers(n).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const isDefault = (n: ts.Node) => modifiers(n).some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
  const keyName = (name: ts.PropertyName): string | null => (ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : null);

  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n)) {
      if (!ts.isStringLiteral(n.moduleSpecifier) || !n.importClause || n.importClause.isTypeOnly) return;
      const from = n.moduleSpecifier.text;
      const c = n.importClause;
      if (c.name) info.imports.set(c.name.text, { from, name: 'default' });
      if (c.namedBindings && ts.isNamespaceImport(c.namedBindings)) info.imports.set(c.namedBindings.name.text, { from, name: '*' });
      if (c.namedBindings && ts.isNamedImports(c.namedBindings)) {
        for (const s of c.namedBindings.elements) if (!s.isTypeOnly) info.imports.set(s.name.text, { from, name: (s.propertyName ?? s.name).text });
      }
      return;
    }
    if (ts.isExportDeclaration(n)) {
      if (n.isTypeOnly) return;
      const from = n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) ? n.moduleSpecifier.text : null;
      if (!n.exportClause && from) info.starFrom.push(from);
      else if (n.exportClause && ts.isNamedExports(n.exportClause)) {
        for (const s of n.exportClause.elements) {
          if (s.isTypeOnly) continue;
          if (from) info.reExports.push({ from, name: (s.propertyName ?? s.name).text, as: s.name.text });
          else info.exports.set(s.name.text, (s.propertyName ?? s.name).text);
        }
      }
      return;
    }
    if (ts.isTypeNode(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return;
    if (ts.isExportAssignment(n) && ts.isIdentifier(n.expression)) info.exports.set('default', n.expression.text);
    if (ts.isFunctionDeclaration(n)) {
      const name = n.name?.text ?? 'default';
      bind(name, n, scopeOf(n));
      if (n.parent === sf && exported(n)) info.exports.set(isDefault(n) ? 'default' : name, name);
    }
    if (ts.isVariableStatement(n) && n.parent === sf && exported(n)) {
      for (const d of n.declarationList.declarations) if (ts.isIdentifier(d.name)) info.exports.set(d.name.text, d.name.text);
    }
    if (ts.isVariableDeclaration(n)) {
      const from = dynamicImport(n.initializer);
      if (ts.isIdentifier(n.name)) bind(n.name.text, n.initializer ? boundFunction(n.initializer) ?? n.initializer : null, scopeOf(n), from ? { from, name: '*' } : undefined);
      else if (from && ts.isObjectBindingPattern(n.name)) {
        for (const el of n.name.elements) {
          if (!ts.isIdentifier(el.name)) continue;
          const name = el.propertyName && ts.isIdentifier(el.propertyName) ? el.propertyName.text : el.name.text;
          bind(el.name.text, null, scopeOf(n), { from, name });
        }
      } else bindPattern(n.name, scopeOf(n));
    }
    if (isFn(n)) for (const p of n.parameters) bindPattern(p.name, n);
    if (ts.isCatchClause(n) && n.variableDeclaration) bindPattern(n.variableDeclaration.name, scopeOf(n));
    if (ts.isMethodDeclaration(n) && keyName(n.name)) member(keyName(n.name)!, n);
    if ((ts.isPropertyAssignment(n) || ts.isPropertyDeclaration(n)) && keyName(n.name) && n.initializer) {
      const body = boundFunction(n.initializer);
      if (body) member(keyName(n.name)!, body);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return info;
}

const textMentionsApi = (node: ts.Node, sf: ts.SourceFile): boolean => /\/api\b|buildApiUrl/.test(node.getText(sf));

/** The binding a name used at `at` refers to (the innermost visible one), or null (an import or a global). */
const resolve = (info: ModuleInfo, name: string, at: ts.Node): Binding | null => {
  let best: Binding | null = null;
  for (const b of info.bindings.get(name) ?? []) {
    if (!contains(b.scope, at)) continue;
    if (!best || (b.scope.end - b.scope.pos < best.scope.end - best.scope.pos && !ts.isSourceFile(b.scope)) || ts.isSourceFile(best.scope)) best = b;
  }
  return best;
};

/** What a subtree names, and whether it holds an /api call itself. */
function factsOf(info: ModuleInfo, root: ts.Node): { refs: Ref[]; sink: string | null } {
  const cached = info.facts.get(root);
  if (cached) return cached;
  const { sf } = info;
  const refs: Ref[] = [];
  let sink: string | null = null;
  const urlish = (a: ts.Expression | undefined): boolean => {
    if (!a) return false;
    if (textMentionsApi(a, sf)) return true;
    const x = unwrap(a);
    // fetch(url) where `const url = buildApiUrl('/api/…')` is in scope.
    if (ts.isIdentifier(x)) {
      const b = resolve(info, x.text, x);
      if (b?.node && !isFn(b.node) && textMentionsApi(b.node, sf)) return true;
    }
    return false;
  };
  const visit = (n: ts.Node) => {
    if (ts.isTypeNode(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return;
    if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
      const name = calleeName(n.expression);
      const callee = unwrap(n.expression);
      const viaProp = ts.isPropertyAccessExpression(callee) ? callee.name.text : null;
      const args = n.arguments ?? ts.factory.createNodeArray<ts.Expression>();
      if ((name === 'fetch' || viaProp === 'sendBeacon' || (ts.isNewExpression(n) && name === 'EventSource')) && urlish(args[0])) {
        sink ??= `${name ?? viaProp}(${args[0]!.getText(sf).slice(0, 48)})`;
      }
      if (viaProp === 'open' && args.length >= 2 && urlish(args[1])) sink ??= `open(${args[1].getText(sf).slice(0, 48)})`;
    }
    if (ts.isPropertyAccessExpression(n)) {
      const obj = unwrap(n.expression);
      if (ts.isIdentifier(obj)) refs.push({ kind: 'member', object: obj.text, prop: n.name.text, at: obj });
      else if (obj.kind === ts.SyntaxKind.ThisKeyword) refs.push({ kind: 'this', prop: n.name.text });
      else refs.push({ kind: 'prop', prop: n.name.text });
      visit(n.expression);
      return;
    }
    if (ts.isIdentifier(n) && !isDeclarationName(n)) refs.push({ kind: 'name', name: n.text, at: n });
    if (ts.isShorthandPropertyAssignment(n)) refs.push({ kind: 'name', name: n.name.text, at: n.name });
    ts.forEachChild(n, visit);
  };
  visit(root);
  const out = { refs, sink };
  info.facts.set(root, out);
  return out;
}

const resolveSpecifier = (fromRel: string, spec: string, known: ReadonlySet<string>): string | null => {
  if (!spec.startsWith('.')) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) if (known.has(c)) return c;
  return null;
};
const moduleKey = (rel: string): string => rel.replace(/\.(?:tsx?|jsx?|mjs)$/, '');

const fnLabel = (n: ts.Node | undefined, info: ModuleInfo): string => {
  if (!n) return '(module)';
  const p = n.parent;
  if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name) return n.name.getText(info.sf);
  if (p && ts.isVariableDeclaration(p)) return p.name.getText(info.sf);
  if (p && ts.isCallExpression(p) && p.parent && ts.isVariableDeclaration(p.parent)) return p.parent.name.getText(info.sf);
  if (p && (ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p))) return p.name.getText(info.sf);
  if (p && ts.isCallExpression(p)) {
    const c = calleeName(p.expression) ?? (ts.isPropertyAccessExpression(p.expression) ? p.expression.name.text : null);
    if (c) return `${c}(…)`;
  }
  return '(anonymous)';
};

export interface AnalyzedTree {
  hits: SleepHit[];
  /** Exported names that reach /api, per module. */
  apiExports: Map<string, Set<string>>;
}

/**
 * Analyse app-relative files (read from `root`): the timer chains in `timerFiles` that reach /api. `moduleFiles` is
 * every file whose exports may be followed (a superset of `timerFiles`).
 */
export function analyzeSleepability(root: string, moduleFiles: readonly string[], timerFiles: readonly string[]): AnalyzedTree {
  const known = new Set(moduleFiles);
  const mods = new Map<string, ModuleInfo>();
  for (const rel of moduleFiles) {
    const full = path.join(root, rel);
    if (existsSync(full)) mods.set(rel, parseModule(rel, readFileSync(full, 'utf8')));
  }
  const apiExports = new Map<string, Set<string>>();
  for (const rel of mods.keys()) apiExports.set(rel, new Set(moduleKey(rel) === API_CLIENT_MODULE ? API_CLIENT_CALLS : []));

  const importTarget = (info: ModuleInfo, local: string): { rel: string; name: string } | null => {
    const imp = info.imports.get(local);
    const rel = imp ? resolveSpecifier(info.rel, imp.from, known) : null;
    return imp && rel ? { rel, name: imp.name } : null;
  };
  const isApiExport = (rel: string, name: string, seen = new Set<string>()): boolean => {
    const key = `${rel}#${name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (apiExports.get(rel)?.has(name)) return true;
    const m = mods.get(rel);
    if (!m) return false;
    for (const r of m.reExports) {
      if (r.as !== name) continue;
      const t = resolveSpecifier(rel, r.from, known);
      if (t && isApiExport(t, r.name, seen)) return true;
    }
    for (const s of m.starFrom) {
      const t = resolveSpecifier(rel, s, known);
      if (t && isApiExport(t, name, seen)) return true;
    }
    const local = m.exports.get(name);
    const t = local ? importTarget(m, local) : null;
    return !!t && t.name !== '*' && isApiExport(t.rel, t.name, seen);
  };
  const apiImportsOf = (info: ModuleInfo): Set<string> => {
    const out = new Set<string>();
    for (const local of info.imports.keys()) {
      const t = importTarget(info, local);
      if (t && t.name !== '*' && isApiExport(t.rel, t.name)) out.add(local);
    }
    return out;
  };

  interface Reach {
    api: string | null;
    closure: ts.Node[];
    params: Set<string>;
    pathTo: (n: ts.Node) => string[];
  }
  /** Everything `start` reaches inside `info` and the first /api reason. `paramsOf`: a function whose parameters to watch. */
  const reach = (info: ModuleInfo, start: ts.Node[], paramsOf?: ts.FunctionLikeDeclaration): Reach => {
    const apiNames = apiImportsOf(info);
    const paramNames = new Set(paramsOf ? paramsOf.parameters.map((p) => (ts.isIdentifier(p.name) ? p.name.text : '')).filter(Boolean) : []);
    const seen = new Set<ts.Node>();
    const via = new Map<ts.Node, { prev: ts.Node | null; name: string }>();
    for (const n of start) via.set(n, { prev: null, name: fnLabel(n, info) });
    const queue = [...start];
    const params = new Set<string>();
    let api: string | null = null;
    const follow = (from: ts.Node, node: ts.Node, name: string) => {
      if (!via.has(node)) via.set(node, { prev: from, name });
      queue.push(node);
    };
    while (queue.length) {
      const n = queue.shift()!;
      if (seen.has(n)) continue;
      seen.add(n);
      const f = factsOf(info, n);
      if (f.sink) api ??= f.sink;
      for (const r of f.refs) {
        if (r.kind === 'name') {
          const b = resolve(info, r.name, r.at);
          const dyn = b?.imported && b.imported.name !== '*' ? resolveSpecifier(info.rel, b.imported.from, known) : null;
          if (dyn && isApiExport(dyn, b!.imported!.name)) api ??= `${r.name} (import('${b!.imported!.from}'))`;
          if (b?.node && !b.imported) follow(n, b.node, r.name);
          else if (b && paramsOf && b.scope === paramsOf && paramNames.has(r.name)) params.add(r.name);
          else if (!b && apiNames.has(r.name)) api ??= r.name;
        } else if (r.kind === 'member') {
          const b = resolve(info, r.object, r.at);
          const t = b ? (b.imported?.name === '*' ? { rel: resolveSpecifier(info.rel, b.imported.from, known) ?? '', name: '*' } : null) : importTarget(info, r.object);
          if (t && t.name === '*' && isApiExport(t.rel, r.prop)) api ??= `${r.object}.${r.prop}`;
          if (apiNames.has(r.prop)) api ??= r.prop;
          if (paramNames.has(r.prop)) params.add(r.prop);
          if (b?.node) follow(n, b.node, r.object);
        } else {
          if (apiNames.has(r.prop)) api ??= r.prop;
          if (paramNames.has(r.prop)) params.add(r.prop);
          if (r.kind === 'this') for (const m of info.members.get(r.prop) ?? []) follow(n, m, `this.${r.prop}`);
        }
      }
    }
    const pathTo = (n: ts.Node): string[] => {
      const names: string[] = [];
      for (let at: ts.Node | null = n; at && names.length < 20; at = via.get(at)?.prev ?? null) names.unshift(via.get(at)?.name ?? '?');
      return names;
    };
    return { api, closure: [...seen], params, pathTo };
  };
  const nodesOf = (info: ModuleInfo, arg: ts.Expression): ts.Node[] => {
    const a = unwrap(arg);
    if (isFn(a)) return [a];
    if (ts.isIdentifier(a)) {
      const b = resolve(info, a.text, a);
      return b?.node ? [b.node] : [a];
    }
    return [a];
  };

  // Fixpoint: which exports reach /api.
  for (let round = 0; round < 16; round += 1) {
    let changed = false;
    for (const info of mods.values()) {
      const set = apiExports.get(info.rel)!;
      for (const [name, local] of info.exports) {
        if (set.has(name)) continue;
        const nodes = (info.bindings.get(local) ?? []).filter((b) => b.node && ts.isSourceFile(b.scope)).map((b) => b.node!);
        const t = importTarget(info, local);
        if ((nodes.length && reach(info, nodes).api) || (t && t.name !== '*' && isApiExport(t.rel, t.name))) {
          set.add(name);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  interface Chain {
    call: ts.CallExpression;
    timer: string;
    cb: ts.Node[];
    loop: string;
  }
  /** `const [x, setX] = useState(…)` / `const [state, dispatch] = useReducer(…)` in a module: state → setter, per scope. */
  const statePairsOf = (info: ModuleInfo): { state: string; setter: string; scope: ts.Node }[] => {
    const out: { state: string; setter: string; scope: ts.Node }[] = [];
    const visit = (n: ts.Node) => {
      if (ts.isVariableDeclaration(n) && ts.isArrayBindingPattern(n.name) && n.initializer) {
        const init = unwrap(n.initializer);
        const hook = ts.isCallExpression(init) ? calleeName(init.expression) ?? (ts.isPropertyAccessExpression(init.expression) ? init.expression.name.text : null) : null;
        const [first, second] = n.name.elements;
        if (hook && STATE_HOOKS.has(hook) && first && second && ts.isBindingElement(first) && ts.isBindingElement(second) && ts.isIdentifier(first.name) && ts.isIdentifier(second.name)) {
          out.push({ state: first.name.text, setter: second.name.text, scope: scopeOf(n) });
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(info.sf);
    return out;
  };
  /** The React effect whose callback holds `n` (the innermost one), or null. */
  const effectOf = (n: ts.Node): ts.CallExpression | null => {
    for (let p = n.parent; p; p = p.parent) {
      const call = p.parent;
      if (!isFn(p) || !call || !ts.isCallExpression(call) || unwrap(call.arguments[0] ?? call) !== p) continue;
      const hook = calleeName(call.expression) ?? (ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : null);
      if (hook && EFFECT_HOOKS.has(hook)) return call;
    }
    return null;
  };
  /** The leftmost name of a dependency (`state.refreshing` → `state`, `data?.rev` → `data`). */
  const depRoot = (e: ts.Expression): ts.Identifier | null => {
    let x = unwrap(e);
    while (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x)) x = unwrap(x.expression);
    return ts.isIdentifier(x) ? x : null;
  };
  /**
   * A timer in an effect that its own callback runs again: the effect's dependency list names a state whose setter the
   * callback reaches. The setter's name, or null.
   */
  const effectRearm = (info: ModuleInfo, call: ts.CallExpression, r: Reach, pairs: ReturnType<typeof statePairsOf>): string | null => {
    const effect = effectOf(call);
    const deps = effect?.arguments[1] ? unwrap(effect.arguments[1]) : null;
    if (!effect || !deps || !ts.isArrayLiteralExpression(deps)) return null;
    const setters = new Map<string, ts.Node>();
    for (const el of deps.elements) {
      const id = depRoot(el);
      const b = id ? resolve(info, id.text, id) : null;
      for (const pair of pairs) if (id && b && b.scope === pair.scope && pair.state === id.text) setters.set(pair.setter, pair.scope);
    }
    if (!setters.size) return null;
    for (const c of r.closure) {
      for (const ref of factsOf(info, c).refs) {
        if (ref.kind !== 'name' || !setters.has(ref.name)) continue;
        if (resolve(info, ref.name, ref.at)?.scope === setters.get(ref.name)) return ref.name;
      }
    }
    return null;
  };
  const chainsOf = (info: ModuleInfo): Chain[] => {
    const out: Chain[] = [];
    const pairs = statePairsOf(info);
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n)) {
        const name = calleeName(n.expression);
        if (name && TIMERS.has(name) && n.arguments[0]) {
          const cb = nodesOf(info, n.arguments[0]);
          const r = reach(info, cb);
          const rearm = name === 'setInterval' ? null : r.closure.find((c) => isFn(c) && contains(c, n));
          const setter = name === 'setInterval' || rearm || !pairs.length ? null : effectRearm(info, n, r, pairs);
          if (name === 'setInterval' || rearm || setter) {
            out.push({ call: n, timer: name, cb, loop: rearm ? r.pathTo(rearm).join(' → ') : setter ? `effect deps ← ${setter}` : 'repeats' });
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(info.sf);
    return out;
  };

  const hits: SleepHit[] = [];
  const timerSet = new Set(timerFiles);
  /** Exported functions whose chains call a parameter: `rel#export` → the parameter and the chain. */
  const paramChains = new Map<string, (Omit<SleepHit, 'file' | 'via'> & { index: number; name: string })[]>();
  for (const info of mods.values()) {
    for (const c of chainsOf(info)) {
      const line = info.sf.getLineAndCharacterOfPosition(c.call.getStart(info.sf)).line + 1;
      let enclosing: ts.Node | undefined;
      for (let p = c.call.parent; p; p = p.parent) if (isFn(p)) { enclosing = p; break; }
      const within = fnLabel(enclosing, info);
      const r = reach(info, c.cb);
      if (r.api) {
        if (timerSet.has(info.rel)) hits.push({ file: info.rel, line, timer: c.timer, within, via: r.api, loop: c.loop });
        continue;
      }
      for (const [exp, local] of info.exports) {
        for (const b of info.bindings.get(local) ?? []) {
          if (!b.node || !isFn(b.node) || !contains(b.node, c.call)) continue;
          const fn = b.node;
          for (const name of reach(info, c.cb, fn).params) {
            const key = `${info.rel}#${exp}`;
            const index = fn.parameters.findIndex((p) => ts.isIdentifier(p.name) && p.name.text === name);
            paramChains.set(key, [...(paramChains.get(key) ?? []), { index, name, line, timer: c.timer, within, loop: c.loop }]);
          }
        }
      }
    }
  }
  // Call sites that feed an /api-reaching function into such a parameter.
  if (paramChains.size) {
    for (const info of mods.values()) {
      const visit = (n: ts.Node) => {
        const callee = ts.isCallExpression(n) ? unwrap(n.expression) : null;
        if (callee && ts.isIdentifier(callee) && !resolve(info, callee.text, callee)?.node) {
          const t = importTarget(info, callee.text);
          const key = t ? `${t.rel}#${t.name}` : info.exports.has(callee.text) ? `${info.rel}#${callee.text}` : null;
          for (const pc of (key && paramChains.get(key)) || []) {
            const arg = (n as ts.CallExpression).arguments[pc.index];
            if (!arg) continue;
            const r = reach(info, nodesOf(info, arg));
            const file = key!.slice(0, key!.indexOf('#'));
            if (r.api && timerSet.has(file)) {
              const at = info.sf.getLineAndCharacterOfPosition(n.getStart(info.sf)).line + 1;
              hits.push({ file, line: pc.line, timer: pc.timer, within: pc.within, loop: pc.loop, via: `${pc.name} ← ${info.rel}:${at} (${r.api})` });
            }
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(info.sf);
    }
  }
  // One hit per timer call (several callers may feed the same chain).
  const unique = new Map<string, SleepHit>();
  for (const h of hits) if (!unique.has(`${h.file}:${h.line}`)) unique.set(`${h.file}:${h.line}`, h);
  return { hits: [...unique.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line), apiExports };
}
