import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicState, Project } from '../types';

vi.mock('./comicstudio/studioApi', () => ({ streamStudio: vi.fn(), fetchCaps: vi.fn(async () => null), peekCaps: vi.fn(() => null) }));
vi.mock('./DataRescue', () => ({ DataRescue: () => <div data-testid="data-rescue" /> }));
vi.mock('./ReadinessChecklist', () => ({ ReadinessChecklist: () => <div data-testid="readiness-checklist" /> }));
vi.mock('./common/SmartImage', () => ({
  SmartImage: ({ src, alt, className }: { src: string; alt: string; className?: string }) => <img src={src} alt={alt} className={className} />
}));
vi.mock('./modals/ProjectInfoModal', () => ({ ProjectInfoModal: () => null }));
vi.mock('../services/supabase', async () => ({ supabase: (await import('../services/projectRows.testkit')).fakeSupabase.client }));

import { ProjectDashboard } from './ProjectDashboard';
import { startForms } from './comicstudio/start/startForms';
import { clearOtherComicIdeaDrafts } from './comicstudio/comicIdeaDraft';
import { START_HELP } from './comicstudio/start/StartComic';
import { originalLook, originalDesign } from './comicstudio/library/originalLooks';
import { addKey, clearAllKeys, recordKeyUsage } from '../services/apiKeys';

const HOUR = 3_600_000;
/** A card's status line as it reads (its parts are kept whole, so it is several elements; no-break spaces read as spaces). */
const statusOf = (el: ParentNode) => el.querySelector('[data-slot="card-status"]')?.textContent?.replace(/\s+/g, ' ');

const studioProject = (id: string, name: string, updatedAt = Date.now() - 2 * HOUR): Project => ({
  id,
  name,
  createdAt: updatedAt - 24 * HOUR,
  updatedAt,
  state: {
    step: 0,
    maxStepReached: 0,
    script: '',
    scenes: [],
    styleVariants: [],
    stylePrompt: '',
    styleCategory: '',
    styleAspectRatio: '2:3',
    imageResolution: '2K',
    characters: [],
    items: [],
    locations: [],
    layoutType: 'grid',
    panels: [],
    studioVersion: 4,
    studioPages: 10,
    studioRendered: 3,
    coverImageUrl: `/assets/comic-sample/${id}.webp`
  } as ComicState
});

const renderDashboard = (projects: Project[], overrides: Partial<React.ComponentProps<typeof ProjectDashboard>> = {}) => {
  const props = {
    projects,
    accountId: 'author-home',
    onCreateProject: vi.fn(),
    onOpenProject: vi.fn(),
    onDeleteProject: vi.fn(),
    onDuplicateProject: vi.fn(),
    onReadProject: vi.fn(),
    onUpdateProject: vi.fn(),
    onMakeProjectPrivate: vi.fn(async () => undefined),
    onNavigate: vi.fn(),
    ...overrides
  };
  const utils = render(<ProjectDashboard {...props} />);
  return { ...utils, props };
};

/** New comic's story box: the person's words. The lines behind its chips are in the saved draft with them. */
const box = () => screen.getByRole('textbox', { name: 'Your story' }) as HTMLTextAreaElement;
const noBox = () => expect(screen.queryByRole('textbox', { name: 'Your story' })).toBeNull();
const idea = (): string => {
  fireEvent(window, new Event('pagehide'));
  return JSON.parse(sessionStorage.getItem('comicstudio.new-idea.author-home') ?? '{"idea":""}').idea;
};

const brand = () => screen.getAllByRole('button', { name: 'DreamStream Comic Studio, home' })[0];
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  // jsdom has no ResizeObserver; the cards' ⋯ menu measures with it.
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  sessionStorage.clear();
  localStorage.clear();
  clearAllKeys();
  clearOtherComicIdeaDrafts('author-home');
});

// As on the page once it has settled: the start forms are here before New comic is pressed.
beforeAll(startForms.fetch, 120_000);

describe('ProjectDashboard in Comic Studio: the brand opens your comics', () => {
  it('appends the selected public format to an existing private idea without creating or sending', () => {
    sessionStorage.setItem('comicstudio.new-idea.author-home', JSON.stringify({ name: 'My train story', idea: 'My mother drove a train.' }));
    const { props } = renderDashboard([], { comicWorkspace: true, openNewComic: true, initialLookBrief: 'Use a landscape woodcut format.' });
    expect(box()).toHaveValue('My mother drove a train.\n\nUse a landscape woodcut format.');
    expect(props.onCreateProject).not.toHaveBeenCalled();
    fireEvent.change(box(), { target: { value: 'My own version' } });
    expect(box()).toHaveValue('My own version');
  });

  it('a second "Start a comic like this" replaces the first look’s Format and Art direction lines, never stacks them', () => {
    const harbor = originalLook('DSOriginalWest001')!.brief;
    const manga = originalLook('DSOriginalMarg001')!.brief;
    sessionStorage.setItem('comicstudio.new-idea.author-home', JSON.stringify({ name: 'Keeper', idea: 'A lighthouse keeper finds a map.' }));
    const first = renderDashboard([], { comicWorkspace: true, openNewComic: true, initialLookBrief: harbor });
    expect(idea()).toBe(`A lighthouse keeper finds a map.\n\n${harbor}`);
    // Back to the Library, then another look's "Start a comic like this".
    first.rerender(<ProjectDashboard {...first.props} openNewComic={false} initialLookBrief={undefined} />);
    first.rerender(<ProjectDashboard {...first.props} openNewComic initialLookBrief={manga} />);
    expect(idea()).toBe(`A lighthouse keeper finds a map.\n\n${manga}`);
    expect(idea().match(/^Format:/gm)).toHaveLength(1);
    expect(idea().match(/^Art direction:/gm)).toHaveLength(1);
    // The same look again changes nothing.
    first.rerender(<ProjectDashboard {...first.props} openNewComic={false} initialLookBrief={undefined} />);
    first.rerender(<ProjectDashboard {...first.props} openNewComic initialLookBrief={manga} />);
    expect(idea()).toBe(`A lighthouse keeper finds a map.\n\n${manga}`);
    expect(first.props.onCreateProject).not.toHaveBeenCalled();
  });

  it('"Use this page design" after "Start a comic like this" keeps one Format and adds the Design, Layout and Page shape lines (LAY-5)', () => {
    const look = originalLook('DSOriginalWest001')!.brief;
    const design = originalDesign('DSOriginalWest001')!.brief;
    expect(design.split('\n').slice(1)).toEqual(['Design: glass-hills', 'Layout: cinematic', 'Page shape: 16:9']);
    sessionStorage.setItem('comicstudio.new-idea.author-home', JSON.stringify({ name: 'Riders', idea: 'Two riders cross the hills.' }));
    const first = renderDashboard([], { comicWorkspace: true, openNewComic: true, initialLookBrief: look });
    first.rerender(<ProjectDashboard {...first.props} openNewComic={false} initialLookBrief={undefined} />);
    first.rerender(<ProjectDashboard {...first.props} openNewComic initialLookBrief={design} />);
    expect(idea().startsWith('Two riders cross the hills.')).toBe(true);
    for (const label of ['Format', 'Art direction', 'Design', 'Layout', 'Page shape']) expect(idea().match(new RegExp(`^${label}:`, 'gm')), label).toHaveLength(1);
    expect(first.props.onCreateProject).not.toHaveBeenCalled();
  });

  // ios2-media: a Studio path's words (services/studioPaths.ts) fill New comic: they go first, the words already there are
  // kept under them, a look's lines then replace theirs, and nothing is created or sent.
  it('a Studio path’s idea goes first, keeps the draft under it, and a look’s lines replace the path’s own', () => {
    sessionStorage.setItem('comicstudio.new-idea.author-home', JSON.stringify({ name: 'Keeper', idea: 'Half an idea of my own.' }));
    const look = originalLook('DSOriginalWest001')!.brief;
    const pathWords = 'A lighthouse keeper finds a map.\n\nArt direction: Noir ink. Heavy blacks.';
    const { props } = renderDashboard([], { comicWorkspace: true, openNewComic: true, initialIdea: pathWords, initialLookBrief: look });
    const now = idea();
    expect(now.startsWith('A lighthouse keeper finds a map.')).toBe(true);
    expect(now).toContain('Half an idea of my own.');
    expect(now.indexOf('A lighthouse keeper')).toBeLessThan(now.indexOf('Half an idea of my own.'));
    // One Art direction line: the look's, never the path's beside it.
    expect(now.match(/^Art direction:/gm)).toHaveLength(1);
    expect(now).not.toContain('Art direction: Noir ink. Heavy blacks.');
    expect(now.match(/^Format:/gm)).toHaveLength(1);
    expect(props.onCreateProject).not.toHaveBeenCalled();
  });

  it('the same path opened twice does not stack its words', () => {
    sessionStorage.setItem('comicstudio.new-idea.author-home', JSON.stringify({ name: '', idea: 'A fox who paints.' }));
    const first = renderDashboard([], { comicWorkspace: true, openNewComic: true, initialIdea: 'A fox who paints.' });
    expect(idea()).toBe('A fox who paints.');
    first.rerender(<ProjectDashboard {...first.props} openNewComic={false} initialIdea={undefined} />);
    first.rerender(<ProjectDashboard {...first.props} openNewComic initialIdea="A fox who paints." />);
    expect(idea()).toBe('A fox who paints.');
  });

  it('from the idea form, the brand shows My comics when comics exist and never leaves for the landing', () => {
    const { props } = renderDashboard([studioProject('a', 'Harbour Lights')], { comicWorkspace: true, openNewComic: true });
    expect(box()).toBeInTheDocument();
    fireEvent.click(brand());
    expect(props.onNavigate).not.toHaveBeenCalledWith('home');
    expect(props.onNavigate).not.toHaveBeenCalled();
    noBox();
    expect(screen.getByRole('heading', { level: 1, name: 'My comics' })).toBeInTheDocument();
  });

  it('the studio menu’s Comic Studio, pressed on New comic, shows the list and keeps the words typed', () => {
    const { props, rerender } = renderDashboard([studioProject('a', 'Harbour Lights')], { openNewComic: true, listAsked: 0 });
    fireEvent.change(box(), { target: { value: 'A lighthouse keeper finds a map.' } });
    rerender(<ProjectDashboard {...props} openNewComic={false} listAsked={1} />);
    noBox();
    fireEvent.click(screen.getAllByRole('button', { name: 'New comic' })[0]);
    expect(box()).toHaveValue('A lighthouse keeper finds a map.');
  });

  it('the same press while a comic is being created keeps the form, so its error is seen', async () => {
    let fail!: (error: Error) => void;
    const onCreateProject = vi.fn(() => new Promise<void>((_resolve, reject) => { fail = reject; }));
    const { props, rerender } = renderDashboard([studioProject('a', 'Harbour Lights')], { openNewComic: true, listAsked: 0, onCreateProject });
    fireEvent.change(box(), { target: { value: 'A lighthouse keeper finds a map.' } });
    fireEvent.click(screen.getByRole('button', { name: /Make my comic/ }));
    rerender(<ProjectDashboard {...props} openNewComic={false} listAsked={1} />);
    await act(async () => fail(new Error('offline')));
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't create your comic.");
    expect(box()).toHaveValue('A lighthouse keeper finds a map.');
  });

  it('with no comics, the brand shows the idea form', () => {
    const { props } = renderDashboard([], { comicWorkspace: true });
    fireEvent.click(brand());
    expect(box()).toBeInTheDocument();
    expect(props.onNavigate).not.toHaveBeenCalled();
  });

  it('opens standalone images from the creator navigation without starting a comic', () => {
    const { props } = renderDashboard([studioProject('a', 'Harbour Lights')], { comicWorkspace: true });
    fireEvent.click(screen.getByRole('button', { name: 'Images' }));
    expect(props.onNavigate).toHaveBeenCalledWith('images');
    expect(props.onCreateProject).not.toHaveBeenCalled();
  });

  it('from My comics, the brand stays on My comics', () => {
    const { props } = renderDashboard([studioProject('a', 'Harbour Lights')], { comicWorkspace: true });
    expect(screen.getByRole('heading', { level: 1, name: 'My comics' })).toBeInTheDocument();
    fireEvent.click(brand());
    expect(screen.getByRole('heading', { level: 1, name: 'My comics' })).toBeInTheDocument();
    expect(props.onNavigate).not.toHaveBeenCalled();
  });

  it('while the list is still loading, the brand waits for it before choosing the idea form', () => {
    const first = renderDashboard([], { comicWorkspace: true, projectsLoaded: false, openNewComic: true });
    fireEvent.click(brand());
    noBox();
    first.rerender(<ProjectDashboard {...first.props} projects={[studioProject('a', 'Harbour Lights')]} projectsLoaded />);
    expect(screen.getByRole('heading', { level: 1, name: 'My comics' })).toBeInTheDocument();
    noBox();
  });

  it('does nothing while a create runs: New comic keeps its place and then shows the create error', async () => {
    let fail!: (error: Error) => void;
    const onCreateProject = vi.fn(() => new Promise<void>((_resolve, reject) => { fail = reject; }));
    renderDashboard([studioProject('a', 'Harbour Lights')], { comicWorkspace: true, openNewComic: true, onCreateProject });
    fireEvent.change(box(), { target: { value: 'A lighthouse keeper finds a map.' } });
    fireEvent.click(screen.getByRole('button', { name: /Make my comic/ }));
    expect(onCreateProject).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Getting your book ready…' })).toBeInTheDocument();
    fireEvent.click(brand());
    expect(box()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Getting your book ready…' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'My comics' })).toBeNull();
    await act(async () => fail(new Error('offline')));
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't create your comic.");
    expect(box()).toHaveValue('A lighthouse keeper finds a map.');
  });
});

describe('My comics on the way back to it', () => {
  const shelf = Array.from({ length: 6 }, (_, i) => studioProject(`p${i}`, `Harbour ${i + 1}`, Date.now() - (i + 1) * HOUR));

  it('has the search and the scroll it was left with; opened from a menu it starts fresh', async () => {
    const first = renderDashboard(shelf, { comicWorkspace: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Search comics' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search comics' }), { target: { value: 'harbour' } });
    const scroller = first.container.querySelector('main')!;
    scroller.style.overflowY = 'auto';
    scroller.scrollTop = 640;
    first.unmount();

    const host = document.body.appendChild(document.createElement('div'));
    host.style.overflowY = 'auto';
    const back = render(<ProjectDashboard {...first.props} comingBack={() => true} />, { container: host });
    expect(screen.getByRole('textbox', { name: 'Search comics' })).toHaveValue('harbour');
    await vi.waitFor(() => expect(host.scrollTop).toBe(640));
    back.unmount();

    renderDashboard(shelf, { comicWorkspace: true, comingBack: () => false });
    expect(screen.queryByRole('textbox', { name: 'Search comics' })).toBeNull();
  });
});

describe('Coming back from a comic', () => {
  const shelf = Array.from({ length: 4 }, (_, i) => studioProject(`p${i}`, `Harbour ${i + 1}`, Date.now() - (i + 1) * HOUR));

  it.each([
    ['a card in the list', 'Harbour 3', (name: string) => within(screen.getByRole('heading', { level: 3, name }).closest('article')!).getAllByRole('button')[0]],
    ['the Continue card', 'Harbour 1', () => screen.getByTestId('continue-card')]
  ])('puts the focus on %s it was opened from', async (_what, name, card) => {
    const first = renderDashboard(shelf, { comicWorkspace: true });
    await screen.findByRole('heading', { level: 3, name: 'Harbour 3' });
    fireEvent.click(card(name));
    first.unmount();
    (document.activeElement as HTMLElement | null)?.blur();
    render(<ProjectDashboard {...first.props} comingBack={() => true} />);
    const id = shelf.find((p) => p.name === name)!.id;
    await vi.waitFor(() => expect(document.activeElement?.closest<HTMLElement>('[data-comic]')?.dataset.comic).toBe(id));
    expect(document.activeElement).toHaveTextContent(name);
  });
});

it('one comic has nothing to find, sort or collect: no tools row beside the docked side panel; two have one', async () => {
  const one = renderDashboard([studioProject('a', 'Harbour Lights')], { comicWorkspace: true });
  expect(await screen.findByRole('region', { name: 'Continue Harbour Lights' })).toBeInTheDocument();
  expect(document.querySelector('[data-comics-toolbar]')).toBeNull();
  one.unmount();
  renderDashboard([studioProject('a', 'Harbour Lights'), studioProject('b', 'Salt Road')], { comicWorkspace: true });
  expect(document.querySelector('[data-comics-toolbar]')).not.toBeNull();
  expect(screen.getByRole('button', { name: 'New collection' })).toBeInTheDocument();
});

describe('ProjectDashboard in Comic Studio: Continue, and no setup box', () => {
  it('does not mount the setup checklist in Comic Studio, and still does on the main dashboard', () => {
    const studio = renderDashboard([studioProject('a', 'Harbour Lights')], { comicWorkspace: true });
    expect(screen.queryByTestId('readiness-checklist')).toBeNull();
    expect(screen.getByTestId('data-rescue')).toBeInTheDocument();
    studio.unmount();
    renderDashboard([studioProject('a', 'Harbour Lights')]);
    expect(screen.getByTestId('readiness-checklist')).toBeInTheDocument();
    expect(screen.getByTestId('data-rescue')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: /^Continue/ })).toBeNull();
  });

  it('shows one Continue card for the newest studio comic, above the grid', async () => {
    const { props } = renderDashboard(
      [studioProject('older', 'Older Tale', Date.now() - 30 * HOUR), studioProject('newest', 'Harbour Lights', Date.now() - 2 * HOUR)],
      { comicWorkspace: true }
    );
    const card = screen.getByRole('region', { name: 'Continue Harbour Lights' });
    expect(screen.getAllByRole('region', { name: /^Continue/ })).toHaveLength(1);
    // The grid holds its place while the stage read answers (here it fails: another account), then shows the cards.
    const grid = (await screen.findAllByRole('heading', { level: 3, name: 'Older Tale' }))[0];
    expect(card.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: /^Continue/ }));
    expect(props.onOpenProject).toHaveBeenCalledExactlyOnceWith('newest');
    fireEvent.click(within(card).getByRole('button', { name: /Read/ }));
    expect(props.onReadProject).toHaveBeenCalledExactlyOnceWith('newest');
  });

  it('lists the Continue comic once: its card has the menu and the rename, and it joins the grid again in a search', async () => {
    const { props } = renderDashboard(
      [studioProject('newest', 'Harbour Lights', Date.now() - 2 * HOUR), studioProject('older', 'Older Tale', Date.now() - 30 * HOUR)],
      { comicWorkspace: true }
    );
    const card = screen.getByRole('region', { name: 'Continue Harbour Lights' });
    const grid = await screen.findByRole('list', { name: 'Your comics' });
    expect(within(grid).getAllByRole('article').map((a) => a.getAttribute('aria-label') ?? within(a).getByRole('heading').textContent)).toHaveLength(1);
    expect(within(grid).queryByRole('heading', { name: 'Harbour Lights' })).toBeNull();

    const more = within(card).getByRole('button', { name: 'More for Harbour Lights' });
    more.focus();
    fireEvent.keyDown(more, { key: 'Enter' });
    await flush();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    await flush();
    const input = within(card).getByRole('textbox', { name: 'Comic title' });
    fireEvent.change(input, { target: { value: 'Harbour Nights' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(props.onUpdateProject).toHaveBeenCalledExactlyOnceWith('newest', { name: 'Harbour Nights' });
    expect(props.onOpenProject).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Search comics' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search comics' }), { target: { value: 'harbour' } });
    expect(within(screen.getByRole('list', { name: 'Your comics' })).getByRole('heading', { name: 'Harbour Lights' })).toBeInTheDocument();
  });

  it('shows no Continue card when nothing was edited in the last 14 days, or while the idea form is open', () => {
    const stale = renderDashboard([studioProject('old', 'Older Tale', Date.now() - 20 * 24 * HOUR)], { comicWorkspace: true });
    expect(screen.queryByRole('region', { name: /^Continue/ })).toBeNull();
    stale.unmount();
    renderDashboard([studioProject('a', 'Harbour Lights')], { comicWorkspace: true, openNewComic: true });
    expect(screen.queryByRole('region', { name: /^Continue/ })).toBeNull();
  });

  it('adds one quiet line when the member’s own key is over its limit, and Manage keys opens the API keys settings', () => {
    addKey({ provider: 'openrouter', key: 'test-key-not-real', limitUsd: 5 });
    recordKeyUsage('openrouter', 5);
    const { props } = renderDashboard([studioProject('a', 'Harbour Lights')], { comicWorkspace: true });
    expect(screen.getByText('Your OpenRouter key reached its monthly limit.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Manage keys' }));
    expect(props.onNavigate).toHaveBeenCalledExactlyOnceWith('settings', 'settings');
  });

  it('keeps the frame’s New comic as the only fill on My comics', () => {
    const { container } = renderDashboard([studioProject('a', 'Harbour Lights')], { comicWorkspace: true });
    const card = screen.getByRole('region', { name: 'Continue Harbour Lights' });
    // The frame's own fills: the side panel marks its New comic fill (only on My comics, panelStyles.ts PANEL_FILL). The rest
    // of the app marks a fill with the class or the variant.
    const FILLS = '.comics-primary-action, [data-variant="create"], [data-panel-fill]';
    const fills = container.querySelectorAll(FILLS);
    expect(fills).toHaveLength(1);
    expect(fills[0]).toHaveAccessibleName('New comic');
    expect(card.contains(fills[0])).toBe(false);
    expect(card.querySelector(`${FILLS}, [data-variant="default"]`)).toBeNull();
  });

  it('starts the page outline at the h1 "My comics"; then the tools row, the Continue card and the key line', () => {
    addKey({ provider: 'openrouter', key: 'test-key-not-real', limitUsd: 5 });
    recordKeyUsage('openrouter', 5);
    renderDashboard([studioProject('a', 'Harbour Lights'), studioProject('b', 'Older Tale', Date.now() - 30 * HOUR)], { comicWorkspace: true });
    const h1 = screen.getByRole('heading', { level: 1, name: 'My comics' });
    expect(screen.getAllByRole('heading')[0]).toBe(h1);
    const card = screen.getByRole('region', { name: 'Continue Harbour Lights' });
    const line = screen.getByText('Your OpenRouter key reached its monthly limit.');
    const search = screen.getByRole('button', { name: 'Search comics' });
    expect(h1.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(search.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The frame's bar shows the page's name, so the heading is for the page's outline only.
    expect(h1).toHaveClass('sr-only');
  });

  it('keeps the Continue comic when another comic is starred, which stamps its updatedAt', async () => {
    // As useProjectManager.updateProject: every change, a star included, sets updatedAt to now.
    function Live({ initial }: { initial: Project[] }) {
      const [projects, setProjects] = React.useState(initial);
      const onUpdateProject = (id: string, updates: Partial<Project> | ((prev: Project) => Partial<Project>)) =>
        setProjects((prev) => prev.map((p) => (p.id !== id ? p : { ...p, ...(typeof updates === 'function' ? updates(p) : updates), updatedAt: Date.now() })));
      return (
        <ProjectDashboard projects={projects} accountId="author-home" comicWorkspace onCreateProject={vi.fn()} onOpenProject={vi.fn()}
          onDeleteProject={vi.fn()} onDuplicateProject={vi.fn()} onReadProject={vi.fn()} onUpdateProject={onUpdateProject} onMakeProjectPrivate={vi.fn(async () => undefined)} onNavigate={vi.fn()} />
      );
    }
    render(<Live initial={[studioProject('older', 'Older Tale', Date.now() - 30 * HOUR), studioProject('newest', 'Harbour Lights', Date.now() - 2 * HOUR)]} />);
    expect(screen.getByRole('region', { name: 'Continue Harbour Lights' })).toBeInTheDocument();
    const olderCard = (await screen.findByRole('heading', { level: 3, name: 'Older Tale' })).closest('article') as HTMLElement;
    const more = within(olderCard).getByRole('button', { name: 'More for Older Tale' });
    more.focus();
    fireEvent.keyDown(more, { key: 'Enter' });
    await flush();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark as featured' }));
    await flush();
    expect(within(olderCard).getByRole('img', { name: 'Featured' })).toBeInTheDocument();
    const card = screen.getByRole('region', { name: 'Continue Harbour Lights' });
    expect(statusOf(card)).toBe('3 of 10 pages drawn · edited 2 hours ago');
    expect(screen.getAllByRole('region', { name: /^Continue/ })).toHaveLength(1);
  });

  it('keeps the Continue comic through a rename of another comic, shows its own rename, and picks again when it is deleted', () => {
    const older = studioProject('older', 'Older Tale', Date.now() - 30 * HOUR);
    const newest = studioProject('newest', 'Harbour Lights', Date.now() - 2 * HOUR);
    const view = renderDashboard([older, newest], { comicWorkspace: true });
    const olderRenamed = { ...older, name: 'Older Tale, renamed', updatedAt: Date.now() };
    view.rerender(<ProjectDashboard {...view.props} projects={[olderRenamed, newest]} />);
    expect(screen.getByRole('region', { name: 'Continue Harbour Lights' })).toBeInTheDocument();
    view.rerender(<ProjectDashboard {...view.props} projects={[olderRenamed, { ...newest, name: 'Harbour Lights II' }]} />);
    expect(screen.getByRole('region', { name: 'Continue Harbour Lights II' })).toBeInTheDocument();
    view.rerender(<ProjectDashboard {...view.props} projects={[olderRenamed]} />);
    expect(screen.getByRole('region', { name: 'Continue Older Tale, renamed' })).toBeInTheDocument();
  });

  it('keeps the card while the list reloads, and picks again once it has loaded', () => {
    const older = studioProject('older', 'Older Tale', Date.now() - 30 * HOUR);
    const newest = studioProject('newest', 'Harbour Lights', Date.now() - 2 * HOUR);
    const view = renderDashboard([older, newest], { comicWorkspace: true });
    // Edited on another device: the reload brings the newer row.
    const editedElsewhere = { ...older, updatedAt: Date.now() - 60_000 };
    view.rerender(<ProjectDashboard {...view.props} projects={[editedElsewhere, newest]} projectsLoaded={false} />);
    expect(screen.getByRole('region', { name: 'Continue Harbour Lights' })).toBeInTheDocument();
    view.rerender(<ProjectDashboard {...view.props} projects={[editedElsewhere, newest]} projectsLoaded />);
    expect(screen.getByRole('region', { name: 'Continue Older Tale' })).toBeInTheDocument();
  });

  it('Make my comic says what happens next, and that nothing is drawn yet', () => {
    renderDashboard([], { comicWorkspace: true });
    expect(screen.getByRole('button', { name: /Make my comic/ })).toHaveAccessibleDescription(START_HELP);
  });
});
