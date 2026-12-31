import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComicStudioController } from './useStudio';
import type { ComicDoc } from '../../shared/comic/doc';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices, type FakeStudio } from './conversation/testing/fixtures';

const state = vi.hoisted(() => ({ studio: null as unknown as ComicStudioController, wide: true }));
// Signed out unless a test signs in (the real context otherwise).
const auth = vi.hoisted(() => ({ user: null as null | { id: string } }));
vi.mock('../../contexts/AuthContext', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../contexts/AuthContext')>();
  return {
    ...real,
    useAuth: () => {
      const value = real.useAuth();
      return auth.user ? { ...value, user: auth.user as unknown as NonNullable<typeof value.user> } : value;
    }
  };
});

vi.mock('./useStudio', () => ({ useStudio: () => state.studio }));
// The phone header's fit, forced for the rows that move into ⋯ (headerFit.ts decides them by width). With no Ask in a
// phone's header since dr-dock, Share moves only on a header more crowded than these fixtures can show.
const fit = vi.hoisted(() => ({ force: null as null | { walletInMenu: boolean; shareInMenu: boolean } }));
vi.mock('./mobile/shell/headerFit', async (importOriginal) => {
  const real = await importOriginal<typeof import('./mobile/shell/headerFit')>();
  return {
    ...real,
    phoneHeaderFit: (input: Parameters<typeof real.phoneHeaderFit>[0]) => {
      const result = real.phoneHeaderFit(input);
      return fit.force ? { ...result, ...fit.force } : result;
    }
  };
});
vi.mock('./board/BoardPane', () => ({
  BoardPane: ({ studio }: { studio: ComicStudioController }) => <div data-testid="board">Board · {studio.tab}</div>
}));
vi.mock('../studio/kit/useMediaQuery', () => ({ useIsWide: () => state.wide, useMediaQuery: () => state.wide }));
// Feature cards render through their own packages; the shell tests use the built-in fallbacks
// (e.g. the plan card's page list) so they only exercise the shell.
vi.mock('./features', async (importOriginal) => ({ ...(await importOriginal<typeof import('./features')>()), registeredCard: () => undefined }));
vi.mock('./immersive/ImmersiveReader', () => ({
  ImmersiveReader: ({ onExit, intro, onImageError }: { onExit: () => void; intro: boolean; onImageError?: () => void }) => (
    <div role="dialog" aria-label="Full-screen reader" data-intro={String(intro)}>
      <button type="button" onClick={onExit}>
        Close reader
      </button>
      <button type="button" onClick={() => onImageError?.()}>
        Simulate image error
      </button>
    </div>
  )
}));

import { ComicStudio, ComicStudioShell, HEADER_QUALITY_CHIP_BELOW, READER_REFRESH_MS, SPLIT_STORAGE_KEY, SpendBreakdown, spendKindsShown } from './ComicStudio';
import { makeLakeComic } from '../../shared/comic/__fixtures__/lakeComic';
import { deriveLock } from '../../shared/comic/modelLock';
import { TIER_PRESETS, getImageModel } from '../../shared/comic/models';
import { requestOpenSettings } from './openSettings';
import { FormFactorProvider, formFactorFor } from './mobile/useFormFactor';
import { resetBackStack } from './mobile/backStack';
import type { FormFactor } from './mobile/formFactor';
import { labelInName } from './mobile/testing/labelInName';
import { DEFAULT_CAPS } from '../../shared/comic/capabilities';
import { createEmptyDoc } from '../../shared/comic/doc';
import type { Project } from '../../types';
import type { PublicationOwnerView } from '../../shared/comic/publication';
import { resetPanelPreferenceForTests, studioPanelDocksOpen } from './panel/panelPreference';
import { DIRECTOR_NOTES_HEADING, addDirectorNote, directorNotesFor, resetDirectorNotesForTests } from '../../services/assistantStory';

const mount = (studio: FakeStudio, onBack = vi.fn()) => {
  state.studio = studio;
  const utils = render(<ComicStudio projectId="proj_1" onBack={onBack} />);
  return { ...utils, onBack };
};

const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });
const FOLD_COVER = formFactorFor({ w: 344, h: 882, coarse: true });
const PHONE_LANDSCAPE = formFactorFor({ w: 852, h: 393, coarse: true });
const IPAD_PORTRAIT = formFactorFor({ w: 820, h: 1180, coarse: true });
/** A split window below 1024 (fine pointer): the medium header, which keeps the icon-only quality chip. */
const MEDIUM = formFactorFor({ w: 900, h: 800 });
/** A regular header: Chat only hides the board without remounting either pane. */
const LAPTOP = formFactorFor({ w: 1100, h: 800 });
const DESK = formFactorFor({ w: 1280, h: 800 });

/** Mount the shell under a pinned form factor (the QA harness does the same). */
const mountAt = (ff: FormFactor, studio: FakeStudio, onBack = vi.fn()) => {
  const ui = (s: FakeStudio) => (
    <FormFactorProvider value={ff}>
      <ComicStudioShell studio={s} onBack={onBack} />
    </FormFactorProvider>
  );
  const utils = render(ui(studio));
  return { ...utils, onBack, rerenderWith: (s: FakeStudio) => utils.rerender(ui(s)) };
};

const pane = (id: 'chat' | 'board') => document.querySelector(`[data-pane="${id}"]`) as HTMLElement;

/** App's side-panel links, as App passes them (one other comic in the list). */
const panelLinks = () => ({
  projects: [{ id: 'other', name: 'Recent comic', createdAt: 1, updatedAt: Date.now(), state: { studioVersion: 4 } } as unknown as Project],
  onNewComic: vi.fn(),
  onImages: vi.fn(),
  onChat: vi.fn(),
  onAllComics: vi.fn(),
  onLibrary: vi.fn(),
  onOpenProject: vi.fn(),
  onOpenStudioWork: vi.fn()
});

beforeEach(() => {
  state.wide = true;
  fit.force = null;
  window.localStorage.clear();
  resetPanelPreferenceForTests();
  resetBackStack();
});

// Admin / own-key wording (dollars) by default; the governed wording has its own tests.
beforeEach(() => showDollarPrices());
afterEach(() => resetUsageStatus());

describe('ComicStudio shell', () => {
  it('the side panel is open by default on a wide desktop; collapsing to the rail keeps the draft and the choice, and Open chat is there', async () => {
    const studio = makeFakeStudio();
    const links = panelLinks();
    render(<FormFactorProvider value={formFactorFor({ w: 1920, h: 1080 })}><ComicStudioShell studio={studio} onBack={vi.fn()} panel={links} /></FormFactorProvider>);
    const composer = screen.getByRole('textbox', { name: 'Message the Comic Director' });
    fireEvent.change(composer, { target: { value: 'Keep this draft' } });
    const nav = screen.getByRole('navigation', { name: 'Project navigation' });
    expect(nav).toHaveAttribute('data-comic-panel', 'open');
    // The studio menu is in the studio too, and leaves for Chat the comic's own way (App passes onChat).
    fireEvent.click(within(nav).getByRole('button', { name: 'DreamStream Comic Studio, switch studio' }));
    fireEvent.click(await screen.findByRole('link', { name: /^Chat Studio/ }));
    expect(links.onChat).toHaveBeenCalledTimes(1);
    expect(within(nav).getByRole('link', { name: /^Recent comic/ })).toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('treeitem', { name: 'Story' }));
    expect(studio.setTab).toHaveBeenCalledWith('story');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse project navigation' }));
    expect(screen.getByRole('navigation', { name: 'Project navigation' })).toHaveAttribute('data-comic-panel', 'rail');
    expect(screen.queryByRole('link', { name: /^Recent comic/ })).not.toBeInTheDocument();
    expect(composer).toHaveValue('Keep this draft');
    expect(window.localStorage.getItem('dreamstream.comic-panel')).toBe('closed');
    fireEvent.click(screen.getByRole('button', { name: 'Expand project navigation' }));
    expect(window.localStorage.getItem('dreamstream.comic-panel')).toBe('open');
  });

  it.each([
    ['a laptop', LAPTOP],
    ['a 1440 px desktop', formFactorFor({ w: 1440, h: 900 })]
  ])('on %s the panel starts as the slim rail (the pages get the room), with the board tabs and Ask the Director', (_name, ff) => {
    render(<FormFactorProvider value={ff}><ComicStudioShell studio={makeFakeStudio()} onBack={vi.fn()} panel={panelLinks()} /></FormFactorProvider>);
    const rail = screen.getByRole('navigation', { name: 'Project navigation' });
    expect(rail).toHaveAttribute('data-comic-panel', 'rail');
    expect(within(rail).getByRole('tab', { name: 'Pages' })).toHaveAttribute('title', 'Pages');
    expect(within(rail).getByRole('button', { name: 'Ask the Director' })).toBeInTheDocument();
    // One way back: the header's breadcrumb, not a second one in the rail.
    expect(within(rail).queryByRole('button', { name: 'Back to My comics' })).toBeNull();
    expect(within(document.querySelector('header[data-header]') as HTMLElement).getByRole('button', { name: /My comics/ })).toBeInTheDocument();
  });

  describe('the open panel never crushes the split (it lays over the studio where it would leave the split under 900 px)', () => {
    const aside = () => document.querySelector('[data-persistent-stage-navigation]') as HTMLElement;
    const at = (ff: FormFactor) =>
      render(<FormFactorProvider value={ff}><ComicStudioShell studio={makeFakeStudio()} onBack={vi.fn()} panel={panelLinks()} /></FormFactorProvider>);

    /** The rail stays docked and the header opens the full panel as a sheet over it, without touching the remembered choice. */
    const expectSheetOverRail = async (stored: string | null) => {
      const rail = screen.getByRole('navigation', { name: 'Project navigation' });
      expect(rail).toHaveAttribute('data-comic-panel', 'rail');
      expect(aside().className.split(' ')).toContain('w-14');
      const toggle = screen.getByRole('button', { name: 'Open project navigation' });
      expect(toggle).toHaveAttribute('aria-haspopup', 'dialog');
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(toggle).not.toHaveAttribute('aria-controls');
      fireEvent.click(toggle);
      const sheet = screen.getByRole('dialog', { name: 'Project navigation' });
      const open = within(sheet).getByRole('navigation', { name: 'Project navigation' });
      expect(open).toHaveAttribute('data-comic-panel', 'open');
      expect(within(sheet).getByRole('link', { name: /^Recent comic/ })).toBeInTheDocument();
      // One id per element: the toggle controls the sheet's panel, the rail has its own.
      expect(toggle).toHaveAttribute('aria-controls', open.id);
      expect(rail.id).not.toBe(open.id);
      expect(aside().className.split(' ')).toContain('w-14');
      expect(window.localStorage.getItem('dreamstream.comic-panel')).toBe(stored);
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Project navigation' })).not.toBeInTheDocument());
      expect(window.localStorage.getItem('dreamstream.comic-panel')).toBe(stored);
    };

    it('at 1024 px, fine pointer or touch, the panel opens as a sheet over the docked rail', async () => {
      at(formFactorFor({ w: 1024, h: 768 }));
      await expectSheetOverRail(null);
      cleanup();
      at(formFactorFor({ w: 1024, h: 768, coarse: true }));
      await expectSheetOverRail(null);
    });

    it('at 1100 px (a 224 px panel would leave the split 876 px) it is a sheet too', async () => {
      at(LAPTOP);
      await expectSheetOverRail(null);
    });

    it('an iPad at 1180 px gets the rail and the sheet, even when the same account left the panel open on a desktop', async () => {
      window.localStorage.setItem('dreamstream.comic-panel', 'open');
      at(formFactorFor({ w: 1180, h: 820, coarse: true }));
      await expectSheetOverRail('open');
    });

    it('with a fine pointer at 1180 px the split keeps 956 px, so the panel docks and the choice is remembered', () => {
      window.localStorage.setItem('dreamstream.comic-panel', 'open');
      at(formFactorFor({ w: 1180, h: 820 }));
      expect(screen.getByRole('navigation', { name: 'Project navigation' })).toHaveAttribute('data-comic-panel', 'open');
      expect(aside().className.split(' ')).toContain('w-56');
      fireEvent.click(screen.getByRole('button', { name: 'Collapse project navigation' }));
      expect(screen.getByRole('navigation', { name: 'Project navigation' })).toHaveAttribute('data-comic-panel', 'rail');
      expect(screen.getByRole('button', { name: 'Expand project navigation' })).toHaveAttribute('aria-controls', screen.getByRole('navigation', { name: 'Project navigation' }).id);
      expect(window.localStorage.getItem('dreamstream.comic-panel')).toBe('closed');
    });

    it('touch from 1280 px docks the open panel as a desktop does', () => {
      window.localStorage.setItem('dreamstream.comic-panel', 'open');
      at(formFactorFor({ w: 1366, h: 1024, coarse: true }));
      expect(screen.getByRole('navigation', { name: 'Project navigation' })).toHaveAttribute('data-comic-panel', 'open');
      expect(screen.getByRole('button', { name: 'Collapse project navigation' })).toBeInTheDocument();
    });

    it('studioPanelDocksOpen: the split keeps 900 px beside the panel, and touch docks it from 1280', () => {
      expect(studioPanelDocksOpen({ width: 1123, coarse: false })).toBe(false);
      expect(studioPanelDocksOpen({ width: 1124, coarse: false })).toBe(true);
      expect(studioPanelDocksOpen({ width: 1279, coarse: true })).toBe(false);
      expect(studioPanelDocksOpen({ width: 1280, coarse: true })).toBe(true);
    });
  });

  it('phone navigation includes project links and closes after choosing a stage', async () => {
    const studio = makeFakeStudio();
    render(<FormFactorProvider value={PHONE}><ComicStudioShell studio={studio} onBack={vi.fn()} panel={panelLinks()} /></FormFactorProvider>);
    const toggle = screen.getByRole('button', { name: 'Open project navigation' });
    fireEvent.click(toggle);
    const drawer = screen.getByRole('dialog', { name: 'Project navigation' });
    expect(within(drawer).getByRole('link', { name: /^Recent comic/ })).toBeInTheDocument();
    fireEvent.click(within(drawer).getByRole('treeitem', { name: 'Story' }));
    expect(studio.setTab).toHaveBeenCalledWith('story');
    expect(pane('board')).not.toHaveAttribute('inert');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Project navigation' })).not.toBeInTheDocument());
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('the phone drawer closes before it leaves for another comic or destination', async () => {
    const links = panelLinks();
    render(<FormFactorProvider value={PHONE}><ComicStudioShell studio={makeFakeStudio()} onBack={vi.fn()} panel={links} /></FormFactorProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Open project navigation' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Project navigation' })).getByRole('button', { name: 'New comic' }));
    expect(links.onNewComic).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Project navigation' })).not.toBeInTheDocument());
  });

  it('passes the project-scoped initial idea to the real composer without sending', async () => {
    const studio = makeFakeStudio();
    state.studio = studio;
    const consumed = vi.fn();
    render(<ComicStudio projectId="proj_1" onBack={vi.fn()} initialIdea={{ id: 'first-idea', text: 'A quiet rooftop heist.' }} onInitialIdeaConsumed={consumed} />);
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Message the Comic Director' })).toHaveValue('A quiet rooftop heist.'));
    expect(consumed).toHaveBeenCalledWith('first-idea');
    expect(studio.send).not.toHaveBeenCalled();
  });

  it('opens with the notes the assistant saved for this comic’s Director, and forgets them only once a message goes', async () => {
    auth.user = { id: 'acct-notes' };
    try {
      addDirectorNote('acct-notes', 'proj_1', 'Open on the rooftop at night.');
      const notes = `${DIRECTOR_NOTES_HEADING}\n\nOpen on the rooftop at night.`;
      const studio = makeFakeStudio();
      state.studio = studio;
      const first = render(<ComicStudio projectId="proj_1" onBack={vi.fn()} />);
      await waitFor(() => expect(screen.getByRole('textbox', { name: 'Message the Comic Director' })).toHaveValue(notes));
      expect(studio.send).not.toHaveBeenCalled();
      // Opened and left without Send: the notes still wait, and the next open has them again.
      first.unmount();
      expect(directorNotesFor('acct-notes', 'proj_1')).toHaveLength(1);
      render(<ComicStudio projectId="proj_1" onBack={vi.fn()} />);
      const box = screen.getByRole('textbox', { name: 'Message the Comic Director' });
      await waitFor(() => expect(box).toHaveValue(notes));
      fireEvent.keyDown(box, { key: 'Enter' });
      expect(studio.send).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(directorNotesFor('acct-notes', 'proj_1')).toEqual([]));
    } finally {
      auth.user = null;
      window.sessionStorage.clear();
      resetDirectorNotesForTests();
    }
  });

  it('shows a skeleton while loading, then the studio once the doc arrives', () => {
    const loading = makeFakeStudio({ doc: null, loading: true });
    const { rerender, onBack } = mount(loading);
    expect(screen.getByLabelText('Opening your comic')).toHaveAttribute('aria-busy', 'true');
    // The page keeps exactly one main landmark while the comic loads (studio-loading-no-main).
    expect(screen.getAllByRole('main')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Back to My comics' }));
    expect(onBack).toHaveBeenCalled();

    state.studio = makeFakeStudio();
    rerender(<ComicStudio projectId="proj_1" onBack={onBack} />);
    expect(screen.queryByLabelText('Opening your comic')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Comic title')).toHaveValue('Rooftop Heist');
    expect(screen.getByRole('region', { name: 'Conversation' })).toBeInTheDocument();
    expect(screen.getByTestId('board')).toBeInTheDocument();
    expect(screen.getByRole('separator', { name: 'Resize conversation and board' })).toBeInTheDocument();
  });

  it('a fatal load error offers retry and back', () => {
    const studio = makeFakeStudio({ doc: null, loading: false, loadError: "This comic doesn't exist or you don't have access to it." });
    const { onBack } = mount(studio);
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn’t open this comic");
    expect(screen.getAllByRole('main')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(studio.refresh).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    expect(onBack).toHaveBeenCalled();
  });

  it('renaming the title patches the brief on blur; Escape reverts', () => {
    const studio = makeFakeStudio();
    mount(studio);
    // Real focus, so the field's own blur() really fires onBlur (fireEvent.focus leaves the field unfocused and hid a
    // save on Escape).
    const title = screen.getByLabelText('Comic title') as HTMLInputElement;
    act(() => title.focus());
    fireEvent.change(title, { target: { value: 'Night Heist' } });
    act(() => title.blur());
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'brief', patch: { title: 'Night Heist' } }]);

    act(() => title.focus());
    expect(document.activeElement).toBe(title);
    fireEvent.change(title, { target: { value: 'Oops' } });
    fireEvent.keyDown(title, { key: 'Escape' });
    expect(document.activeElement).not.toBe(title);
    expect(title).toHaveValue('Rooftop Heist');
    expect(studio.patch).toHaveBeenCalledTimes(1);
  });

  it('a new comic keeps the conversation when its board comes in, though Board only is remembered from another comic', () => {
    for (const [ff, key] of [[LAPTOP, 'expanded'], [DESK, 'expanded'], [IPAD_PORTRAIT, 'medium']] as const) {
      window.localStorage.setItem(`cs.split.mode.${key}`, 'board');
      const blank = createEmptyDoc('doc_new', 'Untitled comic', 1);
      const { rerenderWith, unmount } = mountAt(ff, makeFakeStudio({ doc: blank }));
      expect(pane('chat')).not.toHaveAttribute('inert');
      expect(pane('board')).toHaveAttribute('inert');
      // The first thing the comic knows, while the answer is still being written.
      const known = makeFakeStudio({ doc: { ...blank, brief: { ...blank.brief, logline: 'Two friends run a night boat.' } } });
      rerenderWith(known);
      expect(pane('chat')).not.toHaveAttribute('inert');
      expect(pane('board')).not.toHaveAttribute('inert');
      // What they chose elsewhere is still theirs, and the switcher works here as ever.
      expect(window.localStorage.getItem(`cs.split.mode.${key}`)).toBe('board');
      fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Panes' })).getByRole('radio', { name: 'Board only' }));
      expect(pane('chat')).toHaveAttribute('inert');
      unmount();
      // A comic that already had something opens as they left it.
      const later = mountAt(ff, known);
      expect(pane('chat')).toHaveAttribute('inert');
      later.unmount();
    }
  });

  it('Read in the header (board out of sight) opens the Read tab and brings the board back', () => {
    window.localStorage.setItem('cs.split.mode.expanded', 'chat');
    const studio = makeFakeStudio();
    mountAt(LAPTOP, studio);
    expect(pane('board')).toHaveAttribute('inert');
    const read = within(screen.getByRole('banner')).getByRole('button', { name: 'Read the comic' });
    expect(read).toHaveAttribute('data-action', 'read');
    fireEvent.click(read);
    expect(studio.setTab).toHaveBeenCalledWith('read');
    expect(pane('board')).not.toHaveAttribute('inert');
  });

  it('the quality pill opens the quality panel', () => {
    const studio = makeFakeStudio();
    mountAt(MEDIUM, studio);
    fireEvent.click(screen.getByTitle('Quality'));
    const panel = screen.getByRole('dialog', { name: 'Quality' });
    fireEvent.click(within(panel).getByRole('radio', { name: /Draft/ }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'settings', patch: { quality: 'draft' } }]);
  });

  it('the spend chip breaks spending down by kind and notes BYOK spend', () => {
    const doc = makeSampleDoc({
      spend: {
        totalUsd: 0.42,
        byKind: { page: 0.3, chat: 0.12 },
        entries: [
          { id: 's1', at: 1, kind: 'page', label: 'Page 1', usd: 0.3, byok: true, estimated: false },
          { id: 's2', at: 2, kind: 'chat', label: 'Director', usd: 0.12, byok: false, estimated: true }
        ]
      },
      settings: { quality: 'standard', confirm: 'big', bigSpendUsd: 0.5, budgetUsd: 5 }
    });
    mount(makeFakeStudio({ doc }));
    fireEvent.click(screen.getByRole('button', { name: 'Spent $0.42 on this comic' }));
    const panel = screen.getByRole('dialog', { name: 'Spending' });
    expect(within(panel).getByText('Pages')).toBeInTheDocument();
    expect(within(panel).getByText('Director')).toBeInTheDocument();
    expect(within(panel).getByText(/\$0\.42 of your \$5\.00 budget/)).toBeInTheDocument();
    expect(within(panel).getByText(/\$0\.30 of this was paid with your own API key/)).toBeInTheDocument();
    expect(within(panel).getByText(/estimates/)).toBeInTheDocument();
  });

  it('the breakdown never hides spend: translations and kinds this build does not know yet are listed', () => {
    const doc = makeSampleDoc({
      spend: { totalUsd: 0.37, byKind: { page: 0.3, translate: 0.05, future_kind: 0.02 } as never, entries: [] }
    });
    expect(spendKindsShown(doc.spend.byKind)).toEqual(['page', 'translate', 'future_kind']);
    render(<SpendBreakdown doc={doc} />);
    expect(screen.getByText('Translations')).toBeInTheDocument();
    expect(screen.getByText('$0.05')).toBeInTheDocument();
    expect(screen.getByText('future kind')).toBeInTheDocument();
  });

  it('governed users never see dollars: the pill, the spending sheet and the settings speak in usage', () => {
    showUsagePrices(1);
    const doc = makeSampleDoc({
      spend: {
        totalUsd: 0.42,
        byKind: { page: 0.3, chat: 0.12 },
        entries: [
          { id: 's1', at: 1, kind: 'page', label: 'Page 1', usd: 0.3, byok: true, estimated: false },
          { id: 's2', at: 2, kind: 'chat', label: 'Director', usd: 0.12, byok: false, estimated: true }
        ]
      },
      settings: { quality: 'standard', confirm: 'big', bigSpendUsd: 0.5, budgetUsd: 5 }
    });
    const studio = makeFakeStudio({ doc });
    mount(studio);
    const pill = screen.getByRole('button', { name: /^Spent (≈[\d.]+%|<0\.1%) of your usage on this comic$/ });
    expect(pill.textContent).not.toMatch(/\$/);
    fireEvent.click(pill);
    const panel = screen.getByRole('dialog', { name: 'Spending' });
    expect(panel.textContent).not.toMatch(/\$/);
    expect(within(panel).getByText(/Shown as a share of your usage/)).toBeInTheDocument();
    expect(within(panel).getByText(/of this comic's spending cap/)).toBeInTheDocument();
    expect(within(panel).getByText(/ran on your own API key/)).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });

    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Settings/ }));
    const sheet = screen.getByRole('dialog', { name: 'Comic settings' });
    expect(sheet.textContent).not.toMatch(/\$/);
    // The threshold is a share of the usage, converted back to the stored (charged) amount.
    const threshold = within(sheet).getByLabelText('Big spend threshold (% of your usage)');
    fireEvent.change(threshold, { target: { value: '2' } });
    fireEvent.blur(threshold);
    const sent = studio.patch.mock.calls.at(-1)?.[0]?.[0] as { op: string; patch: { bigSpendUsd: number } };
    expect(sent.op).toBe('settings');
    expect(sent.patch.bigSpendUsd).toBeGreaterThan(0);
  });

  it('fails closed: before the usage status loads, a non-admin sees no dollar figure in the header or settings', () => {
    resetUsageStatus();
    const doc = makeSampleDoc({ spend: { totalUsd: 0.42, byKind: { page: 0.42 }, entries: [] } });
    mount(makeFakeStudio({ doc }));
    expect(screen.getByRole('button', { name: 'Spent some of your usage on this comic' }).textContent).not.toMatch(/\$/);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Settings/ }));
    const sheet = screen.getByRole('dialog', { name: 'Comic settings' });
    expect(sheet.textContent).not.toMatch(/\$/);
    expect(within(sheet).getAllByText('Available once your usage has loaded.').length).toBeGreaterThan(0);
  });

  it('the quality sheet gets the caps (admins see dollars at once)', () => {
    resetUsageStatus();
    const studio = makeFakeStudio({ caps: { ...makeFakeStudio().caps, admin: true } });
    mountAt(MEDIUM, studio);
    fireEvent.click(within(document.querySelector('header')!).getByRole('button', { name: /^Quality:/ }));
    expect(screen.getByRole('dialog', { name: 'Quality' }).textContent).toMatch(/\$\d/);
  });

  it('a "Raise the budget" chip opens Comic settings with the budget cap focused', async () => {
    const studio = makeFakeStudio();
    mount(studio);
    expect(screen.queryByRole('dialog', { name: 'Comic settings' })).toBeNull();
    act(() => {
      expect(requestOpenSettings('budget')).toBe(true);
    });
    const sheet = await screen.findByRole('dialog', { name: 'Comic settings' });
    await waitFor(() => expect(document.activeElement).toBe(within(sheet).getByLabelText('Budget cap')));
  });

  it('settings: confirm policy, threshold, budget cap, lettering and direction all patch the doc', () => {
    const studio = makeFakeStudio();
    mount(studio);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Settings/ }));
    const sheet = screen.getByRole('dialog', { name: 'Comic settings' });

    fireEvent.click(within(sheet).getByRole('radio', { name: /Always ask/ }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'settings', patch: { confirm: 'always' } }]);

    const threshold = within(sheet).getByLabelText('Big spend threshold');
    fireEvent.change(threshold, { target: { value: '1.25' } });
    fireEvent.blur(threshold);
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'settings', patch: { bigSpendUsd: 1.25 } }]);

    const budget = within(sheet).getByLabelText('Budget cap');
    fireEvent.change(budget, { target: { value: '$10' } });
    fireEvent.keyDown(budget, { key: 'Enter' });
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'settings', patch: { budgetUsd: 10 } }]);

    fireEvent.click(within(sheet).getByRole('radio', { name: /Drawn by the model/ }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'format', patch: { lettering: 'in_art' } }]);

    fireEvent.click(within(sheet).getByRole('radio', { name: /Right → left/ }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'format', patch: { readingDirection: 'rtl' } }]);

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Comic settings' })).not.toBeInTheDocument();
  });

  it('clearing the budget cap sends a clear', () => {
    const studio = makeFakeStudio({ doc: makeSampleDoc({ settings: { quality: 'standard', confirm: 'big', bigSpendUsd: 0.5, budgetUsd: 8 } }) });
    mount(studio);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Settings/ }));
    const budget = screen.getByLabelText('Budget cap');
    expect(budget).toHaveValue('8');
    fireEvent.change(budget, { target: { value: '' } });
    fireEvent.blur(budget);
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'settings', patch: { budgetUsd: null } }]);
  });

  it('the split is keyboard-resizable and persisted', () => {
    mount(makeFakeStudio());
    const gutter = screen.getByRole('separator', { name: 'Resize conversation and board' });
    expect(gutter).toHaveAttribute('aria-valuenow', '40');
    fireEvent.keyDown(gutter, { key: 'ArrowRight' });
    expect(Number(gutter.getAttribute('aria-valuenow'))).toBeGreaterThan(40);
    expect(JSON.parse(window.localStorage.getItem(SPLIT_STORAGE_KEY) || '[]')[0]).toBeGreaterThan(40);
  });
});

describe('ComicStudio on phones (single)', () => {
  it('keeps both panes mounted and switches with the bottom tab bar; the hidden pane is inert', () => {
    const studio = makeFakeStudio();
    mountAt(PHONE, studio);
    expect(document.querySelector('[data-layout="single"]')).not.toBeNull();
    const nav = screen.getByRole('navigation', { name: 'Studio views' });
    expect(within(nav).getByRole('button', { name: /^Chat/ })).toHaveAttribute('aria-current', 'page');
    // The board is mounted but hidden + inert (scroll and drafts survive a switch).
    expect(screen.getByTestId('board')).toBeInTheDocument();
    expect(pane('board')).toHaveAttribute('hidden');
    expect(pane('board')).toHaveAttribute('inert');
    fireEvent.click(within(nav).getByRole('button', { name: /^Board/ }));
    expect(pane('board')).not.toHaveAttribute('hidden');
    expect(pane('chat')).toHaveAttribute('inert');
    expect(within(nav).getByRole('button', { name: /^Board/ })).toHaveAttribute('aria-current', 'page');
    // The composer draft lives on in the hidden chat pane.
    expect(screen.getByLabelText('Message the Comic Director')).toBeInTheDocument();
  });

  it('the Board tab counts the pages with a picture while some are missing and none is drawing; whole or changed, it has no number', () => {
    const boardTab = () => within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Board/ });
    const pageOf = (status: 'ready' | 'stale' | 'none') => (p: ComicDoc['pages'][number]): ComicDoc['pages'][number] => ({
      ...p,
      render: status === 'none' ? { status, history: [] } : { status, history: [], asset: { path: `u/p/${p.n}.webp`, source: 'generated', at: 1 } }
    });
    const doc = makeSampleDoc();
    // One current, one changed since it was drawn, one never drawn: two pages have a picture.
    doc.pages = doc.pages.map((p, i) => pageOf(i === 0 ? 'ready' : i === 1 ? 'stale' : 'none')(p));
    const view = mountAt(PHONE, makeFakeStudio({ doc }));
    expect(boardTab()).toHaveAccessibleName('Board, 2 of 3 pages drawn');
    expect(boardTab()).toHaveTextContent('2 of 3');
    view.unmount();
    // Every page has a picture and every one changed: never "0 of 3".
    mountAt(PHONE, makeFakeStudio({ doc: { ...doc, pages: doc.pages.map(pageOf('stale')) } }));
    expect(boardTab()).toHaveAccessibleName('Board');
    expect(boardTab().textContent?.trim()).toBe('Board');
  });

  it('while pages draw the Board tab only pulses; the activity line’s View opens the board (one status row, no extra pill)', () => {
    const doc = makeSampleDoc();
    doc.pages = doc.pages.map((p) => ({ ...p, render: { ...p.render, status: 'rendering' as const } }));
    const studio = makeFakeStudio({ doc, renderingTotal: 3 });
    mountAt(PHONE, studio);
    const nav = screen.getByRole('navigation', { name: 'Studio views' });
    // The line above the message box counts them, beside Stop: the tab has its dot, and no second number.
    const tab = within(nav).getByRole('button', { name: /^Board, drawing/ });
    expect(tab.textContent).not.toMatch(/\d/);
    expect(tab.querySelector('[data-nav-dot="pulse"]')).not.toBeNull();
    fireEvent.click(tab);
    fireEvent.click(within(nav).getByRole('button', { name: /^Chat/ }));
    // The status line above the composer is the only one (the old "3 pages rendering · View" pill is gone).
    expect(screen.queryByRole('button', { name: /pages rendering/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /View the pages$/ }));
    expect(studio.setTab).toHaveBeenCalledWith('pages');
    expect(pane('board')).not.toHaveAttribute('hidden');
    // With the board showing there is nothing to point at.
    expect(screen.queryByRole('button', { name: /View the pages$/ })).toBeNull();
  });

  it('phone portrait chrome: 44 px header and 52 px tab bar on the studio root (the board and chat keep ≥ 45 %)', () => {
    mountAt(PHONE, makeFakeStudio());
    const root = document.querySelector('[data-layout="single"].gesture-root') as HTMLElement;
    expect(root.style.getPropertyValue('--header-h')).toBe('44px');
    expect(root.style.getPropertyValue('--tabbar-h')).toBe('52px');
  });

  it('the loading skeleton uses the same phone header size, so the header does not jump when the comic arrives', () => {
    const { unmount } = mountAt(PHONE, makeFakeStudio({ doc: null, loading: true }));
    const skeleton = screen.getByLabelText('Opening your comic');
    expect(skeleton.style.getPropertyValue('--header-h')).toBe('44px');
    expect(skeleton.querySelector('header')?.style.height).toBe('var(--header-h, 56px)');
    unmount();
    // Tablets and desktop use the same slim header while loading and after load.
    mountAt(formFactorFor({ w: 1440, h: 900 }), makeFakeStudio({ doc: null, loading: true }));
    expect(screen.getByLabelText('Opening your comic').style.getPropertyValue('--header-h')).toBe('48px');
  });

  it('opening a page from a card reveals the board', () => {
    const studio = makeFakeStudio({
      doc: makeSampleDoc({ conversation: [{ id: 'a1', role: 'assistant', text: 'Here is the plan', at: 1, cards: [{ type: 'plan', id: 'cp' }] }] })
    });
    mountAt(PHONE, studio);
    fireEvent.click(screen.getByText(/^Page 2:/));
    expect(studio.openPage).toHaveBeenCalledWith('pg_2');
    expect(pane('board')).not.toHaveAttribute('hidden');
  });

  it('a reply that lands while the board is showing puts a dot on Chat; an open gate shows amber', () => {
    const studio = makeFakeStudio();
    const { rerenderWith } = mountAt(PHONE, studio);
    const nav = screen.getByRole('navigation', { name: 'Studio views' });
    fireEvent.click(within(nav).getByRole('button', { name: /^Board/ }));
    expect(within(nav).getByRole('button', { name: /^Chat$/ })).toBeInTheDocument();
    const replied = makeFakeStudio({ doc: makeSampleDoc({ conversation: [{ id: 'a9', role: 'assistant', text: 'Done — page 2 is moodier.', at: 2 }] }) });
    rerenderWith(replied);
    expect(within(nav).getByRole('button', { name: 'Chat, new reply' })).toBeInTheDocument();
    fireEvent.click(within(nav).getByRole('button', { name: 'Chat, new reply' }));
    expect(within(nav).getByRole('button', { name: /^Chat$/ })).toBeInTheDocument();

    const gated = makeSampleDoc({ conversation: replied.doc!.conversation });
    gated.gate = { id: 'g1', status: 'open', title: 'Draw 3 pages', estimateUsd: 0.4, imageCount: 3, model: 'nano-banana-2.1', at: 3 } as never;
    rerenderWith(makeFakeStudio({ doc: gated }));
    expect(within(nav).getByRole('button', { name: 'Chat, waiting for your approval' })).toBeInTheDocument();
  });

  it('the phone header keeps Back · title · $ · ⋯ and moves quality, spending, Read and Easy/Pro into ⋯', () => {
    const studio = makeFakeStudio();
    mountAt(PHONE, studio);
    const header = screen.getByRole('banner');
    expect(within(header).queryByTitle('Quality')).toBeNull();
    expect(within(header).queryByRole('button', { name: 'Read the comic' })).toBeNull();
    expect(within(header).getByRole('button', { name: /^Spent / })).toBeInTheDocument();
    fireEvent.click(within(header).getByRole('button', { name: 'More' }));
    const menu = screen.getByRole('menu', { name: 'More' });
    for (const name of [/Quality/, /Spending/, /Read the comic/, /Settings/, /Resync/]) expect(within(menu).getByRole('menuitem', { name })).toBeInTheDocument();
    // On phones the ⋯ menu is a bottom sheet with the Easy/Pro view on top.
    expect(document.querySelector('[data-sheet="bottom"]')).not.toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Pro' }));
    expect(studio.setMode).toHaveBeenCalledWith('pro');
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Quality/ }));
    expect(screen.getByRole('dialog', { name: 'Quality' })).toHaveAttribute('data-sheet', 'bottom');
  });

  it('Read opens the full-screen reader as a layer and the back gesture closes it', async () => {
    const studio = makeFakeStudio();
    mountAt(PHONE, studio);
    const nav = screen.getByRole('navigation', { name: 'Studio views' });
    fireEvent.click(within(nav).getByRole('button', { name: /^Read/ }));
    const reader = await screen.findByRole('dialog', { name: 'Full-screen reader' });
    expect(reader).toHaveAttribute('data-intro', 'true');
    expect(studio.setTab).not.toHaveBeenCalledWith('read');
    // Android back / browser back: the history entry pops and the reader closes first.
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 30));
    });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Full-screen reader' })).toBeNull());
  });

  it('a broken page image in the reader re-signs URLs at most once per 30 s (never an error → refresh loop)', async () => {
    const studio = makeFakeStudio();
    mountAt(PHONE, studio);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Read/ }));
    const reader = await screen.findByRole('dialog', { name: 'Full-screen reader' });
    const t0 = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0);
    try {
      for (let i = 0; i < 4; i += 1) fireEvent.click(within(reader).getByRole('button', { name: 'Simulate image error' }));
      expect(studio.refresh).toHaveBeenCalledTimes(1);
      now.mockReturnValue(t0 + READER_REFRESH_MS + 1);
      fireEvent.click(within(reader).getByRole('button', { name: 'Simulate image error' }));
      expect(studio.refresh).toHaveBeenCalledTimes(2);
    } finally {
      now.mockRestore();
    }
  });

  it('Read opens a complete page composed from panel pictures without a flattened drawing', async () => {
    const doc = makeSampleDoc();
    const page = doc.pages[0];
    doc.pages = [page];
    page.artMode = 'panels';
    page.render = { status: 'none', history: [] };
    page.panels = [{ ...page.panels[0], frame: { box: { x: 0, y: 0, w: 1, h: 1 }, src: { path: 'u/owner/p/project/img/frame.webp' } } }];
    mountAt(PHONE, makeFakeStudio({ doc }));
    const read = within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Read/ });
    fireEvent.click(read);
    expect(await screen.findByRole('dialog', { name: 'Full-screen reader' })).toBeInTheDocument();
  });

  it('Read stays unavailable until a page is drawn (and says why)', () => {
    const doc = makeSampleDoc();
    doc.pages = doc.pages.map((p) => ({ ...p, render: { ...p.render, status: 'none' as const, asset: undefined } }));
    mountAt(PHONE, makeFakeStudio({ doc }));
    const read = within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Read/ });
    expect(read).toHaveAttribute('aria-disabled', 'true');
    expect(read).toHaveAccessibleName(/Read opens once a page is drawn/);
    // A tap explains instead of doing nothing, and opens no empty reader.
    fireEvent.click(read);
    expect(document.querySelector('[data-nav-hint]')).toHaveTextContent('Read opens once a page is drawn');
    expect(screen.queryByRole('dialog', { name: 'Full-screen reader' })).toBeNull();
  });

  it('on a phone’s board the Director Dock opens the ask sheet (no Ask in the header); a typed message closes it', async () => {
    const studio = makeFakeStudio();
    mountAt(PHONE, studio);
    // Chat view: the composer is right there, so no dock.
    expect(document.querySelector('[data-director-dock]')).toBeNull();
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Board/ }));
    // The header is Back · Title · Share · ⋯ (dr-dock): the Director lives in the thumb zone instead.
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: /Ask the Director/ })).toBeNull();
    expect(document.querySelector('[data-ask]')).toBeNull();
    const dock = document.querySelector('[data-director-dock="bar"]') as HTMLElement;
    expect(dock).not.toBeNull();
    // Just above the tab bar, in the same column.
    expect(dock.nextElementSibling).toBe(document.querySelector('[data-tabbar]'));
    const open = within(dock).getByRole('button');
    expect(labelInName(open).ok).toBe(true);
    expect(open).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(open);
    const sheet = screen.getByRole('dialog', { name: 'Ask the Director' });
    expect(sheet).toHaveAttribute('data-detent', 'half');
    expect(open).toHaveAttribute('aria-expanded', 'true');
    // The last messages, drawn as the chat draws them, take the focus (not the box: the keyboard would cover them).
    const log = within(sheet).getByRole('log', { name: 'Messages' });
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(document.activeElement).toBe(log);
    const box = within(sheet).getByLabelText('Message the Comic Director');
    fireEvent.change(box, { target: { value: 'Make page 2 moodier' } });
    // Touch: Enter is a newline; the Send button sends.
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(studio.send).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Send' }));
    expect(studio.send).toHaveBeenCalledWith('Make page 2 moodier', []);
    expect(screen.queryByRole('dialog', { name: 'Ask the Director' })).toBeNull();
  });

  it('a phone held sideways puts the dock at the foot of the rail; tablets and the chat view have none', () => {
    mountAt(PHONE_LANDSCAPE, makeFakeStudio());
    const rail = screen.getByRole('navigation', { name: 'Studio views' });
    fireEvent.click(within(rail).getByRole('button', { name: /^Board/ }));
    const pill = rail.querySelector('[data-director-dock="rail"]') as HTMLElement;
    expect(pill).not.toBeNull();
    expect(pill.closest('[data-rail-footer]')).not.toBeNull();
    fireEvent.click(within(pill).getByRole('button'));
    expect(screen.getByRole('dialog', { name: 'Ask the Director' })).toHaveAttribute('data-sheet', 'bottom');
    cleanup();
    mountAt(IPAD_PORTRAIT, makeFakeStudio());
    expect(document.querySelector('[data-director-dock]')).toBeNull();
  });

  describe('the phone header keeps the comic’s name readable (headerFit.ts: 96 px for the name)', () => {
    const header = () => screen.getByRole('banner');
    const toBoard = () => fireEvent.click(within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Board/ }));
    const openMenu = () => {
      fireEvent.click(within(header()).getByRole('button', { name: 'More' }));
      return screen.getByRole('menu', { name: 'More' });
    };

    it('320 px, governed, on the board: no Ask; the wallet moves into ⋯ and Share keeps its place', () => {
      showUsagePrices(1);
      mountAt(formFactorFor({ w: 320, h: 640, coarse: true }), makeFakeStudio({ caps: { ...DEFAULT_CAPS, simple: true } }));
      toBoard();
      expect(within(header()).queryByRole('button', { name: /Ask the Director/ })).toBeNull();
      expect(within(header()).getByRole('button', { name: /^Share \(/ })).toBeInTheDocument();
      expect(within(header()).queryByRole('button', { name: /^Spent / })).toBeNull();
      expect(within(openMenu()).getByRole('menuitem', { name: /^Spending/ })).toBeInTheDocument();
      expect(within(screen.getByRole('menu', { name: 'More' })).queryByRole('menuitem', { name: /^Share/ })).toBeNull();
    });

    it('a crowded header moves Share into ⋯ above How I talk, with its state, and the row opens the one Share sheet', async () => {
      showUsagePrices(1);
      fit.force = { walletInMenu: true, shareInMenu: true };
      mountAt(formFactorFor({ w: 320, h: 640, coarse: true }), makeFakeStudio({ caps: { ...DEFAULT_CAPS, simple: true } }));
      toBoard();
      expect(within(header()).queryByRole('button', { name: /^Share \(/ })).toBeNull();
      expect(within(header()).queryByRole('button', { name: /^Spent / })).toBeNull();
      const menu = openMenu();
      const labels = Array.from(menu.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')).map((r) => r.textContent ?? '');
      const at = (re: RegExp) => labels.findIndex((l) => re.test(l));
      expect(at(/^Share/)).toBeGreaterThanOrEqual(0);
      expect(at(/^Share/)).toBeLessThan(at(/^Spending/));
      expect(within(menu).getByRole('menuitem', { name: /^Share/ })).toHaveTextContent('Private');
      // KID-1's voice rows stay one group, after every row that moved in.
      const group = within(menu).getByRole('group', { name: 'How I talk' });
      expect(within(group).getAllByRole('menuitemradio')).toHaveLength(3);
      expect(at(/^Talk simpler/)).toBeGreaterThan(at(/^Spending/));
      // The Share row opens the one Share sheet (the header's Share slot still hosts it).
      fireEvent.click(within(menu).getByRole('menuitem', { name: /^Share/ }));
      expect(await screen.findByRole('dialog', { name: /^Share/ })).toBeInTheDocument();
    });

    it('Share in ⋯ keeps its status whole: the state on the right, "Changes not published" on its own line, a dot on ⋯', () => {
      showUsagePrices(1);
      fit.force = { walletInMenu: true, shareInMenu: true };
      const publication = { visibility: 'public' as const, status: 'live' as const, slug: 'lantern-sea', publishedRev: 3, publishedAt: 1, languages: ['en'] };
      const ownerView = { visibility: 'public', status: 'live', slug: 'lantern-sea', publishedRev: 3, docRev: 5, behind: true } as unknown as PublicationOwnerView;
      mountAt(formFactorFor({ w: 320, h: 640, coarse: true }), makeFakeStudio({ doc: { ...makeSampleDoc(), publication }, publication: ownerView }));
      toBoard();
      const more = within(header()).getByRole('button', { name: 'More' });
      // The Share button's attention dot moved with it: ⋯ carries it, and says why to a screen reader.
      expect(more.querySelector('[data-share-attention]')).not.toBeNull();
      expect(more).toHaveAccessibleDescription('Share: changes not published');
      const row = within(openMenu()).getByRole('menuitem', { name: /^Share/ });
      // The short state is the right-hand detail; the note is the full-width second line, never cut to "Library + link, c…".
      expect(within(row).getByText('Library + link')).toBeInTheDocument();
      expect(within(row).getByText('Changes not published')).toBeInTheDocument();
      expect(within(row).queryByText(/Library \+ link, changes/)).toBeNull();
      cleanup();

      // Paused by review: the state says so and the second line says what readers get.
      const paused = { ...publication, status: 'suspended' as const };
      mountAt(formFactorFor({ w: 320, h: 640, coarse: true }), makeFakeStudio({ doc: { ...makeSampleDoc(), publication: paused } }));
      toBoard();
      expect(within(header()).getByRole('button', { name: 'More' })).toHaveAccessibleDescription('Share: the link isn’t active');
      const pausedRow = within(openMenu()).getByRole('menuitem', { name: /^Share/ });
      expect(within(pausedRow).getByText('Paused')).toBeInTheDocument();
      expect(within(pausedRow).getByText('The link isn’t active')).toBeInTheDocument();
      cleanup();

      // Nothing to act on (private, or live and up to date): no dot and no second line.
      mountAt(formFactorFor({ w: 320, h: 640, coarse: true }), makeFakeStudio({ doc: { ...makeSampleDoc(), publication } }));
      toBoard();
      const quiet = within(header()).getByRole('button', { name: 'More' });
      expect(quiet.querySelector('[data-share-attention]')).toBeNull();
      expect(quiet).not.toHaveAttribute('aria-describedby');
      expect(within(openMenu()).getByRole('menuitem', { name: /^Share/ })).toHaveTextContent(/^ShareLibrary \+ link$/);
    });

    it('430 px in dollars: Share and the wallet stay in the header (no Ask: the dock is below)', () => {
      mountAt(formFactorFor({ w: 430, h: 932, coarse: true }), makeFakeStudio());
      toBoard();
      expect(within(header()).queryByRole('button', { name: /Ask the Director/ })).toBeNull();
      expect(document.querySelector('[data-director-dock="bar"]')).not.toBeNull();
      expect(within(header()).getByRole('button', { name: /^Share \(/ })).toBeInTheDocument();
      expect(within(header()).getByRole('button', { name: /^Spent / })).toBeInTheDocument();
      expect(within(openMenu()).queryByRole('menuitem', { name: /^Share/ })).toBeNull();
    });

    it('the next step sits under the comic’s name, a button of its own (the strip scrolls away with the board on a phone)', () => {
      mountAt(PHONE, makeFakeStudio());
      const title = within(header()).getByRole('textbox', { name: 'Comic title' });
      const next = header().querySelector('[data-title-next]') as HTMLButtonElement;
      expect(next).not.toBeNull();
      expect(next.tagName).toBe('BUTTON');
      expect(next.textContent).toMatch(/^(Next: [a-z].+|Waiting for your yes)$/);
      // The name is still the name: renamed by its own tap, never described by the button beside it.
      expect(title).not.toHaveAttribute('aria-describedby');
      cleanup();
      // Tablets and desktops keep the stage strip under the header: no second line under the name.
      mountAt(DESK, makeFakeStudio());
      expect(screen.getByRole('banner').querySelector('[data-title-stage], [data-title-next]')).toBeNull();
    });
  });

  it('settings open as a bottom sheet on phones', () => {
    mountAt(PHONE, makeFakeStudio());
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Settings/ }));
    expect(screen.getByRole('dialog', { name: 'Comic settings' })).toHaveAttribute('data-sheet', 'bottom');
  });

  it('Confirm spending: each radio is the whole 44 px row on touch, with a visible focus ring (settings-confirm-spending-rows)', () => {
    mountAt(PHONE, makeFakeStudio());
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Settings/ }));
    const group = screen.getByRole('radiogroup', { name: 'Confirm spending' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.length).toBeGreaterThanOrEqual(2);
    for (const r of radios) {
      expect(r.className).toContain('coarse:min-h-11');
      expect(r.className).toContain('focus-visible:ring-2');
      // The bordered row adds no vertical padding of its own around the 44 px target (it was 37 px inside py-2.5).
      expect(r.parentElement!.className).not.toMatch(/\bpy-2\.5\b/);
    }
    expect(radios.filter((r) => r.getAttribute('aria-checked') === 'true')).toHaveLength(1);
  });

  it('below 360 px the spend chip moves into the ⋯ menu so the title keeps its room', () => {
    mountAt(FOLD_COVER, makeFakeStudio());
    const header = screen.getByRole('banner');
    expect(within(header).queryByRole('button', { name: /^Spent / })).toBeNull();
    fireEvent.click(within(header).getByRole('button', { name: 'More' }));
    expect(screen.getByRole('menuitem', { name: /Spending/ })).toBeInTheDocument();
  });
});

describe('ComicStudio on other form factors', () => {
  it('phone landscape uses a navigation rail that carries Back (the header drops it)', () => {
    const { onBack } = mountAt(PHONE_LANDSCAPE, makeFakeStudio());
    expect(document.querySelector('[data-layout="single-rail"]')).not.toBeNull();
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'Back to My comics' })).toBeNull();
    const rail = screen.getByRole('navigation', { name: 'Studio views' });
    fireEvent.click(within(rail).getByRole('button', { name: 'Back to My comics' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('touch tablets split from 720 px with a Chat | Both | Board switcher remembered per window class', () => {
    mountAt(IPAD_PORTRAIT, makeFakeStudio());
    expect(document.querySelector('[data-layout="split"]')).not.toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Studio views' })).toBeNull();
    const panes = screen.getByRole('radiogroup', { name: 'Panes' });
    fireEvent.click(within(panes).getByRole('radio', { name: 'Board only' }));
    expect(pane('chat')).toHaveAttribute('inert');
    expect(window.localStorage.getItem('cs.split.mode.medium')).toBe('board');
    // The touch gutter is gone while one pane is shown; back to both brings it back.
    expect(screen.queryByRole('separator')).toBeNull();
    fireEvent.click(within(panes).getByRole('radio', { name: 'Chat and board' }));
    expect(screen.getByRole('separator', { name: 'Resize conversation and board' })).toBeInTheDocument();
  });

  it('a foldable spanning two segments puts chat and board each in their own segment', () => {
    const rect = (x: number, w: number) => ({ left: x, top: 0, width: w, height: 1000, right: x + w, bottom: 1000, x, y: 0, toJSON: () => ({}) }) as DOMRectReadOnly;
    const ff = formFactorFor({
      w: 1100,
      h: 1000,
      coarse: true,
      segments: { count: 2, axis: 'horizontal', rects: [rect(0, 540), rect(560, 540)], hinge: { start: 540, end: 560 } }
    });
    mountAt(ff, makeFakeStudio());
    expect(document.querySelector('[data-layout="dual-screen"]')).not.toBeNull();
    expect(document.querySelector('[data-segment="0"] [data-pane="chat"]')).not.toBeNull();
    expect(document.querySelector('[data-segment="1"] [data-pane="board"]')).not.toBeNull();
    expect((document.querySelector('[data-hinge]') as HTMLElement).style.width).toBe('20px');
    // The header never straddles the hinge: Back · title · pane switcher end just before it (−6 px flex
    // gap), a spacer covers it, and the rest of the controls sit on the second screen.
    const header = screen.getByRole('banner');
    expect(header).toHaveAttribute('data-header', 'medium');
    const first = header.querySelector('[data-header-segment="0"]') as HTMLElement;
    expect(first.style.width).toBe('534px');
    expect(within(first).getByRole('textbox', { name: 'Comic title' })).toBeInTheDocument();
    expect(within(first).getByRole('radiogroup', { name: 'Panes' })).toBeInTheDocument();
    expect(within(first).queryByRole('button', { name: 'More' })).toBeNull();
    expect((header.querySelector('[data-header-hinge]') as HTMLElement).style.width).toBe('20px');
    expect(within(header).getByRole('button', { name: 'More' })).toBeInTheDocument();
  });

  it('desktop: spend, ⋯ and pane controls in the header; quality lives in the composer (and ⋯), Read on the board', () => {
    mountAt(formFactorFor({ w: 1440, h: 900 }), makeFakeStudio());
    const header = screen.getByRole('banner');
    expect(header).toHaveAttribute('data-header', 'regular');
    expect(within(header).getByRole('button', { name: /^Spent / })).toBeInTheDocument();
    expect(within(header).queryByTitle('Quality')).toBeNull();
    expect(within(header).queryByRole('button', { name: 'Read the comic' })).toBeNull();
    expect(within(header).getByRole('radiogroup', { name: 'Panes' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAttribute('id', 'studio-main');
  });
});

// Declutter DC-1 (PROGRAM3 §3.2 DC-1 and D22; declutter F1–F5; docs/design/clean-and-smooth.md C2: one home per action).
describe('declutter: one home per action in the studio header', () => {
  const undrawn = () => {
    const doc = makeSampleDoc();
    doc.pages = doc.pages.map((p) => ({ ...p, render: { ...p.render, status: 'none' as const, asset: undefined } }));
    return doc;
  };
  const withSavings = () => {
    const doc = makeSampleDoc();
    return {
      ...doc,
      spend: {
        ...doc.spend,
        savedUsd: 0.3,
        entries: [{ id: 'sv1', kind: 'edit', label: 'Moved 3 balloons', usd: 0, at: 1, savedUsd: 0.3 } as never, ...doc.spend.entries]
      }
    };
  };
  /** Everything the header says, word-separated: each text node, plus every label and tooltip inside it. */
  const headerWords = (header: HTMLElement) => {
    const texts: string[] = [];
    const walker = document.createTreeWalker(header, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n.textContent || '');
    const attrs = Array.from(header.querySelectorAll('*')).flatMap((el) => [el.getAttribute('aria-label') || '', el.getAttribute('title') || '']);
    return [...texts, ...attrs].join(' ');
  };

  it('at 1280 with the board visible the header has no Read and no Quality button; the composer chip is quality’s one home', () => {
    mountAt(DESK, makeFakeStudio());
    const header = screen.getByRole('banner');
    expect(pane('board')).not.toHaveAttribute('inert');
    expect(within(header).queryByRole('button', { name: 'Read the comic' })).toBeNull();
    expect(within(header).queryByRole('button', { name: /^Quality/ })).toBeNull();
    expect(within(header).queryByTitle('Quality')).toBeNull();
    expect(header.querySelector('[data-action="read"], [data-action="quality"]')).toBeNull();
    // The same setting is offered once on screen: the composer's chip.
    expect(screen.getAllByRole('button', { name: /^Quality/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /^Quality/ }).closest('header')).toBeNull();
  });

  it('from 1024, quality stays one tap away when the composer chip is out of sight: ⋯ › Quality opens the same panel', () => {
    const studio = makeFakeStudio();
    mountAt(DESK, studio);
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'More' }));
    fireEvent.click(within(screen.getByRole('menu', { name: 'More' })).getByRole('menuitem', { name: /Quality/ }));
    const panel = screen.getByRole('dialog', { name: 'Quality' });
    fireEvent.click(within(panel).getByRole('radio', { name: /Draft/ }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'settings', patch: { quality: 'draft' } }]);
  });

  it('below 1024 the header keeps its icon-only quality chip (the composer chip steps aside there) and ⋯ does not repeat it', () => {
    mountAt(MEDIUM, makeFakeStudio());
    const header = screen.getByRole('banner');
    expect(header).toHaveAttribute('data-header', 'medium');
    expect(within(header).getByRole('button', { name: /^Quality:/ })).toHaveAttribute('data-action', 'quality');
    fireEvent.click(within(header).getByRole('button', { name: 'More' }));
    expect(within(screen.getByRole('menu', { name: 'More' })).queryByRole('menuitem', { name: /Quality/ })).toBeNull();
  });

  it('the quality cut is 1024 (D22): at 1024 no header chip and ⋯ reads "{Tier} · {Model}" with the lock (L0); at 1023 the icon chip does', () => {
    expect(HEADER_QUALITY_CHIP_BELOW).toBe(1024);
    const doc = makeLakeComic();
    const lock = deriveLock(doc);
    expect(lock).toBeTruthy();
    // The same words the header builds (no model name spelled out here: the registry names it).
    const line = `${TIER_PRESETS[doc.settings.quality]?.label} · ${getImageModel(lock!.modelId)?.nickname ?? lock!.modelId}`;
    const escaped = line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // 1024: the regular header, no chip; the ⋯ row is quality's header home, with the lock glyph and the words.
    const wide = mountAt(formFactorFor({ w: 1024, h: 800 }), makeFakeStudio({ doc }));
    const header = screen.getByRole('banner');
    expect(header).toHaveAttribute('data-header', 'regular');
    expect(header.querySelector('[data-action="quality"]')).toBeNull();
    expect(within(header).queryByTitle('Quality')).toBeNull();
    fireEvent.click(within(header).getByRole('button', { name: 'More' }));
    const row = within(screen.getByRole('menu', { name: 'More' })).getByRole('menuitem', { name: /Quality/ });
    expect(row).toHaveTextContent(line);
    expect(row).toHaveAttribute('data-action', 'quality'); // DC-1 wave note 9: the ⋯ row is one home too
    expect(row).toHaveAccessibleName(new RegExp(`${escaped}, used for every picture in this comic`));
    expect(row.querySelectorAll('svg').length).toBeGreaterThanOrEqual(3); // icon, lock, chevron
    wide.unmount();
    // 1023: the medium header's icon chip, named in full, with the lock glyph next to the chevron; ⋯ does not repeat it.
    mountAt(formFactorFor({ w: 1023, h: 800 }), makeFakeStudio({ doc }));
    const narrow = screen.getByRole('banner');
    const chip = within(narrow).getByRole('button', { name: /^Quality:/ });
    expect(chip).toHaveAttribute('data-action', 'quality');
    expect(chip).toHaveAccessibleName(`Quality: ${line}, used for every picture in this comic`);
    expect(chip.querySelectorAll('svg').length).toBeGreaterThanOrEqual(2);
    fireEvent.click(within(narrow).getByRole('button', { name: 'More' }));
    expect(within(screen.getByRole('menu', { name: 'More' })).queryByRole('menuitem', { name: /Quality/ })).toBeNull();
  });

  it('the phone keeps its ⋯ Quality row and no header chip', () => {
    mountAt(PHONE, makeFakeStudio());
    const header = screen.getByRole('banner');
    expect(within(header).queryByRole('button', { name: /^Quality/ })).toBeNull();
    fireEvent.click(within(header).getByRole('button', { name: 'More' }));
    fireEvent.click(within(screen.getByRole('menu', { name: 'More' })).getByRole('menuitem', { name: /Quality/ }));
    expect(screen.getByRole('dialog', { name: 'Quality' })).toBeInTheDocument();
  });

  it('Read shows only while the board is out of sight, and only once a page is drawn (F1, F5)', () => {
    // Board visible (Both): the board's Read tab is the reader.
    const both = mountAt(LAPTOP, makeFakeStudio());
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'Read the comic' })).toBeNull();
    both.unmount();
    // Board hidden, nothing drawn: no dead control in the top bar.
    window.localStorage.setItem('cs.split.mode.expanded', 'chat');
    const empty = mountAt(LAPTOP, makeFakeStudio({ doc: undrawn() }));
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'Read the comic' })).toBeNull();
    empty.unmount();
    // Board hidden, a page drawn: Read is the way back to the reader.
    mountAt(LAPTOP, makeFakeStudio());
    expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Read the comic' })).toHaveTextContent('Read');
  });

  it('the header never says "Saved" for anything but the save state; the savings live in the Spending sheet at every width (F3)', () => {
    for (const ff of [DESK, MEDIUM, PHONE]) {
      const view = mountAt(ff, makeFakeStudio({ doc: withSavings() }));
      const header = screen.getByRole('banner');
      expect(headerWords(header)).not.toMatch(/\bsaved\b/i);
      fireEvent.click(within(header).getByRole('button', { name: /^Spent / }));
      const sheet = screen.getByRole('dialog', { name: 'Spending' });
      expect(within(sheet).getByText('Saved by software')).toBeInTheDocument();
      expect(within(sheet).getByText('Moved 3 balloons')).toBeInTheDocument();
      view.unmount();
    }
  });

  it('a phone on the allowance shows no bare percentage: what the comic used is the Spending row in ⋯; a tablet keeps its pill', () => {
    showUsagePrices(1);
    const doc = makeSampleDoc();
    doc.spend = { ...doc.spend, totalUsd: 0.28 };
    for (const width of [320, 390, 430]) {
      const view = mountAt(formFactorFor({ w: width, h: 844, coarse: true }), makeFakeStudio({ doc }));
      const header = screen.getByRole('banner');
      expect(within(header).queryByRole('button', { name: /^Spent / })).toBeNull();
      // No figure of its own (the usage meter beside it says what its number is: how much is left).
      expect(headerWords(header)).not.toContain('≈');
      fireEvent.click(within(header).getByRole('button', { name: 'More' }));
      const row = within(screen.getByRole('menu', { name: 'More' })).getByRole('menuitem', { name: /^Spending/ });
      expect(row).toHaveTextContent(/% of your usage/);
      expect(row.textContent).not.toContain('$');
      fireEvent.click(row);
      expect(screen.getByRole('dialog', { name: 'Spending' })).toBeInTheDocument();
      view.unmount();
    }
    // 768 px is a tablet's header: the pill stays, with its figure.
    mountAt(formFactorFor({ w: 768, h: 1024, coarse: true }), makeFakeStudio({ doc }));
    const pill = within(screen.getByRole('banner')).getByRole('button', { name: /^Spent / });
    expect(pill).toHaveAttribute('data-wallet', 'pill');
    expect(pill).toHaveTextContent(/%/);
  });

  it('phones: an own key’s wallet joins the flat icon family, never a filled pill between two flat icons (F4)', () => {
    // Its figure ("$0.42") in the family: no border, no fill.
    showDollarPrices();
    const pricedView = mountAt(PHONE, makeFakeStudio());
    const priced = within(screen.getByRole('banner')).getByRole('button', { name: /^Spent / });
    expect(priced).toHaveAttribute('data-wallet', 'flat');
    expect(priced.className).not.toMatch(/(^|\s)border(\s|$)/);
    expect(priced.className).not.toContain('bg-[var(--ds-surface-soft)]');
    pricedView.unmount();
    // Tablets and desktops keep the pill, the header's one status chip.
    mountAt(DESK, makeFakeStudio());
    expect(within(screen.getByRole('banner')).getByRole('button', { name: /^Spent / })).toHaveAttribute('data-wallet', 'pill');
  });
});
