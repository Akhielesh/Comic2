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
import { PageEditor, toolsSheetOpenAtStart } from './PageEditor';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { COACH_KEY, TOOLS_HANDLE_CSS } from '../mobile/editor/editorModel';
import type { ComicDoc } from '../../../shared/comic/doc';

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
      <PageEditor studio={studio} doc={doc} pageId="pg_1" />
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

  it('the handle while a balloon is selected: the inspector steps aside for the tools, the selection stays', () => {
    openAt(TABLET);
    select('pg_1_l4');
    fireEvent.click(within(toolsSheet()!).getByRole('button', { name: 'Show page tools' }));
    expect(panel()).toBeNull();
    expect(toolsSheet()).toHaveAttribute('data-detent', 'peek');
    expect(hitOf('pg_1_l4')).toHaveAttribute('aria-pressed', 'true');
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

  it('a desktop with a mouse keeps the wrapping row', () => {
    openAt(formFactorFor({ w: 1440, h: 900 }));
    expect(screen.getByTestId('editor-mode-row')).not.toHaveAttribute('data-one-row');
    expect(screen.queryByTestId('editor-tool-line')).toBeNull();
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

describe('reduced motion', () => {
  it('the tools sheet and the canvas carry no motion under prefers-reduced-motion', () => {
    openAt({ ...formFactorFor({ w: 768, h: 1024, coarse: true }), reducedMotion: true });
    fireEvent.click(within(toolsSheet()!).getByRole('button', { name: 'Show page tools' }));
    expect(toolsSheet()!.className).toMatch(/motion-reduce:transition-none/);
    expect(screen.getByTestId('editor-canvas-area').className).toMatch(/motion-reduce:transition-none/);
  });
});
