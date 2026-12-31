// COMIC_PRO_EDITOR_V2 off: the page editor, its Pages entry and its toolbars retain the classic editor shell
// (master plan §2.2; PE-SHELL). The Edit type and Page objects controls are available in both shells.
//
// These snapshots guard the flag-off tree from accidentally mounting parts of the Pro workspace. Desktop
// (1280 × 800, fine pointer), tablet portrait and phone (coarse), in Easy and in Pro, with and without a selection.
//
// One change is deliberate and flag-independent: DC-0 #10 (the phone toolbar sizes its buttons to their labels so
// "Mark up" and "Lettering" read in full at 320 px). `asBase` maps exactly those class tokens back to the base's, so
// these unrelated class changes do not need a snapshot refresh.
//
// fx-editor (deliberate, flag-independent, refreshed): the lettering inspector docks in the Page tools aside on desktop
// (in place of the lettering styles), the touch tablet's tools start collapsed to their handle under one scrolling tool
// line, the touch hint sits inside the canvas, and the canvas isolates its stacking. Refreshed again for the review
// fixes: the tool line's fixed status slot (chips, undo / redo, language), the collapsed tools `inert`, and the hint
// letting taps through (only "Got it" takes them). Refreshed once more for the second review: the lettering sheet's
// hairline runs down its sides too (border border-b-0, as the tools sheet). The behaviour is pinned by
// PageEditor.presentation.test.tsx; these snapshots still guard that no Pro workspace part mounts with the flag off.
//
// dr-storyboard (deliberate, flag-independent, refreshed): the Pages tab's header offers "Read the plan" while pages are
// planned and not drawn yet (the sample has some). Pinned by confidence/storyboardEntryPoints.test.tsx.
//
// dr-panelfix (deliberate, flag-independent, refreshed): a drawn page card's footer offers "Fix a panel" (targets over
// the art, one tap opens that panel's quick fixes). Pinned by layout/PanelFixes.test.tsx.
//
// LAY-2 (deliberate, flag-independent, refreshed): a drawn page shown as one picture offers "Make panels editable" (free,
// for everyone) in the page card's footer and in the editor's Page actions. Pinned by board/cellsModel.test.ts and
// timeline/BookTimeline.test.tsx.
//
// PUB-4 (deliberate, flag-independent, refreshed): the editor's page fields gain "Note for readers" under Layout (the
// creator's note published with the Extras); its extra React id shifts the later generated ids. Nothing else changed.
//
// Art-first studio (deliberate, flag-independent, refreshed): the editor has four modes (Layout, Pictures, Words, Effects)
// in one row, each with its own tools, zoom in the corner of the canvas and, on a phone, the modes above the toolbar.
// The Pages tab leads with the pages, and a card has one button and a menu. Opened on Words here, where the lettering
// tools these snapshots guard are. Pinned by PageEditor.test.tsx ("the editor's four modes") and PagesTab.test.tsx.
// Pinned by board/PageEditor.test.tsx ("the note for readers under a page").
//
// fn-effects (deliberate, flag-independent, refreshed): a drawn page's Page actions offer "Effects · Free" (the Effects
// drawer, for everyone). Pinned by board/PageEditor.effects.test.tsx and editor/assets/EffectsDrawer.test.tsx.
//
// A calmer book strip (deliberate, flag-independent, refreshed): a page in the strip says its number and state, with no
// price and no version count, and its Add tile has no dashed box; a drawn page's card says "Drawn" only to a screen reader;
// a script on a card counts words only where they are tight or too many. Pinned by timeline/BookTimeline.test.tsx,
// PagesTab.test.tsx and PageScript.test.tsx.
//
// VIS-1 (deliberate, flag-independent, refreshed): the drawn page card's "Fix a panel" is "Change a panel" (a target on
// every panel opens its Panel sheet), and each panel's Camera <details> in the editor is one "Camera, mood and people"
// button that opens the Panel sheet. Pinned by layout/PanelFixes.test.tsx, layout/direct/DirectPanel.test.tsx and
// board/PageEditor.test.tsx.
//
// VIS-5 (deliberate, flag-independent, refreshed): the Lettering gallery's tiles letter this page's own lines over its
// art (PresetGallery `sample`) instead of the built-in sample. Pinned by layout/direct/vis5.test.tsx and
// board/PageEditor.letteringStyle.test.tsx.
//
// fn-feel (deliberate, flag-independent, refreshed): the editor's page box carries `data-moment-stage`, where undo, redo
// and "nothing to undo" from the keys and the Pro top bar play their on-screen moment. Pinned by useStudio.undo.test.tsx
// and docs/features/comic-studio-motion.md § Studio feel.
//
// VIS-3 (deliberate, flag-independent, refreshed): "Mark up" is "Point & say" (a pin icon) in the mode row and on the
// phone toolbar, and a drawn page's tools open with a Point & say section (how to pin, "Pin a spot"). Pinned by
// layout/direct/PinComposer.test.tsx and board/PageEditor.test.tsx.
//
// Pictures that load (deliberate, flag-independent, refreshed): the saved versions of a page show through board/Picture.tsx
// (the comic's colour until the file is decoded, then the picture). Pinned by board/Picture.test.tsx.
//
// A book with all its parts (deliberate, flag-independent, refreshed): the Pages tab's Book section gains Page numbers, No
// cover, the maker's name and what the last page says. Pinned by PagesTab.test.tsx and simple/BookParts.test.tsx.
//
// One offer on the board (deliberate, flag-independent, refreshed): the Pages tab's draw-all has no "Include the cover", the
// cover's button is "Make the cover", a page that changed has its price in the Redraw tray only, and the cards are small
// until every page has a picture. Pinned by PagesTab.test.tsx ("one thing for sale at a time", "card size").

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import type { StudioMode } from '../../../shared/comic/capabilities';
import { PageEditor } from './PageEditor';
import { PagesTab } from './PagesTab';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { EditorToolbar } from '../mobile/editor/EditorToolbar';
import { LetteringToolbar } from '../lettering/LetteringToolbar';

const allowance = vi.hoisted(() => ({ status: null as unknown }));
vi.mock('../../usage/useUsageAllowance', () => ({ useUsageAllowance: () => allowance.status }));

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  try {
    window.localStorage.clear();
  } catch {
    /* no storage */
  }
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const DESKTOP = formFactorFor({ w: 1280, h: 800 });
const TABLET = formFactorFor({ w: 768, h: 1024, coarse: true });
const PHONE = formFactorFor({ w: 360, h: 740, coarse: true });

/** DC-0 #10's two class swaps on the phone toolbar, mapped back to the base (see the header). */
const DC0_10: ReadonlyArray<[string, string]> = [
  ['h-12 min-w-[44px] flex-auto px-0.5', 'h-12 min-w-[44px] flex-1 px-1'],
  ['min-w-0 flex-auto gap-0.5', 'min-w-0 flex-[2] gap-0.5']
];
/**
 * FX-15's two flag-independent kit changes, mapped back the same way: a board-kit Segmented segment sizes to its label
 * (flex-auto, was flex-1: "Com…" / "Sup…" were cut), and the kit buttons carry the aria-disabled look used by
 * `keepFocusWhileBusy`. Only these exact token runs are mapped; any other change still fails.
 */
const FX15: ReadonlyArray<[string, string]> = [
  ['flex min-w-0 flex-auto items-center justify-center gap-1 whitespace-nowrap rounded-[10px]', 'flex min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-[10px]'],
  [' aria-disabled:cursor-not-allowed aria-disabled:opacity-45', '']
];
const asBase = (html: string): string => [...DC0_10, ...FX15].reduce((h, [now, base]) => h.split(now).join(base), html);

/** The flag explicitly off (the server sends false to every non-admin, and DEFAULT_CAPS leaves it unset). */
const FLAG_OFF = { ...DEFAULT_CAPS, proEditorV2: false };

const editorHtml = (ff: ReturnType<typeof formFactorFor>, mode: StudioMode, selected: string[] = []) => {
  const doc = makeSampleDoc();
  const studio = makeStudio(doc, {
    focusedPageId: 'pg_1',
    caps: FLAG_OFF,
    mode,
    selection: selected.length ? { pageId: 'pg_1', lineIds: selected, surface: 'page_editor' } : null
  });
  render(
    <FormFactorProvider value={ff}>
      <PageEditor studio={studio} doc={doc} pageId="pg_1" initialArea="words" />
    </FormFactorProvider>
  );
  return asBase(document.body.innerHTML);
};

describe('flag off: the page editor has no Pro workspace part', () => {
  it('desktop, Easy, nothing selected', () => {
    expect(editorHtml(DESKTOP, 'easy')).toMatchSnapshot();
  });
  it('desktop, Pro, a balloon selected (the lettering inspector open)', () => {
    expect(editorHtml(DESKTOP, 'pro', ['pg_1_l1'])).toMatchSnapshot();
  });
  it('tablet portrait, Pro, nothing selected', () => {
    expect(editorHtml(TABLET, 'pro')).toMatchSnapshot();
  });
  it('phone, Easy, nothing selected', () => {
    expect(editorHtml(PHONE, 'easy')).toMatchSnapshot();
  });
  it('phone, Pro, a balloon selected (the bottom-sheet inspector)', () => {
    expect(editorHtml(PHONE, 'pro', ['pg_1_l1'])).toMatchSnapshot();
  });
});

describe('flag off: the Pages tab and the toolbars have no Pro workspace part', () => {
  it('the Pages tab (no "Edit lettering" entry)', () => {
    const doc = makeSampleDoc();
    const studio = makeStudio(doc, { caps: FLAG_OFF });
    const { container } = render(
      <FormFactorProvider value={DESKTOP}>
        <PagesTab studio={studio} doc={doc} />
      </FormFactorProvider>
    );
    expect(asBase(container.innerHTML)).toMatchSnapshot();
  });
  it('the lettering toolbar keeps its Easy | Pro switch', () => {
    const { container } = render(
      <LetteringToolbar
        addKind={null}
        onAddKind={() => undefined}
        canUndo
        canRedo={false}
        undoLabel="move balloon"
        onUndo={() => undefined}
        onRedo={() => undefined}
        onTidy={() => undefined}
        outsideCount={2}
        onFixEdges={() => undefined}
        mode="easy"
        onModeChange={() => undefined}
        canPro
      />
    );
    expect(asBase(container.innerHTML)).toMatchSnapshot();
  });
  it('the phone toolbar', () => {
    const { container } = render(
      <EditorToolbar
        orientation="horizontal"
        area="words"
        onArea={() => undefined}
        canUndo
        canRedo
        onUndo={() => undefined}
        onRedo={() => undefined}
        lettering={{ open: false, onToggle: () => undefined, attention: 1 }}
        tools={{ open: false, onToggle: () => undefined }}
      />
    );
    expect(asBase(container.innerHTML)).toMatchSnapshot();
  });
});
