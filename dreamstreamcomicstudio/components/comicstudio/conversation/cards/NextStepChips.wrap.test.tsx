// ux-studio-nextstep-chip-label-squeeze: beside a long badge ("uses a little of your usage", ~150 px and never
// shrinking) a next-step label in a narrow column broke letter by letter ("Dra / w / pa…"). The chip now wraps: the
// badge — the shared ChipBadge, ink on the well, no hue beside a price — moves under the label only when both no longer
// fit on one line, and the label breaks only between words. The label has no minimum width: an 8ch floor made a short
// label ("Read it", "Undo") wider than its words, so "Read it · Free" took two lines at every width. The busy spinner
// and the label are one item that never wraps: as separate items of the wrapping chip, a pending chip with a long label
// put its spinner alone on the first line and the label on the next.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { NextStep } from '../../../../shared/comic/doc';
import { UNKNOWN_USAGE_SHARE } from '../../../../services/costDisplay';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../testing/fixtures';
import { NextStepChips, chipsFor } from './NextStepChips';

afterEach(resetUsageStatus);

const doc = makeSampleDoc();
const steps: NextStep[] = [
  { label: 'Draw pages 3–5', action: { type: 'render_pages', pageIds: [doc.pages[0].id], quotedUsd: 0.18 }, usd: 0.18 } as NextStep,
  { label: 'Read it', client: { type: 'open_reader' }, usd: 0 },
  { label: 'Fit page 2', action: { type: 'fit_render', target: { kind: 'cover' }, mode: 'auto' }, usd: 0 }
];
const chips = () => chipsFor({ id: 'a1', role: 'assistant', text: '', at: 1, nextSteps: steps }, doc);
const classes = (el: Element) => (el.getAttribute('class') || '').split(/\s+/);

describe('NextStepChips: the label never breaks letter by letter beside its badge', () => {
  it('a governed chip whose share is unknown: the chip wraps, the label keeps whole words, the badge wraps whole', () => {
    showUsagePrices(null);
    render(<NextStepChips chips={chips()} studio={makeFakeStudio({ doc })} />);
    const draw = within(screen.getByRole('group', { name: 'Next steps' })).getByRole('button', { name: new RegExp(`^Draw pages 3–5, ${UNKNOWN_USAGE_SHARE}$`) });
    expect(classes(draw)).toEqual(expect.arrayContaining(['flex-wrap', 'min-w-0']));
    const label = draw.querySelector('[data-next-step-label]') as HTMLElement;
    expect(label.textContent).toBe('Draw pages 3–5');
    expect(classes(label)).toEqual(expect.arrayContaining(['min-w-0', '[overflow-wrap:break-word]']));
    expect(label.className).not.toContain('anywhere');
    // No minimum width beyond its words: a short label keeps its badge beside it.
    expect(label.className).not.toMatch(/min-w-\[/);
    const badge = draw.querySelector('[data-chip-badge]') as HTMLElement;
    expect(badge.textContent).toBe(UNKNOWN_USAGE_SHARE);
    // Several words: it may wrap between them, and it no longer refuses to shrink.
    expect(badge).toHaveAttribute('data-chip-badge', 'words');
    expect(classes(badge)).not.toContain('shrink-0');
    // Ink on the well: no hue beside a price.
    expect(classes(badge)).toEqual(expect.arrayContaining(['bg-[var(--ds-well-strong)]', 'text-[var(--ds-muted)]']));
    expect(draw.textContent).not.toMatch(/\$/);
  });

  it('a one-word badge (a dollar figure, Free) never wraps or shrinks, and keeps its trust line', () => {
    showDollarPrices();
    render(<NextStepChips chips={chips()} studio={makeFakeStudio({ doc })} />);
    const group = screen.getByRole('group', { name: 'Next steps' });
    const paid = within(group).getByRole('button', { name: /^Draw pages 3–5, ≈\$/ }).querySelector('[data-chip-badge]') as HTMLElement;
    expect(paid).toHaveAttribute('data-chip-badge', 'word');
    expect(classes(paid)).toEqual(expect.arrayContaining(['shrink-0', 'whitespace-nowrap']));
    expect(paid.getAttribute('title')).toMatch(/^About this much\./);
    // A step that only shows something has no badge: it never costs anything, so it says nothing about money.
    const read = within(group).getByRole('button', { name: 'Read it' });
    expect(read.querySelector('[data-chip-badge]')).toBeNull();
    const free = within(group).getByRole('button', { name: 'Fit page 2, Free' }).querySelector('[data-chip-badge]') as HTMLElement;
    expect(free.textContent).toBe('Free');
    expect(free.getAttribute('title')).toMatch(/without AI/);
  });

  it('a pending chip keeps its spinner beside the label: they are one item', () => {
    showDollarPrices();
    const studio = makeFakeStudio({ doc, runNextStep: vi.fn(() => new Promise<void>(() => undefined)) });
    render(<NextStepChips chips={chips()} studio={studio} />);
    const read = within(screen.getByRole('group', { name: 'Next steps' })).getByRole('button', { name: 'Read it' });
    fireEvent.click(read);
    expect(read).toHaveAttribute('aria-busy', 'true');
    const label = read.querySelector('[data-next-step-label]') as HTMLElement;
    const lead = label.parentElement as HTMLElement;
    expect(lead).toHaveAttribute('data-next-step-lead');
    expect(lead.parentElement).toBe(read);
    expect(lead.firstElementChild?.tagName.toLowerCase()).toBe('svg');
    expect(classes(lead)).toEqual(expect.arrayContaining(['inline-flex', 'min-w-0']));
    expect(classes(lead)).not.toContain('flex-wrap');
    // The wrapping chip's own item is that one; no spinner of its own to strand on a line.
    expect(Array.from(read.children).filter((c) => c.tagName.toLowerCase() === 'svg')).toHaveLength(0);
    // Its name is unchanged while it works.
    expect(read).toHaveAccessibleName('Read it');
  });
});
