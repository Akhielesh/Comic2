// @vitest-environment node
// Storyboard mode is the owner's alone (dr-storyboard; OWNER-DECISIONS: "never offered in shared or public readers").
// "Read the plan" shows pages that are not drawn yet: a plan, not the book. A shared link, the public reader, the
// embedded and version readers and the QA reader never offer it, never open it and never load its code. This file
// pins that two ways:
//
//   1. STATICALLY, over every app source file (components/**, App.tsx, qa/**; tests and fixtures excluded), read
//      through TypeScript's parser so a comment or a sentence never counts:
//        - the Storyboard host (confidence/StoryboardReader) is imported only by the owner's Read tab, the Gallery
//          showcase and the QA scene; its page renderer (confidence/StoryboardPage) only by the host and the showcase;
//        - the reader's `storyboard` prop is passed only by the host, and only ImmersiveReader fills StoryboardContext
//          and asks for storyboardItems;
//        - `open_reader { storyboard: true }` and the "Read the plan" control appear only in the owner's studio
//          (the plan card, the Pages tab, the Read tab), and only the Read tab gives ComicReaderView an empty-state
//          action;
//        - the readers other people see (PublicComicReader, ComicReader, VersionReader, ComicReaderView, the studio's
//          own immersive reader, the QA reader) hold none of these.
//      Each allowlist is exact: a new use fails, and so does an entry nothing uses any more.
//   2. AT RUN TIME (storyboardOwnerOnly.runtime.test.tsx): the reader without the prop shows a half-drawn book's drawn
//      pages only (no plan, no "not drawn yet" note), readerItems never makes a storyboard item, and a storyboard item
//      outside the owner's host draws nothing.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { APP_ROOT, listScannedFiles, REAL_TREE_TIMEOUT, scriptKindOf } from '../../../tests/config/classLists';

const C = 'components/comicstudio';

/** Who may import the Storyboard host: the owner's Read tab, the Gallery showcase, the QA scene. */
const HOST_IMPORTERS = [`${C}/board/ReaderTab.tsx`, `${C}/confidence/StoryboardGallery.tsx`, 'qa/app/scenes/storyboard.tsx'];
/** Who may import the planned-page renderer: the host (which hands it to the reader) and the showcase. */
const PAGE_IMPORTERS = [`${C}/confidence/StoryboardGallery.tsx`, `${C}/confidence/StoryboardReader.tsx`];
/** Who passes the reader's `storyboard` prop: the host only. */
const MODE_PASSERS = [`${C}/confidence/StoryboardReader.tsx`];
/** Who asks for the storyboard's items: the reader, and only with the prop. */
const READER_ONLY = [`${C}/immersive/ImmersiveReader.tsx`];
/** Who fills StoryboardContext: the reader (with the prop) and the Gallery showcase (its page outside the reader). */
const PROVIDERS = [`${C}/confidence/StoryboardGallery.tsx`, `${C}/immersive/ImmersiveReader.tsx`];
/**
 * Where `storyboard: true` is written in an object: the owner's studio asking to open it (`open_reader`), the request
 * plumbing that carries the ask to the Read tab, and the model marking the items it makes.
 */
const ASKERS = [
  `${C}/board/PagesTab.tsx`,
  `${C}/breakdown/BreakdownCard.tsx`,
  `${C}/confidence/storyboardModel.ts`,
  `${C}/conversation/cards/PlanCard.tsx`,
  `${C}/useStudio.ts`
];
/** Where "Read the plan" is offered (`data-action="read-plan"`): the plan card, the Pages tab, the Read tab (and the QA scene's stand-in for it). */
const OFFERS = [
  `${C}/board/PagesTab.tsx`,
  `${C}/board/ReaderTab.tsx`,
  `${C}/breakdown/BreakdownCard.tsx`,
  `${C}/conversation/cards/PlanCard.tsx`,
  'qa/app/scenes/storyboard.tsx'
];
/** Who gives ComicReaderView an empty-state action ("Read the plan" when nothing is drawn): the owner's Read tab. */
const EMPTY_ACTIONS = [`${C}/board/ReaderTab.tsx`];

/** The readers other people (or the studio's plain Read) see: none may hold any part of the storyboard. */
const OTHER_READERS = [
  `${C}/PublicComicReader.tsx`,
  'components/ComicReader.tsx',
  `${C}/history/VersionReader.tsx`,
  `${C}/reader/ComicReaderView.tsx`,
  `${C}/reader/PaperTurnSurface.tsx`,
  `${C}/ComicStudio.tsx`,
  'qa/ComicQaApp.tsx'
];

interface Uses {
  hostImports: string[];
  pageImports: string[];
  modeProps: string[];
  providers: string[];
  itemCalls: string[];
  asks: string[];
  offers: string[];
  emptyActions: string[];
}

const specifierOf = (node: ts.Node): string | undefined => {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    const m = node.moduleSpecifier;
    return m && ts.isStringLiteral(m) ? m.text : undefined;
  }
  // `import('…')` (React.lazy) and `vi.mock('…')`-style calls.
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
    const a = node.arguments[0];
    return a && ts.isStringLiteralLike(a) ? a.text : undefined;
  }
  return undefined;
};

/** Every storyboard touch point in one file's syntax tree. */
const usesOf = (rel: string, source: string): Partial<Record<keyof Uses, true>> => {
  const out: Partial<Record<keyof Uses, true>> = {};
  const sf = ts.createSourceFile(rel, source, ts.ScriptTarget.Latest, true, scriptKindOf(rel));
  const dir = path.posix.dirname(rel);
  const visit = (node: ts.Node) => {
    const spec = specifierOf(node);
    if (spec) {
      const target = spec.startsWith('.') ? path.posix.normalize(path.posix.join(dir, spec)) : spec;
      if (/(?:^|\/)confidence\/StoryboardReader(?:\.tsx?)?$/.test(target)) out.hostImports = true;
      if (/(?:^|\/)confidence\/StoryboardPage(?:\.tsx?)?$/.test(target)) out.pageImports = true;
    }
    if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name)) {
      const name = node.name.text;
      if (name === 'storyboard') out.modeProps = true;
      if (name === 'emptyAction') out.emptyActions = true;
      if (name === 'data-action' && node.initializer && ts.isStringLiteral(node.initializer) && node.initializer.text === 'read-plan') {
        out.offers = true;
      }
    }
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'Provider' && ts.isIdentifier(node.expression) && node.expression.text === 'StoryboardContext') {
      out.providers = true;
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'storyboardItems') out.itemCalls = true;
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      node.name.text === 'storyboard' &&
      node.initializer.kind === ts.SyntaxKind.TrueKeyword
    ) {
      out.asks = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
};

let scanned: Uses | null = null;
/** The whole app, scanned once. */
const scan = (): Uses => {
  if (scanned) return scanned;
  const uses: Uses = { hostImports: [], pageImports: [], modeProps: [], providers: [], itemCalls: [], asks: [], offers: [], emptyActions: [] };
  for (const rel of listScannedFiles()) {
    const found = usesOf(rel, readFileSync(path.join(APP_ROOT, rel), 'utf8'));
    for (const k of Object.keys(found) as Array<keyof Uses>) uses[k].push(rel);
  }
  scanned = uses;
  return uses;
};

const sorted = (xs: readonly string[]) => [...xs].sort();

describe('Storyboard is the owner’s alone (static)', () => {
  it('the detector reads code, not words', () => {
    const src = `
      // storyboard={mode} and import('../confidence/StoryboardReader') in a comment do not count
      import { StoryboardPage } from './StoryboardPage';
      const Lazy = React.lazy(() => import('../confidence/StoryboardReader'));
      const a = { type: 'open_reader', storyboard: true };
      const b = { storyboard: false };
      export const X = () => <StoryboardContext.Provider value={null}><R storyboard={m} emptyAction={e} data-action="read-plan" /></StoryboardContext.Provider>;
      storyboardItems(doc);
      const t = "storyboard={x}";
    `;
    expect(usesOf(`${C}/confidence/Fake.tsx`, src)).toEqual({
      pageImports: true,
      hostImports: true,
      asks: true,
      providers: true,
      modeProps: true,
      emptyActions: true,
      offers: true,
      itemCalls: true
    });
    expect(usesOf(`${C}/handmade/Fake.tsx`, `// storyboard={x}\nconst s = 'StoryboardReader';\nconst o = { storyboard: false };`)).toEqual({});
  });

  it('the Storyboard host loads only in the owner’s Read tab, the Gallery and the QA scene', { timeout: REAL_TREE_TIMEOUT }, () => {
    expect(sorted(scan().hostImports)).toEqual(sorted(HOST_IMPORTERS));
  });

  it('the planned-page renderer loads only through the host (and the Gallery showcase)', { timeout: REAL_TREE_TIMEOUT }, () => {
    expect(sorted(scan().pageImports)).toEqual(sorted(PAGE_IMPORTERS));
  });

  it('only the host turns the reader’s Storyboard mode on, and only the reader asks for its items', { timeout: REAL_TREE_TIMEOUT }, () => {
    const uses = scan();
    expect(sorted(uses.modeProps)).toEqual(sorted(MODE_PASSERS));
    expect(sorted(uses.providers)).toEqual(sorted(PROVIDERS));
    expect(sorted(uses.itemCalls)).toEqual(sorted(READER_ONLY));
  });

  it('only the owner’s studio asks for it or offers "Read the plan"', { timeout: REAL_TREE_TIMEOUT }, () => {
    const uses = scan();
    expect(sorted(uses.asks)).toEqual(sorted(ASKERS));
    expect(sorted(uses.offers)).toEqual(sorted(OFFERS));
    expect(sorted(uses.emptyActions)).toEqual(sorted(EMPTY_ACTIONS));
  });

  it('the readers other people see hold no part of it', { timeout: REAL_TREE_TIMEOUT }, () => {
    const uses = scan();
    const all = new Set([...uses.hostImports, ...uses.pageImports, ...uses.modeProps, ...uses.asks, ...uses.offers, ...uses.emptyActions]);
    for (const rel of OTHER_READERS) {
      expect(existsSync(path.join(APP_ROOT, rel)), rel).toBe(true);
      expect(all.has(rel), rel).toBe(false);
    }
  });
});
