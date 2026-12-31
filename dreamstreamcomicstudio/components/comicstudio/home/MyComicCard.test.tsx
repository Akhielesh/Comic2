/**
 * My comics' card (SH-B): one control per job and none inside another, the next step as a deep link that only opens a
 * place, Read only once a page is drawn, every older action in the ⋯ menu, a cover box sized before it loads, the
 * phone row, and no colour or price anywhere on it. Synthetic comics only.
 */
import React from 'react';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicState, Project } from '../../../types';
import type { StageFacts } from '../../../shared/comic/stage';
import { myComicCard, type CardStageRow } from './homeModel';
import { MY_COMIC_CARD, MY_COMIC_COVER, MyComicCard, MyComicCardPlaceholder, studioHref, type MyComicCardActions } from './MyComicCard';

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 10, 20, 12);

beforeEach(() => {
  // jsdom has no ResizeObserver; the menu's popper measures with it.
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const state = (patch: Record<string, unknown> = {}): ComicState =>
  ({
    step: 0, maxStepReached: 0, script: '', scenes: [], styleVariants: [], stylePrompt: '', styleCategory: '', styleAspectRatio: '2:3',
    imageResolution: '2K', characters: [], items: [], locations: [], layoutType: 'grid', panels: [], ...patch
  }) as ComicState;
const studio = (patch: Record<string, unknown> = {}, row: Partial<Project> = {}): Project => ({
  id: 's1', name: 'Spice Market', createdAt: NOW - 30 * HOUR, updatedAt: NOW - 2 * HOUR,
  state: state({ studioVersion: 4, studioPages: 12, studioRendered: 6, coverImageUrl: 'https://cdn.test/cover.webp', ...patch }), ...row
});
const classic = (patch: Record<string, unknown> = {}): Project => ({
  id: 'c1', name: 'Old Wizard Comic', createdAt: NOW - 30 * HOUR, updatedAt: NOW - 2 * HOUR, state: state({ pipelineMode: 'classic', ...patch })
});
const draw = (drawn: number, next: StageFacts['next'] = 'draw_rest'): StageFacts => ({
  v: 1, stage: 'draw', done: ['story', 'style', 'plan'], pages: 12, planned: 12, drawn, current: drawn, outOfDate: 0, drawing: 0, withheld: 0, failed: 0, looks: 0, paused: false, next
});

const actions = (): MyComicCardActions => ({
  open: vi.fn(), read: vi.fn(), startRename: vi.fn(), finishRename: vi.fn(), toggleFeatured: vi.fn(), details: vi.fn(), duplicate: vi.fn(), askDelete: vi.fn()
});

const renderCard = (project: Project, row?: CardStageRow, opts: { status?: 'loading' | 'settled'; renaming?: boolean; priority?: boolean } = {}) => {
  const a = actions();
  const model = myComicCard(project, row, opts.status ?? 'settled', NOW, 'en');
  const utils = render(<MyComicCard project={project} model={model} renaming={!!opts.renaming} priority={opts.priority} actions={a} />);
  const card = screen.getByRole('article', { name: project.name.trim() || 'Untitled comic' });
  return { ...utils, card, actions: a, model };
};

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const openMenu = async (card: HTMLElement, title: string) => {
  const trigger = within(card).getByRole('button', { name: `More for ${title}` });
  trigger.focus();
  fireEvent.keyDown(trigger, { key: 'Enter' });
  await flush();
  return screen.getByRole('menu');
};

const tokens = (el: Element): string[] => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
const statusLine = (card: HTMLElement) => card.querySelector('[data-slot="card-status"]') as HTMLElement;
/** The status line as it reads (its parts' no-break spaces read as spaces). */
const statusOf = (card: HTMLElement) => statusLine(card).textContent?.replace(/\s+/g, ' ');
const INTERACTIVE = 'a[href],button,input,select,textarea,[role="button"],[role="link"],[role="menuitem"],[tabindex]:not([tabindex="-1"])';

describe('MyComicCard: structure', () => {
  it('is an article named by its title, whose heading holds the one primary control, and no control holds another', () => {
    const { card } = renderCard(studio(), { stage: draw(6), attention: null });
    const heading = within(card).getByRole('heading', { level: 3, name: 'Spice Market' });
    const controls = heading.querySelectorAll(INTERACTIVE);
    expect(controls).toHaveLength(1);
    expect(controls[0]).toHaveAttribute('data-card-primary');
    expect(controls[0].tagName).toBe('BUTTON');
    for (const control of card.querySelectorAll(INTERACTIVE)) {
      expect(control.querySelector(INTERACTIVE), control.outerHTML.slice(0, 80)).toBeNull();
    }
    // In reading order: the title, the ⋯ menu, the next step, Read.
    expect(within(card).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Spice Market', 'More for Spice Market', 'Read Spice Market']);
    expect(within(card).getAllByRole('link')).toHaveLength(1);
  });

  it('a tap anywhere on the card opens the comic as it was left; its own controls never also open it', () => {
    const { card, actions: a } = renderCard(studio(), { stage: draw(6), attention: null });
    expect(statusOf(card)).toBe('6 of 12 pages drawn · 2h ago');
    fireEvent.click(statusLine(card));
    expect(a.open).toHaveBeenCalledExactlyOnceWith('s1', null);
    fireEvent.click(within(card).getByRole('button', { name: 'Read Spice Market' }));
    expect(a.read).toHaveBeenCalledExactlyOnceWith('s1');
    fireEvent.click(within(card).getByRole('link', { name: /^Next:/ }));
    expect(a.open).toHaveBeenCalledTimes(2);
    expect(a.open).toHaveBeenLastCalledWith('s1', 'pages');
  });

  it('a click on the open ⋯ menu’s own surface (outside the card, though React bubbles it through) never opens the comic', async () => {
    const { card, actions: a } = renderCard(studio(), { stage: draw(6), attention: null });
    const menu = await openMenu(card, 'Spice Market');
    fireEvent.click(menu);
    fireEvent.click(menu.querySelector('[role="separator"]') ?? menu);
    expect(a.open).not.toHaveBeenCalled();
  });
});

describe('MyComicCard: stage, status and the next step', () => {
  it('shows the five stages as ink marks, the stage word, the status line and a next step that deep-links', () => {
    const { card } = renderCard(studio(), { stage: draw(6), attention: null });
    const line = card.querySelector('[data-slot="stage-line"]') as HTMLElement;
    expect([...line.querySelectorAll('[data-stage-mark]')].map((m) => m.getAttribute('data-stage-mark'))).toEqual(['done', 'done', 'done', 'current', 'upcoming']);
    expect(line).toHaveTextContent('Stage 4 of 5: Drawing');
    expect(statusOf(card)).toBe('6 of 12 pages drawn · 2h ago');
    // Never cut, so no tooltip stands in for it (touch has none): each part moves to the next line whole.
    const status = statusLine(card);
    expect(status).not.toHaveAttribute('title');
    expect(tokens(status)).not.toContain('truncate');
    expect([...status.querySelectorAll('[data-slot="status-part"]')].map((part) => part.textContent)).toEqual(['6 of 12 pages drawn\u00a0·', '2h ago']);
    const next = within(card).getByRole('link', { name: 'Next: draw the rest, Spice Market' });
    expect(next).toHaveAttribute('href', studioHref('s1', 'pages'));
    expect(studioHref('s1', 'pages')).toBe('/?view=studio&id=s1&task=pages');
    expect(next).toHaveAccessibleDescription('Opens the comic’s Pages tab');
  });

  it('a drawn book whose pages all changed: "Pages changed", twelve drawn pages, and the way to redraw them', () => {
    const changed: StageFacts = { ...draw(12), stage: 'publish', done: ['story', 'style', 'plan', 'draw'], current: 0, outOfDate: 12, next: 'publish' };
    const { card, actions: a } = renderCard(studio(), { stage: changed, attention: null });
    expect(card.querySelector('[data-slot="stage-line"]')).toHaveTextContent('Stage 5 of 5: Pages changed');
    expect(statusOf(card)).toBe('12 pages drawn · 12 changed · 2h ago');
    expect(card.textContent).not.toMatch(/0 of 12|Ready to publish/);
    fireEvent.click(within(card).getByRole('link', { name: 'Next: redraw the changed pages, Spice Market' }));
    expect(a.open).toHaveBeenCalledExactlyOnceWith('s1', 'pages');
  });

  it('a new tab or a modifier click follows the link; a plain click opens here and nothing starts', () => {
    const { card, actions: a } = renderCard(studio(), { stage: draw(6), attention: null });
    const next = within(card).getByRole('link', { name: /^Next:/ });
    const withCtrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    next.dispatchEvent(withCtrl);
    expect(withCtrl.defaultPrevented).toBe(false);
    expect(a.open).not.toHaveBeenCalled();
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    next.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
    expect(a.open).toHaveBeenCalledExactlyOnceWith('s1', 'pages');
  });

  it('Needs you: an ink chip on the cover, heard right after the title, and the next step is what waits', () => {
    const { card } = renderCard(studio(), { stage: draw(6, 'review_estimate'), attention: 'approval' });
    expect(card).toHaveAttribute('data-needs-you', 'true');
    const chip = card.querySelector('[data-slot="needs-you"]') as HTMLElement;
    expect(chip).toHaveTextContent('Needs you');
    expect(tokens(chip)).toEqual(expect.arrayContaining(['text-[var(--ds-ink)]', 'bg-[var(--ds-raised)]']));
    // The cover's chip is seen, not read (it comes before the heading); the words after the heading say it once.
    expect(chip).toHaveAttribute('aria-hidden', 'true');
    const heading = within(card).getByRole('heading', { level: 3, name: 'Spice Market' });
    const after = document.createRange();
    after.setStartAfter(heading);
    after.setEndAfter(card.lastChild!);
    expect(after.toString()).toMatch(/^Needs you/);
    expect(within(card).getAllByText('Needs you').filter((el) => !el.closest('[aria-hidden="true"]'))).toHaveLength(1);
    expect(within(card).getByRole('link', { name: 'Next: check the price, Spice Market' })).toHaveAttribute('href', '/?view=studio&id=s1&task=conversation');
  });

  it('a finished comic: Read is the next step and the only button beside the menu', () => {
    const done: StageFacts = { ...draw(12, 'read'), stage: 'publish', done: ['story', 'style', 'plan', 'draw', 'publish'] };
    const { card } = renderCard(studio({ studioRendered: 12 }), { stage: done, attention: null });
    expect(within(card).queryByRole('link')).toBeNull();
    const read = within(card).getByRole('button', { name: 'Read Spice Market' });
    expect(read).toHaveAttribute('data-variant', 'outline');
    expect(within(card).getByText('Every stage done:')).toHaveClass('sr-only');
    expect(within(card).getByText('Published')).toBeInTheDocument();
    // Nothing left to count: one check, not five marks, and it never says it needs you.
    expect(card.querySelector('[data-stage-complete]')).not.toBeNull();
    expect(card.querySelectorAll('[data-stage-mark]')).toHaveLength(0);
    expect(card).not.toHaveTextContent('Needs you');
  });

  it('no Read before a page is drawn', () => {
    const { card } = renderCard(studio({ studioRendered: 0 }), { stage: draw(0, 'draw_pages'), attention: null });
    expect(within(card).queryByRole('button', { name: /^Read/ })).toBeNull();
    expect(within(card).getByRole('link', { name: 'Next: draw the pages, Spice Market' })).toBeInTheDocument();
  });

  it('an older comic reads "Open to see" with its row counts and a plain Open; while the read runs, a placeholder', () => {
    const older = renderCard(studio({ studioPages: 10, studioRendered: 3 }), { attention: null });
    expect(within(older.card).getByText('Open to see')).toBeInTheDocument();
    expect(statusOf(older.card)).toBe('3 of 10 pages drawn · 2h ago');
    const open = within(older.card).getByRole('link', { name: 'Open, Spice Market' });
    expect(open).toHaveAttribute('href', '/?view=studio&id=s1');
    fireEvent.click(open);
    expect(older.actions.open).toHaveBeenCalledExactlyOnceWith('s1', null);
    cleanup();
    const pending = renderCard(studio(), undefined, { status: 'loading' });
    const line = pending.card.querySelector('[data-slot="stage-line"]') as HTMLElement;
    expect(line.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(line.textContent).toBe('');
  });

  it('a classic comic: its editor, its step, Edit (a button: no studio URL), and a build’s progress', () => {
    const { card, actions: a } = renderCard(classic({ generationStatus: { isActive: true, progress: 40, estimatedTimeRemaining: '2m', logs: [] } }));
    expect(within(card).getByText('Classic editor')).toBeInTheDocument();
    expect(within(card).getByRole('progressbar', { name: 'Building' })).toHaveAttribute('aria-valuetext', '40%, about 2m left');
    expect(within(card).queryByRole('link')).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'Edit, Old Wizard Comic' }));
    expect(a.open).toHaveBeenCalledExactlyOnceWith('c1', null);
    cleanup();
    // Before its first batch a build has no time left to give: the bar and the line say only how far it is.
    const starting = renderCard(classic({ generationStatus: { isActive: true, progress: 0, estimatedTimeRemaining: 'Calculating...', logs: [] } }));
    expect(within(starting.card).getByRole('progressbar', { name: 'Building' })).toHaveAttribute('aria-valuetext', '0%');
    expect(statusOf(starting.card)).toBe('Building · 0% · 2h ago');
  });
});

describe('MyComicCard: the ⋯ menu keeps every older action', () => {
  it('studio: Rename, Mark as featured, Details and Delete… (no Duplicate: a studio comic cannot be copied yet)', async () => {
    const { card, actions: a } = renderCard(studio(), { stage: draw(6), attention: null });
    const menu = await openMenu(card, 'Spice Market');
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((i) => i.getAttribute('aria-label') ?? i.textContent)).toEqual(['Rename', 'Mark as featured', 'Details', 'Delete…']);
    expect(within(menu).queryByRole('menuitem', { name: /Duplicate/ })).toBeNull();
    expect(menu).not.toHaveTextContent(/Duplicate|Not yet for studio comics/);
    expect(a.duplicate).not.toHaveBeenCalled();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Mark as featured' }));
    await flush();
    expect(a.toggleFeatured).toHaveBeenCalledExactlyOnceWith('s1');
    expect(screen.queryByRole('menu')).toBeNull();
    for (const [name, fn] of [['Rename', a.startRename], ['Details', a.details], ['Delete…', a.askDelete]] as const) {
      fireEvent.click(within(await openMenu(card, 'Spice Market')).getByRole('menuitem', { name }));
      await flush();
      expect(fn).toHaveBeenCalledExactlyOnceWith('s1');
    }
  });

  it('PUB-2: Start issue N in the menu, and a young or simple creator’s "Make book N"', async () => {
    for (const [kids, words] of [[false, 'Start issue 2'], [true, 'Make book 2']] as const) {
      const project = studio();
      const a = { ...actions(), startIssue: vi.fn() };
      const model = { ...myComicCard(project, { stage: draw(6), attention: null }, 'settled', NOW, 'en'), nextIssue: { from: 's1', n: 2, ...(kids ? { kids: true as const } : {}) } };
      render(<MyComicCard project={project} model={model} renaming={false} actions={a} />);
      const card = screen.getByRole('article', { name: 'Spice Market' });
      const menu = await openMenu(card, 'Spice Market');
      fireEvent.click(within(menu).getByRole('menuitem', { name: words }));
      await flush();
      expect(a.startIssue).toHaveBeenCalledExactlyOnceWith('s1', 2);
      cleanup();
    }
  });

  it('classic: Duplicate works; a featured comic shows its star and offers to unmark it', async () => {
    const { card, actions: a } = renderCard(classic({ isFeatured: true }));
    expect(within(card).getByRole('img', { name: 'Featured' })).toBeInTheDocument();
    const menu = await openMenu(card, 'Old Wizard Comic');
    expect(within(menu).getByRole('menuitem', { name: 'Unmark as featured' })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Duplicate' }));
    expect(a.duplicate).toHaveBeenCalledExactlyOnceWith('c1');
  });

  it('rename: the title becomes a field; Enter saves and focus comes back to the title', () => {
    const project = studio();
    const a = actions();
    const model = myComicCard(project, { stage: draw(6), attention: null }, 'settled', NOW, 'en');
    const view = render(<MyComicCard project={project} model={model} renaming actions={a} />);
    const field = screen.getByRole('textbox', { name: 'Comic title' });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: 'The Spice Thief' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(a.finishRename).toHaveBeenCalledExactlyOnceWith('s1', 'The Spice Thief');
    view.rerender(<MyComicCard project={project} model={model} renaming={false} actions={a} />);
    expect(screen.getByRole('button', { name: 'Spice Market' })).toHaveFocus();
  });

  it('rename: Escape cancels; leaving the field saves and leaves focus where it went', () => {
    const project = studio();
    const a = actions();
    const model = myComicCard(project, undefined, 'settled', NOW, 'en');
    const view = render(<><MyComicCard project={project} model={model} renaming actions={a} /><button type="button">Elsewhere</button></>);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Comic title' }), { key: 'Escape' });
    expect(a.finishRename).toHaveBeenCalledExactlyOnceWith('s1', null);
    view.rerender(<><MyComicCard project={project} model={model} renaming={false} actions={a} /><button type="button">Elsewhere</button></>);
    view.rerender(<><MyComicCard project={project} model={model} renaming actions={a} /><button type="button">Elsewhere</button></>);
    const field = screen.getByRole('textbox', { name: 'Comic title' });
    fireEvent.change(field, { target: { value: 'Kept' } });
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    elsewhere.focus();
    fireEvent.blur(field);
    expect(a.finishRename).toHaveBeenLastCalledWith('s1', 'Kept');
    view.rerender(<><MyComicCard project={project} model={model} renaming={false} actions={a} /><button type="button">Elsewhere</button></>);
    expect(elsewhere).toHaveFocus();
  });
});

describe('MyComicCard: the cover', () => {
  it('is a box of fixed proportions before anything loads, its picture lazy and decorative', () => {
    const { card } = renderCard(studio(), { stage: draw(6), attention: null });
    const box = card.querySelector('[data-slot="my-comic-cover"]') as HTMLElement;
    expect(tokens(box)).toEqual(expect.arrayContaining(['aspect-[3/4]', 'relative', 'overflow-hidden']));
    const img = box.querySelector('img') as HTMLImageElement;
    expect(img).toHaveAttribute('src', 'https://cdn.test/cover.webp');
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('decoding', 'async');
    // Laid over the reserved box, framed from the top: it never changes the card's size.
    expect(tokens(img)).toEqual(expect.arrayContaining(['absolute', 'inset-0', 'object-cover', 'object-top']));
  });

  it('the first row loads at once; a failed picture falls back to the next one, then to a drawing', () => {
    const project = studio({ panels: [{ id: 'p', imageUrl: 'https://cdn.test/panel.webp' }] });
    const { card } = renderCard(project, { stage: draw(6), attention: null }, { priority: true });
    const first = card.querySelector('[data-slot="my-comic-cover"] img') as HTMLImageElement;
    expect(first).toHaveAttribute('loading', 'eager');
    expect(first).toHaveAttribute('fetchpriority', 'high');
    act(() => void fireEvent.error(first));
    const second = card.querySelector('[data-slot="my-comic-cover"] img') as HTMLImageElement;
    expect(second).toHaveAttribute('src', 'https://cdn.test/panel.webp');
    expect(second).toHaveAttribute('loading', 'lazy');
    act(() => void fireEvent.error(second));
    expect(card.querySelector('[data-slot="my-comic-cover"] img')).toBeNull();
    expect(card.querySelector('[data-slot="cover-empty"]')).not.toBeNull();
  });

  it('with no picture at all: the drawing in the same box', () => {
    const { card } = renderCard(studio({ coverImageUrl: undefined }), { stage: draw(0, 'draw_pages'), attention: null });
    expect(card.querySelector('[data-slot="my-comic-cover"] [data-slot="cover-empty"] svg')).not.toBeNull();
  });
});

describe('MyComicCard: no colour, no spark, no price', () => {
  it('reads ink and paper only: no hue, wash, spark, studio or art tint, no fill, no money', () => {
    const { container } = renderCard(studio(), { stage: draw(6, 'review_estimate'), attention: 'approval' });
    expect(container.innerHTML).not.toMatch(/--ds-(?:hue|wash|spark|studio|art-|chart-seq|chart-div)/);
    expect(container.querySelector('[data-variant="create"], [data-variant="default"]')).toBeNull();
    expect(container.textContent).not.toMatch(/\$|¢|USD|cents?\b/);
  });
});

describe('MyComicCard: a handmade book’s cover', () => {
  it('shows the child’s whole cover, contained on its measured paper tone (art tint only there; words stay ink)', () => {
    const { card } = renderCard(studio({ coverFit: 'contain', coverTone: '#f7f5ee' }), { stage: draw(6), attention: null });
    const cover = card.querySelector('[data-slot="my-comic-cover"]') as HTMLElement;
    expect(cover).toHaveAttribute('data-cover-fit', 'contain');
    expect(tokens(cover)).toEqual(expect.arrayContaining(['ds-art-scope', 'bg-[var(--ds-art-soft)]']));
    expect(cover.style.getPropertyValue('--ds-art')).toBe('#f7f5ee');
    const img = cover.querySelector('img') as HTMLImageElement;
    expect(tokens(img).join(' ')).toMatch(/object-contain/);
    expect(tokens(img)).not.toContain('object-top');
    // A tone that is not a colour is never written into the style.
    const odd = renderCard({ ...studio({ coverFit: 'contain', coverTone: 'url(x)' }), id: 's2', name: 'Odd' }, { stage: draw(6), attention: null });
    expect((odd.card.querySelector('[data-slot="my-comic-cover"]') as HTMLElement).style.getPropertyValue('--ds-art')).toBe('');
  });
});

/** The app folder, where tailwind.config.cjs lives. */
const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const req = createRequire(path.join(APP_ROOT, 'package.json'));
const tailwindConfig = req(path.join(APP_ROOT, 'tailwind.config.cjs'));
const compile = async (classes: string[]): Promise<postcss.Root> => {
  const tailwind = req('tailwindcss') as (config: unknown) => postcss.AcceptedPlugin;
  const result = await postcss([tailwind({ ...tailwindConfig, content: [{ raw: `<div class="${classes.join(' ')}"></div>`, extension: 'html' }] })]).process('@tailwind utilities;', { from: undefined });
  return postcss.parse(result.css);
};
const rule = (root: postcss.Root, cls: string) => {
  const found: Array<{ decls: Record<string, string>; media: string | null }> = [];
  root.walkRules((r) => {
    if (r.selector.replace(/\\2c /g, ',').replace(/\\/g, '') !== `.${cls}`) return;
    const decls: Record<string, string> = {};
    r.walkDecls((d) => void (decls[d.prop] = d.value));
    found.push({ decls, media: r.parent?.type === 'atrule' ? (r.parent as postcss.AtRule).params : null });
  });
  expect(found, cls).toHaveLength(1);
  return found[0];
};

describe('MyComicCard on a phone (360 px, 16 px gutters)', () => {
  it('is a row below 640 px (the cover in a 5 rem column, the words and the buttons beside it) and a book on a shelf from 640 px', async () => {
    const { card } = renderCard(studio(), { stage: draw(6), attention: null });
    expect(tokens(card)).toEqual(expect.arrayContaining(MY_COMIC_CARD.split(' ')));
    const root = await compile([...MY_COMIC_CARD.split(' '), ...MY_COMIC_COVER.split(' '), 'col-start-2', 'sm:contents', 'sm:row-start-3']);
    expect(rule(root, 'grid-cols-[5rem_minmax(0,1fr)]')).toEqual({ decls: { 'grid-template-columns': '5rem minmax(0,1fr)' }, media: null });
    expect(rule(root, 'sm:grid-cols-1').media).toBe('(min-width: 640px)');
    // A page's own proportions at every width: the art is never a slice of itself.
    expect(rule(root, 'aspect-[3/4]')).toEqual({ decls: { 'aspect-ratio': '3/4' }, media: null });
    // On a phone the buttons are a row in the words' column; from 640 px each takes its own place in the card's grid.
    const buttons = card.querySelector('[data-slot="card-actions"]')!;
    expect(tokens(buttons)).toEqual(expect.arrayContaining(['col-start-2', 'flex', 'sm:contents']));
    expect(tokens(within(card).getByRole('link', { name: /^Next:/ }))).toContain('sm:row-start-3');
    expect(tokens(within(card).getByRole('button', { name: 'Read Spice Market' }))).toEqual(expect.arrayContaining(['sm:row-start-1', 'sm:self-end', 'sm:justify-self-end']));
    // Every part names its row from 640 px: one left to the browser would be pushed under the buttons.
    expect(tokens(card.querySelector('[data-slot="my-comic-cover"]')!)).toEqual(expect.arrayContaining(['sm:col-start-1', 'sm:row-start-1']));
    expect(tokens(card.querySelector('[data-slot="card-words"]')!)).toEqual(expect.arrayContaining(['sm:col-start-1', 'sm:row-start-2']));
    // At 360 px the card is 328 px (16 px gutters): 12 px padding, an 80 px cover, a 12 px gap, 210 px of words.
    const inner = 360 - 2 * 16 - 2 - 2 * 12;
    expect(inner - 80 - 12).toBeGreaterThanOrEqual(200);
  });

  it('the whole status shows at 360 px: its parts break onto their own lines, nothing is cut or left to a tooltip', async () => {
    const { card } = renderCard(studio(), { stage: { ...draw(11), outOfDate: 1, current: 10 }, attention: null });
    expect(statusOf(card)).toBe('11 of 12 pages drawn · 1 changed · 2h ago');
    const status = statusLine(card);
    // 13 px words in a 194 px column hold about 27 characters: the line has to break, and it may only between parts.
    expect(tokens(status)).not.toEqual(expect.arrayContaining(['truncate']));
    expect(tokens(status).some((t) => t.startsWith('line-clamp'))).toBe(false);
    const parts = [...status.querySelectorAll('[data-slot="status-part"]')];
    expect(parts.map((part) => part.textContent)).toEqual(['11 of 12 pages drawn\u00a0·', '1 changed\u00a0·', '2h ago']);
    for (const part of parts) expect(tokens(part)).toEqual(expect.arrayContaining(['inline-block', 'max-w-full', '[overflow-wrap:anywhere]']));
    const root = await compile(['inline-block', 'max-w-full']);
    expect(rule(root, 'inline-block').decls).toEqual({ display: 'inline-block' });
    expect(rule(root, 'max-w-full').decls).toEqual({ 'max-width': '100%' });
  });

  it('nothing can push the card wider than its column: every text clips or wraps, every flex child may shrink', () => {
    const { card } = renderCard(studio({}, { name: 'An Exceptionally Long Comic Title That Has To Clip Inside Its Card Without Pushing Anything' }), { stage: draw(6), attention: null });
    expect(tokens(card)).toEqual(expect.arrayContaining(['min-w-0', 'overflow-hidden']));
    const title = card.querySelector('[data-card-primary] [data-user-content]')!;
    expect(tokens(title)).toEqual(expect.arrayContaining(['line-clamp-2', '[overflow-wrap:anywhere]']));
    const next = within(card).getByRole('link', { name: /^Next:/ });
    expect(tokens(next)).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'h-auto', 'min-h-8']));
    // The next step's words say what happens: they wrap inside the button, never end in an ellipsis.
    const label = next.querySelector('[data-slot="button-label"]')!;
    expect(tokens(label)).toEqual(expect.arrayContaining(['whitespace-normal', '[overflow-wrap:anywhere]', 'min-w-0']));
    expect(tokens(label)).not.toContain('truncate');
    expect(tokens(card.querySelector('[data-slot="card-actions"]')!)).toContain('min-w-0');
  });

  it('every control is a 44 px target on a coarse pointer', () => {
    const { card } = renderCard(studio(), { stage: draw(6), attention: null });
    for (const control of [within(card).getByRole('link', { name: /^Next:/ }), within(card).getByRole('button', { name: 'Read Spice Market' })]) {
      expect(tokens(control)).toContain('coarse:min-h-[var(--ds-density-touch)]');
    }
    expect(tokens(within(card).getByRole('button', { name: 'More for Spice Market' }))).toEqual(
      expect.arrayContaining(['coarse:min-h-[var(--ds-density-touch)]', 'coarse:min-w-[var(--ds-density-touch)]'])
    );
    // The title's own control reaches 44 px through its hit area, which reaches under ⋯ beside it: ⋯ is positioned and
    // later in the page, so it paints above that area and keeps its own 44 px.
    expect(tokens(within(card).getByRole('button', { name: 'Spice Market' }))).toEqual(expect.arrayContaining(["coarse:before:-inset-3"]));
    expect(tokens(within(card).getByRole('button', { name: 'More for Spice Market' }))).toContain('relative');
  });

  it('the placeholder has the same footprint as a card', () => {
    const { container } = render(<MyComicCardPlaceholder />);
    const box = container.firstElementChild as HTMLElement;
    expect(box).toHaveAttribute('aria-hidden', 'true');
    expect(tokens(box)).toEqual(expect.arrayContaining(MY_COMIC_CARD.split(' ')));
    expect(tokens(box.querySelector('[data-slot="skeleton"]')!)).toContain('aspect-[3/4]');
  });
});
