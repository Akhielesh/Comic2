import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import type { PlanPreview } from '../types';
import { PlanProgress, planRows } from './PlanProgress';
import { PagesTab } from './PagesTab';
import { makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';

const page = (n: number) => ({
  n,
  summary: `Mina reaches the rail, page ${n}.`,
  panels: [
    { n: 1, box: { x: 0, y: 0, w: 1, h: 0.5 }, shot: 'wide' as const, speech: 1, captions: 1, sfx: 0 },
    { n: 2, box: { x: 0, y: 0.5, w: 1, h: 0.5 }, shot: 'close_up' as const, speech: 0, captions: 0, sfx: 0 }
  ]
});
const preview = (over: Partial<PlanPreview> = {}): PlanPreview => ({
  id: 'plan_1', phase: 'pages', total: 4, done: 1, outline: [1, 2, 3, 4].map((n) => ({ n, summary: `Beat ${n}.` })), pages: { 1: page(1) }, startedAt: Date.now(), streamIds: ['s'], ...over
});

afterEach(() => vi.useRealTimers());

describe('watching the plan', () => {
  it('one row per page from the start; the outline sentence gives way to the written page in the same row', () => {
    render(<PlanProgress preview={preview()} aspect="2:3" />);
    expect(screen.getByRole('status').textContent).toBe('Writing page 2 of 4');
    expect(screen.getByRole('progressbar', { name: 'Pages written' }).getAttribute('aria-valuetext')).toBe('1 of 4 pages');
    const rows = within(screen.getByRole('list', { name: 'Pages of the plan' })).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    expect(rows[0].textContent).toContain('2 panels, 2 lines');
    expect(rows[0].textContent).toContain('Mina reaches the rail, page 1.');
    expect(rows[0].textContent).not.toContain('Beat 1.');
    expect(rows[1].textContent).toContain('Writing now');
    expect(rows[1].textContent).toContain('Beat 2.');
    expect(rows[2].textContent).toContain('Not written yet');
  });

  it('while the story is paced no page counts as done, and every page already has its place', () => {
    render(<PlanProgress preview={preview({ phase: 'outline', done: 0, outline: [], pages: {} })} aspect="2:3" />);
    expect(screen.getByRole('status').textContent).toBe('Pacing the story over 4 pages');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(planRows(preview({ phase: 'outline', pages: {} })).every((r) => r.state === 'waiting')).toBe(true);
  });

  it('the clock appears after ten seconds, counted on this device: nothing is asked of the server', () => {
    vi.useFakeTimers();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    render(<PlanProgress preview={preview({ startedAt: Date.now() })} aspect="2:3" />);
    const clock = () => document.querySelector('[data-plan-clock]')?.textContent;
    expect(clock()).toBeUndefined();
    act(() => void vi.advanceTimersByTime(12_000));
    expect(clock()).toBe('12s');
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('the Pages tab shows it in place of the empty page, and as a strip over a plan that is being replaced', () => {
    const empty = makeSampleDoc((d) => { d.pages = []; d.planStatus = 'none'; });
    const first = render(<PagesTab studio={makeStudio(empty, { planPreview: preview() })} doc={empty} />);
    expect(screen.getByRole('list', { name: 'Pages of the plan' })).toBeTruthy();
    expect(screen.queryByText('No pages yet')).toBeNull();
    first.unmount();
    const planned = makeSampleDoc();
    render(<PagesTab studio={makeStudio(planned, { planPreview: preview() })} doc={planned} />);
    expect(screen.getByRole('list', { name: 'Pages of the new plan' })).toBeTruthy();
    expect(screen.getByText('The pages below stay as they are until the new plan is finished.')).toBeTruthy();
    expect(screen.getByRole('article', { name: 'Page 1' })).toBeTruthy();
  });
});
