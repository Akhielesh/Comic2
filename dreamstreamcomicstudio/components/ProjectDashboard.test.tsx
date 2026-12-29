import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicState, Project } from '../types';

const studioApi = vi.hoisted(() => ({
  streamStudio: vi.fn(),
  fetchCaps: vi.fn(async (_id: string): Promise<unknown> => null),
  // What this page session already read: null (known, none) unless a test says the caps are still on their way.
  peekCaps: vi.fn((_id: string): unknown => null)
}));

vi.mock('./comicstudio/studioApi', () => ({ streamStudio: studioApi.streamStudio, fetchCaps: studioApi.fetchCaps, peekCaps: studioApi.peekCaps }));
// The drawings tray's preparation (no canvas in jsdom): a drawing is ready as it came.
vi.mock('./comicstudio/refs/downscale', async (importOriginal) => {
  const real = await importOriginal<typeof import('./comicstudio/refs/downscale')>();
  return {
    ...real,
    quickReject: async () => null,
    prepareImageFile: async (f: File) => ({ blob: f, mimeType: f.type, w: 1200, h: 900, hash: `h-${f.name}`, name: f.name, bytes: f.size, sourceBytes: f.size })
  };
});
vi.mock('./DataRescue', () => ({ DataRescue: () => null }));
vi.mock('./ReadinessChecklist', () => ({ ReadinessChecklist: () => null }));
vi.mock('./common/SmartImage', () => ({
  SmartImage: ({ src, alt, className }: { src: string; alt: string; className?: string }) => <img src={src} alt={alt} className={className} />
}));
vi.mock('./modals/ProjectInfoModal', () => ({ ProjectInfoModal: () => null }));
vi.mock('../services/supabase', async () => ({ supabase: (await import('../services/projectRows.testkit')).fakeSupabase.client, isStoredSession: () => true }));

import { ProjectDashboard, syncStudioTitle } from './ProjectDashboard';
import { startForms } from './comicstudio/start/startForms';
import { fakeSupabase } from '../services/projectRows.testkit';
import { loadProjects } from '../services/db';
import { clearOtherComicIdeaDrafts } from './comicstudio/comicIdeaDraft';
import { FormFactorProvider, formFactorFor } from './comicstudio/mobile/useFormFactor';
import { resetAnnouncer } from './ds';

const baseState = (): ComicState => ({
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
  panels: []
});

const NOW = Date.UTC(2026, 9, 21);

const studioProject = (patch: Record<string, unknown> = {}): Project => ({
  id: 'studio-1',
  name: 'Spice Market',
  createdAt: NOW,
  updatedAt: NOW,
  state: {
    ...baseState(),
    studioVersion: 4,
    studioPages: 6,
    studioRendered: 2,
    coverImageId: 'u/user/p/studio-1/img/page1.webp',
    coverImageUrl: 'https://cdn.example/page1.webp',
    ...patch
  } as ComicState
});

const classicProject = (): Project => ({
  id: 'classic-1',
  name: 'Old Wizard Comic',
  createdAt: NOW - 1000,
  updatedAt: NOW - 1000,
  state: { ...baseState(), pipelineMode: 'classic' }
});

const renderDashboard = (projects: Project[], overrides: Partial<React.ComponentProps<typeof ProjectDashboard>> = {}) => {
  const props = {
    projects,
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

/** Enough comics for the full search and filter bar. */
const shelf = (count: number, first: Project[] = []): Project[] => [
  ...first,
  ...Array.from({ length: count - first.length }, (_, i) => ({ ...classicProject(), id: `shelf-${i}`, name: `Shelf comic ${i + 1}`, updatedAt: NOW - 5000 - i }))
];

/** The card that holds a project's title. */
/** A card's status line as it reads (its parts are kept whole, so it is several elements; no-break spaces read as spaces). */
const statusOf = (el: ParentNode) => el.querySelector('[data-slot="card-status"]')?.textContent?.replace(/\s+/g, ' ');
const cardFor = (name: string): HTMLElement => {
  const title = screen.getByRole('heading', { name });
  const card = title.closest('article') as HTMLElement | null;
  if (!card) throw new Error(`card for ${name} not found`);
  return card;
};

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
/** Opens a card's ⋯ menu from the keyboard (Radix opens it on Enter) and returns it. */
const openCardMenu = async (name: string): Promise<HTMLElement> => {
  const trigger = within(cardFor(name)).getByRole('button', { name: `More for ${name}` });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  await flush();
  return screen.getByRole('menu');
};
const chooseFromMenu = async (name: string, item: string | RegExp) => {
  fireEvent.click(within(await openCardMenu(name)).getByRole('menuitem', { name: item }));
  await flush();
};

// As on the page once it has settled: New comic is here before its button is pressed.
beforeAll(startForms.fetch, 120_000);

beforeEach(() => {
  // jsdom has no ResizeObserver; the cards' ⋯ menu measures with it.
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  sessionStorage.clear();
  clearOtherComicIdeaDrafts('author-a');
  studioApi.streamStudio.mockReset();
  studioApi.streamStudio.mockResolvedValue(undefined);
  studioApi.fetchCaps.mockReset();
  studioApi.fetchCaps.mockResolvedValue(null);
  studioApi.peekCaps.mockReset();
  studioApi.peekCaps.mockReturnValue(null);
});

/** New comic's story box and its one button. */
const story = () => screen.getByRole('textbox', { name: 'Your story' }) as HTMLTextAreaElement;
const noStory = () => expect(screen.queryByRole('textbox', { name: 'Your story' })).toBeNull();
const makeIt = () => screen.getByRole('button', { name: /Make my comic/ });
const otherWay = async (name: string) => {
  fireEvent.keyDown(screen.getByRole('button', { name: 'Other ways' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${name}`) }));
};

describe('Comic Studio new comic', () => {
  const options = { comicWorkspace: true, accountId: 'author-a', openNewComic: true };
  it('adds a story idea under the words already there and waits for the author to start', () => {
    const { props } = renderDashboard([], options);
    const idea = screen.getByRole('button', { name: 'The night tram' });
    fireEvent.click(idea);
    expect(story().value).toContain('A night tram stops');
    expect(story()).toHaveFocus();
    fireEvent.change(story(), { target: { value: 'Keep this opening.' } });
    fireEvent.click(idea);
    expect(story().value).toContain('Keep this opening.\n\nA night tram stops');
    expect(props.onCreateProject).not.toHaveBeenCalled();
    expect(studioApi.streamStudio).not.toHaveBeenCalled();
  });

  it('waits for the listing before choosing an empty-author entry', () => {
    const first = renderDashboard([], { comicWorkspace: true, projectsLoaded: false, accountId: 'author-a' });
    noStory();
    first.rerender(<ProjectDashboard {...first.props} projects={[studioProject()]} projectsLoaded />);
    expect(screen.getByRole('heading', { name: 'My comics' })).toBeVisible();
    noStory();
    first.unmount();
    const empty = renderDashboard([], { comicWorkspace: true, projectsLoaded: false, accountId: 'author-a' });
    empty.rerender(<ProjectDashboard {...empty.props} projectsLoaded />);
    expect(story()).toBeVisible();
  });

  it('is one screen for everyone: no Simple or Full switch, whatever the caps say or while they load', async () => {
    studioApi.peekCaps.mockReturnValue(undefined);
    for (const caps of [new Promise(() => {}), Promise.resolve(null), Promise.resolve({ simple: false }), Promise.resolve({ simple: true, youngCreator: true })]) {
      studioApi.fetchCaps.mockReturnValue(caps as Promise<unknown>);
      const { unmount } = renderDashboard([], options);
      await flush();
      expect(screen.getByRole('heading', { level: 1, name: 'What’s your story?' })).toBeInTheDocument();
      expect(screen.queryByRole('radiogroup', { name: 'How to start' })).toBeNull();
      expect(screen.queryByRole('button', { name: /Draft it for me|Work step by step/ })).toBeNull();
      unmount();
    }
  });

  it('the main site opens the same screen, with a way back to My comics', () => {
    renderDashboard([studioProject()], { accountId: 'author-a' });
    fireEvent.click(screen.getAllByRole('button', { name: /New comic/ })[0]);
    expect(story()).toBeVisible();
    fireEvent.change(story(), { target: { value: 'A later idea' } });
    fireEvent.click(screen.getByRole('button', { name: 'My comics' }));
    noStory();
    expect(screen.getByRole('heading', { level: 1, name: 'My comics' })).toBeVisible();
    fireEvent.click(screen.getAllByRole('button', { name: /New comic/ })[0]);
    expect(story()).toHaveValue('A later idea');
  });

  it('makes nothing until Make my comic, then one comic, and the next New comic is empty', async () => {
    let resolve!: () => void;
    const onCreateProject = vi.fn(() => new Promise<void>((done) => { resolve = done; }));
    renderDashboard([studioProject()], { ...options, onCreateProject });
    expect(makeIt()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Comic name'), { target: { value: ' Observatory ' } });
    fireEvent.change(story(), { target: { value: 'A botanist finds a garden on the moon.' } });
    expect(onCreateProject).not.toHaveBeenCalled();
    fireEvent.click(makeIt());
    fireEvent.click(screen.getByRole('button', { name: 'Getting your book ready…' }));
    expect(onCreateProject).toHaveBeenCalledExactlyOnceWith('Observatory', 'studio', 'A botanist finds a garden on the moon.', undefined, 'simple', []);
    await act(async () => resolve());
    expect(studioApi.streamStudio).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'New comic' }));
    expect(story()).toHaveValue('');
  });

  it('keeps the idea and the title after a failed create, then Try again makes it', async () => {
    const onCreateProject = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    renderDashboard([], { ...options, onCreateProject });
    fireEvent.change(screen.getByLabelText('Comic name'), { target: { value: 'Keep my name' } });
    fireEvent.change(story(), { target: { value: 'Keep my script' } });
    fireEvent.keyDown(story(), { key: 'Enter', ctrlKey: true });
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't create your comic");
    expect(story()).toHaveValue('Keep my script');
    expect(screen.getByLabelText('Comic name')).toHaveValue('Keep my name');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onCreateProject).toHaveBeenCalledTimes(2));
    expect(onCreateProject.mock.calls[1]).toEqual(onCreateProject.mock.calls[0]);
  });

  it('restores an account-scoped entry after recent navigation and reload without serializing on each change', () => {
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem');
    const first = renderDashboard([studioProject()], options);
    const script = 'A long scene. '.repeat(12000);
    fireEvent.change(story(), { target: { value: script } });
    expect(storageWrite).not.toHaveBeenCalledWith(expect.stringContaining('comicstudio.new-idea.'), expect.anything());
    fireEvent.click(screen.getByRole('link', { name: /^Spice Market/ }));
    expect(first.props.onOpenProject).toHaveBeenCalledWith('studio-1');
    first.unmount();
    const second = renderDashboard([studioProject()], options);
    expect(story()).toHaveValue(script.trim());
    fireEvent.click(screen.getByRole('button', { name: 'Back to My comics' }));
    fireEvent.click(screen.getByRole('button', { name: 'New comic' }));
    expect(story()).toHaveValue(script.trim());
    fireEvent(window, new Event('pagehide'));
    expect(JSON.parse(sessionStorage.getItem('comicstudio.new-idea.author-a')!).idea.trim()).toBe(script.trim());
    // Identity changes purge prior text, including a late cleanup from the old view.
    clearOtherComicIdeaDrafts('author-b');
    second.unmount();
    expect(sessionStorage.getItem('comicstudio.new-idea.author-a')).toBeNull();
    renderDashboard([], { ...options, accountId: 'author-b' });
    expect(story()).toHaveValue('');
  });

  it('blank pages and the classic editor are explicit and leave the unfinished entry available', async () => {
    const { props } = renderDashboard([], options);
    fireEvent.change(story(), { target: { value: 'An idea for later' } });
    await otherWay('Blank pages');
    await waitFor(() => expect(props.onCreateProject).toHaveBeenCalledExactlyOnceWith('', 'studio'));
    fireEvent.click(screen.getByRole('button', { name: 'New comic' }));
    expect(story()).toHaveValue('An idea for later');
    fireEvent.change(screen.getByLabelText('Comic name'), { target: { value: 'Classic title' } });
    await otherWay('Classic editor');
    await waitFor(() => expect(props.onCreateProject).toHaveBeenLastCalledWith('Classic title', 'classic'));
    expect(props.onCreateProject).toHaveBeenCalledTimes(2);
  });

  it('brings the ready drawings along with the first message', async () => {
    const { props } = renderDashboard([], options);
    fireEvent.change(story(), { target: { value: 'A lighthouse keeper' } });
    const input = document.querySelector<HTMLInputElement>('[data-drawing-input="pick"]')!;
    Object.defineProperty(input, 'files', { value: ['a.png', 'b.png'].map((n) => new File([n], n, { type: 'image/png' })), configurable: true });
    fireEvent.change(input);
    await waitFor(() => expect(screen.getAllByText('Ready')).toHaveLength(2));
    fireEvent.click(makeIt());
    await waitFor(() => expect(props.onCreateProject).toHaveBeenCalledOnce());
    const [, , idea, creationId, start, drawings] = vi.mocked(props.onCreateProject).mock.calls[0] as unknown[];
    expect([idea, creationId, start]).toEqual(['A lighthouse keeper', undefined, 'simple']);
    expect((drawings as { name: string }[]).map((d) => d.name)).toEqual(['a.png', 'b.png']);
  });

  it('My comics alone reads no caps (only New comic asks)', async () => {
    renderDashboard([studioProject()], { comicWorkspace: true, accountId: 'author-a' });
    await flush();
    expect(studioApi.fetchCaps).not.toHaveBeenCalled();
  });

  it('uses a keyboard-accessible phone drawer and preserves the top context on entry', () => {
    const props = { projects: [], ...options, onCreateProject: vi.fn(), onOpenProject: vi.fn(), onDeleteProject: vi.fn(), onDuplicateProject: vi.fn(), onReadProject: vi.fn(), onUpdateProject: vi.fn(), onMakeProjectPrivate: vi.fn(async () => undefined) };
    render(<FormFactorProvider value={formFactorFor({ w: 320, h: 568, coarse: true })}><ProjectDashboard {...props} /></FormFactorProvider>);
    expect(story()).not.toHaveFocus();
    const opener = screen.getByRole('button', { name: 'Open project navigation' });
    opener.focus(); fireEvent.click(opener);
    expect(screen.getByRole('dialog', { name: 'Project navigation' })).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  // A delete is announced through the page's one live region; each test starts without it.
  resetAnnouncer();
});

describe('ProjectDashboard — Comic Studio v4 cards', () => {
  it('the "My comics" heading uses the DS heading recipe, not the comic display face (DS-R0 note 10)', () => {
    renderDashboard([studioProject()]);
    const heading = screen.getByRole('heading', { level: 1, name: 'My comics' });
    expect(heading.className).toContain('ds-font-display');
    expect(heading.className).toContain('text-[var(--ds-ink)]');
    expect(heading.className).not.toMatch(/(^|\s)(font-display|text-black)(\s|$)/);
  });

  it('a long list has one tools row, laid out by its own width: the search grows to a limit and the filters wrap', () => {
    renderDashboard(shelf(9, [studioProject(), classicProject()]));
    const search = screen.getByRole('textbox', { name: 'Search comics' });
    expect(search).toHaveAttribute('placeholder', 'Search comics…');
    // Not by the window: the frame's sidebar takes a share of it.
    const toolbar = search.closest('[data-comics-toolbar]') as HTMLElement;
    expect(search.className.split(/\s+/)).toEqual(expect.arrayContaining(['basis-52', 'grow', 'min-w-0']));
    expect(search.className).not.toMatch(/(^|\s)lg:/);
    const filters = toolbar.querySelector('[data-comics-filters]') as HTMLElement;
    expect(filters.parentElement).toBe(search.parentElement);
    expect(filters.parentElement!.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex', 'flex-wrap']));
    expect(filters.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'min-w-0']));
    expect(filters.className).not.toMatch(/(^|\s)sm:/);
    // Cards: as many 13 rem columns as fit.
    expect(screen.getByRole('list', { name: 'Your comics' }).className).toContain('sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]');
  });

  it('every filter reads in sentence case, and the recent filter says "Recently updated"', async () => {
    renderDashboard(shelf(9, [studioProject()]));
    for (const name of ['Featured', 'Recently updated', 'More filters']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Recent Changes/ })).toBeNull();
    const options = (label: string) => within(screen.getByRole('combobox', { name: label })).getAllByRole('option').map((o) => o.textContent);
    expect(options('Date range')).toEqual(['All dates', 'Last 7 days', 'Last 30 days', 'Last 90 days']);
    const sort = screen.getByRole('button', { name: 'Sort by: Needs you, then recent' });
    sort.focus();
    fireEvent.keyDown(sort, { key: 'Enter' });
    const sorts = await screen.findAllByRole('menuitemradio');
    expect(sorts.map((o) => o.textContent)).toEqual(['Needs you, then recent', 'Recently created', 'A–Z', 'Z–A']);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'More filters' }));
    expect(options('Status')[0]).toBe('All statuses');
    expect(options('Step')[0]).toBe('All steps');
    for (const name of ['Has cover', 'Has comments', 'Reset filters']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    // Closed, the button still says how many are on.
    fireEvent.click(screen.getByRole('button', { name: 'Has cover' }));
    fireEvent.click(screen.getByRole('button', { name: 'More filters, 1 on' }));
    expect(screen.queryByRole('button', { name: 'Has cover' })).toBeNull();
    expect(screen.getByRole('button', { name: 'More filters, 1 on' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('says how many comics there are and how many wait for the person, and nothing when none do', () => {
    renderDashboard(shelf(3, [studioProject()]));
    expect(document.querySelector('[data-comics-count]')).toHaveTextContent(/^3 comics$/);
  });

  it('a short list has no filter bar: one search icon and a sort menu, and one comic has neither', async () => {
    const few = renderDashboard(shelf(3, [studioProject()]));
    expect(screen.queryByRole('button', { name: 'More filters' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Date range' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Search comics' }));
    const search = screen.getByRole('textbox', { name: 'Search comics' });
    expect(search).toHaveFocus();
    fireEvent.change(search, { target: { value: 'Shelf comic 2' } });
    expect(within(screen.getByRole('list', { name: 'Your comics' })).getAllByRole('article')).toHaveLength(1);
    // Typing does not swap the row for the full bar under the person's hands; Escape puts everything back.
    expect(search).toHaveFocus();
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: 'Search comics' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sort by: Needs you, then recent' })).toBeInTheDocument();
    few.unmount();
    renderDashboard([studioProject()]);
    expect(screen.queryByRole('button', { name: 'Search comics' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Sort by/ })).toBeNull();
  });

  it('every card writes its edit time in the page’s language, as the Continue card does', () => {
    document.documentElement.lang = 'fr';
    try {
      const clock = vi.spyOn(Date, 'now').mockReturnValue(NOW + 2 * 3_600_000);
      try {
        renderDashboard([studioProject()]);
        // Which space stands before the unit is the browser's own language data.
        expect(statusOf(cardFor('Spice Market'))?.replace(/\s/g, ' ')).toBe('2 of 6 pages drawn · il y a 2 h');
      } finally {
        clock.mockRestore();
      }
    } finally {
      document.documentElement.lang = '';
    }
  });

  it('the main dashboard keeps its gutters inside the safe areas; in the comics workspace the frame’s content does', () => {
    const main = renderDashboard([studioProject()]);
    const root = (heading: HTMLElement) => heading.closest('.mx-auto') as HTMLElement;
    const page = root(screen.getByRole('heading', { level: 1, name: 'My comics' }));
    expect(page.className).toContain('pl-[calc(1rem+var(--sa-left,0px))]');
    expect(page.className).toContain('pr-[calc(1rem+var(--sa-right,0px))]');
    expect(page.className).toContain('pb-[calc(1rem+var(--sa-bottom-eff,0px))]');
    main.unmount();
    renderDashboard([studioProject()], { comicWorkspace: true, accountId: 'author-a' });
    const framed = root(screen.getByRole('heading', { level: 1, name: 'My comics' }));
    expect(framed.className).not.toMatch(/--sa-(left|right)/);
    expect(framed.closest('.comic-workspace-content')).not.toBeNull();
  });

  it('shows each comic’s stage line, status and cover; a classic card names its editor and opens it with Edit', () => {
    renderDashboard([studioProject(), classicProject()]);

    const studioCard = cardFor('Spice Market');
    // No stage read without an account: the studio comic reads "Open to see" and its listing row's counts.
    expect(within(studioCard).getByText('Open to see')).toBeInTheDocument();
    expect(statusOf(studioCard)).toMatch(/^2 of 6 pages drawn · /);
    const cover = studioCard.querySelector('[data-slot="my-comic-cover"] img') as HTMLImageElement;
    expect(cover).toHaveAttribute('src', 'https://cdn.example/page1.webp');
    // Portrait pages are framed from the top; the heading names the comic, so the picture is decorative.
    expect(cover.className).toContain('object-top');
    expect(cover).toHaveAttribute('alt', '');
    expect(within(studioCard).getByRole('link', { name: 'Open, Spice Market' })).toBeInTheDocument();

    const classicCard = cardFor('Old Wizard Comic');
    expect(within(classicCard).getByText('Classic editor')).toBeInTheDocument();
    expect(within(classicCard).queryByText('Open to see')).toBeNull();
    expect(within(classicCard).getByRole('button', { name: /edit/i })).toBeInTheDocument();
  });

  it('marks a fully drawn studio comic and handles an empty plan', () => {
    renderDashboard([
      studioProject({ studioPages: 3, studioRendered: 3 }),
      { ...studioProject({ studioPages: 0, studioRendered: 0, coverImageId: undefined, coverImageUrl: undefined }), id: 'studio-2', name: 'Blank Slate' }
    ]);
    const done = cardFor('Spice Market');
    expect(statusOf(done)).toMatch(/^All 3 pages drawn · /);
    expect(within(done).getByRole('button', { name: 'Read Spice Market' })).toBeInTheDocument();

    const blank = cardFor('Blank Slate');
    expect(statusOf(blank)).toMatch(/^No pages planned yet · /);
    expect(within(blank).queryByRole('button', { name: /^Read/ })).toBeNull();
    expect(blank.querySelector('[data-slot="my-comic-cover"] [data-slot="cover-empty"]')).not.toBeNull();
  });

  it('hides Duplicate for studio comics (it cannot copy one yet), keeps it for classic ones', async () => {
    const { props } = renderDashboard([studioProject(), classicProject()]);

    const studioMenu = await openCardMenu('Spice Market');
    // PUB-2: a studio comic with a drawn page also offers Start issue 2 (free).
    expect(within(studioMenu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Rename', 'Start issue 2', 'Mark as featured', 'Details', 'Delete…']);
    expect(studioMenu).not.toHaveTextContent(/Duplicate/);
    expect(props.onDuplicateProject).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await flush();

    await chooseFromMenu('Old Wizard Comic', 'Duplicate');
    expect(props.onDuplicateProject).toHaveBeenCalledWith('classic-1');
  });

  it('deletes a studio comic only after the confirm step says so, and Cancel keeps it', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { props } = renderDashboard([studioProject()]);

    await chooseFromMenu('Spice Market', 'Delete…');
    let dialog = screen.getByRole('alertdialog', { name: 'Delete “Spice Market”?' });
    expect(dialog).toHaveAccessibleDescription("This can't be undone.");
    // Focus starts on Cancel, so Enter never deletes by accident.
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(props.onDeleteProject).not.toHaveBeenCalled();

    await chooseFromMenu('Spice Market', 'Delete…');
    dialog = screen.getByRole('alertdialog', { name: 'Delete “Spice Market”?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete comic' }));
    expect(props.onDeleteProject).toHaveBeenCalledExactlyOnceWith('studio-1');
    // The browser's own confirm is gone (it threw in embedded webviews and deleted without asking).
    expect(confirm).not.toHaveBeenCalled();
  });

  it('routes Read, the title and the next step through the dashboard callbacks', () => {
    const { props } = renderDashboard([studioProject()]);
    const card = cardFor('Spice Market');
    fireEvent.click(within(card).getByRole('button', { name: 'Read Spice Market' }));
    expect(props.onReadProject).toHaveBeenCalledWith('studio-1');
    fireEvent.click(within(card).getByRole('button', { name: 'Spice Market' }));
    expect(props.onOpenProject).toHaveBeenCalledWith('studio-1');
    fireEvent.click(within(card).getByRole('link', { name: 'Open, Spice Market' }));
    expect(props.onOpenProject).toHaveBeenCalledTimes(2);
    expect(props.onReadProject).toHaveBeenCalledTimes(1);
  });

  it('opens a comic’s details from the menu, and Mark as featured stars it', async () => {
    const { props } = renderDashboard([studioProject()]);
    await chooseFromMenu('Spice Market', 'Mark as featured');
    expect(props.onUpdateProject).toHaveBeenCalledTimes(1);
    const [id, update] = vi.mocked(props.onUpdateProject).mock.calls[0] as [string, (prev: Project) => Partial<Project>];
    expect(id).toBe('studio-1');
    expect(update(studioProject()).state?.isFeatured).toBe(true);
    await chooseFromMenu('Spice Market', 'Details');
    expect(props.onUpdateProject).toHaveBeenCalledTimes(1);
  });
});

describe('ProjectDashboard — rename', () => {
  const rename = async (from: string, to: string, key = 'Enter') => {
    await chooseFromMenu(from, 'Rename');
    const input = screen.getByRole('textbox', { name: 'Comic title' });
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: to } });
    fireEvent.keyDown(input, { key });
  };

  it('renames a studio comic on the dashboard AND in its studio document', async () => {
    const { props } = renderDashboard([studioProject()]);
    await rename('Spice Market', '  The   Spice Thief ');

    expect(props.onUpdateProject).toHaveBeenCalledTimes(1);
    expect(props.onUpdateProject).toHaveBeenCalledWith('studio-1', { name: 'The Spice Thief' });
    await waitFor(() => expect(studioApi.streamStudio).toHaveBeenCalledTimes(1));
    expect(studioApi.streamStudio).toHaveBeenCalledWith(
      'studio-1',
      { kind: 'action', action: { type: 'patch', ops: [{ op: 'brief', patch: { title: 'The Spice Thief' } }] } },
      expect.any(Function)
    );
    // The editor closes after one commit (the unmount blur must not commit twice).
    expect(screen.queryByRole('textbox', { name: 'Comic title' })).toBeNull();
  });

  it('renames a classic comic without touching the studio API', async () => {
    const { props } = renderDashboard([classicProject()]);
    await rename('Old Wizard Comic', 'New Wizard Comic');
    expect(props.onUpdateProject).toHaveBeenCalledWith('classic-1', { name: 'New Wizard Comic' });
    expect(studioApi.streamStudio).not.toHaveBeenCalled();
  });

  it('ignores blank, unchanged and cancelled renames', async () => {
    const { props } = renderDashboard([studioProject()]);
    await rename('Spice Market', '   ');
    await rename('Spice Market', 'Spice Market');
    await rename('Spice Market', 'Something else', 'Escape');
    // A rename ended from the keyboard gives focus back to the title.
    expect(screen.getByRole('button', { name: 'Spice Market' })).toHaveFocus();
    expect(props.onUpdateProject).not.toHaveBeenCalled();
    expect(studioApi.streamStudio).not.toHaveBeenCalled();
  });

  it('tells the user when the studio could not take the new title', async () => {
    studioApi.streamStudio.mockRejectedValueOnce(new Error("Couldn't reach the studio server."));
    renderDashboard([studioProject()]);
    await rename('Spice Market', 'The Spice Thief');
    expect(await screen.findByRole('status')).toHaveTextContent("the studio couldn't save it (Couldn't reach the studio server.)");
  });

  it('treats an error event on the stream as a failed sync', async () => {
    studioApi.streamStudio.mockImplementationOnce(async (_id: string, _req: unknown, onEvent: (e: unknown) => void) => {
      onEvent({ type: 'error', message: 'That edit was rejected.' });
    });
    await expect(syncStudioTitle('studio-1', 'X')).resolves.toBe('That edit was rejected.');
    studioApi.streamStudio.mockResolvedValueOnce(undefined);
    await expect(syncStudioTitle('studio-1', 'X')).resolves.toBeNull();
  });
});

// New comic is one screen on both sites.
describe('ProjectDashboard — new comic on the main site', () => {
  it('opens New comic once when asked to, creates nothing by itself, and My comics goes back', async () => {
    const onCreateProject = vi.fn().mockResolvedValue(undefined);
    const onNewComicOpened = vi.fn();
    const { props, rerender } = renderDashboard([], { openNewComic: true, onNewComicOpened, onCreateProject });
    expect(screen.getByRole('heading', { level: 1, name: 'What’s your story?' })).toBeInTheDocument();
    expect(onNewComicOpened).toHaveBeenCalledOnce();
    expect(onCreateProject).not.toHaveBeenCalled();

    rerender(<ProjectDashboard {...props} openNewComic={false} projects={[classicProject()]} />);
    fireEvent.click(screen.getByRole('button', { name: 'My comics' }));
    expect(screen.getByRole('heading', { level: 1, name: 'My comics' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Your story')).toBeNull();

    rerender(<ProjectDashboard {...props} openNewComic projects={[classicProject()]} />);
    expect(onNewComicOpened).toHaveBeenCalledTimes(2);
    fireEvent.change(screen.getByLabelText('Your story'), { target: { value: 'A lighthouse that answers letters.' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Make my comic' })); });
    expect(onCreateProject).toHaveBeenCalledExactlyOnceWith('', 'studio', 'A lighthouse that answers letters.', undefined, 'simple', []);
  });

  it('keeps the screen and its words, with a friendly error, when creation fails', async () => {
    const failure = Object.assign(new Error("Couldn't reach the studio server. It may be waking up — check your connection and try again in a moment."), {
      kind: 'network'
    });
    renderDashboard([classicProject()], { onCreateProject: vi.fn().mockRejectedValue(failure) });
    fireEvent.click(screen.getByRole('button', { name: /new comic/i }));
    fireEvent.change(screen.getByLabelText('Comic name'), { target: { value: 'Moon Thieves' } });
    fireEvent.change(screen.getByLabelText('Your story'), { target: { value: 'Two thieves steal the moon.' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Make my comic' })); });
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach the studio server.");
    expect(screen.getByLabelText('Comic name')).toHaveValue('Moon Thieves');
    expect(screen.getByLabelText('Your story')).toHaveValue('Two thieves steal the moon.');
    expect(screen.getByRole('button', { name: 'Make my comic' })).toBeEnabled();
  });

  it('hides technical errors behind a generic message', async () => {
    renderDashboard([classicProject()], { openNewComic: true, onCreateProject: vi.fn().mockRejectedValue(new TypeError('x is undefined')) });
    fireEvent.change(screen.getByLabelText('Your story'), { target: { value: 'Two thieves steal the moon.' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Make my comic' })); });
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't create your comic. Check your connection and try again.");
  });
});

// EGRESS-DB E1: the library list holds cards (a few state keys per comic, never the classic snapshots); the
// dashboard renders them exactly as it renders the full comics.
describe('ProjectDashboard — library cards', () => {
  const toRow = (project: Project) => ({
    id: project.id,
    user_id: 'user-1',
    name: project.name,
    cover_image_url: project.coverImage ?? null,
    is_public: !!project.isPublic,
    is_forced_private: false,
    content_rating: null,
    likes_count: 0,
    views_count: 0,
    created_at: new Date(project.createdAt).toISOString(),
    updated_at: new Date(project.updatedAt).toISOString(),
    state: project.state
  });

  const fullComics = (): Project[] => {
    const classic = classicProject();
    return [
      studioProject(),
      { ...studioProject({ studioPages: 3, studioRendered: 3 }), id: 'studio-2', name: 'Done Deal', updatedAt: NOW - 10 },
      {
        ...classic,
        state: {
          ...classic.state,
          step: 6,
          overview: 'A wizard loses his hat.',
          isFeatured: true,
          comments: [{ id: 'c1', text: 'Great', createdAt: 1, likes: 1, dislikes: 0 }],
          panels: [{ id: 'p1', sceneId: 1, description: 'Hat flies', dialogue: '', imageUrl: 'https://cdn.example/p1.webp' }],
          generationStatus: { isActive: true, progress: 40, currentStepDescription: 'Drawing', estimatedTimeRemaining: '2m', logs: [] },
          versions: [{ id: 'v1', state: { script: 'old draft' } }]
        } as unknown as ComicState
      },
      {
        id: 'pages-1',
        name: 'Page Studio Story',
        createdAt: NOW - 5000,
        updatedAt: NOW - 5000,
        state: {
          ...baseState(),
          pipelineMode: 'pagestudio',
          pageStudio: { brief: 'b', style: { inline: 'data:image/png;base64,AAAA' }, layout: 'splash', aspectRatio: '2:3', resolution: '2K', pages: [{ id: 'pg1', prompt: 'p', imageUrl: 'https://cdn.example/pg1.webp' }], activePageId: 'pg1' }
        } as unknown as ComicState
      }
    ];
  };

  /** What a person sees on each card: its text and its images. */
  const snapshot = (container: HTMLElement) => ({
    text: container.textContent,
    images: Array.from(container.querySelectorAll('img')).map((img) => `${img.getAttribute('alt')} ${img.getAttribute('src')}`)
  });

  it('renders the same dashboard from the projected cards as from the full comics', async () => {
    fakeSupabase.reset();
    const full = fullComics();
    fakeSupabase.state.tables.projects = full.map(toRow);
    const cards = await loadProjects();
    expect(cards.map((p) => p.id)).toEqual(full.map((p) => p.id));
    expect(JSON.stringify(cards)).not.toContain('old draft');
    expect(JSON.stringify(cards)).not.toContain('data:image/png');

    const fromFull = renderDashboard(full);
    const expected = snapshot(fromFull.container);
    fromFull.unmount();
    const fromCards = renderDashboard(cards);
    expect(snapshot(fromCards.container)).toEqual(expected);

    expect(statusOf(cardFor('Spice Market'))).toMatch(/^2 of 6 pages drawn · /);
    expect(statusOf(cardFor('Done Deal'))).toMatch(/^All 3 pages drawn · /);
    expect(within(cardFor('Old Wizard Comic')).getByRole('button', { name: /edit/i })).toBeInTheDocument();
    expect(statusOf(cardFor('Old Wizard Comic'))).toMatch(/^Building · 40% · about 2m left · /);
    expect(within(cardFor('Old Wizard Comic')).getByRole('progressbar', { name: 'Building' })).toHaveAttribute('aria-valuenow', '40');
    expect(expected.images.join(' ')).toContain('https://cdn.example/pg1.webp');
    expect(expected.images.join(' ')).toContain('https://cdn.example/p1.webp');
  });
});
