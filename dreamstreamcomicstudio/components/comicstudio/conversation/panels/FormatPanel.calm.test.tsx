// The Format panel for the young and simple voices (KID-3, docs/features/simple-creation.md § The right book): it
// opens as Shape tiles (Length, Kind) with the panel's own draw line under them, in ink and in the person's words; More
// options opens today's full panel in place. A kids book offers 4 · 6 · 8, a grown-up's simple comic 4 · 6 · 12. The
// balanced and detailed voices keep the full panel. Synthetic comics only.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { StudioCaps } from '../../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../../shared/comic/doc';
import { FormFactorProvider, formFactorFor } from '../../mobile/useFormFactor';
import { makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../testing/fixtures';
import { ASPECTS_BY_KIND, FormatPanel } from './FormatPanel';

beforeEach(showDollarPrices);
afterEach(() => {
  resetUsageStatus();
  cleanup();
});

const SIMPLE = { simple: true } as Partial<StudioCaps> as StudioCaps;
const YOUNG = { simple: true, youngCreator: true } as Partial<StudioCaps> as StudioCaps;
const DESKTOP = formFactorFor({ w: 1440, h: 900, coarse: false });

const simpleDoc = (patch: Partial<ComicDoc> = {}): ComicDoc => {
  const base = makeSampleDoc();
  return { ...base, settings: { ...base.settings, voice: 'simple' }, ...patch } as ComicDoc;
};

const renderPanel = (doc: ComicDoc, caps?: StudioCaps) => {
  const patch = vi.fn();
  const utils = render(
    <FormFactorProvider value={DESKTOP}>
      <FormatPanel doc={doc} patch={patch} caps={caps} />
    </FormFactorProvider>
  );
  return { ...utils, patch };
};

const lengths = () => within(screen.getByRole('radiogroup', { name: 'Length' })).getAllByRole('radio');

describe('FormatPanel — Shape tiles for the calm voices', () => {
  it('a simple voice: Length and Kind tiles first, the full panel behind More options', () => {
    const doc = simpleDoc();
    const { container, patch } = renderPanel(doc, SIMPLE);
    expect(container.querySelector('[data-format-calm]')).not.toBeNull();
    expect(screen.getByRole('radiogroup', { name: 'Kind' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Comic kind' })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Panels per page' })).toBeNull();
    // A grown-up's simple comic: the grown-up lengths, the comic's own length checked.
    const pageCount = doc.format.pageCount;
    expect(lengths().map((t) => t.getAttribute('aria-label')!.split(' · ')[0])).toEqual(
      [...new Set([4, 6, 12, pageCount])].sort((a, b) => a - b).map((n) => `${n} pages`)
    );
    expect(within(screen.getByRole('radiogroup', { name: 'Length' })).getByRole('radio', { checked: true })).toHaveAccessibleName(new RegExp(`^${pageCount} pages`));
    // The panel's own line about drawing, under the tiles.
    expect(screen.getByText(/planning is free until you approve/)).toBeInTheDocument();

    const more = screen.getByRole('button', { name: 'More options' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(screen.getByRole('button', { name: 'Fewer options' })).toHaveAttribute('aria-expanded', 'true');
    const region = document.getElementById(screen.getByRole('button', { name: 'Fewer options' }).getAttribute('aria-controls')!)!;
    expect(within(region).getByRole('radiogroup', { name: 'Comic kind' })).toBeInTheDocument();
    expect(within(region).getByRole('radiogroup', { name: 'Panels per page' })).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });

  it('a pick is one free format patch: a length, a picture book on its 3:4 page', () => {
    const doc = simpleDoc();
    doc.format = { ...doc.format, pageCount: 6, kind: 'comic' };
    const { patch } = renderPanel(doc, SIMPLE);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Length' })).getByRole('radio', { name: /^4 pages/ }));
    expect(patch).toHaveBeenLastCalledWith([{ op: 'format', patch: { pageCount: 4 } }]);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Kind' })).getByRole('radio', { name: /^Picture book/ }));
    expect(patch).toHaveBeenLastCalledWith([{ op: 'format', patch: { kind: 'storybook', pageAspect: '3:4' } }]);
  });

  it('a young creator’s kids book offers 4 · 6 · 8', () => {
    const doc = makeSampleDoc();
    doc.brief = { ...doc.brief, audience: 'Kids' };
    doc.format = { ...doc.format, kind: 'storybook', pageAspect: '3:4', pageCount: 4 };
    renderPanel(doc, YOUNG);
    expect(lengths().map((t) => t.getAttribute('aria-label'))).toEqual(['4 pages · about 3 minutes', '6 pages · about 4 minutes', '8 pages · about 6 minutes']);
    expect(within(screen.getByRole('radiogroup', { name: 'Kind' })).getByRole('radio', { checked: true })).toHaveAccessibleName(/^Picture book/);
  });

  it('governed: the draw line under the tiles is a share of the usage, never dollars', () => {
    showUsagePrices(1);
    const { container } = renderPanel(simpleDoc(), SIMPLE);
    expect(screen.getByText(/planning is free until you approve/).textContent).toMatch(/usage/);
    expect(container.textContent).not.toMatch(/\$\s?\d/);
  });

  it('the balanced voice keeps the full panel, and a picture book’s 3:4 page is one of the storybook shapes (last)', () => {
    const { container } = renderPanel(makeSampleDoc(), SIMPLE);
    expect(container.querySelector('[data-format-calm]')).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Length' })).toBeNull();
    expect(screen.getByRole('radiogroup', { name: 'Comic kind' })).toBeInTheDocument();
    expect(ASPECTS_BY_KIND.storybook[0].value).toBe('4:3');
    expect(ASPECTS_BY_KIND.storybook[ASPECTS_BY_KIND.storybook.length - 1]).toEqual({ value: '3:4', label: 'Picture book' });
  });
});
