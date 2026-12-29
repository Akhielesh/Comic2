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
// The drawings tray's preparation (no canvas in jsdom): a drawing is ready as it came (STY-2's Full form tests).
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
import { setComicVoicePrefs } from '../services/comicVoicePrefs';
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

// As on the page once it has settled: the start forms are here before New comic is pressed.
beforeAll(startForms.fetch, 120_000);

describe('Comic Studio idea workspace', () => {
  const options = { comicWorkspace: true, accountId: 'author-a', openNewComic: true };
  it('adds an illustrated premise to the current draft and waits for the author to start', () => {
    const { props } = renderDashboard([], options);
    const script = screen.getByLabelText('Your comic idea or script');
    const starter = screen.getByRole('button', { name: 'Add The night tram to your script' });
    fireEvent.click(starter);
    expect((script as HTMLTextAreaElement).value).toContain('A night tram stops');
    expect(script).toHaveFocus();
    fireEvent.change(script, { target: { value: 'Keep this opening.' } });
    fireEvent.click(starter);
    expect((script as HTMLTextAreaElement).value).toContain('Keep this opening.\n\nA night tram stops');
    fireEvent.change(script, { target: { value: 'a'.repeat(200000) } });
    expect(starter).toBeDisabled();
    expect(props.onCreateProject).not.toHaveBeenCalled();
    expect(studioApi.streamStudio).not.toHaveBeenCalled();
  });

  it('waits for the listing before choosing an empty-author entry', () => {
    const first = renderDashboard([], { comicWorkspace: true, projectsLoaded: false, accountId: 'author-a' });
    expect(screen.queryByLabelText('Your comic idea or script')).toBeNull();
    first.rerender(<ProjectDashboard {...first.props} projects={[studioProject()]} projectsLoaded />);
    expect(screen.getByRole('heading', { name: 'My comics' })).toBeVisible();
    expect(screen.queryByLabelText('Your comic idea or script')).toBeNull();
    first.unmount();
    const empty = renderDashboard([], { comicWorkspace: true, projectsLoaded: false, accountId: 'author-a' });
    empty.rerender(<ProjectDashboard {...empty.props} projectsLoaded />);
    expect(screen.getByLabelText('Your comic idea or script')).toBeVisible();
  });
  it('retries a director request with the same project id after a reload, and accepts the submit shortcut', async () => {
    const onCreateProject = vi.fn().mockRejectedValue(new Error('Network unavailable'));
    const first = renderDashboard([studioProject()], { ...options, onCreateProject });
    const brief = 'A courier follows a paper boat through a flooded town.';
    fireEvent.change(screen.getByLabelText('Your comic idea or script'), { target: { value: brief } });
    expect(onCreateProject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Draft it for me' }));
    await screen.findByRole('alert');
    const [, , submitted, id] = onCreateProject.mock.calls[0];
    expect(submitted).toBe(brief);
    expect(id).toMatch(/^[a-f0-9-]{36}$/i);
    first.unmount();
    renderDashboard([studioProject()], { ...options, onCreateProject });
    const idea = screen.getByLabelText('Your comic idea or script');
    expect(idea).toHaveValue(brief);
    expect(onCreateProject).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(idea, { key: 'Enter', ctrlKey: true });
    await screen.findByRole('alert');
    expect(onCreateProject).toHaveBeenLastCalledWith('', 'studio', brief, id);
    fireEvent.change(idea, { target: { value: 'A different story.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Draft it for me' }));
    await screen.findByRole('alert');
    expect(onCreateProject.mock.calls[2][3]).not.toBe(id);
  });

  it('keeps the entry local until explicit Start and prevents double creation', async () => {
    let resolve!: () => void;
    const onCreateProject = vi.fn(() => new Promise<void>((done) => { resolve = done; }));
    renderDashboard([studioProject()], { ...options, onCreateProject });
    expect(screen.getByRole('button', { name: 'Work step by step' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Comic name (optional)'), { target: { value: ' Observatory ' } });
    const idea = screen.getByLabelText('Your comic idea or script');
    fireEvent.change(idea, { target: { value: 'A botanist finds a garden on the moon.' } });
    expect(onCreateProject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Work step by step' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preparing…' }));
    expect(onCreateProject).toHaveBeenCalledExactlyOnceWith('Observatory', 'studio', 'A botanist finds a garden on the moon.');
    await act(async () => resolve());
    fireEvent.click(screen.getByRole('button', { name: 'New comic' }));
    expect(screen.getByLabelText('Your comic idea or script')).toHaveValue('');
  });

  it('retains the idea and optional name after a failed create, then allows retry', async () => {
    const onCreateProject = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    renderDashboard([], { ...options, onCreateProject });
    fireEvent.change(screen.getByLabelText('Comic name (optional)'), { target: { value: 'Keep my name' } });
    fireEvent.change(screen.getByLabelText('Your comic idea or script'), { target: { value: 'Keep my script' } });
    fireEvent.click(screen.getByRole('button', { name: 'Work step by step' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't create your comic");
    expect(screen.getByLabelText('Your comic idea or script')).toHaveValue('Keep my script');
    expect(screen.getByLabelText('Comic name (optional)')).toHaveValue('Keep my name');
    fireEvent.click(screen.getByRole('button', { name: 'Work step by step' }));
    await waitFor(() => expect(onCreateProject).toHaveBeenCalledTimes(2));
  });

  it('restores an account-scoped entry after recent navigation and reload without serializing on each change', () => {
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem');
    const first = renderDashboard([studioProject()], options);
    const script = 'A long scene. '.repeat(12000);
    fireEvent.change(screen.getByLabelText('Your comic idea or script'), { target: { value: script } });
    expect(storageWrite).not.toHaveBeenCalledWith(expect.stringContaining('comicstudio.new-idea.'), expect.anything());
    fireEvent.click(screen.getByRole('link', { name: /^Spice Market/ }));
    expect(first.props.onOpenProject).toHaveBeenCalledWith('studio-1');
    first.unmount();
    const second = renderDashboard([studioProject()], options);
    expect(screen.getByLabelText('Your comic idea or script')).toHaveValue(script);
    fireEvent.click(screen.getByRole('button', { name: 'Back to My comics' }));
    fireEvent.click(screen.getByRole('button', { name: 'New comic' }));
    expect(screen.getByLabelText('Your comic idea or script')).toHaveValue(script);
    fireEvent(window, new Event('pagehide'));
    expect(JSON.parse(sessionStorage.getItem('comicstudio.new-idea.author-a')!).idea).toBe(script);
    // Identity changes purge prior text, including a late cleanup from the old view.
    clearOtherComicIdeaDrafts('author-b');
    second.unmount();
    expect(sessionStorage.getItem('comicstudio.new-idea.author-a')).toBeNull();
    renderDashboard([], { ...options, accountId: 'author-b' });
    expect(screen.getByLabelText('Your comic idea or script')).toHaveValue('');
  });

  it('Start blank is explicit and leaves the unfinished entry available', async () => {
    const { props } = renderDashboard([], options);
    fireEvent.change(screen.getByLabelText('Your comic idea or script'), { target: { value: 'An idea for later' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start blank' }));
    await waitFor(() => expect(props.onCreateProject).toHaveBeenCalledExactlyOnceWith('', 'studio', undefined));
    fireEvent.click(screen.getByRole('button', { name: 'New comic' }));
    expect(screen.getByLabelText('Your comic idea or script')).toHaveValue('An idea for later');
  });

  it('keeps classic creation explicit and lets Cancel return to the unfinished idea', async () => {
    const { props } = renderDashboard([], options);
    fireEvent.change(screen.getByLabelText('Your comic idea or script'), { target: { value: 'A later idea' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use the classic editor' }));
    expect(props.onCreateProject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('Your comic idea or script')).toHaveValue('A later idea');
    fireEvent.click(screen.getByRole('button', { name: 'Use the classic editor' }));
    fireEvent.change(screen.getByLabelText('Comic title'), { target: { value: 'Classic title' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(props.onCreateProject).toHaveBeenCalledExactlyOnceWith('Classic title', 'classic'));
  });

  it('uses a keyboard-accessible phone drawer and preserves the top context on entry', () => {
    const props = { projects: [], ...options, onCreateProject: vi.fn(), onOpenProject: vi.fn(), onDeleteProject: vi.fn(), onDuplicateProject: vi.fn(), onReadProject: vi.fn(), onUpdateProject: vi.fn(), onMakeProjectPrivate: vi.fn(async () => undefined) };
    render(<FormFactorProvider value={formFactorFor({ w: 320, h: 568, coarse: true })}><ProjectDashboard {...props} /></FormFactorProvider>);
    expect(screen.getByLabelText('Your comic idea or script')).not.toHaveFocus();
    const opener = screen.getByRole('button', { name: 'Open project navigation' });
    opener.focus(); fireEvent.click(opener);
    expect(screen.getByRole('dialog', { name: 'Project navigation' })).toBeVisible();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });
});

// KID-4 (docs/features/simple-creation.md § Make my comic): New comic's Simple start, where the simple voices are on.
describe('Comic Studio new comic: Simple | Full', () => {
  const options = { comicWorkspace: true, accountId: 'author-a', openNewComic: true };
  const SIMPLE_CAPS = { simple: true };
  const YOUNG_CAPS = { simple: true, youngCreator: true };
  beforeEach(() => {
    localStorage.clear();
    studioApi.peekCaps.mockReturnValue(undefined);
  });

  it('a young creator who never chose opens on the Simple start; Make my comic is the one tap that makes the comic', async () => {
    studioApi.fetchCaps.mockResolvedValue(YOUNG_CAPS);
    const { props } = renderDashboard([], options);
    expect(await screen.findByRole('heading', { level: 1, name: 'What’s your story?' })).toBeInTheDocument();
    expect(studioApi.fetchCaps).toHaveBeenCalledExactlyOnceWith('author-a');
    const how = screen.getByRole('radiogroup', { name: 'How to start' });
    expect(within(how).getByRole('radio', { name: 'Simple' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.change(screen.getByRole('textbox', { name: 'Your story' }), { target: { value: 'A dragon who is scared of the dark' } });
    fireEvent.click(screen.getByRole('button', { name: /Make my comic/ }));
    await waitFor(() => expect(props.onCreateProject).toHaveBeenCalledExactlyOnceWith('', 'studio', 'A dragon who is scared of the dark', undefined, 'simple', []));
    expect(studioApi.streamStudio).not.toHaveBeenCalled();
  });

  it('a grown-up opens on Full, with the switch; Simple is one remembered choice and the words come along', async () => {
    studioApi.fetchCaps.mockResolvedValue(SIMPLE_CAPS);
    renderDashboard([], options);
    const how = await screen.findByRole('radiogroup', { name: 'How to start' });
    expect(within(how).getByRole('radio', { name: 'Full' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.change(screen.getByLabelText('Your comic idea or script'), { target: { value: 'A lighthouse keeper' } });
    fireEvent.click(within(how).getByRole('radio', { name: 'Simple' }));
    expect(screen.getByRole('textbox', { name: 'Your story' })).toHaveValue('A lighthouse keeper');
    expect(JSON.stringify(localStorage)).toContain('startSimple');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'How to start' })).getByRole('radio', { name: 'Full' }));
    expect(screen.getByLabelText('Your comic idea or script')).toHaveValue('A lighthouse keeper');
  });

  it('where the simple voices are off (or the caps cannot be read), New comic is as it was, with no switch', async () => {
    studioApi.fetchCaps.mockResolvedValue({ simple: false, youngCreator: true });
    renderDashboard([], options);
    await flush();
    expect(screen.queryByRole('radiogroup', { name: 'How to start' })).toBeNull();
    expect(screen.getByLabelText('Your comic idea or script')).toBeInTheDocument();
  });

  it('before the caps arrive, a young creator with no choice sees a quiet hold, never the Full form, then the Simple start', async () => {
    let answer!: (caps: unknown) => void;
    studioApi.fetchCaps.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderDashboard([], options);
    expect(screen.getByRole('region', { name: 'New comic, getting ready' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByLabelText('Your comic idea or script')).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'How to start' })).toBeNull();
    await act(async () => answer(YOUNG_CAPS));
    expect(screen.getByRole('heading', { level: 1, name: 'What’s your story?' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'New comic, getting ready' })).toBeNull();
  });

  it('a stored choice opens its start at once, before the caps arrive; caps this page already read open the right start in the first frame', async () => {
    studioApi.fetchCaps.mockReturnValue(new Promise(() => {}));
    setComicVoicePrefs('author-a', { startSimple: false });
    const full = renderDashboard([], options);
    expect(screen.getByLabelText('Your comic idea or script')).toBeInTheDocument();
    full.unmount();
    localStorage.clear();
    studioApi.peekCaps.mockReturnValue(YOUNG_CAPS);
    renderDashboard([], options);
    expect(screen.getByRole('heading', { level: 1, name: 'What’s your story?' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'New comic, getting ready' })).toBeNull();
  });

  it('My comics alone reads no caps (only New comic asks)', async () => {
    renderDashboard([studioProject()], { comicWorkspace: true, accountId: 'author-a' });
    await flush();
    expect(studioApi.fetchCaps).not.toHaveBeenCalled();
  });
});

// STY-2 (docs/features/style-from-drawings.md § New comic): with caps.styleSamples the Full form's idea box holds the one
// drawings tray (up to 8), and both starts bring the ready drawings to the new comic, which App sends to its Style.
describe('Comic Studio new comic: drawings on the Full form', () => {
  const options = { comicWorkspace: true, accountId: 'author-a', openNewComic: true };
  const pickDrawings = (names: string[]) => {
    const input = document.querySelector<HTMLInputElement>('[data-drawing-input="pick"]')!;
    Object.defineProperty(input, 'files', { value: names.map((n) => new File([n], n, { type: 'image/png' })), configurable: true });
    fireEvent.change(input);
  };
  beforeEach(() => {
    localStorage.clear();
    studioApi.peekCaps.mockReturnValue(undefined);
  });

  it('Draft it for me brings the ready drawings along, after the idea and its draft id', async () => {
    studioApi.fetchCaps.mockResolvedValue({ simple: false, styleSamples: true });
    const { props } = renderDashboard([], options);
    await screen.findByRole('button', { name: 'Add my drawings' });
    fireEvent.change(screen.getByLabelText('Your comic idea or script'), { target: { value: 'A lighthouse keeper' } });
    pickDrawings(['a.png', 'b.png']);
    await waitFor(() => expect(screen.getAllByText('Ready')).toHaveLength(2));
    expect(screen.getByText("We'll learn the style from your 2 drawings and draw every page that way.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Draft it for me/ }));
    await waitFor(() => expect(props.onCreateProject).toHaveBeenCalledOnce());
    const [name, mode, idea, creationId, start, drawings] = vi.mocked(props.onCreateProject).mock.calls[0] as unknown[];
    expect([name, mode, idea, start]).toEqual(['', 'studio', 'A lighthouse keeper', undefined]);
    expect(typeof creationId).toBe('string');
    expect((drawings as { name: string }[]).map((d) => d.name)).toEqual(['a.png', 'b.png']);
  });

  it('Work step by step brings them too (no draft id)', async () => {
    studioApi.fetchCaps.mockResolvedValue({ simple: false, styleSamples: true });
    const { props } = renderDashboard([], options);
    await screen.findByRole('button', { name: 'Add my drawings' });
    fireEvent.change(screen.getByLabelText('Your comic idea or script'), { target: { value: 'A lighthouse keeper' } });
    pickDrawings(['a.png']);
    await waitFor(() => expect(screen.getAllByText('Ready')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Work step by step' }));
    await waitFor(() => expect(props.onCreateProject).toHaveBeenCalledOnce());
    const call = vi.mocked(props.onCreateProject).mock.calls[0] as unknown[];
    expect(call.slice(0, 5)).toEqual(['', 'studio', 'A lighthouse keeper', undefined, undefined]);
    expect(call[5]).toHaveLength(1);
  });

  it('without the flag the Full form has no tray, and its starts are as they were', async () => {
    studioApi.fetchCaps.mockResolvedValue({ simple: false });
    const { props } = renderDashboard([], options);
    await flush();
    expect(screen.queryByRole('button', { name: 'Add my drawings' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Your comic idea or script'), { target: { value: 'A lighthouse keeper' } });
    fireEvent.click(screen.getByRole('button', { name: 'Work step by step' }));
    await waitFor(() => expect(props.onCreateProject).toHaveBeenCalledExactlyOnceWith('', 'studio', 'A lighthouse keeper'));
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

  it('the search bar is laid out by its own width: the search keeps 16 rem and the filters wrap under it', () => {
    renderDashboard(shelf(9, [studioProject(), classicProject()]));
    const search = screen.getByRole('textbox', { name: 'Search comics' });
    expect(search).toHaveAttribute('placeholder', 'Search comics…');
    // A container query, not the window: the frame's sidebar takes a share of a 1024 px window.
    const toolbar = search.closest('[data-comics-toolbar]') as HTMLElement;
    expect(toolbar.className).toContain('[container-type:inline-size]');
    expect(search.className.split(/\s+/)).toEqual(expect.arrayContaining(['basis-64', 'grow', 'min-w-0']));
    expect(search.className).not.toMatch(/(^|\s)lg:/);
    const filters = toolbar.querySelector('[data-comics-filters]') as HTMLElement;
    expect(filters.parentElement).toBe(search.parentElement);
    expect(filters.parentElement!.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex', 'flex-wrap']));
    expect(filters.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['grid', 'grid-cols-2', 'basis-full', 'min-w-0', '[@container(min-width:30rem)]:flex', '[@container(min-width:30rem)]:flex-wrap', '[@container(min-width:30rem)]:basis-auto'])
    );
    expect(filters.className).not.toMatch(/(^|\s)sm:/);
    // Cards: as many 16 rem columns as fit.
    expect(screen.getByRole('list', { name: 'Your comics' }).className).toContain('sm:grid-cols-[repeat(auto-fill,minmax(16rem,1fr))]');
  });

  it('every filter reads in sentence case, and the recent filter says "Recently updated"', () => {
    renderDashboard(shelf(9, [studioProject()]));
    for (const name of ['Featured', 'Recently updated', 'More filters']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Recent Changes/ })).toBeNull();
    const options = (label: string) => within(screen.getByRole('combobox', { name: label })).getAllByRole('option').map((o) => o.textContent);
    expect(options('Date range')).toEqual(['All dates', 'Last 7 days', 'Last 30 days', 'Last 90 days']);
    expect(options('Sort by')).toEqual(['Needs you, then recent', 'Recently created', 'A–Z', 'Z–A']);
    fireEvent.click(screen.getByRole('button', { name: 'More filters' }));
    expect(options('Status')[0]).toBe('All statuses');
    expect(options('Step')[0]).toBe('All steps');
    for (const name of ['Has cover', 'Has comments', 'Reset filters']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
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
        expect(statusOf(cardFor('Spice Market'))).toBe('2 of 6 pages drawn · edited il y a 2 heures');
      } finally {
        clock.mockRestore();
      }
    } finally {
      document.documentElement.lang = '';
    }
  });

  it('the main dashboard keeps its gutters inside the safe areas; in the comics workspace the frame’s content does', () => {
    const main = renderDashboard([studioProject()]);
    const root = (heading: HTMLElement) => heading.closest('.max-w-7xl') as HTMLElement;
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
    expect(statusOf(studioCard)).toMatch(/^2 of 6 pages drawn · edited /);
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
    expect(statusOf(done)).toMatch(/^All 3 pages drawn · edited /);
    expect(within(done).getByRole('button', { name: 'Read Spice Market' })).toBeInTheDocument();

    const blank = cardFor('Blank Slate');
    expect(statusOf(blank)).toMatch(/^No pages planned yet · edited /);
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

// The idea form is New comic on both sites: the title is optional, the words and an example come first.
describe('ProjectDashboard — new comic on the main site', () => {
  const openForm = (title: string) => {
    fireEvent.click(screen.getByRole('button', { name: /new comic/i }));
    fireEvent.change(screen.getByLabelText(/^Comic name/), { target: { value: title } });
  };
  const startBlank = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start blank' })); });

  it('opens the idea form once when asked to, creates nothing by itself, and My comics goes back', async () => {
    const onCreateProject = vi.fn().mockResolvedValue(undefined);
    const onNewComicOpened = vi.fn();
    const { props, rerender } = renderDashboard([], { openNewComic: true, onNewComicOpened, onCreateProject });
    expect(screen.getByRole('heading', { level: 1, name: 'What comic are you making?' })).toBeInTheDocument();
    expect(onNewComicOpened).toHaveBeenCalledOnce();
    expect(onCreateProject).not.toHaveBeenCalled();

    rerender(<ProjectDashboard {...props} openNewComic={false} projects={[classicProject()]} />);
    fireEvent.click(screen.getByRole('button', { name: 'My comics' }));
    expect(screen.getByRole('heading', { level: 1, name: 'My comics' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Your comic idea or script')).toBeNull();

    rerender(<ProjectDashboard {...props} openNewComic projects={[classicProject()]} />);
    expect(onNewComicOpened).toHaveBeenCalledTimes(2);
    fireEvent.change(screen.getByLabelText('Your comic idea or script'), { target: { value: 'A lighthouse that answers letters.' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Work step by step' })); });
    expect(onCreateProject).toHaveBeenCalledExactlyOnceWith('', 'studio', 'A lighthouse that answers letters.');
  });

  it('keeps the form and its words, with a friendly error, when creation fails', async () => {
    const failure = Object.assign(new Error("Couldn't reach the studio server. It may be waking up — check your connection and try again in a moment."), {
      kind: 'network'
    });
    renderDashboard([classicProject()], { onCreateProject: vi.fn().mockRejectedValue(failure) });
    openForm('Moon Thieves');
    await startBlank();
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't reach the studio server.");
    expect(screen.getByLabelText(/^Comic name/)).toHaveValue('Moon Thieves');
    expect(screen.getByRole('button', { name: 'Start blank' })).toBeEnabled();
  });

  it('hides technical errors behind a generic message', async () => {
    renderDashboard([classicProject()], { onCreateProject: vi.fn().mockRejectedValue(new TypeError('x is undefined')) });
    openForm('Moon Thieves');
    await startBlank();
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't create your comic. Check your connection and try again.");
  });

  it('the classic editor keeps its own title form, and makes one comic when Enter and Create fire together', async () => {
    let resolve: () => void = () => undefined;
    const onCreateProject = vi.fn(() => new Promise<void>((r) => { resolve = r; }));
    renderDashboard([classicProject()], { onCreateProject });
    openForm('Old School');
    fireEvent.click(screen.getByRole('button', { name: 'Use the classic editor' }));
    // The name typed on the first form came along.
    const input = screen.getByLabelText('Comic title');
    expect(input).toHaveValue('Old School');
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: /creat/i }));
    expect(onCreateProject).toHaveBeenCalledExactlyOnceWith('Old School', 'classic');
    await act(async () => resolve());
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
