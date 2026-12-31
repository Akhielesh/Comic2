// ag-plan (kids-talk): the plan of work's card. One Approve carries the whole plan (its quoted total and the
// checkpoints the creator ticked); Not now spends nothing; a governed person reads shares, never dollars; the card follows
// the live plan while it is this card's plan and reads one line once it is closed.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComicDoc, WorkPlan, WorkPlanCard as WorkPlanCardData, WorkStep } from '../../../../shared/comic/doc';
import { stepLabel } from '../../../../shared/comic/workPlan';
import { costFormat } from '../cost';
import { DOLLAR_CONTEXT } from '../../../../services/costDisplay';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../testing/fixtures';
import { CardRenderer } from './CardRenderer';
import { WorkPlanCard, closedText, leftText, livePlanOf, stepPriceText } from './WorkPlanCard';

afterEach(() => {
  cleanup();
  resetUsageStatus();
});

const NO_DOLLARS = /\$\s?\d/;

const step = (id: string, kind: WorkStep['kind'], usd: number, extra: Partial<WorkStep> = {}): WorkStep => ({
  id,
  kind,
  label: stepLabel(kind, extra.count),
  usd,
  status: 'todo',
  ...extra
});

const STEPS: WorkStep[] = [
  step('s_plan', 'plan', 0, { count: 6 }),
  step('s_sheets', 'sheets', 0.12, { count: 3 }),
  step('s_pages', 'pages', 0.48, { count: 6, maxUsd: 0.6 }),
  step('s_cover', 'cover', 0.08)
];

const planOf = (over: Partial<WorkPlan> = {}): WorkPlan => ({ id: 'wp_1', kind: 'run', status: 'proposed', steps: STEPS, createdAt: 1, ...over });
const cardOf = (over: Partial<WorkPlanCardData> = {}): WorkPlanCardData => ({ type: 'work_plan', id: 'card_wp', planId: 'wp_1', kind: 'run', steps: STEPS, ...over });
const docWith = (workPlan?: WorkPlan): ComicDoc => ({ ...makeSampleDoc(), workPlan });

describe('WorkPlanCard', () => {
  it('lists every step in order with Free or its price, the total with its at-most, and what is left', () => {
    showDollarPrices();
    const studio = makeFakeStudio({ doc: docWith(planOf({ left: { usd: 4.2 } })), byok: true });
    render(<WorkPlanCard card={cardOf()} studio={studio} />);
    const rows = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Plan 6 pages'),
      expect.stringContaining('Character pictures (3)'),
      expect.stringContaining('Draw 6 pages'),
      expect.stringContaining('Cover')
    ]);
    const prices = screen.getAllByTestId('work-step-price').map((p) => p.textContent);
    expect(prices[0]).toBe('Free');
    expect(prices[2]).toMatch(/up to \$0\.60/);
    expect(screen.getByTestId('work-plan-total').textContent).toMatch(/\(at most \$/);
    expect(screen.getByTestId('work-plan-left').textContent).toBe('$4.20 left on your key');
    expect(screen.getByText(/Nothing starts until you approve/)).toBeInTheDocument();
  });

  it('Approve sends the one approval: the plan, its quoted total and the checkpoints ticked on the card', async () => {
    showDollarPrices();
    const studio = makeFakeStudio({ doc: docWith(planOf()), byok: true });
    render(<WorkPlanCard card={cardOf()} studio={studio} />);
    // A checkpoint under each paid row after the first: the free plan row has none.
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show me the cast before drawing' }));
    fireEvent.click(screen.getByRole('button', { name: /^Approve · .*, every step$/ }));
    await waitFor(() =>
      expect(studio.act).toHaveBeenCalledWith({ type: 'approve_work_plan', planId: 'wp_1', quotedUsd: 0.68, checkpoints: ['s_pages'] })
    );
    expect(studio.act).toHaveBeenCalledTimes(1);
  });

  it('Approve with no checkpoint ticked sends none; a fresh card keeps the checkpoints the last one carried', async () => {
    showDollarPrices();
    const studio = makeFakeStudio({ doc: docWith(planOf()), byok: true });
    const { unmount } = render(<WorkPlanCard card={cardOf()} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: /^Approve · .*, every step$/ }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'approve_work_plan', planId: 'wp_1', quotedUsd: 0.68 }));
    unmount();

    const kept = STEPS.map((s) => (s.id === 's_cover' ? { ...s, checkpoint: true } : s));
    const again = makeFakeStudio({ doc: docWith(planOf({ steps: kept })), byok: true });
    render(<WorkPlanCard card={cardOf({ steps: kept })} studio={again} />);
    expect(screen.getByRole('checkbox', { name: 'Show me the pages first' })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /^Approve · .*, every step$/ }));
    await waitFor(() => expect(again.act).toHaveBeenCalledWith(expect.objectContaining({ checkpoints: ['s_cover'] })));
  });

  it('Not now sends the free decline and nothing else', async () => {
    showDollarPrices();
    const studio = makeFakeStudio({ doc: docWith(planOf()), byok: true });
    render(<WorkPlanCard card={cardOf()} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'decline_work_plan', planId: 'wp_1' }));
    expect(studio.act).toHaveBeenCalledTimes(1);
  });

  it('a governed person reads shares of their usage everywhere on the card, never dollars', () => {
    showUsagePrices(2);
    const studio = makeFakeStudio({ doc: docWith(planOf({ left: { pct: 63, usd: 9.99 } })) });
    const { container } = render(<WorkPlanCard card={cardOf()} studio={studio} />);
    expect(container.textContent).not.toMatch(NO_DOLLARS);
    expect(screen.getByTestId('work-plan-left').textContent).toBe('63% of your usage left');
    const approve = screen.getByRole('button', { name: /^Approve · .*, every step$/ });
    expect(approve.textContent).not.toMatch(NO_DOLLARS);
    expect(approve.getAttribute('aria-label')).not.toMatch(NO_DOLLARS);
  });

  it('Approve and Resume are named by exactly what they show first, then what they cover (WCAG 2.5.3 label in name)', () => {
    // axe label-content-name-mismatch on the work-plan QA scene: a name that led with other words ("Approve the plan of
    // work, about …") left a voice-control user unable to say the button they see.
    for (const [usage, paused] of [
      [false, false],
      [true, false],
      [false, true],
      [true, true]
    ] as const) {
      if (usage) showUsagePrices(2);
      else showDollarPrices();
      const half = STEPS.map((s, i) => ({ ...s, status: (i < 2 ? 'done' : 'todo') as WorkStep['status'] }));
      const plan = paused ? planOf({ status: 'paused', steps: half, approvedUsd: 0.68, stop: { reason: 'stopped', at: 2 } }) : planOf();
      const studio = makeFakeStudio({ doc: docWith(plan), byok: !usage });
      const { unmount } = render(<WorkPlanCard card={cardOf()} studio={studio} />);
      const button = screen.getByRole('button', { name: paused ? /^Resume/ : /^Approve/ });
      const shown = button.textContent ?? '';
      expect(shown).toMatch(paused ? /^Resume · / : /^Approve · /);
      expect(button.getAttribute('aria-label')!.startsWith(`${shown}, `)).toBe(true);
      unmount();
      resetUsageStatus();
    }
  });

  it('a long price wraps inside its row instead of widening the card (a share of the usage with its at-most, on a phone)', () => {
    showUsagePrices(2);
    render(<WorkPlanCard card={cardOf()} studio={makeFakeStudio({ doc: docWith(planOf()) })} />);
    for (const price of screen.getAllByTestId('work-step-price')) expect(price.className.split(/\s+/)).toContain('max-w-full');
  });

  it('Approve is ink: no colour on it or on a price (the Colour layer rule)', () => {
    showDollarPrices();
    const studio = makeFakeStudio({ doc: docWith(planOf()), byok: true });
    render(<WorkPlanCard card={cardOf()} studio={studio} />);
    const approve = screen.getByRole('button', { name: /^Approve · .*, every step$/ });
    // The primary fill is the ink under the Atlas skin (--ds-accent is ink there); never a hue, the spark or a status.
    expect(approve.className).not.toMatch(/hue|spark|success|warning|danger|STUDIO_|wash/i);
    for (const price of screen.getAllByTestId('work-step-price')) expect(price.className).not.toMatch(/accent|spark|hue|success|warning|danger/);
  });

  it('offered while new character pictures are drawn: the rows and the price stay, one line says what it waits for', () => {
    showDollarPrices();
    const doc = docWith(planOf());
    const drawing = { ...doc, cast: doc.cast.map((c, i) => (i ? c : { ...c, sheet: { ...c.sheet, status: 'rendering' as const } })) };
    const view = render(<WorkPlanCard card={cardOf()} studio={makeFakeStudio({ doc: drawing, byok: true })} />);
    expect(screen.getByText(/New character pictures are being drawn.*as soon as they are done/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('work-plan-total')).toBeInTheDocument();
    view.rerender(<WorkPlanCard card={cardOf()} studio={makeFakeStudio({ doc, byok: true })} />);
    expect(screen.getByRole('button', { name: /^Approve/ })).toBeEnabled();
  });

  it('while running: no Approve, the rows tick off, and the card says Stop pauses it', () => {
    showDollarPrices();
    const running = STEPS.map((s, i) => ({ ...s, status: (i < 2 ? 'done' : i === 2 ? 'running' : 'todo') as WorkStep['status'] }));
    const studio = makeFakeStudio({ doc: docWith(planOf({ status: 'running', steps: running, approvedUsd: 0.68 })), byok: true });
    render(<WorkPlanCard card={cardOf()} studio={studio} />);
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.getByText(/Stop pauses it/)).toBeInTheDocument();
    const current = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem')[2];
    expect(current).toHaveAttribute('aria-current', 'step');
    expect(current.textContent).toContain('running now');
  });

  it('paused: says why, and what Resume and End plan do', () => {
    showDollarPrices();
    const studio = makeFakeStudio({ doc: docWith(planOf({ status: 'paused', stop: { reason: 'stopped', at: 2 } })), byok: true });
    render(<WorkPlanCard card={cardOf()} studio={studio} />);
    expect(screen.getByText('Paused')).toBeInTheDocument();
    expect(screen.getByText('Resume carries on from here. End plan stops and keeps what is drawn.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
  });

  it('offered or paused, the card is where the strip’s next step lands (data-approval-open); running or closed, it is not', () => {
    showDollarPrices();
    const card = (status: WorkPlan['status']) => {
      cleanup();
      const plan = planOf({ status, ...(status === 'paused' ? { stop: { reason: 'budget' as const, at: 2 } } : {}) });
      render(<WorkPlanCard card={cardOf()} studio={makeFakeStudio({ doc: docWith(plan), byok: true })} />);
      return screen.getByRole('region', { name: 'What happens next' });
    };
    for (const status of ['proposed', 'paused'] as const) {
      const shell = card(status);
      expect(shell).toHaveAttribute('data-approval-open');
      expect(shell).toHaveAttribute('tabindex', '-1');
    }
    for (const status of ['running', 'done'] as const) expect(card(status)).not.toHaveAttribute('data-approval-open');
  });

  it('paused: the card is the plan’s one home, Resume (priced: what is left) and End plan', async () => {
    showDollarPrices();
    const half = STEPS.map((s, i) => ({ ...s, status: (i < 2 ? 'done' : 'todo') as WorkStep['status'] }));
    const studio = makeFakeStudio({ doc: docWith(planOf({ status: 'paused', steps: half, approvedUsd: 0.68, stop: { reason: 'stopped', at: 2 } })), byok: true });
    render(<WorkPlanCard card={cardOf()} studio={studio} />);
    const resume = screen.getByRole('button', { name: /^Resume\b.*, what is left$/ });
    // What Resume carries on with: the pages and the cover, at their approved quotes.
    expect(resume.textContent).toMatch(/^Resume · ≈ ?\$0\.56$/);
    fireEvent.click(resume);
    // Resume binds the rest it showed, so a rest that moved since does not start (server workPlan.ts resumeWorkPlan).
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'resume_work_plan', planId: 'wp_1', quotedUsd: expect.any(Number) }));
    expect((vi.mocked(studio.act).mock.calls[0][0] as { quotedUsd: number }).quotedUsd).toBeCloseTo(0.56, 2);
    fireEvent.click(screen.getByRole('button', { name: 'End plan' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'decline_work_plan', planId: 'wp_1' }));
    expect(studio.act).toHaveBeenCalledTimes(2);
  });

  it('paused, on the allowance: Resume reads a share of the usage, never dollars', () => {
    showUsagePrices(2);
    const studio = makeFakeStudio({ doc: docWith(planOf({ status: 'paused', stop: { reason: 'budget', at: 2 } })) });
    const { container } = render(<WorkPlanCard card={cardOf()} studio={studio} />);
    const resume = screen.getByRole('button', { name: /^Resume\b.*, what is left$/ });
    expect(container.textContent).not.toMatch(NO_DOLLARS);
    expect(resume.getAttribute('aria-label')).not.toMatch(NO_DOLLARS);
    // Ink like Approve: no colour on a control that spends.
    expect(resume.className).not.toMatch(/hue|spark|success|warning|danger|STUDIO_|wash/i);
  });

  it('ended: one line that keeps what the run made (never "Nothing was spent")', () => {
    showDollarPrices();
    render(<WorkPlanCard card={cardOf({ closed: 'ended' })} studio={makeFakeStudio({ doc: docWith(undefined), byok: true })} />);
    expect(screen.getByText('Ended. Anything it already made is kept.')).toBeInTheDocument();
    expect(screen.queryByText(/Nothing was spent/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a fresh card after a stop says why above its rows (the checkpoint, a grown plan, moved prices)', () => {
    showDollarPrices();
    const studio = makeFakeStudio({ doc: docWith(planOf({ stop: { reason: 'checkpoint', at: 2 } })), byok: true });
    render(<WorkPlanCard card={cardOf()} studio={studio} />);
    expect(screen.getByText('You asked to look first')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Approve · .*, every step$/ })).toBeInTheDocument();
  });

  it('closed or no longer the comic’s plan: one line, no buttons', () => {
    showDollarPrices();
    const other = makeFakeStudio({ doc: docWith(planOf({ id: 'wp_2' })), byok: true });
    const { unmount } = render(<WorkPlanCard card={cardOf({ closed: 'replaced' })} studio={other} />);
    expect(screen.getByText('A newer price replaced this one.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    render(<WorkPlanCard card={cardOf()} studio={other} />);
    expect(screen.getByText(closedText('gone'))).toBeInTheDocument();
  });

  it('a young creator reads everyday words on the card ("pictures", never "panels" or "cast sheets"); prices stay', () => {
    showDollarPrices();
    const caps = { ...makeFakeStudio().caps!, simple: true, youngCreator: true as const };
    const steps = STEPS.map((s) => (s.kind === 'pages' ? { ...s, checkpoint: true } : s));
    const studio = makeFakeStudio({ doc: docWith(planOf({ steps, stop: { reason: 'checkpoint', at: 2 } })), byok: true, caps });
    const { container } = render(<WorkPlanCard card={cardOf({ steps })} studio={studio} />);
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/\bpanels?\b|\bcast sheets?\b/i);
    expect(text).toContain('Story, pictures and words for every page');
    expect(text).toContain('Character pictures (3)');
    expect(screen.getByTestId('work-plan-total').textContent).toMatch(/\$/);
    // Everyone else reads the studio's words as written.
    cleanup();
    const adult = render(<WorkPlanCard card={cardOf()} studio={makeFakeStudio({ doc: docWith(planOf()), byok: true })} />);
    expect(adult.container.textContent).toContain('Story, panels and words for every page');
  });

  it('renders through CardRenderer as a built-in card', () => {
    showDollarPrices();
    const studio = makeFakeStudio({ doc: docWith(planOf()), byok: true });
    render(<CardRenderer card={cardOf()} studio={studio} />);
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
  });
});

describe('WorkPlanCard helpers', () => {
  const dollars = costFormat(DOLLAR_CONTEXT);
  const shares = costFormat({ governed: true, pctPerUsd: 10 });

  it('livePlanOf follows the doc only while the plan is this card’s and the card is not closed', () => {
    const doc = docWith(planOf());
    expect(livePlanOf(cardOf(), doc)?.id).toBe('wp_1');
    expect(livePlanOf(cardOf({ closed: 'done' }), doc)).toBeNull();
    expect(livePlanOf(cardOf({ planId: 'wp_other' }), doc)).toBeNull();
    expect(livePlanOf(cardOf(), null)).toBeNull();
  });

  it('stepPriceText: Free, the price, and the at-most when repairs could cost more', () => {
    expect(stepPriceText({ usd: 0 }, dollars)).toBe('Free');
    expect(stepPriceText({ usd: 0.48, maxUsd: 0.6 }, dollars)).toMatch(/^≈ ?\$0\.48, up to \$0\.60$/);
    expect(stepPriceText({ usd: 0.48, maxUsd: 0.6 }, shares)).not.toMatch(NO_DOLLARS);
  });

  it('leftText: a share first, an own key’s dollars only when not governed, nothing when nothing reports it', () => {
    expect(leftText({ pct: 41.26 }, dollars)).toBe('41.3% of your usage left');
    expect(leftText({ usd: 2 }, dollars)).toBe('$2.00 left on your key');
    expect(leftText({ usd: 2 }, shares)).toBeNull();
    expect(leftText(undefined, dollars)).toBeNull();
  });
});
