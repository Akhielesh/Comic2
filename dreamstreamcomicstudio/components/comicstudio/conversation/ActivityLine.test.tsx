import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { labelInName } from '../mobile/testing/labelInName';
import { ActivityLine, PlanRunProgress, activityCost, planActivityOf, planRunLabel, presencePlace, runningPlanOf, savedSince } from './ActivityLine';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import type { WorkPlan, WorkStep } from '../../../shared/comic/doc';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices } from './testing/fixtures';
import type { ActivityItem, StudioPresence } from '../types';

// Dollar figures below are what admins / own-key users see; the governed wording has its own tests.
beforeEach(showDollarPrices);
afterEach(resetUsageStatus);

const item = (id: string, label: string, cost?: 'free' | 'text' | 'image'): ActivityItem =>
  ({ id, label, phase: 'start', at: 1, ...(cost ? { cost } : {}) }) as ActivityItem;

describe('ActivityLine', () => {
  it('with the board out of sight, the status itself opens it ("Drawing page 3… View") — one row, its name says what it shows', () => {
    const onView = vi.fn();
    render(<ActivityLine studio={makeFakeStudio({ busy: true, activity: [item('a', 'Drawing page 3', 'image')] })} onView={onView} />);
    const view = screen.getByRole('button', { name: 'Drawing page 3… View the pages' });
    expect(view.closest('[role="status"]')).not.toBeNull();
    expect(labelInName(view).ok).toBe(true);
    fireEvent.click(view);
    expect(onView).toHaveBeenCalledTimes(1);
    // Touch: a real 44 px target.
    expect(view.className).toContain('coarse:min-h-[44px]');
  });

  it('is hidden when nothing is happening', () => {
    const { container } = render(<ActivityLine studio={makeFakeStudio()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('a reload or second tab hearing renders through an attach only: says what the comic shows, as with no stream, and Stop stays', () => {
    // The renders' start lines went out before the attach joined, so no step is active: the doc's count speaks.
    const { unmount } = render(<ActivityLine studio={makeFakeStudio({ busy: true, attachOnly: true, renderingTotal: 2 })} />);
    expect(screen.getByRole('status')).toHaveTextContent('2 pictures still drawing…');
    expect(screen.getByRole('button', { name: /Stop/ })).toBeInTheDocument();
    unmount();
    // A step the attach hears afterwards still wins, as on any stream.
    render(<ActivityLine studio={makeFakeStudio({ busy: true, attachOnly: true, renderingTotal: 2, activity: [item('a', 'Drawing page 3', 'image')] })} />);
    expect(screen.getByRole('status')).toHaveTextContent('Drawing page 3…');
  });

  it('this tab’s own stream before its first step reads "Working…" (the attach wording is for work heard from elsewhere)', () => {
    render(<ActivityLine studio={makeFakeStudio({ busy: true, renderingTotal: 2 })} />);
    expect(screen.getByRole('status')).toHaveTextContent('Working…');
  });

  it('shows the latest step with its cost badge: Free when software does the work', () => {
    render(<ActivityLine studio={makeFakeStudio({ busy: true, activity: [item('a', 'Writing page 2', 'text'), item('b', 'Fitting page 1 to 4:5', 'free')] })} />);
    expect(screen.getByRole('status')).toHaveTextContent('Fitting page 1 to 4:5…');
    const badge = screen.getByText('Free');
    expect(badge.closest('[title]')).toHaveAttribute('title', 'Free. The studio does this without AI.');
    expect(screen.getByRole('button', { name: '+1' })).toHaveAttribute('title', '1 more step');
  });

  it('paid steps say so; older servers without a cost show no badge', () => {
    const { unmount } = render(<ActivityLine studio={makeFakeStudio({ busy: true, activity: [item('a', 'Drawing page 3', 'image')] })} />);
    expect(screen.getByText('Image')).toBeInTheDocument();
    unmount();
    render(<ActivityLine studio={makeFakeStudio({ busy: true, activity: [item('a', 'Drawing page 3')] })} />);
    expect(screen.queryByText('Image')).toBeNull();
    expect(screen.queryByText('Free')).toBeNull();
  });

  it('shows what software saved during the current run', () => {
    const idle = makeSampleDoc();
    idle.spend = { ...idle.spend, savedUsd: 0.1 };
    const studio = makeFakeStudio({ doc: idle });
    const { rerender } = render(<ActivityLine studio={studio} />);
    const running = makeSampleDoc();
    running.spend = { ...running.spend, savedUsd: 0.1655 };
    rerender(<ActivityLine studio={{ ...studio, doc: running, busy: true, activity: [item('a', 'Reusing page 1', 'free')] }} />);
    expect(screen.getByText(/Saved ≈\$0\.07/)).toHaveTextContent('The studio did this without AI.');
  });

  it('helpers', () => {
    expect(activityCost(item('a', 'x', 'free'))).toBe('free');
    expect(activityCost({ ...item('a', 'x'), cost: 'bogus' } as unknown as ActivityItem)).toBeUndefined();
    expect(savedSince(0.2, 0.1)).toBeCloseTo(0.1);
    expect(savedSince(0.1, 0.2)).toBe(0);
    expect(savedSince(undefined, undefined)).toBe(0);
  });
});

// Presence (agent-editor plan §3 A2/A4): the step names where the director works; the line says it in words.
describe('ActivityLine: where the director is working', () => {
  const presence = (over: Partial<StudioPresence> = {}): StudioPresence => ({ pageId: 'pg_2', lineIds: ['pg_2_l1'], label: 'Moving a balloon', at: 1, ...over });

  it('beside the turn’s own line in view, the Director’s steps and its "Thinking…" are said there, never twice; other work still shows', () => {
    const turn = [{ ...item('t', 'Updating the cast', 'free'), source: 'director' as const }];
    const { container, rerender } = render(<ActivityLine studio={makeFakeStudio({ busy: true, messageBusy: true, activity: turn })} turnInView />);
    expect(container).toBeEmptyDOMElement();
    rerender(<ActivityLine studio={makeFakeStudio({ busy: true, messageBusy: true, activity: [] })} turnInView />);
    expect(container).toBeEmptyDOMElement();
    // A job's step beside the turn is its own: it shows, and the turn's step is not behind "+1".
    rerender(<ActivityLine studio={makeFakeStudio({ busy: true, messageBusy: true, activity: [...turn, item('j', 'Drawing page 3', 'image')] })} turnInView />);
    expect(screen.getByRole('status')).toHaveTextContent('Drawing page 3…');
    expect(screen.getByRole('status')).not.toHaveTextContent('Updating the cast');
    expect(screen.queryByRole('button', { name: /\+1/ })).toBeNull();
    // A Stop winding down still says so; out of view (scrolled up, or the board in the list's place) the line reads as before.
    rerender(<ActivityLine studio={makeFakeStudio({ busy: true, messageBusy: true, cancelling: true, activity: turn })} turnInView />);
    expect(screen.getByRole('status')).toHaveTextContent('Stopping');
    rerender(<ActivityLine studio={makeFakeStudio({ busy: true, messageBusy: true, activity: turn })} />);
    expect(screen.getByRole('status')).toHaveTextContent('Updating the cast…');
  });

  it('names the place beside the label ("page 2 · 1 balloon")', () => {
    render(<ActivityLine studio={makeFakeStudio({ busy: true, messageBusy: true, activity: [item('a', 'Moving a balloon', 'free')], presence: presence() })} />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Moving a balloon… page 2 · 1 balloon');
    const where = status.querySelector('[data-activity-where]');
    expect(where).toHaveTextContent('page 2 · 1 balloon');
    expect(screen.getByTitle('Moving a balloon… page 2 · 1 balloon')).toBeInTheDocument();
  });

  it('reads as before when no step names a place', () => {
    render(<ActivityLine studio={makeFakeStudio({ busy: true, messageBusy: true, activity: [item('a', 'Moving a balloon', 'free')], presence: null })} />);
    expect(screen.getByRole('status').querySelector('[data-activity-where]')).toBeNull();
    expect(screen.getByRole('status')).not.toHaveTextContent('page 2');
  });

  it('never puts the place beside another step (a newer drawing job): it sits on its own line in the list', () => {
    render(
      <ActivityLine
        studio={makeFakeStudio({ busy: true, messageBusy: true, activity: [item('a', 'Moving a balloon', 'free'), item('b', 'Drawing page 3', 'image')], presence: presence() })}
      />
    );
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Drawing page 3…');
    expect(status.querySelector('[data-activity-where]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+1' }));
    const row = screen.getByText('Moving a balloon…').closest('li');
    expect(row).toHaveTextContent('Moving a balloon… page 2 · 1 balloon');
  });

  it('on a phone the View button carries it, and its name still starts with what it shows', () => {
    render(<ActivityLine studio={makeFakeStudio({ busy: true, messageBusy: true, activity: [item('a', 'Moving a balloon', 'free')], presence: presence({ lineIds: ['pg_2_l1', 'x'] }) })} onView={vi.fn()} />);
    const view = screen.getByRole('button', { name: /^Moving a balloon… page 2 · 2 balloons View/ });
    expect(labelInName(view).ok).toBe(true);
  });

  it('says nothing about a place while Stop winds down', () => {
    render(<ActivityLine studio={makeFakeStudio({ busy: true, cancelling: true, activity: [item('a', 'Moving a balloon', 'free')], presence: presence() })} />);
    expect(screen.getByRole('status').querySelector('[data-activity-where]')).toBeNull();
  });

  it('presencePlace: page and balloons, either alone, a page found from its balloon, nothing guessed', () => {
    const doc = makeSampleDoc();
    expect(presencePlace(doc, { pageId: 'pg_2', lineIds: ['pg_2_l1'] })).toBe('page 2 · 1 balloon');
    expect(presencePlace(doc, { pageId: 'pg_3', lineIds: [] })).toBe('page 3');
    expect(presencePlace(doc, { lineIds: ['pg_1_l1'] })).toBe('page 1 · 1 balloon');
    expect(presencePlace(doc, { pageId: 'pg_new', lineIds: ['ln_a', 'ln_b', 'ln_c'] })).toBe('3 balloons');
    expect(presencePlace(doc, { pageId: 'pg_new', lineIds: [] })).toBeNull();
    expect(presencePlace(null, { pageId: 'pg_2', lineIds: ['a'] })).toBe('1 balloon');
    expect(presencePlace(doc, null)).toBeNull();
  });
});

// ag-plan (kids-talk): while an approved plan of work runs, the one status line leads with where the run is and
// shows the run under it (a slim bar on phones, a stepper on wider screens); its Stop pauses the plan.
describe('ActivityLine · plan of work', () => {
  const steps: WorkStep[] = [
    { id: 'w_plan', kind: 'plan', label: 'Plan 6 pages', usd: 0.03, maxUsd: 0.09, status: 'done' },
    { id: 'w_sheets', kind: 'sheets', label: 'Cast sheets (2)', usd: 0.08, status: 'done' },
    { id: 'w_pages', kind: 'pages', label: 'Draw 6 pages', usd: 0.48, status: 'running' },
    { id: 'w_cover', kind: 'cover', label: 'Cover', usd: 0.08, status: 'todo' }
  ];
  const running: WorkPlan = { id: 'wp', kind: 'run', status: 'running', steps, createdAt: 1, approvedUsd: 0.64 };
  const withPlan = (plan: WorkPlan | undefined, extra: Parameters<typeof makeFakeStudio>[0] = {}) =>
    makeFakeStudio({ doc: { ...makeSampleDoc(), workPlan: plan }, ...extra });
  const at = (w: number, h: number, ui: React.ReactElement) => render(<FormFactorProvider value={formFactorFor({ w, h, coarse: w < 600 })}>{ui}</FormFactorProvider>);

  it('planRunLabel: "Step 3 of 4 · …", what is drawing now when the server said so, else the row’s own words', () => {
    expect(planRunLabel(running)).toBe('Step 3 of 4 · Drawing pages…');
    expect(planRunLabel(running, 'Drawing page 4')).toBe('Step 3 of 4 · Drawing page 4…');
    expect(runningPlanOf({ workPlan: running })).toBe(running);
    expect(runningPlanOf({ workPlan: { ...running, status: 'paused' } })).toBeNull();
    expect(runningPlanOf({ workPlan: { ...running, steps: [] } })).toBeNull();
    expect(runningPlanOf(null)).toBeNull();
  });

  it('a running plan shows the line even with no stream of this tab’s own, and Stop pauses it', () => {
    const studio = withPlan(running);
    at(1280, 800, <ActivityLine studio={studio} />);
    expect(screen.getByRole('status')).toHaveTextContent('Step 3 of 4 · Drawing pages…');
    const stop = screen.getByRole('button', { name: /Stop/ });
    expect(stop.getAttribute('title')).toMatch(/^Pause here\. .* Resume carries on\.$/);
    fireEvent.click(stop);
    expect(studio.cancel).toHaveBeenCalledTimes(1);
  });

  it('a stepper of the rows on tablets and desktops, the current one marked', () => {
    const { container } = at(1280, 800, <ActivityLine studio={withPlan(running)} />);
    expect(container.querySelector('[data-plan-run="bar"]')).toBeNull();
    const stepper = screen.getByRole('list', { name: 'Plan of work' });
    const items = within(stepper).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['Plan 6 pages (done)', 'Cast sheets (2) (done)', 'Draw 6 pages', 'Cover']);
    expect(items[2]).toHaveAttribute('aria-current', 'step');
  });

  it('a slim bar on phones: done rows fill it, the running row counts as half', () => {
    const { container } = at(390, 844, <ActivityLine studio={withPlan(running)} />);
    expect(screen.queryByRole('list', { name: 'Plan of work' })).toBeNull();
    const bar = container.querySelector('[data-plan-run="bar"]');
    expect(bar).not.toBeNull();
    expect((bar!.firstElementChild as HTMLElement).style.width).toBe('63%');
    // Ink, never a hue: the run is progress, not colour.
    expect(bar!.firstElementChild!.className).toContain('bg-[var(--ds-ink)]');
  });

  it('while Stop is pausing it, the line says so and the run under it steps aside', () => {
    const { container } = at(1280, 800, <ActivityLine studio={withPlan(running, { cancelling: true })} />);
    expect(screen.getByRole('status')).toHaveTextContent('Pausing. What is being drawn now finishes and is kept…');
    expect(container.querySelector('[data-plan-run]')).toBeNull();
  });

  it('during a Director turn the line has no Stop of its own (the composer’s Stop is the turn’s, and stops only the turn)', () => {
    const studio = withPlan(running, { busy: true, messageBusy: true, activity: [item('t', 'Editing dialogue', 'free')] });
    at(1280, 800, <ActivityLine studio={studio} />);
    expect(screen.getByRole('status')).toHaveTextContent('Step 3 of 4 · Drawing pages…');
    expect(screen.queryByRole('button', { name: /Stop|Pause/ })).toBeNull();
  });

  it('a Stop pressed during a turn reads as stopping the turn, never as pausing the plan', () => {
    at(1280, 800, <ActivityLine studio={withPlan(running, { busy: true, messageBusy: true, cancelling: true })} />);
    expect(screen.getByRole('status')).toHaveTextContent('Stopping');
    expect(screen.getByRole('status')).not.toHaveTextContent('Pausing');
  });

  it('the line names the running row’s own work: a Director edit beside the run stays behind "+1", with its own badge', () => {
    const activity = [item('d', 'Drawing page 4', 'image'), item('e', 'Editing dialogue', 'free')];
    expect(planActivityOf(running, activity)?.id).toBe('d');
    // A writer's row borrows only the writer's line; the free last row borrows nothing.
    const planning: WorkPlan = { ...running, steps: running.steps.map((s, i) => ({ ...s, status: i === 0 ? 'running' : 'todo' })) };
    expect(planActivityOf(planning, [item('w', 'Writing the page plan', 'text'), item('x', 'Drawing page 1', 'image')])?.id).toBe('w');
    expect(planActivityOf(planning, [item('e', 'Editing dialogue', 'free')])).toBeUndefined();
    // The read row ("I study your drawings") is the reading model's: a text line, never counted as an extra "+1".
    const reading: WorkPlan = {
      ...running,
      steps: [{ id: 'w_read', kind: 'read', label: 'I study your drawings', usd: 0.01, status: 'running' }, ...running.steps.map((s) => ({ ...s, status: 'todo' as const }))]
    };
    expect(planActivityOf(reading, [item('r', 'Looking at your drawings', 'text'), item('x', 'Drawing page 1', 'image')])?.id).toBe('r');
    at(1280, 800, <ActivityLine studio={withPlan(running, { busy: true, activity })} />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Step 3 of 4 · Drawing page 4…');
    expect(status).not.toHaveTextContent('Editing dialogue');
    fireEvent.click(screen.getByRole('button', { name: /\+1/ }));
    expect(screen.getByText(/Editing dialogue/)).toBeInTheDocument();
  });

  it('a paused or proposed plan adds nothing: the line stays hidden when nothing runs', () => {
    const { container } = render(<ActivityLine studio={withPlan({ ...running, status: 'paused' })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('PlanRunProgress on its own reads the plan alone (the gallery and the scene draw it this way)', () => {
    render(<PlanRunProgress plan={running} slim={false} />);
    expect(screen.getByRole('list', { name: 'Plan of work' })).toBeInTheDocument();
  });
});

describe('ActivityLine: a run of pictures says how far it is', () => {
  const T0 = 1000;
  /** `states` of the pages one run draws; `plan` runs it as an approved book. */
  const run = (states: ('drawn' | 'drawing' | 'queued')[], plan?: WorkPlan) => {
    const doc = makeSampleDoc();
    doc.pages = states.map((s, i) => ({
      ...doc.pages[0],
      id: `pg_${i + 1}`,
      n: i + 1,
      render: (s === 'drawn'
        ? { status: 'ready', history: [], updatedAt: T0, asset: { bucket: 'comic', path: `p${i}.png`, w: 8, h: 10, at: T0 + 1 } }
        : { status: s === 'drawing' ? 'rendering' : 'queued', history: [], updatedAt: T0 }) as never
    }));
    doc.conversation = [{ id: 'a1', role: 'assistant', text: 'Drawing your pages.', at: T0, cards: [{ type: 'renders', id: 'r1', label: 'Drawing pages', since: T0, targets: doc.pages.map((p) => ({ kind: 'page' as const, id: p.id })) }] }];
    if (plan) doc.workPlan = plan;
    return doc;
  };
  const drawing = [item('p2', 'Drawing page 2', 'image'), item('p3', 'Drawing page 3', 'image')];

  it('"2 of 5 pages drawn" and Stop: no badge, no "+N" for its own drawings, and not read out for each page', () => {
    const studio = makeFakeStudio({ doc: run(['drawn', 'drawn', 'drawing', 'drawing', 'queued']), busy: true, activity: drawing });
    const { container } = render(<ActivityLine studio={studio} />);
    const line = container.querySelector('[data-run-count]')!;
    expect(line).toHaveTextContent('2 of 5 pages drawn');
    expect(line.textContent).not.toMatch(/…|Image/);
    expect(screen.queryByRole('status')).toBeNull();
    expect(line).not.toHaveAttribute('aria-live');
    expect(screen.queryByRole('button', { name: /^\+/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Stop/ }));
    expect(studio.cancel).toHaveBeenCalledTimes(1);
  });

  it('before the first page is done it says what it draws; after a reload the count is the same', () => {
    const { container, rerender } = render(<ActivityLine studio={makeFakeStudio({ doc: run(['drawing', 'queued', 'queued']), busy: true, activity: [item('p1', 'Drawing page 1', 'image')] })} />);
    expect(container.querySelector('[data-run-count]')).toHaveTextContent('Drawing 3 pages…');
    // No stream of this tab's own: the comic says how far it is.
    rerender(<ActivityLine studio={makeFakeStudio({ doc: run(['drawn', 'drawing', 'queued']), renderingTotal: 2 })} />);
    expect(container.querySelector('[data-run-count]')).toHaveTextContent('1 of 3 pages drawn');
    expect(screen.getByRole('button', { name: /Stop/ })).toBeInTheDocument();
  });

  it('while an approved book draws its pages, the count alone is the line: no second bar or steps under it', () => {
    const plan: WorkPlan = {
      id: 'wp',
      kind: 'book',
      status: 'running',
      createdAt: 1,
      steps: [
        { id: 's1', kind: 'sheets', label: 'I draw the characters', usd: 0.1, status: 'done' },
        { id: 's2', kind: 'pages', label: 'I draw the pages', usd: 0.4, status: 'running' }
      ]
    };
    const { container, rerender } = render(<ActivityLine studio={makeFakeStudio({ doc: run(['drawn', 'drawing', 'drawing', 'queued'], plan), busy: true, activity: drawing })} />);
    expect(container.querySelector('[data-run-count]')).toHaveTextContent('1 of 4 pages drawn');
    expect(container.querySelector('[data-run-count]')?.textContent).not.toMatch(/Step \d/);
    expect(container.querySelector('[data-plan-run]')).toBeNull();
    // Nothing to count (one picture is left): the steps say how far the book is.
    rerender(<ActivityLine studio={makeFakeStudio({ doc: { ...run(['drawing'], plan) }, busy: true, activity: [item('p1', 'Drawing page 1', 'image')] })} />);
    expect(container.querySelector('[data-run-count]')).toBeNull();
    expect(container.querySelector('[data-plan-run]')).not.toBeNull();
  });

  it('something else beside the run stays behind "+1", with its own badge', () => {
    render(<ActivityLine studio={makeFakeStudio({ doc: run(['drawn', 'drawing', 'drawing']), busy: true, activity: [item('e', 'Fitting page 1', 'free'), ...drawing] })} />);
    fireEvent.click(screen.getByRole('button', { name: '+1' }));
    expect(screen.getByText(/Fitting page 1/)).toBeInTheDocument();
  });

  it('a Director step beside the run keeps its words, and a Stop says that it is stopping', () => {
    const turn = { ...item('t', 'Updating the cast', 'free'), source: 'director' as const };
    const doc = run(['drawn', 'drawing', 'queued']);
    const { container, rerender } = render(<ActivityLine studio={makeFakeStudio({ doc, busy: true, messageBusy: true, activity: [...drawing, turn] })} />);
    expect(screen.getByRole('status')).toHaveTextContent('Updating the cast…');
    rerender(<ActivityLine studio={makeFakeStudio({ doc, busy: true, cancelling: true, activity: drawing })} />);
    expect(screen.getByRole('status')).toHaveTextContent('Stopping. What is being drawn now finishes and is kept…');
    expect(container.querySelector('[data-run-count]')).toBeNull();
  });
});
