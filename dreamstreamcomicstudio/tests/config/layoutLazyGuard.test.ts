// @vitest-environment node
/**
 * Layout lazy guard (LAY-2). components/comicstudio/layout/ is lazy: the layout sheet, the family sheet, the panel
 * fixes and the cells notice load when a person opens them, so the studio's first paint never carries them. A file
 * outside the folder reaches it only through React.lazy (`import('../layout/…')`) or a type-only import; the one
 * static door is components/comicstudio/features.ts, which imports the folder's index (the small card registration).
 * The QA harness (qa/**) is its own bundle, built for measuring, so it is not scanned.
 *
 * What a board, the editor or the timeline needs from the cells work at first paint lives in
 * components/comicstudio/board/cellsModel.ts and board/CellsSweep.tsx, outside the lazy folder.
 *
 * The same holds for the Originals' page designs (LAY-5): App imports components/comicstudio/library/originalLooks.ts,
 * so that file reads only the brief lines (shared/comic/composition/originalDesignBriefs.ts: ids, families, page
 * shapes), never the designs' rows in originalDesigns.ts. And for the comic engine: App tidies the saved New comic idea
 * through comicIdeaDraft.ts, which once brought shared/comic/doc.ts and everything behind it to every page (150 kB gzip).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_ROOT, listScannedFiles, REAL_TREE_TIMEOUT } from './classLists';

const LAYOUT = 'components/comicstudio/layout';
/** Static imports of the lazy folder allowed from outside it: the file and the module it imports. */
const ALLOWED: ReadonlyArray<readonly [string, string]> = [['components/comicstudio/features.ts', `${LAYOUT}/index`]];
/** The app's own sources (tests excluded by the scan); the QA harness is a separate bundle. */
const APP_ROOTS = ['components', 'App.tsx', 'index.tsx', 'services', 'hooks', 'contexts', 'lib'];

const read = (rel: string) => readFileSync(path.join(APP_ROOT, rel), 'utf8');
/** Comments out, so a sentence that names the folder never counts as an import. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const resolve = (rel: string, spec: string) =>
  spec.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec)).replace(/\.(?:tsx?|jsx?)$/, '').replace(/\/$/, '') : spec;
const inLayout = (target: string) => target === LAYOUT || target.startsWith(`${LAYOUT}/`);

/** The static, value-carrying imports and re-exports of a file (`import type` / `export type` are erased). */
const staticImportsOf = (rel: string, text: string): string[] =>
  [...code(text).matchAll(/^\s*(import|export)\s+(?!type\s)(?:[^'"`;]*?\sfrom\s*)?['"]([^'"]+)['"]/gm)].map((m) => resolve(rel, m[2]));

describe('layout lazy guard', () => {
  it('reads static imports and skips lazy and type-only ones', () => {
    const rel = 'components/comicstudio/board/X.tsx';
    const text = [
      "import { a } from '../layout/layoutModel';",
      "import type { B } from '../layout/LayoutSheet';",
      "const C = React.lazy(() => import('../layout/CellsNotice'));",
      "export { d } from '../layout/panelFixModel';",
      "import '../layout/side';",
      "// import { e } from '../layout/commented';"
    ].join('\n');
    expect(staticImportsOf(rel, text)).toEqual([`${LAYOUT}/layoutModel`, `${LAYOUT}/panelFixModel`, `${LAYOUT}/side`]);
  });

  it(
    'nothing outside components/comicstudio/layout/ imports it statically, except features.ts → layout/index',
    () => {
      const files = listScannedFiles({ roots: APP_ROOTS }).filter((rel) => !rel.startsWith(`${LAYOUT}/`));
      expect(files.length).toBeGreaterThan(100);
      const offenders = files.flatMap((rel) =>
        staticImportsOf(rel, read(rel))
          .filter(inLayout)
          .filter((target) => !ALLOWED.some(([file, mod]) => file === rel && mod === target))
          .map((target) => `${rel} → ${target}`)
      );
      expect(offenders).toEqual([]);
    },
    REAL_TREE_TIMEOUT
  );

  it("the Originals' design rows stay out of the first load: originalLooks.ts reads only the brief lines (LAY-5)", () => {
    const looks = 'components/comicstudio/library/originalLooks.ts';
    const briefs = 'shared/comic/composition/originalDesignBriefs';
    expect(read('App.tsx')).toContain("from './components/comicstudio/library/originalLooks'");
    const imports = staticImportsOf(looks, read(looks));
    expect(imports).toContain(briefs);
    expect(imports).not.toContain('shared/comic/composition/originalDesigns');
    // The brief lines carry types only from the rest of the catalog.
    expect(staticImportsOf(`${briefs}.ts`, read(`${briefs}.ts`))).toEqual([]);
  });

  it("the comic engine stays out of the first load: App's saved-idea tidy-up reads only the idea's lines", () => {
    const draft = 'components/comicstudio/comicIdeaDraft.ts';
    const lines = 'shared/comic/ideaLines';
    expect(staticImportsOf('App.tsx', read('App.tsx'))).toContain(draft.replace(/\.ts$/, ''));
    expect(staticImportsOf(draft, read(draft)).filter((m) => m.startsWith('shared/'))).toEqual([lines]);
    expect(staticImportsOf(`${lines}.ts`, read(`${lines}.ts`))).toEqual([]);
  });

  it('the allowed door is still there (the rule above never goes vacuous)', () => {
    const [[file, mod]] = ALLOWED;
    expect(staticImportsOf(file, read(file))).toContain(mod);
  });
});
