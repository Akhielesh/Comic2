// @vitest-environment node
// Where the Panel sheet's code may load (VIS-1; docs/features/direct.md): the owner's own studio surfaces (the Pages
// board's "Change a panel", the page editor's "Camera, mood and people", the storyboard's "Direct this panel"), the
// Gallery showcase and the QA scene. It lives in the lazy layout folder, so tests/config/layoutLazyGuard.test.ts already
// holds that nothing outside that folder imports it except through React.lazy. The readers other people see (the public, shared, embedded and version readers)
// never import it. A new importer fails here, and so does an allowed one that no longer imports it.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { APP_ROOT, listScannedFiles, REAL_TREE_TIMEOUT } from '../../../../tests/config/classLists';

/** An import of the Panel sheet's folder (components/comicstudio/layout/direct), static or lazy; never shared/comic/direct. */
const SHEET_IMPORT = /(?:from\s*|import\(\s*)['"](?:\.\.?\/)+(?:components\/)?(?:comicstudio\/)?(?:layout\/)?direct\/[A-Za-z]+['"]/;

const ALLOWED = [
  'components/chat/ComponentGallery.tsx',
  'components/comicstudio/board/PageEditor.tsx',
  // VIS-2: the Redraw tray above the page list.
  'components/comicstudio/board/PagesTab.tsx',
  'components/comicstudio/confidence/StoryboardReader.tsx',
  // The line under a finished drawing in the owner's studio chat: "Fix something" opens the panel's Fix tab, on the tap.
  'components/comicstudio/conversation/cards/PageStepRow.tsx',
  // The review in the owner's studio chat: a line's "Fix panel N" opens the Panel sheet on its Fix tab, on the tap.
  'components/comicstudio/conversation/cards/review/ReviewCard.tsx',
  'components/comicstudio/layout/PanelPickLayer.tsx',
  // VIS-5: the chat's Change card, registered lazily by the layout feature module (owner's studio chat only).
  'components/comicstudio/layout/index.ts',
  // Review my comic (dr-eye): a note's "Fix panel N" opens the Panel sheet on its Fix tab (the owner's studio only).
  'components/comicstudio/review/ReviewScreen.tsx',
  'qa/app/scenes/direct.tsx',
  // VIS-3: Point and say (pins, their words, the sketch pad) on the owner's own page.
  'qa/app/scenes/pins.tsx',
  'qa/app/scenes/redraw-tray.tsx',
  // VIS-4: Draw it, Layout mode's lazy layout sketch (the owner's page editor only), and the pose scene.
  'components/comicstudio/layout/LayoutMode.tsx',
  'qa/app/scenes/pose.tsx'
];

const READERS = [
  'components/comicstudio/PublicComicReader.tsx',
  'components/ComicReader.tsx',
  'components/comicstudio/reader/ComicReaderView.tsx',
  'components/comicstudio/immersive/ImmersiveReader.tsx'
];

describe('where the Panel sheet may load', () => {
  it(
    'only the owner’s studio surfaces, the Gallery and the QA scene import it',
    () => {
      const importers = listScannedFiles()
        .filter((rel) => !rel.startsWith('components/comicstudio/layout/direct/'))
        .filter((rel) => {
          const src = readFileSync(path.join(APP_ROOT, rel), 'utf8');
          // shared/comic/direct (the pure vocabulary) is reached through ../shared/comic/direct: not the sheet.
          return src.split('\n').some((line) => SHEET_IMPORT.test(line) && !/shared\/comic\/direct/.test(line));
        });
      expect(importers.sort()).toEqual([...ALLOWED].sort());
    },
    REAL_TREE_TIMEOUT
  );

  it('no reader other people see imports it', () => {
    for (const reader of READERS) {
      const src = readFileSync(path.join(APP_ROOT, reader), 'utf8');
      expect(src, reader).not.toMatch(/layout\/direct\/|['"]\.\.?\/direct\//);
      expect(src, reader).not.toMatch(/PanelSheet|DirectPanel/);
      // VIS-3: pins are the owner's working notes: no reader draws or reads them.
      expect(src, reader).not.toMatch(/PinLayer|PinComposer|SketchPad|\.pins\b/);
      // VIS-4: the pose figure and the layout sketch are the owner's tools.
      expect(src, reader).not.toMatch(/PoseFigure|PoseSheet|LayoutSketch|poseGuide/);
    }
  });
});
