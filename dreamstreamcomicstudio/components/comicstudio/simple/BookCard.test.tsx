// KID-4 (docs/features/simple-creation.md § The Book card): a Simple start's whole book on one card. The work_plan card
// shows it while the 'book' plan is offered; Look, Length and Friends are free pickers (a patch or a free look, with an
// Undo), Make it! is the one Approve and sends the total it shows; a short balance offers the shorter book that fits and,
// for a young creator, "Ask a grown-up for more" (never a top-up). Synthetic data only.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('../../chat/DictationButton', () => ({
  DictationButton: () => (
    <button type="button" data-testid="mic">
      mock-mic
    </button>
  )
}));

import type { StudioCaps } from '../../../shared/comic/capabilities';
import type { Character, ComicDoc, WorkPlan, WorkPlanCard as WorkPlanCardData, WorkStep } from '../../../shared/comic/doc';
import { stepLabel } from '../../../shared/comic/workPlan';
import { WorkPlanCard } from '../conversation/cards/WorkPlanCard';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../conversation/testing/fixtures';
import { BookCard, friendsWords, lengthWords, lengthsWith, lookChoicesFor } from './BookCard';

const SIMPLE = { simple: true } as Partial<StudioCaps> as StudioCaps;
const YOUNG = {
  simple: true,
  youngCreator: true
} as Partial<StudioCaps> as StudioCaps;
const NO_DOLLARS = /\$\s?\d/;

beforeEach(() => {
  window.localStorage.clear();
  showDollarPrices();
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
});

const step = (id: string, kind: WorkStep['kind'], usd: number, extra: Partial<WorkStep> = {}): WorkStep => ({
  id,
  kind,
  label: stepLabel(kind, extra.count, 'book'),
  usd,
  status: 'todo',
  ...extra
});
const STEPS: WorkStep[] = [
  step('b_plan', 'plan', 0.02, { count: 4 }),
  step('b_sheets', 'sheets', 0.08, { count: 2 }),
  step('b_pages', 'pages', 0.32, { count: 4 }),
  step('b_cover', 'cover', 0.08)
];
const bookOf = (over: Partial<WorkPlan> = {}): WorkPlan => ({
  id: 'wp_book',
  kind: 'book',
  status: 'proposed',
  steps: STEPS,
  createdAt: 1,
  ...over
});
const cardOf = (plan: WorkPlan): WorkPlanCardData => ({
  type: 'work_plan',
  id: 'card_book',
  planId: plan.id,
  kind: plan.kind,
  steps: plan.steps
});
const friend = (id: string, name: string, tier: Character['tier']): Character => ({ ...makeSampleDoc().cast[0], id, name, tier, refs: [] });
const docWith = (plan: WorkPlan | undefined, over: Partial<ComicDoc> = {}): ComicDoc => {
  const base = makeSampleDoc();
  return {
    ...base,
    brief: {
      ...base.brief,
      title: 'Bo and the Moon Kite',
      logline: 'Bo builds a kite that flies to the moon.'
    },
    format: { ...base.format, pageCount: 4 },
    style: { ...base.style, presetId: 'watercolor-storybook', refs: [] },
    cast: [friend('c_bo', 'Bo', 'lead'), friend('c_pip', 'Pip', 'support')],
    workPlan: plan,
    ...over
  };
};

describe('Book card words', () => {
  it('lengths are 4 · 6 · 8, with the comic’s own count joining when it is none of them', () => {
    expect(lengthsWith(4)).toEqual([4, 6, 8]);
    expect(lengthsWith(10)).toEqual([4, 6, 8, 10]);
    expect(lengthWords(4)).toBe('4 pages · about 3 minutes');
  });
  it('friends read as the lead and how many more', () => {
    expect(friendsWords([])).toBe('No friends yet');
    expect(friendsWords([{ name: 'Bo', tier: 'lead' }])).toBe('Bo');
    expect(
      friendsWords([
        { name: 'Pip', tier: 'support' },
        { name: 'Bo', tier: 'lead' },
        { name: 'Zed', tier: 'support' }
      ])
    ).toBe('Bo + 2');
  });
  it('the Look picker offers three sample looks a page, and a next page brings different ones', () => {
    const doc = docWith(undefined);
    const first = lookChoicesFor(doc, 0);
    const next = lookChoicesFor(doc, 1);
    expect(first).toHaveLength(3);
    expect(next).toHaveLength(3);
    expect(next).not.toEqual(first);
  });
});

describe('Book card', () => {
  it('the work_plan card shows an offered book as the Book card: title, story, three tiles, the total, one Approve', () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf({ left: { usd: 4.2 } })),
      byok: true,
      caps: YOUNG
    });
    render(<WorkPlanCard card={cardOf(bookOf())} studio={studio} />);
    const card = screen.getByRole('region', { name: 'Your book' });
    expect(card.querySelector('[data-book-card]')).not.toBeNull();
    expect(within(card).getByText('Bo and the Moon Kite')).toBeInTheDocument();
    expect(within(card).getByText('Bo builds a kite that flies to the moon.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Look: .*\. Change$/ })).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: /^Length: 4 pages\. about 3 minutes\. Change$/
      })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Friends: Bo \+ 1\. Change$/ })).toBeInTheDocument();
    expect(screen.getByTestId('work-plan-total').textContent).toMatch(/\$0\.50/);
    expect(screen.getByTestId('work-plan-left').textContent).toBe('$4.20 left on your key');
    // A young or simple voice reads Make it!; the stepper's checkpoints and its "Plan of work" are not here.
    const make = screen.getByRole('button', {
      name: /^Make it! · .*, the whole book$/
    });
    expect(make).toHaveAttribute('aria-describedby', screen.getByTestId('work-plan-total').id);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText('Plan of work')).toBeNull();
  });

  it('Make it! sends the one approval with the total it shows; Not now spends nothing', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: YOUNG
    });
    render(<BookCard plan={bookOf()} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: /^Make it! · / }));
    await waitFor(() =>
      expect(studio.act).toHaveBeenCalledWith({
        type: 'approve_work_plan',
        planId: 'wp_book',
        quotedUsd: 0.5
      })
    );
    cleanup();
    const later = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: YOUNG
    });
    render(<BookCard plan={bookOf()} studio={later} />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() =>
      expect(later.act).toHaveBeenCalledWith({
        type: 'decline_work_plan',
        planId: 'wp_book'
      })
    );
    expect(later.act).toHaveBeenCalledTimes(1);
  });

  it('a grown-up’s voice reads Approve, the same one approval', () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: null
    });
    render(<BookCard plan={bookOf()} studio={studio} />);
    expect(screen.getByRole('button', { name: /^Approve · .*, the whole book$/ })).toBeInTheDocument();
  });

  it('Length opens a picker of picture tiles; arrows move, a pick patches the page count for free with an Undo', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: SIMPLE,
      canUndo: true
    });
    render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" />);
    const tile = screen.getByRole('button', { name: /^Length: / });
    fireEvent.click(tile);
    const dialog = await screen.findByRole('dialog', { name: 'How long' });
    const radios = within(dialog).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual(['4 pages · about 3 minutes', '6 pages · about 4 minutes', '8 pages · about 6 minutes']);
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    expect(radios[0]).toHaveAttribute('tabindex', '0');
    radios[0].focus();
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(radios[1]);
    fireEvent.keyDown(radios[1], { key: 'End' });
    expect(document.activeElement).toBe(radios[2]);
    fireEvent.click(radios[1]);
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'format', patch: { pageCount: 6 } }], { label: '6 pages' }));
    expect(studio.act).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Changed to 6 pages · Undo'));
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
    expect(studio.undo).toHaveBeenCalledTimes(1);
  });

  it('Escape closes a picker and puts focus back on its tile', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: SIMPLE
    });
    render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" />);
    const tile = screen.getByRole('button', { name: /^Length: / });
    tile.focus();
    fireEvent.click(tile);
    const dialog = await screen.findByRole('dialog', { name: 'How long' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'How long' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(tile));
  });

  it('Look picks a sample look for free (use_preset); a drawing the child brought shows as the look', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: SIMPLE
    });
    render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" />);
    fireEvent.click(screen.getByRole('button', { name: /^Look: / }));
    const dialog = await screen.findByRole('dialog', { name: 'Pick a look' });
    const other = within(dialog)
      .getAllByRole('radio')
      .find((r) => r.getAttribute('aria-checked') === 'false')!;
    fireEvent.click(other);
    await waitFor(() =>
      expect(studio.act).toHaveBeenCalledWith({
        type: 'use_preset',
        presetId: other.getAttribute('data-picker-tile')
      })
    );
    cleanup();
    const drawn = docWith(bookOf(), {
      style: {
        ...makeSampleDoc().style,
        presetId: undefined,
        refs: [
          {
            id: 'r_1',
            path: 'u/x/p/drawing.webp',
            source: 'upload',
            at: 1,
            photo: false
          } as never
        ]
      }
    });
    render(<BookCard plan={bookOf()} studio={makeFakeStudio({ doc: drawn, byok: true, caps: SIMPLE })} />);
    expect(
      screen.getByRole('button', {
        name: 'Look: Your drawing. Your drawing guides the look. Change'
      })
    ).toBeInTheDocument();
  });

  it('Friends: rename, add and take out a friend, each a free patch', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: SIMPLE
    });
    render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" />);
    fireEvent.click(screen.getByRole('button', { name: /^Friends: / }));
    const dialog = await screen.findByRole('dialog', { name: 'Friends' });
    fireEvent.change(within(dialog).getByLabelText('A new friend’s name'), {
      target: { value: 'Zed' }
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add a friend' }));
    await waitFor(() =>
      expect(studio.patch).toHaveBeenCalledWith(
        [
          {
            op: 'character',
            id: expect.any(String),
            patch: { name: 'Zed', tier: 'support' }
          }
        ],
        { label: 'add Zed' }
      )
    );
    fireEvent.click(screen.getByRole('button', { name: /^Friends: / }));
    const again = await screen.findByRole('dialog', { name: 'Friends' });
    fireEvent.click(within(again).getByRole('button', { name: 'Remove Pip' }));
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'character_remove', id: 'c_pip' }], { label: 'remove a friend' }));
    fireEvent.click(screen.getByRole('button', { name: /^Friends: / }));
    const third = await screen.findByRole('dialog', { name: 'Friends' });
    const name = within(third).getByLabelText('Name of Bo');
    fireEvent.change(name, { target: { value: 'Bobo' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'character', id: 'c_bo', patch: { name: 'Bobo' } }], { label: 'rename to Bobo' }));
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('a young creator who is short: the shorter book that fits as a free tile and Ask a grown-up, never a top-up or dollars', async () => {
    showUsagePrices();
    const plan = bookOf({ left: { pct: 0.8 }, short: { fits: 4 } });
    const studio = makeFakeStudio({
      doc: docWith(plan, {
        format: { ...makeSampleDoc().format, pageCount: 6 }
      }),
      caps: YOUNG
    });
    render(<BookCard plan={plan} studio={studio} />);
    const short = document.querySelector('[data-book-short]') as HTMLElement;
    expect(short).toHaveTextContent('Ask a grown-up for more.');
    expect(document.body.textContent).not.toMatch(NO_DOLLARS);
    expect(screen.queryByRole('button', { name: /get more|top up|buy/i })).toBeNull();
    fireEvent.click(
      within(short).getByRole('button', {
        name: /^Make it 4 pages: that fits/
      })
    );
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'format', patch: { pageCount: 4 } }], { label: '4 pages' }));
  });

  it('running, the book keeps the stepper in book words under its own name', () => {
    const running = bookOf({
      status: 'running',
      approvedUsd: 0.5,
      approvedAt: 2,
      steps: STEPS.map((s, i) => ({
        ...s,
        status: i === 0 ? 'done' : i === 1 ? 'running' : 'todo'
      }))
    });
    const studio = makeFakeStudio({
      doc: docWith(running),
      byok: true,
      caps: SIMPLE
    });
    render(<WorkPlanCard card={cardOf(running)} studio={studio} />);
    expect(screen.getByRole('region', { name: 'Your book' }).querySelector('[data-book-card]')).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem')[0]).toHaveTextContent('Write the story');
    expect(screen.queryByRole('button', { name: /^Make it!/ })).toBeNull();
  });

  it('a pick that fails says nothing changed and leaves the pickers usable', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: SIMPLE,
      patch: vi.fn(async () => Promise.reject(new Error('offline')))
    });
    render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" />);
    fireEvent.click(screen.getByRole('button', { name: /^Length: / }));
    const dialog = await screen.findByRole('dialog', { name: 'How long' });
    await act(async () => {
      fireEvent.click(within(dialog).getAllByRole('radio')[2]);
    });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Length: / })).not.toBeDisabled());
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
});
