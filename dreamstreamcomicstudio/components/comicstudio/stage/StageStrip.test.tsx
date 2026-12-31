// The studio's stage strip (SH-A): five ink-only steps that navigate, one status line with the next step, keyboard use,
// screen-reader names, and phone widths (360 and 320: one 44 px row, 16 px gutters, 44 px touch targets, the marks the one
// way into the stage map). Synthetic docs only.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createEmptyDoc, type AssetRef, type ComicDoc, type Page, type RenderState } from '../../../shared/comic/doc';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import type { FormFactor } from '../mobile/formFactor';
import { stageFacts, stageView } from '../../../shared/comic/stage';
import { pageProgress } from '../board/boardModel';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { StageStrip } from './StageStrip';

const NOW = 1_800_000_000_000;
const picture = (): AssetRef => ({ path: 'u/p/pages/a.webp', source: 'generated', at: NOW });
const render_ = (status: RenderState['status'], asset?: AssetRef): RenderState => ({ status, history: [], ...(asset ? { asset } : {}) });
const page = (n: number, r: RenderState = render_('none')): Page => ({
  id: `pg_${n}`,
  n,
  summary: '',
  layout: '',
  panels: [{ id: `pg_${n}_p1`, n: 1, size: 'medium', shot: 'medium', action: 'A beat', castIds: [], lines: [] }],
  render: r,
  balloons: []
});

/** Story and look set, 12 pages planned and approved, `drawn` of them drawn. */
const drawing = (drawn: number, pages = 12): ComicDoc => {
  const doc = createEmptyDoc('c1', 'The Night Ferry', NOW);
  doc.brief.premise = 'A ferry that only runs after midnight.';
  doc.style = { ...doc.style, status: 'drafted', name: 'Ink wash', spec: 'Soft ink washes.' };
  doc.pages = Array.from({ length: pages }, (_, i) => page(i + 1, i < drawn ? render_('ready', picture()) : render_('none')));
  doc.planStatus = 'approved';
  return doc;
};

const DESK = formFactorFor({ w: 1280, h: 800 });
const PHONE = formFactorFor({ w: 360, h: 740, coarse: true });
const SMALL_PHONE = formFactorFor({ w: 320, h: 568, coarse: true });

const mount = (doc: ComicDoc, ff: FormFactor = DESK, onGo = vi.fn(), behind?: boolean) => {
  const ui = (d: ComicDoc) => (
    <FormFactorProvider value={ff}>
      <StageStrip doc={d} onGo={onGo} behind={behind} />
    </FormFactorProvider>
  );
  const utils = render(ui(doc));
  return { ...utils, onGo, rerenderWith: (d: ComicDoc) => utils.rerender(ui(d)) };
};

const strip = () => screen.getByRole('navigation', { name: 'Comic stages' });
const steps = () => within(within(strip()).getByRole('list')).getAllByRole('button');

afterEach(cleanup);

describe('StageStrip', () => {
  it('shows the five stages in flow order: done ones with a check, the current one by ink weight', () => {
    mount(drawing(6));
    expect(steps().map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Story, done', 'Look, done', 'Pages, done', 'Draw', 'Publish']);
    const current = steps().filter((b) => b.getAttribute('aria-current') === 'step');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent('Draw');
    expect(current[0].className).toContain('font-semibold');
    expect(current[0].className).toContain('text-[var(--ds-ink)]');
    expect(screen.getByRole('button', { name: 'Publish' }).className).toContain('text-[var(--ds-muted)]');
    for (const done of steps().slice(0, 3)) {
      expect(done.querySelector('svg')).not.toBeNull(); // the check
      expect(done.className).not.toContain('font-semibold');
    }
    expect(steps()[3].querySelector('svg')).toBeNull();
  });

  it('says where the comic stands and the next step in one line', () => {
    mount(drawing(6));
    const status = strip().querySelector('[data-stage-status]') as HTMLElement;
    expect(within(status).getByTitle('Drawing · 6 of 12 pages drawn')).toHaveTextContent('Drawing · 6 of 12 pages drawn');
    const next = within(status).getByRole('button', { name: 'Next: draw the rest' });
    // Read in order (the hidden hint aside): where it stands, then the next step.
    const shown = [...status.children].filter((el) => !(el as HTMLElement).hidden).map((el) => el.textContent?.trim());
    expect(shown.join(' ')).toBe('Drawing · 6 of 12 pages drawn Next: draw the rest');
    expect(next).toHaveAccessibleDescription('Opens the Pages tab');
  });

  it('each stage goes to where it is worked, and the next step goes to its place', () => {
    const { onGo } = mount(drawing(6));
    for (const [name, place] of [
      ['Story, done', 'story'],
      ['Look, done', 'style'],
      ['Pages, done', 'pages'],
      ['Draw', 'pages'],
      ['Publish', 'read']
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(onGo).toHaveBeenLastCalledWith(place);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Next: draw the rest' }));
    expect(onGo).toHaveBeenLastCalledWith('pages');
    expect(onGo).toHaveBeenCalledTimes(6);
  });

  it('a new comic points at the composer; an open approval at the approval in the conversation, never at a spend', () => {
    const fresh = mount(createEmptyDoc('c0', 'Untitled comic', NOW));
    const next = screen.getByRole('button', { name: 'Next: tell the Director your idea' });
    expect(next).toHaveAccessibleDescription('Opens the message box');
    fireEvent.click(next);
    expect(fresh.onGo).toHaveBeenLastCalledWith('composer');
    cleanup();

    const doc = drawing(0);
    doc.gate = { id: 'g1', action: { type: 'render_pages' }, title: 'Draw', summary: '', estimateUsd: 0.4, imageCount: 12, model: 'm', createdAt: NOW, status: 'open', reason: 'policy' };
    const gated = mount(doc);
    const review = screen.getByRole('button', { name: 'Next: check the price' });
    expect(review).toHaveAccessibleDescription('Shows the approval in the conversation');
    fireEvent.click(review);
    expect(gated.onGo).toHaveBeenLastCalledWith('approval');
    expect(strip().textContent).not.toMatch(/\$|¢|\d+\s?%/);
  });

  it('with the chat on screen an approval or a plan of work is only pointed at, in one row and in the compact one', () => {
    const doc = createEmptyDoc('c1', 'Night ferry', NOW);
    doc.brief.premise = 'A ferry.';
    doc.gate = { id: 'g1', action: { type: 'render_pages' }, title: 'Draw', summary: '', estimateUsd: 0.4, imageCount: 12, model: 'm', createdAt: NOW, status: 'open', reason: 'policy' };
    const plan = drawing(0);
    plan.workPlan = { id: 'wp_1', kind: 'run', status: 'proposed', createdAt: NOW, steps: [{ id: 's1', kind: 'pages', label: 'Draw 12 pages', count: 12, usd: 0.4, status: 'todo' }] };
    for (const waiting of [doc, plan]) {
      const onGo = vi.fn();
      const ui = (ff: FormFactor, chatShown: boolean) => (
        <FormFactorProvider value={ff}>
          <StageStrip doc={waiting} onGo={onGo} chatShown={chatShown} />
        </FormFactorProvider>
      );
      const view = render(ui(DESK, true));
      const button = within(strip()).getByRole('button', { name: 'Waiting for your yes in the chat' });
      expect(within(strip()).queryByText(/^Next:/)).toBeNull();
      expect(strip().textContent).not.toMatch(/\$/);
      fireEvent.click(button);
      expect(onGo).toHaveBeenLastCalledWith('approval');
      // The chat goes out of sight: the step says what to do again.
      view.rerender(ui(DESK, false));
      expect(within(strip()).queryByRole('button', { name: /Waiting/ })).toBeNull();
      expect(within(strip()).getByRole('button', { name: waiting.gate ? 'Next: check the price' : 'Next: see your book' })).toBeInTheDocument();
      // Compact: the button's name is its two lines, as they are read.
      view.rerender(ui(PHONE, true));
      expect(within(strip()).getByRole('button', { name: `${stageView(stageFacts(waiting)).summary} · Waiting for your yes in the chat` })).toBeInTheDocument();
      cleanup();
    }
  });

  it('while pages draw: beside the chat the run’s name alone; with the board alone its count too; never a next step to press', () => {
    const run = drawing(3);
    run.pages[3].render = render_('rendering');
    const ui = (doc: ComicDoc, ff: FormFactor, chatShown: boolean) => (
      <FormFactorProvider value={ff}>
        <StageStrip doc={doc} onGo={vi.fn()} chatShown={chatShown} />
      </FormFactorProvider>
    );
    const status = () => strip().querySelector<HTMLElement>('[data-stage-status]')!;
    const view = render(ui(run, DESK, true));
    expect(status().textContent).toBe('Drawing');
    expect(within(strip()).queryByRole('button', { name: /^Next:/ })).toBeNull();
    // The pages are still one tap away: the bold stage is where they are.
    expect(within(strip()).getByRole('button', { name: 'Draw' })).toHaveAttribute('aria-current', 'step');
    view.rerender(ui(run, DESK, false));
    expect(status().textContent).toBe('Drawing · 3 of 12 pages drawn');
    expect(within(strip()).queryByRole('button', { name: /^Next:/ })).toBeNull();
    // The compact row is one button to the pages, named by what it shows.
    view.rerender(ui(run, PHONE, false));
    expect(within(strip()).getByRole('button', { name: 'Drawing · 3 of 12 pages drawn' }).textContent).toBe('Drawing · 3 of 12 pages drawn');
    view.rerender(ui(run, PHONE, true));
    expect(within(strip()).getByRole('button', { name: 'Drawing' })).toHaveAccessibleDescription('Opens the Pages tab');
    // Every page drawn once and drawn again: the same words, and no "Ready to publish" while they are on their way.
    const again = drawing(12);
    for (const p of again.pages) p.render = render_('queued', picture());
    view.rerender(ui(again, DESK, true));
    expect(status().textContent).toBe('Drawing');
    view.rerender(ui(again, DESK, false));
    expect(status().textContent).toBe('Drawing · 12 pages drawn · 12 redrawing');
  });

  it('pages changed after they were drawn: drawn and changed, and the step is to redraw them, with the chat or without', () => {
    const doc = drawing(12);
    for (const p of doc.pages) p.render = render_('stale', picture());
    for (const chatShown of [true, false]) {
      const onGo = vi.fn();
      render(
        <FormFactorProvider value={DESK}>
          <StageStrip doc={doc} onGo={onGo} chatShown={chatShown} />
        </FormFactorProvider>
      );
      expect(within(strip()).getByTitle('Pages changed · 12 pages drawn · 12 changed')).toHaveTextContent('Pages changed · 12 pages drawn · 12 changed');
      const next = within(strip()).getByRole('button', { name: 'Next: redraw the changed pages' });
      expect(next).toHaveAccessibleDescription('Opens the Pages tab');
      fireEvent.click(next);
      expect(onGo).toHaveBeenLastCalledWith('pages');
      expect(strip().textContent).not.toMatch(/0 of 12|Ready to publish/);
      cleanup();
    }
  });

  it('never says the bold stage’s own name again: beside "Look" only the looks to compare, and Look is not ticked', () => {
    const doc = drawing(1);
    doc.style.options = [1, 2, 3, 4].map((n) => ({ id: `so_${n}`, name: `Look ${n}`, spec: 'x', render: render_('ready', picture()) }));
    doc.conversation = [
      { id: 'u1', role: 'user', text: 'Show me some looks', at: NOW },
      { id: 'a1', role: 'assistant', text: 'Here are 4 looks.', at: NOW + 1, cards: [{ type: 'style_choice', id: 'sc' }] }
    ];
    mount(doc);
    expect(steps().map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Story, done', 'Look', 'Pages, done', 'Draw', 'Publish']);
    expect(steps()[1]).toHaveAttribute('aria-current', 'step');
    const status = strip().querySelector<HTMLElement>('[data-stage-status]')!;
    expect(within(status).getByTitle('4 looks to compare').textContent).toBe('4 looks to compare');
    expect(within(status).getByRole('button', { name: 'Next: pick a look' })).toBeInTheDocument();
    cleanup();
    // The compact row has no named stages, so the word is needed there.
    mount(doc, PHONE);
    expect(within(strip()).getByRole('button', { name: 'Look · 4 looks to compare · Next: pick a look' })).toBeInTheDocument();
    cleanup();
    // "Pages" beside the bold "Pages": only the plan's own count.
    const plan = drawing(0);
    plan.planStatus = 'draft';
    mount(plan);
    expect(within(strip()).getByTitle('12 pages planned').textContent).toBe('12 pages planned');
  });

  it('any other next step reads the same beside the chat', () => {
    render(
      <FormFactorProvider value={DESK}>
        <StageStrip doc={drawing(6)} onGo={vi.fn()} chatShown />
      </FormFactorProvider>
    );
    expect(within(strip()).getByRole('button', { name: 'Next: draw the rest' })).toBeInTheDocument();
  });

  it('a published comic the server says is behind asks to publish the changes, in the Share sheet', () => {
    const doc = drawing(4, 4);
    doc.publication = { visibility: 'unlisted', status: 'live', slug: 'night-ferry', publishedRev: 1, publishedAt: NOW + 1, languages: ['en'] };
    const { onGo } = mount(doc, DESK, vi.fn(), true);
    const next = screen.getByRole('button', { name: 'Next: publish your changes' });
    expect(next).toHaveAccessibleDescription('Opens the Share sheet');
    fireEvent.click(next);
    expect(onGo).toHaveBeenLastCalledWith('share');
    // One line: the word and the step. No ticks, no map, and never "all pages drawn" beside "Published".
    expect(strip()).toHaveTextContent(/^PublishedNext: publish your changes/);
    expect(within(strip()).queryByRole('list')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stage map' })).toBeNull();
    cleanup();
    mount(doc, PHONE, vi.fn(), true);
    expect(within(strip()).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Published · Next: publish your changes']);
  });

  it.each([['a desktop', DESK], ['a phone', PHONE]])('a finished, published book has no strip at all on %s: its height goes to the pages', (_where, ff) => {
    const doc = drawing(4, 4);
    doc.publication = { visibility: 'unlisted', status: 'live', slug: 'night-ferry', publishedRev: 1, publishedAt: NOW + 1, languages: ['en'] };
    const { container, rerenderWith } = mount(doc, ff, vi.fn(), false);
    expect(container).toBeEmptyDOMElement();
    // A page drawn again is news: one line with it, still without ticks.
    rerenderWith({ ...doc, pages: doc.pages.map((p, i) => (i ? p : { ...p, render: render_('rendering', picture()) })) });
    expect(strip()).toBeTruthy();
    expect(within(strip()).queryByRole('list')).toBeNull();
  });

  it('counts pages the way the Board tab and the reader do: a withheld picture is never drawn, a changed page is drawn and named', () => {
    const doc = drawing(12);
    doc.pages[2].render = render_('ready', { ...picture(), safety: { quarantined: true, at: NOW } });
    doc.pages[4].render = render_('stale', picture());
    for (const d of [doc, makeSampleDoc()]) expect(stageFacts(d).current).toBe(pageProgress(d).ready);
    mount(doc);
    expect(within(strip()).getByTitle('Drawing · 11 of 12 pages drawn · 1 changed')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next: review 1 withheld page' })).toBeTruthy();
  });

  it('keyboard: every step and the next step are native buttons in reading order; arrows, Home and End move along the steps', () => {
    mount(drawing(6));
    const buttons = within(strip()).getAllByRole('button');
    // The five steps, the next step, and the stage map (SH-C2) last.
    expect(buttons.map((b) => b.tagName)).toEqual(Array(7).fill('BUTTON'));
    expect(buttons[6]).toHaveAccessibleName('Stage map');
    for (const b of buttons) {
      expect(b).toHaveAttribute('type', 'button');
      expect(b.tabIndex).toBe(0);
      expect(b.className).toContain('focus-visible:outline');
    }
    const [story, style, , , publish] = steps();
    story.focus();
    fireEvent.keyDown(story, { key: 'ArrowRight' });
    expect(style).toHaveFocus();
    fireEvent.keyDown(style, { key: 'End' });
    expect(publish).toHaveFocus();
    fireEvent.keyDown(publish, { key: 'ArrowRight' });
    expect(publish).toHaveFocus();
    fireEvent.keyDown(publish, { key: 'Home' });
    expect(story).toHaveFocus();
    fireEvent.keyDown(story, { key: 'ArrowLeft' });
    expect(story).toHaveFocus();
  });

  it('tells a screen reader when the stage changes, not on every page drawn', () => {
    const { rerenderWith } = mount(drawing(6));
    const live = strip().querySelector('[aria-live="polite"]') as HTMLElement;
    expect(live.textContent).toBe('');
    rerenderWith(drawing(7));
    expect(live.textContent).toBe('');
    rerenderWith(drawing(12));
    expect(live.textContent).toBe('Cover left. Next: make the cover.');
  });

  it('uses no hue, spark, wash or art colour (ink only), at any width', () => {
    const doc = drawing(12);
    doc.publication = { visibility: 'unlisted', status: 'live', slug: 'night-ferry', publishedRev: 1, publishedAt: NOW + 1, languages: ['en'] };
    const ink = /hue|spark|accent|wash|--ds-art|studio-|success|warning|danger/;
    mount(doc, DESK, vi.fn(), true);
    expect(strip().outerHTML).not.toMatch(ink);
    cleanup();
    mount(drawing(12), PHONE);
    fireEvent.click(screen.getByRole('button', { name: /^Stages:/ }));
    expect(strip().outerHTML).not.toMatch(ink);
    expect(screen.getByRole('list', { name: 'Stage map' }).outerHTML).not.toMatch(ink);
  });

  it('desktop: one row, 12 px side padding to match the header', () => {
    mount(drawing(6));
    expect(strip()).toHaveAttribute('data-stage-strip', 'row');
    expect(strip().className).toContain('px-3');
  });

  it('phone 360: one 44 px row with 16 px gutters: the five stages as marks, and the status with its next step', () => {
    const { onGo } = mount(drawing(6), PHONE);
    expect(strip()).toHaveAttribute('data-stage-strip', 'compact');
    expect(strip().className).toContain('px-4');
    // One row only: no list of named stages until asked for.
    expect(within(strip()).queryByRole('list')).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Stages: Draw, 3 of 5 done' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle.className).toContain('h-11');
    expect(toggle.className).toContain('min-w-11');
    expect([...toggle.querySelectorAll('[data-stage-mark]')].map((m) => m.getAttribute('data-stage-mark'))).toEqual(['done', 'done', 'done', 'current', 'upcoming']);
    // The status is one button: its words are its name (what you see is what a screen reader says), its place the description.
    const status = screen.getByRole('button', { name: 'Drawing · 6 of 12 pages drawn · Next: draw the rest' });
    expect(status.className).toContain('min-h-11');
    expect(status).toHaveAccessibleDescription('Opens the Pages tab');
    // Its two lines, read in order, are that name word for word (never "drawnNext"), so voice control finds it by what
    // it shows (axe's label-in-name check: letters and digits, in order).
    const wordsOf = (text: string | null) => (text ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
    expect(wordsOf(status.textContent)).toBe(wordsOf('Drawing · 6 of 12 pages drawn · Next: draw the rest'));
    // It is the button's label, so it wraps rather than cut a word (the layout smoke counts a cut label as clutter).
    expect(status.innerHTML).not.toContain('truncate');
    fireEvent.click(status);
    expect(onGo).toHaveBeenLastCalledWith('pages');
  });

  it('phone 360: the marks are the one way into the stage map; choosing a stage goes there and closes it', async () => {
    const { onGo } = mount(drawing(6), PHONE);
    // One control for the stages: no second map button beside the marks, no row of named stages.
    expect(within(strip()).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Stages: Draw, 3 of 5 done',
      'Drawing · 6 of 12 pages drawn · Next: draw the rest'
    ]);
    const toggle = screen.getByRole('button', { name: /^Stages:/ });
    expect(toggle).toHaveAttribute('aria-haspopup', 'dialog');
    expect(toggle).toHaveAttribute('title', 'Stage map');
    toggle.focus();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const sheet = screen.getByRole('dialog', { name: 'Stage map' });
    // Every stage by name, what is left in it, and a way there; it opens on the next step.
    expect(within(sheet).getAllByRole('listitem').map((li) => li.querySelector('p')?.textContent)).toEqual([
      'Story · Done',
      'Look · Done',
      'Pages · Done',
      'Draw · Now',
      'Publish · Next'
    ]);
    await waitFor(() => expect(within(sheet).getByRole('button', { name: 'Draw the rest' })).toHaveFocus());
    for (const b of within(sheet).getAllByRole('button', { name: /^(Open|Draw)/ })) expect(b.className).toContain('coarse:h-11');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Open Look' }));
    expect(onGo).toHaveBeenLastCalledWith('style');
    expect(screen.queryByRole('dialog', { name: 'Stage map' })).toBeNull();
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // Escape closes it too, back on the marks.
    fireEvent.click(toggle);
    await waitFor(() => expect(within(screen.getByRole('dialog', { name: 'Stage map' })).getByRole('button', { name: 'Draw the rest' })).toHaveFocus());
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Stage map' })).toBeNull();
    expect(toggle).toHaveFocus();
    expect(onGo).toHaveBeenCalledTimes(1);
  });

  it('phone: the marks are drawn in the text colour (SVG), so the current stage keeps its dot in forced colours', () => {
    mount(drawing(6), PHONE);
    const marks = [...screen.getByRole('button', { name: /^Stages:/ }).querySelectorAll('[data-stage-mark]')];
    const [current, upcoming] = [marks[3], marks[4]];
    expect(current.querySelector('circle')).toHaveAttribute('fill', 'currentColor');
    expect(upcoming.querySelector('circle')).toHaveAttribute('fill', 'none');
    expect(upcoming.querySelector('circle')).toHaveAttribute('stroke', 'currentColor');
    // No mark relies on a background fill, which forced colours replace.
    for (const mark of marks) expect(mark.innerHTML).not.toMatch(/bg-\[/);
  });

  it('phone 320: the map names every stage, done ones included, with the current one as the step', () => {
    mount(drawing(12), SMALL_PHONE);
    fireEvent.click(screen.getByRole('button', { name: 'Stages: Publish, 4 of 5 done' }));
    const rows = within(screen.getByRole('list', { name: 'Stage map' })).getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('p')?.textContent)).toEqual(['Story · Done', 'Look · Done', 'Pages · Done', 'Draw · Done', 'Publish · Now']);
    expect(rows[4]).toHaveAttribute('aria-current', 'step');
    for (const row of rows) expect(row.querySelector('.sr-only')).toBeNull();
  });

  it('a book-posture foldable keeps the strip on the first screen', () => {
    const rect = (x: number, w: number) => ({ x, y: 0, width: w, height: 720, top: 0, left: x, right: x + w, bottom: 720, toJSON: () => ({}) }) as DOMRectReadOnly;
    const fold = formFactorFor({ w: 1100, h: 720, coarse: true, segments: { count: 2, axis: 'horizontal', rects: [rect(0, 540), rect(560, 540)], hinge: { start: 540, end: 560 } } });
    mount(drawing(6), fold);
    expect(strip()).toHaveAttribute('data-stage-strip', 'compact');
    expect(strip().style.maxWidth).toBe('534px');
  });
});
