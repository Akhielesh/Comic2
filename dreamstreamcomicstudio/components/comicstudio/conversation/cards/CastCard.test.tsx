// CastCard wording for extras: "Described in text" until the extra has a ready sheet; a ready sheet is attached on
// every page the extra appears on (prompts.ts castReferences), so the card says so — except for a prop, whose sheet
// never rides on a page. A sheet still queued or drawing shows its progress.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { emptyRender, type Character } from '../../../../shared/comic/doc';
import { CastCard, castStatusLine, sheetStatus } from './CastCard';
import { CastAvatar } from './castVisual';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices } from '../testing/fixtures';

beforeEach(showDollarPrices);
afterEach(resetUsageStatus);

const extra = (sheet: Character['sheet'], over: Partial<Character> = {}): Character => ({
  id: 'c_guard',
  name: 'Guard',
  tier: 'extra',
  look: { summary: 'Market guard in a khaki cap' },
  refs: [],
  sheet,
  ...over
});
const ready = { ...emptyRender(), status: 'ready' as const, asset: { path: 'u/p/sheets/guard.webp', source: 'generated' as const, at: 1 } };

describe('CastCard extras', () => {
  it('an extra without a ready sheet is described in text; a sheet being drawn for it shows its progress', () => {
    for (const status of ['none', 'failed', 'stale'] as const) {
      expect(sheetStatus(extra({ ...emptyRender(), status }))).toEqual({ text: 'Described in text', tone: 'none' });
    }
    // A picture the person asked for keeps the card busy until it lands (same words as a lead's).
    expect(sheetStatus(extra({ ...emptyRender(), status: 'queued' }))).toEqual({ text: 'Waiting to draw', tone: 'busy' });
    expect(sheetStatus(extra({ ...emptyRender(), status: 'rendering' }))).toEqual({ text: 'Drawing…', tone: 'busy' });
    expect(castStatusLine(extra({ ...emptyRender(), status: 'rendering' }))).toBe('Extra · Drawing…');
  });

  it('a prop with a picture says so; without one it is described in text like any extra', () => {
    const prop = extra(ready, { id: 'c_kite', name: 'Red kite', kind: 'object' });
    expect(sheetStatus(prop)).toEqual({ text: 'Picture ready', tone: 'ok' });
    expect(castStatusLine(prop)).toBe('Prop · Picture ready');
    // Without a sheet a prop is described in text like any extra.
    expect(sheetStatus({ ...prop, sheet: emptyRender() })).toEqual({ text: 'Described in text', tone: 'none' });
  });

  it('an extra with a picture of its own reads like every other character', () => {
    expect(sheetStatus(extra(ready))).toEqual({ text: 'Picture ready', tone: 'ok' });
    expect(castStatusLine(extra(ready))).toBe('Extra · Picture ready');
    expect(sheetStatus(extra(ready, { tier: 'lead' }))).toEqual({ text: 'Picture ready', tone: 'ok' });
  });

  it('renders both extras in one card, the ready one with the ok tone', () => {
    const doc = makeSampleDoc();
    doc.cast = [...doc.cast, extra(ready, { id: 'c_cat', name: 'Cat', kind: 'animal' })];
    const studio = makeFakeStudio({ doc });
    render(<CastCard card={{ type: 'cast', id: 'card_c', characterIds: ['c_vendor', 'c_cat'] }} studio={studio} />);
    expect(screen.getByText('Extra · Described in text')).toBeInTheDocument();
    const line = screen.getByText(/Picture ready$/);
    expect(line.parentElement!.querySelector('svg.lucide-check')).not.toBeNull();
    expect(screen.getByRole('button', { name: /^Cat.*Picture ready\. Open character details$/ })).toBeInTheDocument();
  });

  it('the character name is marked as user content; the status words are not (DC-0 #5a)', () => {
    const doc = makeSampleDoc();
    doc.cast = [...doc.cast, extra(ready, { id: 'c_cat', name: 'Cat with a very long creator-given name', kind: 'animal' })];
    render(<CastCard card={{ type: 'cast', id: 'card_c', characterIds: ['c_cat'] }} studio={makeFakeStudio({ doc })} />);
    const name = screen.getByText('Cat with a very long creator-given name');
    expect(name).toHaveAttribute('data-user-content');
    expect(screen.getByText(/Picture ready$/).closest('[data-user-content]')).toBeNull();
  });

  it('an extra whose paid sheet is drawing shows the busy dot', () => {
    const doc = makeSampleDoc();
    doc.cast = [...doc.cast, extra({ ...emptyRender(), status: 'rendering' }, { id: 'c_boy', name: 'Boy' })];
    const studio = makeFakeStudio({ doc });
    render(<CastCard card={{ type: 'cast', id: 'card_b', characterIds: ['c_boy'] }} studio={studio} />);
    const line = screen.getByText('Extra · Drawing…');
    expect(line.parentElement!.querySelector('.animate-pulse')).not.toBeNull();
    // An extra never gets the "Draw sheets" button from this card (its sheet is optional and already drawing).
    expect(screen.queryByRole('button', { name: /^Draw / })).toBeNull();
  });
});

describe('the face beside a name', () => {
  it('stays their drawn picture while it waits for a new one; before the first picture it is their photo', () => {
    const doc = makeSampleDoc();
    const photo = { id: 'r1', path: 'u/p/refs/guard.jpg' } as unknown as Character['refs'][number];
    const src = (sheet: Character['sheet']) => {
      const studio = makeFakeStudio({ doc });
      const { container, unmount } = render(<CastAvatar character={extra(sheet, { tier: 'lead', refs: [photo] })} urlFor={studio.urlFor} />);
      const url = container.querySelector('img')?.getAttribute('src') ?? '';
      unmount();
      return url;
    };
    expect(src(ready)).toContain('guard.webp');
    expect(src({ ...ready, status: 'stale' })).toBe(src(ready));
    expect(src(emptyRender())).toContain('guard.jpg');
  });
});
