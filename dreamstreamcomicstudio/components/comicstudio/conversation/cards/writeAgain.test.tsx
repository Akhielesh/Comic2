// "Write the pages again" and "Bring back the 12-page plan" in the chat (docs/features/comic-studio-v4.md § Writing
// again), and the free "Take Bo out" button: priced in the person's own words, gone once they are about a plan the comic
// does not have any more. Synthetic fixtures only.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { emptyRender, pageSpecHash, type Card, type ComicDoc, type KeptPlan, type NextStep } from '../../../../shared/comic/doc';
import { applyOps, type StudioAction } from '../../../../shared/comic/ops';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../testing/fixtures';
import { NextStepChips, chipsFor } from './NextStepChips';
import { NoticeCard, type NoticeCardStudio } from './NoticeCard';

type Notice = Extract<Card, { type: 'notice' }>;

const kept = (id: string): KeptPlan => ({ id, at: 9, pageCount: 12, castAdded: [], pages: [] });
const again: StudioAction = { type: 'plan_pages', pageCount: 8, replaces: true, quotedUsd: 0.26, of: '' };
const question: Notice = {
  type: 'notice', id: 'n1', tone: 'info',
  text: 'This replaces the 12 pages you have. I keep the old ones, so you can bring them back for free.',
  fixes: [{ label: 'Write the pages again as 8 pages', free: false, action: again }]
};
const studioOf = (doc: ComicDoc) => ({ act: vi.fn(async () => undefined), byok: false, caps: DEFAULT_CAPS, doc }) as NoticeCardStudio & { act: ReturnType<typeof vi.fn> };

beforeEach(showDollarPrices);
afterEach(resetUsageStatus);

describe('the question before the pages are written again', () => {
  it('is one button with its price, and the tap sends exactly what was asked', async () => {
    const studio = studioOf(makeSampleDoc());
    render(<NoticeCard card={question} studio={studio} />);
    const button = screen.getByRole('button');
    expect(button.textContent).toMatch(/Write the pages again as 8 pages.*\$0\.26/);
    expect(button.title).toContain('before anything is written');
    fireEvent.click(button);
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(1));
    expect(studio.act).toHaveBeenCalledWith(again);
  });

  it('somebody who sees a share of usage reads no dollar', () => {
    showUsagePrices();
    const { container } = render(<NoticeCard card={question} studio={studioOf(makeSampleDoc())} />);
    expect(container.textContent).toMatch(/of your usage/);
    expect(container.textContent).not.toContain('$');
  });

  it('its button is gone once the pages were replaced; the words stay', () => {
    render(<NoticeCard card={question} studio={studioOf({ ...makeSampleDoc(), keptPlan: kept('kp_1') })} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/This replaces the 12 pages you have/)).toBeTruthy();
  });
});

describe('Bring back', () => {
  const steps: NextStep[] = [
    { label: 'Bring back the 12-page plan', action: { type: 'restore_plan', id: 'kp_1' }, usd: 0 },
    { label: 'See the pages', client: { type: 'open_tab', tab: 'pages' }, usd: 0 }
  ];
  const chips = chipsFor({ id: 'a1', role: 'assistant', text: '', at: 1, nextSteps: steps }, null);

  it('is offered, free, while that plan is kept, and runs as its own step', async () => {
    const studio = makeFakeStudio({ doc: { ...makeSampleDoc(), keptPlan: kept('kp_1') }, runNextStep: vi.fn(async () => undefined) });
    render(<NextStepChips chips={chips} studio={studio} />);
    const chip = screen.getByRole('button', { name: /Bring back the 12-page plan/ });
    expect(chip.textContent).toContain('Free');
    fireEvent.click(chip);
    await waitFor(() => expect(studio.runNextStep).toHaveBeenCalledWith(steps[0]));
  });

  it('is gone when another plan took its place, and the rest of the row stays', () => {
    for (const doc of [{ ...makeSampleDoc(), keptPlan: kept('kp_2') }, makeSampleDoc()]) {
      const { unmount } = render(<NextStepChips chips={chips} studio={makeFakeStudio({ doc })} />);
      expect(screen.queryByRole('button', { name: /Bring back/ })).toBeNull();
      expect(screen.getByRole('button', { name: /See the pages/ })).toBeTruthy();
      unmount();
    }
  });
});

describe('Take Bo out', () => {
  const withBo = (): ComicDoc => applyOps(makeSampleDoc(), [{ op: 'character', id: 'c_bo', patch: { name: 'Bo', tier: 'support', look: { summary: 'A small dog' } } }]);
  const card: Notice = { type: 'notice', id: 'n2', tone: 'info', text: 'Bo is still in your comic.', fixes: [{ label: 'Take Bo out', free: true, action: { type: 'patch', ops: [{ op: 'character_remove', id: 'c_bo' }] } }] };

  it('is free, and reads Done once Bo is gone, after a reload too', () => {
    const { rerender } = render(<NoticeCard card={card} studio={studioOf(withBo())} />);
    expect(screen.getByRole('button').textContent).toContain('Free');
    rerender(<NoticeCard card={card} studio={studioOf(makeSampleDoc())} />);
    expect(screen.getByRole('button')).toHaveAttribute('data-state', 'done');
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('is not offered as free once a page with Bo on it is drawn: it would need drawing again', () => {
    let doc = withBo();
    doc = { ...doc, pages: doc.pages.map((p, i) => (i ? p : { ...p, panels: p.panels.map((x, k) => (k ? x : { ...x, castIds: [...x.castIds, 'c_bo'] })) })) };
    const page = doc.pages[0];
    doc = { ...doc, pages: doc.pages.map((p) => (p.id === page.id ? { ...page, render: { ...emptyRender(), status: 'ready', specHash: pageSpecHash(doc, page), asset: { path: 'art/1.webp', source: 'generated', at: 1 } } } : p)) };
    render(<NoticeCard card={card} studio={studioOf(doc)} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
