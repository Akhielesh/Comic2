// @vitest-environment jsdom
// "Use a look from…" (STY-4; style-from-drawings.md § Reuse and refusals) on screen: the four tabs (arrow keys move
// between them), My comics newest first from the list the shell holds (a tap opens one, once, never on a timer), the
// pictures as a listbox (arrow keys, mirrored right to left; Enter opens the picture's menu, Escape goes back to it),
// "Use as the look" / "Use for a character ▸" sending library_use, the free Undo toast and its Undo, a refusal's one
// sentence and closest looks right in the sheet, My images read once when opened, Camera and Files, the polite live
// region, and the layout at 320, 768, 1440 and a phone held sideways (852 × 393). Synthetic data only.
import React, { useMemo, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { createEmptyDoc, type ComicDoc, type Msg, type RefAsset } from '../../../shared/comic/doc';
import { applyOps, type DocOp, type StudioAction } from '../../../shared/comic/ops';
import type { Project } from '../../../types';
import { resetToastsForTests } from '../../ds/Toast';
import { makeFakeStudio } from '../conversation/testing/fixtures';
import type { FormFactor } from '../mobile/formFactor';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import type { StudioController } from '../types';
import { SourceSheet, type SourceLoaders, type SourceSheetProps } from './SourceSheet';
import type { SheetComic } from './sourceModel';
import { SourceProjectsContext } from './useAdopt';

afterEach(() => {
  cleanup();
  act(() => resetToastsForTests());
  vi.useRealTimers();
});

const SCREENS = {
  phone320: formFactorFor({ w: 320, h: 640, coarse: true }),
  sideways: formFactorFor({ w: 852, h: 393, coarse: true }),
  tablet768: formFactorFor({ w: 768, h: 1024, coarse: true }),
  desktop1440: formFactorFor({ w: 1440, h: 900 })
} as const;

const lane = (comic: string, file: string) => `u/owner1/p/${comic}/${file}`;
const ref = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, ...extra });

const thisComic = (): ComicDoc => {
  const d = createEmptyDoc('this-comic', 'The harbour cat', 1);
  // Its drawn cover is offered on This comic; its upload is already its own reference, so it is not.
  d.cover.render = { ...d.cover.render, status: 'ready', asset: { path: lane('this-comic', 'img/cover.webp'), source: 'generated', at: 1, w: 800, h: 1200 } };
  d.style.refs = [ref(lane('this-comic', 'refs/cat.webp'), { caption: 'A yellow cat in marker' })];
  d.cast = [{ id: 'c_pip', name: 'Pip', refs: [] }] as unknown as ComicDoc['cast'];
  d.places = [{ id: 'pl_steps', name: 'Harbour steps', refs: [] }] as unknown as ComicDoc['places'];
  return d;
};

const skyLanterns = (): ComicDoc => {
  const d = createEmptyDoc('sky', 'Sky Lanterns', 1);
  d.style.refs = [
    ref(lane('sky', 'refs/dragon.webp'), { caption: 'An orange dragon in crayon' }),
    ref(lane('sky', 'refs/lantern.webp'), { note: 'Lantern' }),
    ref(lane('sky', 'refs/beach.webp'), { caption: 'A photo of a beach', photo: true })
  ];
  return d;
};

const DRAGON = `comic:sky:${lane('sky', 'refs/dragon.webp')}`;
const BEACH = `comic:sky:${lane('sky', 'refs/beach.webp')}`;

const COMICS: SheetComic[] = [
  { id: 'sky', title: 'Sky Lanterns', updatedAt: 3 },
  { id: 'moon', title: 'Moon Garden', updatedAt: 2 }
];

const okOutcome = { ok: true, gated: false, aborted: false, retryable: false };

/** The server's answer, done locally: an adoption adds a copy with where it came from; the beach photo is refused. */
const serverAct = (action: StudioAction, set: React.Dispatch<React.SetStateAction<ComicDoc>>) => {
  if (action.type !== 'library_use') return okOutcome;
  if (action.itemId === BEACH && !action.to) {
    const words = "That's a photo, so it shows who someone is, not a drawing style.";
    const msg: Msg = {
      id: 'm_note',
      role: 'assistant',
      text: words,
      at: 2,
      cards: [{ type: 'source_note', id: 'card_note', code: 'photo_as_style', offer: 'likeness', itemId: BEACH }]
    };
    set((d) => ({ ...d, conversation: [...d.conversation, msg] }));
    // The stream's closing `done` carries the refusal (its code is the studio's CONTENT_POLICY; the rule's code is on the note).
    return { ok: false, error: words, code: 'CONTENT_POLICY', gated: false, aborted: false, retryable: false };
  }
  const owner = action.to ?? { kind: 'style' as const };
  const copy = ref(lane('this-comic', 'refs/adopted-1.webp'), { provenance: { kind: 'comic', projectId: 'sky', title: 'Sky Lanterns', item: action.itemId } });
  set((d) => applyOps(d, [{ op: 'ref_add', owner, ref: copy }, ...(owner.kind === 'style' ? [{ op: 'style_lead', lead: 'samples', strength: 'exact' } as DocOp] : [])]));
  return okOutcome;
};

interface HarnessProps {
  ff: FormFactor;
  act: Mock<typeof serverAct>;
  patch: Mock<(ops: DocOp[], opts?: unknown) => void>;
  sheet?: Partial<SourceSheetProps>;
  dir?: 'ltr' | 'rtl';
}

const Harness: React.FC<HarnessProps> = ({ ff, act: actSpy, patch, sheet, dir = 'ltr' }) => {
  const [doc, setDoc] = useState(thisComic);
  const studio = useMemo(
    () =>
      makeFakeStudio({
        doc,
        act: (async (a: StudioAction) => actSpy(a, setDoc)) as never,
        patch: (async (ops: DocOp[], opts?: unknown) => {
          patch(ops, opts);
          setDoc((d) => applyOps(d, ops));
        }) as never
      }) as unknown as StudioController,
    [doc, actSpy, patch]
  );
  return (
    <FormFactorProvider value={ff}>
      <div dir={dir} style={{ direction: dir }}>
        <SourceSheet inline open onClose={sheet?.onClose ?? (() => undefined)} studio={studio} comics={COMICS} {...sheet} />
      </div>
    </FormFactorProvider>
  );
};

const loaders = (over: Partial<SourceLoaders> = {}): SourceLoaders => ({
  loadComic: vi.fn(async () => ({ doc: skyLanterns(), urls: { [lane('sky', 'refs/dragon.webp')]: 'https://cdn.test/dragon' } })),
  sign: vi.fn(async (_id: string, paths: string[]) => Object.fromEntries(paths.map((p) => [p, `https://cdn.test/signed/${p.split('/').pop()}`]))),
  loadImages: vi.fn(async () => [{ imageId: 'u/owner1/standalone/0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e.webp', imageUrl: 'https://cdn.test/kite' }]),
  ...over
});

const setup = (ff: FormFactor = SCREENS.desktop1440, sheet: Partial<SourceSheetProps> = {}, dir: 'ltr' | 'rtl' = 'ltr') => {
  const l = loaders(sheet.loaders as Partial<SourceLoaders>);
  const actSpy = vi.fn(serverAct);
  const patch = vi.fn<(ops: DocOp[], opts?: unknown) => void>();
  const utils = render(<Harness ff={ff} act={actSpy} patch={patch} sheet={{ ...sheet, loaders: l }} dir={dir} />);
  return { ...utils, loaders: l, act: actSpy, patch };
};

const live = (c: HTMLElement) => c.querySelector('[data-slot="source-live"]')!;

const openSky = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Sky Lanterns' }));
  return screen.findByRole('listbox', { name: '3 pictures from “Sky Lanterns”.' });
};

describe('SourceSheet: tabs and My comics', () => {
  it('has four tabs, moved between with the arrow keys; opens on My comics', () => {
    setup();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Camera and Files', 'My comics', 'My images', 'This comic']);
    expect(screen.getByRole('tab', { name: 'My comics' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'My comics' }), { key: 'ArrowRight' });
    expect(screen.getByRole('tab', { name: 'My images' })).toHaveAttribute('aria-selected', 'true');
  });

  it("lists the shell's comics newest first, this one and classic projects left out", () => {
    const projects = [
      { id: 'old', name: 'Old', updatedAt: 1, state: { studioVersion: 4 } },
      { id: 'this-comic', name: 'Here', updatedAt: 9, state: { studioVersion: 4 } },
      { id: 'new', name: 'Newest', updatedAt: 8, state: { studioVersion: 4 } },
      { id: 'classic', name: 'Classic', updatedAt: 7, state: {} }
    ] as unknown as Project[];
    const actSpy = vi.fn(serverAct);
    const H: React.FC = () => {
      const [doc] = useState(thisComic);
      const studio = useMemo(() => makeFakeStudio({ doc, act: actSpy as never }) as unknown as StudioController, [doc]);
      return <SourceSheet inline open onClose={() => undefined} studio={studio} loaders={loaders()} />;
    };
    const { container } = render(
      <SourceProjectsContext.Provider value={projects}>
        <H />
      </SourceProjectsContext.Provider>
    );
    expect([...container.querySelectorAll('[data-source-comic]')].map((b) => b.getAttribute('data-source-comic'))).toEqual(['new', 'old']);
  });

  it('opens a comic once on a tap, signs what the load did not, and says so politely; nothing on a timer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { container, loaders: l } = setup();
    expect(l.loadComic).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sky Lanterns' }));
    expect(live(container).textContent).toBe('Opening “Sky Lanterns”…');
    const grid = await screen.findByRole('listbox', { name: '3 pictures from “Sky Lanterns”.' });
    expect(live(container).textContent).toBe('3 pictures from “Sky Lanterns”.');
    expect(l.loadComic).toHaveBeenCalledTimes(1);
    expect(l.loadComic).toHaveBeenCalledWith('sky', expect.any(AbortSignal));
    expect(l.sign).toHaveBeenCalledWith('sky', [lane('sky', 'refs/lantern.webp'), lane('sky', 'refs/beach.webp')]);
    // Alt text is the caption.
    expect(within(grid).getByAltText('An orange dragon in crayon')).toHaveAttribute('src', 'https://cdn.test/dragon');
    await act(async () => {
      vi.advanceTimersByTime(60 * 60 * 1000);
    });
    expect(l.loadComic).toHaveBeenCalledTimes(1);
    expect(l.loadImages).not.toHaveBeenCalled();
  });

  it('a comic that fails to open says so, with Try again', async () => {
    const loadComic = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ doc: skyLanterns(), urls: {} });
    const { container } = setup(SCREENS.desktop1440, { loaders: { loadComic } });
    fireEvent.click(screen.getByRole('button', { name: 'Sky Lanterns' }));
    await waitFor(() => expect(live(container).textContent).toBe("Couldn't open that comic. Try again."));
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    expect(loadComic).toHaveBeenCalledTimes(2);
  });

  it('with no other comics: "No other comics yet"', () => {
    setup(SCREENS.phone320, { comics: [] });
    expect(screen.getByText('No other comics yet')).toBeInTheDocument();
  });
});

describe('SourceSheet: the grid and a picture’s menu', () => {
  it('arrow keys move around the listbox; Enter opens the menu; Escape goes back to the picture', async () => {
    setup();
    const grid = await openSky();
    const options = within(grid).getAllByRole('option');
    expect(options[0]).toHaveAttribute('tabindex', '0');
    options[0].focus();
    fireEvent.keyDown(grid, { key: 'ArrowRight' });
    expect(options[1]).toHaveFocus();
    fireEvent.keyDown(grid, { key: 'Enter' });
    const menu = screen.getByRole('menu', { name: 'Lantern: what to do' });
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Use as the look', 'Use for a character', 'Use for a place']);
    expect(within(menu).getByRole('menuitem', { name: 'Use as the look' })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(within(menu).getByRole('menuitem', { name: 'Use for a character' })).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(options[1]).toHaveFocus();
  });

  it('right to left, ArrowLeft moves to the next picture', async () => {
    setup(SCREENS.desktop1440, {}, 'rtl');
    const grid = await openSky();
    const options = within(grid).getAllByRole('option');
    options[0].focus();
    fireEvent.keyDown(grid, { key: 'ArrowLeft' });
    expect(options[1]).toHaveFocus();
  });

  it('Use as the look sends library_use, closes, and offers a free Undo that takes the copy back', async () => {
    const onClose = vi.fn();
    const { act: actSpy, patch } = setup(SCREENS.desktop1440, { onClose });
    const grid = await openSky();
    fireEvent.click(within(grid).getAllByRole('option')[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Use as the look' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(actSpy.mock.calls[0][0]).toEqual({ type: 'library_use', itemId: DRAGON });
    const toast = await screen.findByText('Added an orange dragon in crayon from “Sky Lanterns” · free');
    expect(toast).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch.mock.calls[0][0]).toEqual([
      { op: 'ref_remove', owner: { kind: 'style' }, path: lane('this-comic', 'refs/adopted-1.webp') },
      { op: 'style_lead', lead: null, strength: null }
    ]);
    expect(patch.mock.calls[0][1]).toEqual({ label: 'Undo: Added an orange dragon in crayon from “Sky Lanterns” · free' });
  });

  it('Use for a character ▸ lists the cast and sends it there', async () => {
    const { act: actSpy } = setup();
    const grid = await openSky();
    fireEvent.click(within(grid).getAllByRole('option')[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Use for a character' }));
    expect(screen.getByRole('menuitem', { name: 'Use for a character' })).toHaveFocus();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pip' }));
    await waitFor(() => expect(actSpy).toHaveBeenCalled());
    expect(actSpy.mock.calls[0][0]).toEqual({ type: 'library_use', itemId: DRAGON, to: { kind: 'character', id: 'c_pip' } });
  });

  it('a refusal stays in the sheet: one sentence, then the note the server posted with its one step', async () => {
    const onClose = vi.fn();
    const { container } = setup(SCREENS.desktop1440, { onClose });
    const grid = await openSky();
    fireEvent.click(within(grid).getAllByRole('option')[2]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Use as the look' }));
    const note = await waitFor(() => {
      const el = container.querySelector('[data-source-note="photo_as_style"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    expect(note.textContent).toContain("That's a photo, so it shows who someone is, not a drawing style.");
    expect(within(note).getByRole('button', { name: 'Use it for a character' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(live(container).textContent).toBe("That's a photo, so it shows who someone is, not a drawing style.");
  });
});

describe('SourceSheet: the other tabs', () => {
  it('My images is read once, when it is opened', async () => {
    const { loaders: l, container } = setup();
    expect(l.loadImages).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('tab', { name: 'My images' }));
    const grid = await screen.findByRole('listbox', { name: '1 saved image.' });
    expect(within(grid).getByAltText('Your saved image 1')).toHaveAttribute('src', 'https://cdn.test/kite');
    expect(live(container).textContent).toBe('1 saved image.');
    fireEvent.click(screen.getByRole('tab', { name: 'This comic' }));
    fireEvent.click(screen.getByRole('tab', { name: 'My images' }));
    expect(l.loadImages).toHaveBeenCalledTimes(1);
  });

  it("This comic shows the comic's own drawn pictures, not its uploads (they are already its references)", () => {
    setup(SCREENS.desktop1440, { initialTab: 'this' });
    const grid = screen.getByRole('listbox', { name: 'Pictures' });
    expect(within(grid).getByAltText('Cover')).toHaveAttribute('src', `https://cdn.test/${lane('this-comic', 'img/cover.webp')}`);
    expect(within(grid).queryByAltText('A yellow cat in marker')).toBeNull();
    expect(within(grid).getAllByRole('option')).toHaveLength(1);
  });

  it("Camera and Files hands over to the caller's picker", () => {
    const onPickFiles = vi.fn();
    const onClose = vi.fn();
    setup(SCREENS.desktop1440, { initialTab: 'files', onPickFiles, onClose });
    fireEvent.click(screen.getByRole('button', { name: 'Take a photo or choose files' }));
    expect(onClose).toHaveBeenCalled();
    expect(onPickFiles).toHaveBeenCalled();
  });
});

describe('SourceSheet: every screen', () => {
  const layout = (c: HTMLElement) => {
    const el = c.querySelector('[data-slot="source-sheet"]')!;
    return { panes: el.getAttribute('data-panes'), cols: el.getAttribute('data-cols') };
  };

  it('320: one pane, two columns, every target at least 44 px', () => {
    const { container } = setup(SCREENS.phone320);
    expect(layout(container)).toEqual({ panes: '1', cols: '2' });
    expect(container.querySelector('[data-slot="my-comics-grid"]')).toHaveClass('grid-cols-2');
    for (const tab of screen.getAllByRole('tab')) expect(tab.className).toMatch(/min-h-11/);
  });

  it('a phone held sideways (852 × 393): three columns', async () => {
    const { container } = setup(SCREENS.sideways);
    expect(layout(container)).toEqual({ panes: '1', cols: '3' });
    const grid = await openSky();
    expect(grid).toHaveClass('grid-cols-3');
    expect(screen.getByRole('button', { name: 'All comics' })).toBeInTheDocument();
  });

  it('768: two panes, the covers beside the open comic', async () => {
    const { container } = setup(SCREENS.tablet768);
    expect(layout(container)).toEqual({ panes: '2', cols: '3' });
    expect(container.querySelector('[data-slot="source-panes"]')).not.toBeNull();
    await openSky();
    expect(screen.getByRole('button', { name: 'Sky Lanterns' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('1440: two panes for My comics, four columns elsewhere', () => {
    const { container } = setup(SCREENS.desktop1440, { initialTab: 'this' });
    expect(layout(container)).toEqual({ panes: '2', cols: '4' });
    expect(screen.getByRole('listbox')).toHaveClass('grid-cols-4');
  });
});

describe('SourceSheet as a sheet', () => {
  it('a phone gets the full-height bottom sheet under its title', () => {
    const doc = thisComic();
    const studio = makeFakeStudio({ doc }) as unknown as StudioController;
    render(
      <FormFactorProvider value={SCREENS.phone320}>
        <SourceSheet open onClose={() => undefined} studio={studio} comics={COMICS} loaders={loaders()} />
      </FormFactorProvider>
    );
    expect(screen.getByRole('dialog', { name: 'Use a look from…' })).toBeInTheDocument();
    expect(screen.getAllByRole('tab')).toHaveLength(4);
  });

  it('closed, it asks for nothing', () => {
    const l = loaders();
    const studio = makeFakeStudio({ doc: thisComic() }) as unknown as StudioController;
    render(<SourceSheet open={false} onClose={() => undefined} studio={studio} comics={COMICS} loaders={l} initialTab="images" />);
    expect(screen.queryByRole('tab')).toBeNull();
    expect(l.loadImages).not.toHaveBeenCalled();
  });
});
