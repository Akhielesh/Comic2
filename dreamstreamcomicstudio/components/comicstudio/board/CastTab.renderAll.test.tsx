// "Draw N sheets" on the Cast tab (docs/features/cost-optimization.md § Every spend binds its quote): ink and primary
// on its own, a ghost while an approval is open (that approval's Approve is the screen's one primary action), and the
// click sends the price the line beside it shows. Synthetic sample doc only.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { formatUsd } from '../../../shared/comic/models';
import { ACCENT_FILL } from '../../chat/studioDesign';
import { CastTab } from './CastTab';
import { SAMPLE_NOW, makeSampleDoc, makeStudio } from './__fixtures__/sampleDoc';

const isPrimary = (el: Element) => el.className.split(/\s+/).includes(ACCENT_FILL);
const renderAll = () => screen.getByRole('button', { name: 'Draw 2 sheets' });

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(SAMPLE_NOW);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('offline');
    })
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Two of them wait for a sheet: one alone is drawn from its own card. */
const twoWaiting = (d: ReturnType<typeof makeSampleDoc>) => {
  d.cast[2].tier = 'support';
};

describe('Cast: Draw N sheets', () => {
  it('is the primary draw on its own and sends the price shown beside it', () => {
    const doc = makeSampleDoc(twoWaiting);
    const studio = makeStudio(doc, { caps: { ...DEFAULT_CAPS, byok: true } });
    render(<CastTab studio={studio} doc={doc} />);
    const button = renderAll();
    expect(isPrimary(button)).toBe(true);
    const line = document.getElementById(button.getAttribute('aria-describedby')!)!;
    fireEvent.click(button);
    const sent = vi.mocked(studio.act).mock.calls[0][0] as { type: string; characterIds: string[]; quotedUsd: number };
    expect(sent).toMatchObject({ type: 'render_sheets', characterIds: ['ch_arjun', 'ch_vendor'] });
    expect(sent.quotedUsd).toBeGreaterThan(0);
    expect(line).toHaveTextContent(formatUsd(sent.quotedUsd));
  });

  it('is a ghost while an approval is open, so that approval stays the one primary action', () => {
    const doc = makeSampleDoc((d) => {
      twoWaiting(d);
      d.gate = {
        id: 'gate_1',
        action: { type: 'render_pages' },
        title: 'Draw 3 pages',
        summary: '3 pages',
        estimateUsd: 0.2,
        imageCount: 3,
        model: 'Sample model',
        createdAt: SAMPLE_NOW,
        status: 'open',
        reason: 'policy'
      };
    });
    render(<CastTab studio={makeStudio(doc)} doc={doc} />);
    expect(isPrimary(renderAll())).toBe(false);
  });
});
