// The page's notice after a drawing into cells (LAY-2; docs/features/page-compositions.md § Drawn to the layout): loose
// opens the editor on the tightest panel; off keeps the page as drawn (free, one path-guarded page_cuts op with Undo) or
// redraws it to the layout as a direct ask with its price (usage words for people on the allowance, never a $), with
// no colour on the words, the price or the buttons; a phone gets a full-width card with 44 px buttons. Synthetic docs.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page, type Panel, type PanelCuts } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { resetUsageStatus, showUsagePrices } from '../conversation/testing/fixtures';
import { makeStudio } from '../board/__fixtures__/sampleDoc';
import type { StudioController } from '../types';
import { CellsNotice } from './CellsNotice';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-cells' } }) }));

const ON = { ...DEFAULT_CAPS, composedPages: true } as StudioCaps;
const ASSET = { path: 'u/proj/pages/pg_2.png', source: 'generated' as const, at: 1, w: 1000, h: 1500 };

const panelsOf = (count: number): Panel[] =>
  Array.from({ length: count }, (_, k) => ({ id: `pn_${k + 1}`, n: k + 1, size: 'medium', shot: 'medium', action: `Beat ${k + 1}.`, castIds: [], lines: [] })) as Panel[];

const cuts = (note: 'loose' | 'off'): PanelCuts =>
  ({
    status: 'ok',
    by: 'guide',
    at: 2,
    note,
    cuts: [0, 1, 2].map((i) => ({ panelId: `pn_${i + 1}`, drawn: i + 1, box: { x: 0, y: i / 3, w: 1, h: 1 / 3 }, conf: i === 2 ? 0.3 : 0.9 }))
  }) as unknown as PanelCuts;

/** Page 2 drawn into cells: off leaves it one picture; loose shows it in its frames. */
const bookWith = (note: 'loose' | 'off'): ComicDoc => {
  const doc = createEmptyDoc('doc_cells_notice', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageAspect: '2:3', layoutFamily: 'classic', layoutVariety: 'varied' };
  const page = {
    id: 'pg_2',
    n: 2,
    summary: 'A page.',
    layout: '',
    panels: panelsOf(3).map((p, i) => (note === 'loose' ? { ...p, frame: { box: { x: 0, y: i / 3, w: 1, h: 1 / 3 } } } : p)),
    ...(note === 'loose' ? { artMode: 'panels' } : {}),
    render: { ...emptyRender(), status: 'ready', asset: ASSET, cuts: cuts(note) },
    balloons: []
  } as unknown as Page;
  doc.pages = [page];
  return doc;
};

const studioFor = (doc: ComicDoc, caps: StudioCaps = ON, actFn: StudioController['act'] = vi.fn(async () => ({ ok: true, gated: false }) as never)) =>
  makeStudio(doc, { caps, patch: vi.fn(async () => undefined), act: actFn });

/** No hue, accent, spark or status colour on the words, the price or the buttons. */
const COLOUR = /--ds-(?:hue|accent|spark|art|success|warning|danger|info|wash)|\b(?:text|bg|border)-(?:red|amber|green|emerald|orange|blue|sky|rose|ds-hue)/;

beforeEach(() => resetUsageStatus());
afterEach(() => {
  cleanup();
  resetUsageStatus();
});

describe('CellsNotice', () => {
  it('loose: "Panel 3 is cropped tight" · Reframe opens the page in the editor on that panel (free)', () => {
    const studio = studioFor(bookWith('loose'));
    render(<CellsNotice studio={studio} pageId="pg_2" byok />);
    const notice = screen.getByTestId('cells-notice');
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.getAttribute('data-kind')).toBe('loose');
    expect(notice.textContent).toContain('Panel 3 is cropped tight.');
    fireEvent.click(screen.getByRole('button', { name: 'Reframe panel 3 on page 2' }));
    expect(studio.setSelection).toHaveBeenCalledWith({ pageId: 'pg_2', lineIds: [], panelN: 3, panelIds: ['pn_3'], surface: 'page_editor' });
    expect(studio.openPage).toHaveBeenCalledWith('pg_2');
    expect(studio.act).not.toHaveBeenCalled();
    expect(notice.innerHTML).not.toMatch(COLOUR);
  });

  it('off: Keep it as drawn is free, one path-guarded page_cuts op with an Undo label', async () => {
    const studio = studioFor(bookWith('off'));
    render(<CellsNotice studio={studio} pageId="pg_2" byok />);
    const notice = screen.getByTestId('cells-notice');
    expect(notice.textContent).toContain("Page 2 didn't follow its layout. It's shown as drawn, and nothing more was spent.");
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Keep it as drawn: page 2, free' }));
    });
    const call = (studio.patch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call[0] as DocOp[]).toEqual([{ op: 'page_cuts', pageId: 'pg_2', path: ASSET.path, cuts: null }]);
    expect(call[1]).toMatchObject({ label: 'Undo keep page 2 as drawn' });
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('off: Redraw to the layout is the direct ask with its quoted price, ink only', async () => {
    const studio = studioFor(bookWith('off'), { ...ON, byok: true } as StudioCaps);
    render(<CellsNotice studio={studio} pageId="pg_2" byok />);
    const redraw = screen.getByTestId('cells-redraw');
    expect(redraw.textContent).toMatch(/Redraw to the layout · ≈ \$\d/);
    // Its spoken name holds the words on the button (axe label-content-name-mismatch), then the page.
    expect(redraw.getAttribute('aria-label')).toMatch(/^Redraw to the layout · ≈ \$[\d.]+: page 2$/);
    expect(redraw.getAttribute('aria-label')!.startsWith((redraw.textContent ?? '').replace(/\s+/g, ' ').trim())).toBe(true);
    // On a narrow card the words wrap instead of being cut.
    expect(redraw.className).toMatch(/whitespace-normal/);
    for (const span of Array.from(redraw.querySelectorAll('span'))) expect(span.className).not.toMatch(/\btruncate\b/);
    expect(screen.getByTestId('cells-notice').innerHTML).not.toMatch(COLOUR);
    await act(async () => {
      fireEvent.click(redraw);
    });
    const call = (studio.act as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(call).toMatchObject({ type: 'render_pages', pageIds: ['pg_2'], force: true });
    expect(typeof call.quotedUsd).toBe('number');
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('people on the allowance read the price in usage words, never $; a gate or a refusal says so', async () => {
    showUsagePrices(1);
    const studio = studioFor(bookWith('off'), ON, vi.fn(async () => ({ ok: false, gated: true }) as never));
    render(<CellsNotice studio={studio} pageId="pg_2" byok={false} />);
    const redraw = screen.getByTestId('cells-redraw');
    expect(redraw.textContent).not.toContain('$');
    expect(redraw.textContent).toMatch(/usage/);
    await act(async () => {
      fireEvent.click(redraw);
    });
    expect(screen.getByTestId('cells-notice').textContent).toContain('Waiting for your Approve in the chat.');
  });

  it('a redraw with no answer says it may still be drawing; one the server turned down says why', async () => {
    const says = async (out: Record<string, unknown>) => {
      const { unmount } = render(<CellsNotice studio={studioFor(bookWith('off'), ON, vi.fn(async () => ({ ok: false, gated: false, ...out }) as never))} pageId="pg_2" byok />);
      await act(async () => {
        fireEvent.click(screen.getByTestId('cells-redraw'));
      });
      const text = screen.getByTestId('cells-notice').textContent;
      unmount();
      return text;
    };
    expect(await says({ lost: true, retryable: true })).toContain('The connection dropped. Page 2 may still be drawing. It shows here when it lands.');
    expect(await says({ refused: true, code: 'PROVIDER_ERROR', error: 'The model is down right now. Nothing was charged.' })).toContain("The model is down right now. Nothing was charged. Page 2 wasn't redrawn.");
  });

  it('a phone gets a full-width card with 44 px buttons; nothing shows without the flag or on an ok page', () => {
    const { unmount } = render(<CellsNotice studio={studioFor(bookWith('off'))} pageId="pg_2" byok compact />);
    const notice = screen.getByTestId('cells-notice');
    expect(notice.className).toMatch(/w-full/);
    expect(notice.className).toMatch(/flex-col/);
    for (const b of within(notice).getAllByRole('button')) expect(b.className).toMatch(/coarse:h-11|h-11/);
    unmount();
    render(<CellsNotice studio={studioFor(bookWith('off'), DEFAULT_CAPS)} pageId="pg_2" byok />);
    expect(screen.queryByTestId('cells-notice')).toBeNull();
  });
});
