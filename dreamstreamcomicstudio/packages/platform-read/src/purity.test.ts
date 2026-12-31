// @vitest-environment node
//
// platform-read reads and does nothing else (packages/platform-read/README.md):
// - the shipped sources import only each other, `fflate`, `saxes` and the library's rule for kinds of files;
// - they touch no network, DOM, storage, timer or process global, and run no words as code;
// - every relative import names its `.js` file, as the backend build requires;
// - no markup is ever built from a file: nothing here knows `innerHTML` or a parser of the browser's.
// The scanner reads the TypeScript AST and is tried on planted snippets first, so one that finds nothing fails.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('.', import.meta.url));
const ALLOWED_BARE = ['fflate', 'saxes'];
const ALLOWED_RELATIVE = [/^\.\/[a-z][A-Za-z]*\.js$/, /^\.\.\/\.\.\/\.\.\/shared\/library\/(?:fileKinds|types)\.js$/];
const BANNED = new Set([
  'fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'BroadcastChannel', 'Worker', 'SharedWorker', 'importScripts', 'postMessage', 'navigator',
  'window', 'document', 'self', 'globalThis', 'DOMParser', 'XMLSerializer', 'location', 'caches', 'indexedDB', 'localStorage', 'sessionStorage',
  'setTimeout', 'setInterval', 'queueMicrotask', 'process', 'Buffer', 'require', 'eval', 'Function', 'WebAssembly', 'createImageBitmap', 'FontFace', 'Image', 'Audio'
]);
const BANNED_MEMBERS = new Set(['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'createObjectURL']);

const shipped = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir).sort()) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) shipped(abs, out);
    else if (/\.ts$/.test(name) && !/\.(?:test|testkit)\.ts$/.test(name)) out.push(abs);
  }
  return out;
};

const scan = (source: string, fileName = 'x.ts'): string[] => {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const own = new Set<string>();
  const collect = (node: ts.Node): void => {
    if ((ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) && node.name && ts.isIdentifier(node.name)) own.add(node.name.text);
    ts.forEachChild(node, collect);
  };
  collect(file);
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const from = node.moduleSpecifier.text;
      if (!(from.startsWith('.') ? ALLOWED_RELATIVE.some((re) => re.test(from)) : ALLOWED_BARE.includes(from))) found.push(`import ${from}`);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) found.push('import()');
    else if (ts.isPropertyAccessExpression(node) && BANNED_MEMBERS.has(node.name.text)) found.push(`.${node.name.text}`);
    else if (ts.isIdentifier(node) && BANNED.has(node.text) && !own.has(node.text)) {
      const p = node.parent;
      const onlyAName =
        (ts.isPropertyAccessExpression(p) && p.name === node) ||
        ((ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isMethodDeclaration(p) || ts.isMethodSignature(p)) && p.name === node) ||
        ts.isTypeReferenceNode(p) ||
        ts.isLiteralTypeNode(p);
      if (!onlyAName) found.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
};

describe('platform-read purity', () => {
  it('the scanner sees what is planted, and not what only looks like it', () => {
    expect(scan("import x from 'jszip'; import y from './a'; export * from '../../platform-core/src/index.js';")).toEqual(['import jszip', 'import ./a', 'import ../../platform-core/src/index.js']);
    expect(scan("fetch('https://x'); new DOMParser(); el.innerHTML = x; await import('./b.js'); setTimeout(f, 1);")).toEqual(['fetch', 'DOMParser', '.innerHTML', 'import()', 'setTimeout']);
    expect(scan("import { a } from './caps.js'; import { Inflate } from 'fflate'; const o = { document: 1 }; o.document; const self = 1; self;")).toEqual([]);
  });

  it('the shipped sources only read', () => {
    const files = shipped(SRC);
    expect(files.length).toBeGreaterThan(6);
    expect(files.flatMap((f) => scan(readFileSync(f, 'utf8'), f).map((what) => `${relative(SRC, f)}: ${what}`))).toEqual([]);
  });
});
