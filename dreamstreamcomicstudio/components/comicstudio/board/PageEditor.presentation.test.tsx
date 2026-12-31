// fx-editor: the lettering inspector never covers the page. Which presentation the page editor picks at each width
// (EditorLayout.inspector): a bottom sheet on phones and on tablets in portrait (there standing on the Page tools
// handle, the tools collapsed under it), docked in the Page tools aside from tablet landscape up (in place of the
// comic's lettering styles, which come back on deselect), floating beside the page on landscape phones and foldables.
// Also: the keyboard (Esc closes and puts focus back on the balloon, F6 between the two, a chip moves focus in), the
// tablet chrome (one scrolling tool line, the in-canvas hint remembered per account, the tools collapsed at start on
// touch) and the states the brief names (an SFX selected, reduced motion, dark).

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PageEditor, ZOOM_CONTROLS_CLEAR_PX, canvasHintBottom, toolsSheetOpenAtStart } from './PageEditor';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { handLayoutDemoDoc } from '../layout/LayoutGallery';
import { COACH_KEY, TOOLS_HANDLE_CSS } from '../mobile/editor/editorModel';
import { EditorCoachTipContext, type EditorCoachTip } from '../guide/editorTip';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import { lineSourceHash } from '../../../shared/comic/i18n';

const allowance = vi.hoisted(() => ({ status: null as unknown }));
vi.mock('../../usage/useUsageAllowance', () => ({ useUsageAllowance: () => allowance.status }));
// The account is read (never changed): it keys the hint's memory.
const auth = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: auth.user }) }));

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  auth.user = null;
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

type FF = ReturnType<typeof formFactorFor>;
const openAt = (ff: FF, doc: ComicDoc = makeSampleDoc()) => {
  const studio = makeStudio(doc, { focusedPageId: 'pg_1' });
  const utils = render(
    <FormFactorProvider value={ff}>
      <PageEditor studio={studio} doc={doc} pageId="pg_1" initialArea="words" />
    </FormFactorProvider>
  );
  return { ...utils, studio, doc };
};
const hitOf = (lineId: string) => document.querySelector<HTMLElement>(`[data-testid="balloon-hit"][data-line-id="${lineId}"]`)!;
const panel = () => screen.queryByTestId('lettering-inspector');
const pageTools = () => screen.queryByRole('complementary', { name: 'Page tools' });
const toolsSheet = () => screen.queryByRole('region', { name: 'Page tools sheet' });
/** The comic's lettering styles in the tools (the section the aside dock stands in for). */
const letteringStyles = () => document.getElementById('pe-lettering');
const select = (lineId: string) => {
  act(() => {
    hitOf(lineId).focus();
  });
};
const lineRow = (lineId: string) => document.querySelector<HTMLElement>(`[data-testid="line-row"][data-line-id="${lineId}"]`)!;
/** Click a script field the way a person does: it takes the focus, then the click bubbles to its row. */
const clickField = (el: HTMLElement) => {
  act(() => el.focus());
  fireEvent.click(el);
};

describe('which presentation the inspector takes at each width', () => {
  const cases: Array<[string, FF, 'sheet' | 'aside' | 'floating']> = [
    ['360 × 740 phone', formFactorFor({ w: 360, h: 740, coarse: true }), 'sheet'],
    ['768 × 1024 tablet (touch)', formFactorFor({ w: 768, h: 1024, coarse: true }), 'sheet'],
    ['1024 × 768 tablet landscape (touch)', formFactorFor({ w: 1024, h: 768, coarse: true }), 'aside'],
    ['1180 × 820 tablet landscape (touch)', formFactorFor({ w: 1180, h: 820, coarse: true }), 'aside'],
    ['1280 × 800 desktop', formFactorFor({ w: 1280, h: 800 }), 'aside'],
    ['1440 × 900 desktop', formFactorFor({ w: 1440, h: 900 }), 'aside'],
    ['2560 × 1440 desktop', formFactorFor({ w: 2560, h: 1440 }), 'aside'],
    ['844 × 390 phone landscape', formFactorFor({ w: 844, h: 390, coarse: true }), 'floating']
  ];
  for (const [name, ff, want] of cases) {
    it(`${name}: ${want}`, () => {
      openAt(ff);
      select('pg_1_l4');
      expect(panel()).toHaveAttribute('data-presentation', want);
      if (want === 'aside') {
        // In the page flow, inside the Page tools, first (what you came for), never a layer over the page.
        const aside = pageTools()!;
        expect(aside.contains(panel())).toBe(true);
        expect(aside.firstElementChild!.contains(panel())).toBe(true);
        expect(panel()!.className).not.toMatch(/\bfixed\b/);
      } else {
        expect(pageTools()?.contains(panel()) ?? false).toBe(false);
      }
    });
  }

  it('a landscape phone with its side collapsed and no room beside the page: the side opens for the panel, then collapses back', () => {
    openAt(formFactorFor({ w: 844, h: 390, coarse: true }));
    fireEvent.click(within(document.querySelector<HTMLElement>('[data-tools="side"]')!).getByRole('button', { name: 'Hide page tools' }));
    expect(document.querySelector('[data-tools="side-tab"]')).not.toBeNull();
    // The page fills the stage (pinched in): no 260 px beside it on either side.
    const full = { left: 0, top: 0, right: 844, bottom: 390, width: 844, height: 390, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(full);
    select('pg_1_l4');
    expect(panel()).toHaveAttribute('data-presentation', 'floating');
    // The side sheet's column opened for it (the panel sits over the side, never over the page)…
    expect(document.querySelector('[data-tools="side"]')).not.toBeNull();
    expect(document.querySelector('[data-tools="side-tab"]')).toBeNull();
    // …and its close puts the panel away and gives the tab back (the person's choice stands).
    fireEvent.click(within(panel()!).getByRole('button', { name: 'Close the lettering panel' }));
    expect(panel()).toBeNull();
    expect(document.querySelector('[data-tools="side-tab"]')).not.toBeNull();
  });

  it('a landscape phone shaping a page: the page tools wait at their tab, and the other modes still open theirs', () => {
    const doc = handLayoutDemoDoc();
    const studio = makeStudio(doc, { focusedPageId: doc.pages[0].id, caps: { ...DEFAULT_CAPS, composedPages: true } });
    render(
      <FormFactorProvider value={formFactorFor({ w: 844, h: 390, coarse: true })}>
        <PageEditor studio={studio} doc={doc} pageId={doc.pages[0].id} initialArea="layout" />
      </FormFactorProvider>
    );
    const open = () => document.querySelector('[data-tools="side"]') !== null;
    const press = (name: string) => fireEvent.click(screen.getAllByRole('button', { name })[0]);
    const mode = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
    expect(screen.getByTestId('layout-bar-host')).toBeInTheDocument();
    expect(open()).toBe(false);
    // Asked for, they come; put away again, only here.
    press('Show page tools');
    expect(open()).toBe(true);
    press('Hide page tools');
    expect(open()).toBe(false);
    mode('Words');
    expect(open()).toBe(true);
    mode('Layout');
    expect(open()).toBe(false);
  });

  it('a landscape phone with room beside the page keeps its side collapsed', () => {
    openAt(formFactorFor({ w: 844, h: 390, coarse: true }));
    fireEvent.click(within(document.querySelector<HTMLElement>('[data-tools="side"]')!).getByRole('button', { name: 'Hide page tools' }));
    // A narrow page in the middle of the stage: 300 px free on either side.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const page = this.closest('[data-testid="editor-canvas-area"]') && this.querySelector('[data-testid="comic-page"]');
      const r = page ? { left: 320, right: 524 } : { left: 0, right: 844 };
      return { ...r, top: 0, bottom: 390, width: r.right - r.left, height: 390, x: r.left, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    select('pg_1_l4');
    expect(panel()).toHaveAttribute('data-presentation', 'floating');
    expect(document.querySelector('[data-tools="side-tab"]')).not.toBeNull();
  });

  it('a landscape phone: the floating panel never covers the toolbar rail (Move / Mark up, Undo, Lettering, Tools)', () => {
    openAt(formFactorFor({ w: 740, h: 360, coarse: true }));
    fireEvent.click(within(document.querySelector<HTMLElement>('[data-tools="side"]')!).getByRole('button', { name: 'Hide page tools' }));
    const RAIL = 56;
    // The page centred in the stage between the 56 px rail and the side's 44 px tab: counting the rail, 281 px free on
    // its left and 269 px on its right — both under 320, both over 260.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const page = this.closest('[data-testid="editor-canvas-area"]') && this.querySelector('[data-testid="comic-page"]');
      const r = page ? { left: 301, right: 451 } : this.getAttribute('data-testid') === 'editor-stage' ? { left: RAIL, right: 696 } : { left: 0, right: 740 };
      return { ...r, top: 0, bottom: 360, width: r.right - r.left, height: 360, x: r.left, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    select('pg_1_l4');
    const p = panel()!;
    expect(p).toHaveAttribute('data-presentation', 'floating');
    // Right of the page (the side's tab column), narrowed to the room there: never over the rail, never over the page.
    expect(parseFloat(p.style.left)).toBeGreaterThanOrEqual(451);
    expect(parseFloat(p.style.width)).toBeGreaterThanOrEqual(260);
    expect(document.querySelector('[data-tools="side-tab"]')).not.toBeNull();
  });

  it('a book-posture foldable: floating, inside the tools screen', () => {
    const rect = (x: number, w: number) => ({ left: x, top: 0, width: w, height: 1080, right: x + w, bottom: 1080, x, y: 0, toJSON: () => ({}) }) as DOMRectReadOnly;
    openAt(formFactorFor({ w: 1688, h: 1080, coarse: true, segments: { count: 2, axis: 'horizontal', rects: [rect(0, 828), rect(860, 828)], hinge: { start: 828, end: 860 } } }));
    select('pg_1_l4');
    expect(panel()).toHaveAttribute('data-presentation', 'floating');
  });
});

describe('docked in the aside (tablet landscape and desktop)', () => {
  it('stands in for the lettering styles while a balloon is selected and gives them back on deselect (Esc on the page)', () => {
    openAt(formFactorFor({ w: 1180, h: 820, coarse: true }));
    expect(letteringStyles()).not.toBeNull();
    select('pg_1_l4');
    expect(panel()).toHaveAttribute('data-presentation', 'aside');
    expect(letteringStyles()).toBeNull();
    // Esc on the balloon lets go of the selection: the styles come back.
    fireEvent.keyDown(hitOf('pg_1_l4'), { key: 'Escape' });
    expect(panel()).toBeNull();
    expect(letteringStyles()).not.toBeNull();
  });

  it('the inline text editor and the balloon menu leave the panel docked: the comic-wide styles never come back under a selected balloon', () => {
    openAt(formFactorFor({ w: 1440, h: 900 }));
    select('pg_1_l4');
    expect(panel()).toHaveAttribute('data-presentation', 'aside');
    // Double-click to type in the balloon: the same balloon's panel stays where it was.
    fireEvent.doubleClick(hitOf('pg_1_l4'));
    const editor = screen.getByTestId('balloon-text-editor');
    expect(panel()).toHaveAttribute('data-presentation', 'aside');
    expect(letteringStyles()).toBeNull();
    fireEvent.keyDown(editor, { key: 'Escape' });
    expect(screen.queryByTestId('balloon-text-editor')).toBeNull();
    expect(panel()).toHaveAttribute('data-presentation', 'aside');
    expect(letteringStyles()).toBeNull();
    // The balloon menu (right-click): the panel stays behind it.
    fireEvent.contextMenu(hitOf('pg_1_l4'), { clientX: 200, clientY: 300 });
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(panel()).toHaveAttribute('data-presentation', 'aside');
    expect(letteringStyles()).toBeNull();
  });

  it('a line picked in the aside’s own script: the aside holds still under the person typing (no jump up to the panel)', () => {
    openAt(formFactorFor({ w: 1440, h: 900 }));
    const aside = pageTools()!;
    // Scrolled down to the script (the last section).
    let top = 900;
    Object.defineProperty(aside, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (v: number) => {
        top = v;
      }
    });
    const field = within(lineRow('pg_1_l4')).getByLabelText(/^Line text/);
    clickField(field);
    expect(hitOf('pg_1_l4')).toHaveAttribute('aria-pressed', 'true');
    expect(panel()).toHaveAttribute('data-presentation', 'aside');
    expect(top).toBe(900);
    expect(document.activeElement).toBe(field);
    // Another line's type, then its text: still no jump.
    clickField(within(lineRow('pg_1_l3')).getByLabelText('Line type'));
    expect(top).toBe(900);
    // A balloon picked on the page while the aside is scrolled down still brings the panel into view.
    select('pg_1_l2');
    expect(top).toBeLessThan(900);
  });

  it('a line picked in the script after the panel was put away: the panel docks again and the aside still holds still', async () => {
    openAt(formFactorFor({ w: 1440, h: 900 }));
    select('pg_1_l2');
    fireEvent.click(within(panel()!).getByRole('button', { name: 'Close the lettering panel' }));
    await waitFor(() => expect(document.activeElement).toBe(hitOf('pg_1_l2')));
    expect(letteringStyles()).not.toBeNull();
    const aside = pageTools()!;
    let top = 900;
    Object.defineProperty(aside, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (v: number) => {
        top = v;
      }
    });
    const field = within(lineRow('pg_1_l4')).getByLabelText(/^Line text/);
    clickField(field);
    expect(panel()).toHaveAttribute('data-presentation', 'aside');
    expect(letteringStyles()).toBeNull();
    expect(top).toBe(900);
    expect(document.activeElement).toBe(field);
  });

  it('an SFX selected docks the same way, with its sound styles', () => {
    openAt(formFactorFor({ w: 1440, h: 900 }));
    select('pg_1_l5');
    expect(panel()).toHaveAttribute('data-presentation', 'aside');
    expect(within(panel()!).getByRole('radiogroup', { name: 'Sound effect style' })).toBeInTheDocument();
  });

  it('the close button keeps the selection, gives the styles back and puts focus back on the balloon', async () => {
    openAt(formFactorFor({ w: 1440, h: 900 }));
    select('pg_1_l4');
    fireEvent.click(within(panel()!).getByRole('button', { name: 'Close the lettering panel' }));
    expect(panel()).toBeNull();
    expect(letteringStyles()).not.toBeNull();
    expect(hitOf('pg_1_l4')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(document.activeElement).toBe(hitOf('pg_1_l4')));
  });

  it('the dark theme changes nothing about where it goes', () => {
    document.documentElement.classList.add('dark');
    try {
      openAt(formFactorFor({ w: 1440, h: 900 }));
      select('pg_1_l4');
      expect(panel()).toHaveAttribute('data-presentation', 'aside');
    } finally {
      document.documentElement.classList.remove('dark');
    }
  });
});

describe('the keyboard', () => {
  it('Esc inside the inspector closes it (the selection stays) and focus goes back to the balloon; the editor stays open', async () => {
    const { studio } = openAt(formFactorFor({ w: 1440, h: 900 }));
    select('pg_1_l4');
    const p = panel()!;
    const button = within(p).getByRole('radio', { name: 'Thought' });
    act(() => button.focus());
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(panel()).toBeNull();
    expect(hitOf('pg_1_l4')).toHaveAttribute('aria-pressed', 'true');
    expect(studio.openPage).not.toHaveBeenCalledWith(null);
    await waitFor(() => expect(document.activeElement).toBe(hitOf('pg_1_l4')));
  });

  it('F6 moves from the selected balloon into the inspector and back', () => {
    openAt(formFactorFor({ w: 1280, h: 800 }));
    select('pg_1_l4');
    expect(document.activeElement).toBe(hitOf('pg_1_l4'));
    fireEvent.keyDown(hitOf('pg_1_l4'), { key: 'F6' });
    expect(document.activeElement).toBe(panel());
    expect(panel()).toHaveAttribute('aria-keyshortcuts', 'F6');
    fireEvent.keyDown(panel()!, { key: 'F6' });
    expect(document.activeElement).toBe(hitOf('pg_1_l4'));
  });

  it('selecting on the balloon keeps the focus there (arrows keep nudging); the menu’s “Style…” moves it into the inspector', () => {
    openAt(formFactorFor({ w: 1280, h: 800 }));
    select('pg_1_l4');
    expect(document.activeElement).toBe(hitOf('pg_1_l4'));
    fireEvent.keyDown(hitOf('pg_1_l4'), { key: 'Escape' });
    fireEvent.contextMenu(hitOf('pg_1_l3'), { clientX: 200, clientY: 300 });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Style…/ }));
    expect(panel()).toHaveAttribute('data-presentation', 'aside');
    expect(document.activeElement).toBe(panel());
  });
});

describe('tablets in portrait', () => {
  const TABLET = formFactorFor({ w: 768, h: 1024, coarse: true });

  it('touch: the Page tools start collapsed to their handle; the handle opens them, Collapse puts them back (remembered)', () => {
    openAt(TABLET);
    expect(toolsSheet()).toHaveAttribute('data-detent', 'handle');
    expect(pageTools()).toBeNull();
    fireEvent.click(within(toolsSheet()!).getByRole('button', { name: 'Show page tools' }));
    expect(toolsSheet()).toHaveAttribute('data-detent', 'peek');
    expect(window.localStorage.getItem('cs.editor.tools')).toBe('open');
    fireEvent.click(within(toolsSheet()!).getByRole('button', { name: 'Collapse page tools' }));
    expect(toolsSheet()).toHaveAttribute('data-detent', 'handle');
    expect(window.localStorage.getItem('cs.editor.tools')).toBe('closed');
    // The stage ends at the handle's top (44 px + the home-indicator inset).
    expect(screen.getByTestId('editor-canvas-area').style.bottom).toBe(TOOLS_HANDLE_CSS);
  });

  it('a selected balloon: the inspector sheet stands on the handle (never three layers), and the tools come back after', () => {
    window.localStorage.setItem('cs.editor.tools', 'open');
    openAt(TABLET);
    expect(toolsSheet()).toHaveAttribute('data-detent', 'peek');
    select('pg_1_l4');
    expect(panel()).toHaveAttribute('data-presentation', 'sheet');
    expect(panel()!.style.bottom).toBe(TOOLS_HANDLE_CSS);
    expect(toolsSheet()).toHaveAttribute('data-detent', 'handle');
    expect(pageTools()).toBeNull();
    // The page holds still under the finger: the stage keeps the inset it had (no re-fit on selection).
    expect(screen.getByTestId('editor-canvas-area').style.bottom).not.toBe(TOOLS_HANDLE_CSS);
    // Deselecting brings the tools back as they were (the stored choice is untouched).
    fireEvent.keyDown(hitOf('pg_1_l4'), { key: 'Escape' });
    expect(panel()).toBeNull();
    expect(toolsSheet()).toHaveAttribute('data-detent', 'peek');
    expect(window.localStorage.getItem('cs.editor.tools')).toBe('open');
  });

  it('collapsed to the handle, the tools stay mounted but inert, and Tab from the handle wraps inside the editor', () => {
    openAt(TABLET);
    const sheet = toolsSheet()!;
    const hidden = sheet.querySelector<HTMLElement>('[data-testid="page-tools"]')!;
    expect(hidden).toHaveAttribute('hidden');
    expect(hidden).toHaveAttribute('inert');
    const handle = within(sheet).getByRole('button', { name: 'Show page tools' });
    act(() => handle.focus());
    fireEvent.keyDown(handle, { key: 'Tab' });
    // The handle is the last control Tab can reach: focus wraps to the editor's first, never past the modal.
    expect(document.activeElement).not.toBe(handle);
    const dialog = handle.closest('[role="dialog"]')!;
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(hidden.contains(document.activeElement)).toBe(false);
    // Shift+Tab from there comes back to the handle (not to an invisible field under it).
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(handle);
  });

  it('the handle while a balloon is selected: the inspector steps aside for the tools, the selection stays', () => {
    openAt(TABLET);
    select('pg_1_l4');
    fireEvent.click(within(toolsSheet()!).getByRole('button', { name: 'Show page tools' }));
    expect(panel()).toBeNull();
    expect(toolsSheet()).toHaveAttribute('data-detent', 'peek');
    expect(hitOf('pg_1_l4')).toHaveAttribute('aria-pressed', 'true');
  });

  it('the inline text editor and the balloon menu leave the tools collapsed: nothing springs up behind them and the page holds still', () => {
    window.localStorage.setItem('cs.editor.tools', 'open');
    openAt(TABLET);
    select('pg_1_l4');
    expect(toolsSheet()).toHaveAttribute('data-detent', 'handle');
    const inset = screen.getByTestId('editor-canvas-area').style.bottom;
    // Typing in the balloon: the lettering sheet steps out for the keyboard; the tools stay down.
    fireEvent.doubleClick(hitOf('pg_1_l4'));
    expect(screen.getByTestId('balloon-text-editor')).toBeInTheDocument();
    expect(panel()).toBeNull();
    expect(toolsSheet()).toHaveAttribute('data-detent', 'handle');
    expect(screen.getByTestId('editor-canvas-area').style.bottom).toBe(inset);
    fireEvent.keyDown(screen.getByTestId('balloon-text-editor'), { key: 'Escape' });
    expect(panel()).toHaveAttribute('data-presentation', 'sheet');
    expect(toolsSheet()).toHaveAttribute('data-detent', 'handle');
    // The balloon menu (a long-press): the same.
    fireEvent.contextMenu(hitOf('pg_1_l4'), { clientX: 200, clientY: 300 });
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(panel()).toBeNull();
    expect(toolsSheet()).toHaveAttribute('data-detent', 'handle');
    expect(screen.getByTestId('editor-canvas-area').style.bottom).toBe(inset);
  });

  it('its lettering sheet has side hairlines, as the tools sheet it stands on (centred at 720 px, its sides show)', () => {
    openAt(TABLET);
    select('pg_1_l4');
    expect(panel()!.className).toMatch(/(^|\s)border(\s|$)/);
    expect(panel()!.className).toMatch(/\bborder-b-0\b/);
    expect(panel()!.className).not.toMatch(/(^|\s)border-t(\s|$)/);
  });

  it('one scrolling tool line: the mode switch, the lettering tools and Easy | Pro in one row', () => {
    openAt(TABLET);
    const row = screen.getByTestId('editor-mode-row');
    expect(row).toHaveAttribute('data-one-row');
    const line = screen.getByTestId('editor-tool-line');
    expect(line.className).toMatch(/\boverflow-x-auto\b/);
    expect(line.className).toMatch(/\bflex-nowrap\b/);
    expect(within(line).getByRole('radiogroup', { name: 'Editing mode' })).toBeInTheDocument();
    const toolbar = within(line).getByRole('toolbar', { name: 'Lettering tools' });
    expect(toolbar.className).toMatch(/\bflex-nowrap\b/);
    expect(within(toolbar).getByRole('button', { name: 'Add speech balloon' })).toBeInTheDocument();
    expect(within(toolbar).getByRole('radiogroup', { name: 'Editor view' })).toBeInTheDocument();
  });

  it('the warnings, Fix edges, undo / redo and the language switch hold a fixed slot that never scrolls away; the tools fade where they are cut', () => {
    const doc = makeSampleDoc((d) => {
      // A balloon pinned at the very corner: outside the safe area (Fix edges).
      d.pages[0].balloons = d.pages[0].balloons.map((b) => (b.lineId === 'pg_1_l1' ? { ...b, x: 0, y: 0, pinned: true } : b));
      const line = d.pages[0].panels.flatMap((p) => p.lines).find((l) => l.id === 'pg_1_l2')!;
      d.i18n = { glossary: [], editions: { te: { lang: 'te', register: 'everyday', lines: { pg_1_l2: { text: 'పదండి!', status: 'reviewed', sourceHash: lineSourceHash(line), at: SAMPLE_NOW } }, balloons: {} } } };
    });
    openAt(TABLET, doc);
    const line = screen.getByTestId('editor-tool-line');
    const status = screen.getByTestId('editor-tool-status');
    expect(line.contains(status)).toBe(false);
    expect(within(status).getByRole('group', { name: 'Undo and redo' })).toBeInTheDocument();
    expect(within(status).getByRole('button', { name: /Fix edges \(\d+\)/ })).toBeInTheDocument();
    expect(within(status).getByRole('radiogroup', { name: 'Edit which language' })).toBeInTheDocument();
    // Nothing is said twice: the scrolling tools carry neither undo nor Fix edges.
    expect(within(line).queryByRole('button', { name: /^Undo/ })).toBeNull();
    expect(within(line).queryByRole('button', { name: /Fix edges/ })).toBeNull();
    // Chips, when there are any, sit in the slot too.
    const chips = screen.queryByTestId('editor-chip-group');
    if (chips) expect(status.contains(chips)).toBe(true);
    // The tools fade at the edge where they are cut (here: 1000 px of tools in a 600 px window).
    expect(line.className).not.toMatch(/mask-image/);
    Object.defineProperty(line, 'scrollWidth', { configurable: true, value: 1000 });
    Object.defineProperty(line, 'clientWidth', { configurable: true, value: 600 });
    fireEvent.scroll(line);
    expect(line).toHaveAttribute('data-clipped', 'end');
    expect(line.className).toMatch(/mask-image/);
  });

  it('a desktop with a mouse has the same one line, so changing mode never re-fits the page', () => {
    openAt(formFactorFor({ w: 1440, h: 900 }));
    expect(screen.getByTestId('editor-mode-row')).toHaveAttribute('data-one-row');
    expect(screen.getByTestId('editor-tool-line')).toBeInTheDocument();
  });

  it('+ Speech says where to tap inside the canvas (tablets had no such line below 1280 px)', () => {
    openAt(TABLET);
    fireEvent.click(screen.getByRole('button', { name: 'Add speech balloon' }));
    const hint = screen.getByTestId('editor-canvas-hint');
    expect(screen.getByTestId('editor-canvas-box').contains(hint)).toBe(true);
    expect(hint).toHaveTextContent('Tap on the page to place the speech');
  });

  it('the start rule: touch tablets collapsed, a mouse open, the person’s own choice first', () => {
    expect(toolsSheetOpenAtStart(null, 'tablet-portrait', 1024, true)).toBe(false);
    expect(toolsSheetOpenAtStart(null, 'tablet-portrait', 1024, false)).toBe(true);
    expect(toolsSheetOpenAtStart('open', 'tablet-portrait', 1024, true)).toBe(true);
    expect(toolsSheetOpenAtStart('closed', 'tablet-portrait', 1024, false)).toBe(false);
    expect(toolsSheetOpenAtStart(null, 'desktop', 768, true)).toBe(true);
  });
});

describe('a line picked in the Page tools’ script (layered presentations)', () => {
  const cases: Array<[string, FF]> = [
    ['768 × 1024 tablet (touch)', formFactorFor({ w: 768, h: 1024, coarse: true })],
    ['360 × 740 phone', formFactorFor({ w: 360, h: 740, coarse: true })]
  ];
  for (const [name, ff] of cases) {
    it(`${name}: the tools and the field being edited stay; the lettering sheet waits for the balloon itself`, () => {
      window.localStorage.setItem('cs.editor.tools', 'open');
      openAt(ff);
      // "Everything, with the script".
      fireEvent.click(screen.getByRole('button', { name: /Resize page tools/ }));
      fireEvent.click(screen.getByRole('button', { name: /Resize page tools/ }));
      expect(toolsSheet()).toHaveAttribute('data-detent', 'full');
      const field = within(lineRow('pg_1_l4')).getByLabelText(/^Line text/);
      clickField(field);
      // Selected (the page shows which balloon), but no sheet over the tools: the field stays, with the focus.
      expect(hitOf('pg_1_l4')).toHaveAttribute('aria-pressed', 'true');
      expect(panel()).toBeNull();
      expect(toolsSheet()).toHaveAttribute('data-detent', 'full');
      expect(pageTools()).not.toBeNull();
      expect(document.activeElement).toBe(field);
      // Another line's type select: the same.
      const kind = within(lineRow('pg_1_l3')).getByLabelText('Line type');
      clickField(kind);
      expect(hitOf('pg_1_l3')).toHaveAttribute('aria-pressed', 'true');
      expect(panel()).toBeNull();
      expect(toolsSheet()).toHaveAttribute('data-detent', 'full');
      expect(document.activeElement).toBe(kind);
      // Taking that balloon on the page opens its panel as usual.
      select('pg_1_l3');
      expect(panel()).toHaveAttribute('data-presentation', 'sheet');
    });
  }

  it('Add line on a tablet: the new row is typed into, the tools stay up', () => {
    window.localStorage.setItem('cs.editor.tools', 'open');
    const { studio } = openAt(formFactorFor({ w: 768, h: 1024, coarse: true }));
    const add = within(screen.getByRole('region', { name: 'Panel 3' })).getByRole('button', { name: 'Add line' });
    clickField(add);
    expect((studio.patch as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0][0]).toMatchObject({ op: 'line', panelId: 'pg_1_p3' });
    expect(panel()).toBeNull();
    expect(toolsSheet()).not.toHaveAttribute('data-detent', 'handle');
    expect(pageTools()).not.toBeNull();
  });

  it('a phone: Lettering opens the panel for the line picked in the script', () => {
    window.localStorage.setItem('cs.editor.tools', 'open');
    openAt(formFactorFor({ w: 360, h: 740, coarse: true }));
    clickField(within(lineRow('pg_1_l4')).getByLabelText(/^Line text/));
    expect(panel()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lettering' }));
    expect(panel()).toHaveAttribute('data-presentation', 'sheet');
  });

  // The floating panel's room is the tools' own column there (the side sheet, the tools screen): it would cover the script.
  const rect = (x: number, w: number) => ({ left: x, top: 0, width: w, height: 1080, right: x + w, bottom: 1080, x, y: 0, toJSON: () => ({}) }) as DOMRectReadOnly;
  const floating: Array<[string, FF]> = [
    ['844 × 390 landscape phone, side open', formFactorFor({ w: 844, h: 390, coarse: true })],
    ['book-posture foldable', formFactorFor({ w: 1688, h: 1080, coarse: true, segments: { count: 2, axis: 'horizontal', rects: [rect(0, 828), rect(860, 828)], hinge: { start: 828, end: 860 } } })]
  ];
  for (const [name, ff] of floating) {
    it(`${name}: the floating panel waits too, and opens for the balloon taken on the page`, () => {
      openAt(ff);
      const field = within(lineRow('pg_1_l4')).getByLabelText(/^Line text/);
      clickField(field);
      expect(hitOf('pg_1_l4')).toHaveAttribute('aria-pressed', 'true');
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(field);
      select('pg_1_l4');
      expect(panel()).toHaveAttribute('data-presentation', 'floating');
    });
  }

  it('a landscape phone: the rail’s Lettering opens the panel for the line picked in the script', () => {
    openAt(formFactorFor({ w: 844, h: 390, coarse: true }));
    clickField(within(lineRow('pg_1_l4')).getByLabelText(/^Line text/));
    expect(panel()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Lettering' }));
    expect(panel()).toHaveAttribute('data-presentation', 'floating');
  });
});

describe('the hint inside the canvas, remembered per account', () => {
  const TABLET = formFactorFor({ w: 768, h: 1024, coarse: true });

  it('sits in the canvas (not above the stage), and “Got it” is remembered for this account only', () => {
    auth.user = { id: 'ACC-A' };
    const first = openAt(TABLET);
    const hint = screen.getByTestId('editor-coach');
    expect(screen.getByTestId('editor-canvas-box').contains(hint)).toBe(true);
    expect(screen.getByTestId('editor-mode-row').contains(hint)).toBe(false);
    fireEvent.click(within(hint).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByTestId('editor-coach')).toBeNull();
    expect(window.localStorage.getItem(`${COACH_KEY}:acc-a`)).toBe('1');
    expect(window.localStorage.getItem(COACH_KEY)).toBeNull();
    first.unmount();

    openAt(TABLET);
    expect(screen.queryByTestId('editor-coach')).toBeNull();
    cleanup();

    auth.user = { id: 'acc-b' };
    openAt(TABLET);
    expect(screen.getByTestId('editor-coach')).toBeInTheDocument();
  });

  it('steps out from under the lettering sheet while it is up, and comes back after', () => {
    openAt(TABLET);
    expect(screen.getByTestId('editor-coach')).toBeInTheDocument();
    select('pg_1_l4');
    expect(panel()).toHaveAttribute('data-presentation', 'sheet');
    expect(screen.queryByTestId('editor-coach')).toBeNull();
    fireEvent.keyDown(hitOf('pg_1_l4'), { key: 'Escape' });
    expect(screen.getByTestId('editor-coach')).toBeInTheDocument();
  });

  it('lets taps through to the page under it (only “Got it” is a target) and stands clear above the zoom controls, which are always there', () => {
    openAt(TABLET);
    const hint = screen.getByTestId('editor-canvas-hint');
    const coachPill = screen.getByTestId('editor-coach');
    expect(hint.className).toMatch(/\bpointer-events-none\b/);
    expect(coachPill.className).toMatch(/\bpointer-events-none\b/);
    expect(coachPill.className).not.toMatch(/\bpointer-events-auto\b/);
    expect(within(coachPill).getByRole('button', { name: 'Got it' }).className).toMatch(/\bpointer-events-auto\b/);
    expect(hint.style.bottom).toBe(canvasHintBottom(44, true, true));
    // Zooming (the canvas's + key) moves neither.
    const canvas = screen.getByRole('group', { name: /pinch or use \+ and − to zoom/ });
    fireEvent.keyDown(canvas, { key: '+' });
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeInTheDocument();
    const lifted = screen.getByTestId('editor-canvas-hint');
    expect(lifted).toHaveAttribute('data-lifted', 'true');
    expect(lifted.style.bottom).toBe(canvasHintBottom(44, true, true));
    // The controls stand 8 px in and are at most 50 px tall on touch: the hint's foot is above their top.
    const px = (v: string) => Number(/calc\((\d+)px/.exec(v)?.[1]);
    expect(px(lifted.style.bottom) - 44).toBeGreaterThanOrEqual(8 + 50);
    expect(ZOOM_CONTROLS_CLEAR_PX).toBeGreaterThanOrEqual(50);
    // And the mode hint (+ Speech) lets the tap that places the balloon through.
    fireEvent.click(screen.getByRole('button', { name: 'Add speech balloon' }));
    expect(within(screen.getByTestId('editor-canvas-hint')).getByRole('status').className).toMatch(/\bpointer-events-none\b/);
  });

  it('blocked storage: the hint still shows and “Got it” still hides it (nothing throws)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    openAt(TABLET);
    fireEvent.click(within(screen.getByTestId('editor-coach')).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByTestId('editor-coach')).toBeNull();
  });

  it('a mouse never shows it', () => {
    openAt(formFactorFor({ w: 1440, h: 900 }));
    expect(screen.queryByTestId('editor-coach')).toBeNull();
  });
});

describe('the first-comic coach’s balloon tip, inside the editor (fn-coach)', () => {
  /** The studio's side of it: the tip goes once it is seen (useCoach's editorTip turns null). */
  const WithTip: React.FC<{ ff: FF; tip: EditorCoachTip; area?: 'words' | 'pictures' }> = ({ ff, tip, area = 'words' }) => {
    const [shown, setShown] = React.useState(true);
    const doc = React.useMemo(() => makeSampleDoc(), []);
    const studio = React.useMemo(() => makeStudio(doc, { focusedPageId: 'pg_1' }), [doc]);
    const value = React.useMemo<EditorCoachTip | null>(() => (shown ? { ...tip, dismiss: () => { tip.dismiss(); setShown(false); } } : null), [shown, tip]);
    return (
      <EditorCoachTipContext.Provider value={value}>
        <FormFactorProvider value={ff}>
          <PageEditor studio={studio} doc={doc} pageId="pg_1" initialArea={area} />
        </FormFactorProvider>
      </EditorCoachTipContext.Provider>
    );
  };
  const openWithTip = (ff: FF, tip: EditorCoachTip, area?: 'words' | 'pictures') => render(<WithTip ff={ff} tip={tip} area={area} />);
  const tip = (dismiss = vi.fn()): EditorCoachTip => ({ id: 'first_balloon', text: 'Tap a balloon to change its words, or drag it to move it.', dismiss });

  it('shows in the editor’s own hint slot on a desktop, inside the editor dialog, said as it comes; Got it marks it seen', () => {
    const dismiss = vi.fn();
    openWithTip(formFactorFor({ w: 1440, h: 900 }), tip(dismiss));
    const pill = screen.getByTestId('editor-coach');
    expect(pill).toHaveAttribute('data-coach-tip', 'first_balloon');
    // Inside the editor's own modal dialog: at its layer, where the studio's coach row (under it) never is.
    expect(pill.closest('[role="dialog"][aria-modal="true"]')).not.toBeNull();
    expect(within(pill).getByRole('status')).toHaveTextContent('Tap a balloon to change its words, or drag it to move it.');
    fireEvent.click(within(pill).getByRole('button', { name: 'Got it' }));
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('editor-coach')).toBeNull();
  });

  it('on touch, where the editor’s own hint already says how balloons move, shows that one and its Got it settles both', () => {
    const dismiss = vi.fn();
    auth.user = { id: 'acc-c' };
    openWithTip(formFactorFor({ w: 768, h: 1024, coarse: true }), tip(dismiss));
    const pill = screen.getByTestId('editor-coach');
    expect(pill).toHaveTextContent('Tap a balloon to select, drag to move, pinch to zoom, long-press for more.');
    fireEvent.click(within(pill).getByRole('button', { name: 'Got it' }));
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(`${COACH_KEY}:acc-c`)).toBe('1');
    expect(screen.queryByTestId('editor-coach')).toBeNull();
  });

  const onePanel = (dismiss = vi.fn()): EditorCoachTip => ({ id: 'first_page', text: 'Fixing a panel draws only that panel again, not the page.', dismiss });

  it('on touch, the tip about one panel comes after the editor’s own hint: that Got it never settles a tip nobody read', () => {
    const dismiss = vi.fn();
    openWithTip(formFactorFor({ w: 768, h: 1024, coarse: true }), onePanel(dismiss));
    fireEvent.click(within(screen.getByTestId('editor-coach')).getByRole('button', { name: 'Got it' }));
    expect(dismiss).not.toHaveBeenCalled();
    const pill = screen.getByTestId('editor-coach');
    expect(within(pill).getByRole('status')).toHaveTextContent('Fixing a panel draws only that panel again, not the page.');
    fireEvent.click(within(pill).getByRole('button', { name: 'Got it' }));
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('editor-coach')).toBeNull();
  });

  it('over the pictures, only the tip about one panel shows, never the one about balloons', () => {
    openWithTip(formFactorFor({ w: 1440, h: 900 }), onePanel(), 'pictures');
    expect(screen.getByTestId('editor-coach')).toHaveTextContent('Fixing a panel draws only that panel again, not the page.');
    cleanup();
    openWithTip(formFactorFor({ w: 1440, h: 900 }), tip(), 'pictures');
    expect(screen.queryByTestId('editor-coach')).toBeNull();
  });
});

describe('reduced motion', () => {
  it('the tools sheet and the canvas carry no motion under prefers-reduced-motion', () => {
    openAt({ ...formFactorFor({ w: 768, h: 1024, coarse: true }), reducedMotion: true });
    fireEvent.click(within(toolsSheet()!).getByRole('button', { name: 'Show page tools' }));
    expect(toolsSheet()!.className).toMatch(/motion-reduce:transition-none/);
    expect(screen.getByTestId('editor-canvas-area').className).toMatch(/motion-reduce:transition-none/);
  });
});
