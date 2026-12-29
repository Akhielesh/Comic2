// FormatPanel — panels per page (plan §4.1, §5.1; decision PD-2): Auto · 3–4 big panels, then 2–6.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createEmptyDoc, emptyRender, pageSpecHash, type ComicDoc } from '../../../../shared/comic/doc';
import { applyOps } from '../../../../shared/comic/ops';
import { PANEL_LIMITS, panelCountNote, panelCountRule } from '../../../../shared/comic/panelRules';
import { makeSampleDoc, resetUsageStatus, showDollarPrices } from '../testing/fixtures';
import { FormatPanel, PANEL_OPTIONS, autoPanelsLabel, panelChoiceHint } from './FormatPanel';

beforeEach(showDollarPrices);
afterEach(resetUsageStatus);

const group = () => screen.getByRole('radiogroup', { name: 'Panels per page' });

const openStartingFormats = () => {
  fireEvent.click(screen.getByText('Browse starting formats', { selector: 'summary' }));
  return within(screen.getByRole('group', { name: 'Starting formats' }));
};

describe('FormatPanel — starting formats', () => {
  it('applies a single free patch with visible settings and keeps unrelated creative choices', () => {
    const doc = createEmptyDoc('new-comic');
    doc.format = { ...doc.format, language: 'ja', colorMode: 'bw', lettering: 'in_art' };
    const patch = vi.fn();
    const { rerender } = render(<FormatPanel doc={doc} patch={patch} />);
    expect(patch).not.toHaveBeenCalled();
    const options = openStartingFormats();
    const manga = options.getByRole('button', { name: 'Right-to-left manga' });
    expect(manga).toHaveAccessibleDescription(/2:3 · 12 pages · Auto panels · RTL/);
    fireEvent.click(manga);
    expect(patch).toHaveBeenCalledExactlyOnceWith([{ op: 'format', patch: { kind: 'manga', pageCount: 12, readingDirection: 'rtl' } }]);
    const after = applyOps(doc, patch.mock.calls[0][0]);
    expect(after.format).toMatchObject({ language: 'ja', colorMode: 'bw', lettering: 'in_art', kind: 'manga' });
    rerender(<FormatPanel doc={after} patch={patch} />);
    expect(manga).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(manga);
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it('shows the supported strip shape on Pro and prevents a long-scroll choice without the required aspect', () => {
    const doc = createEmptyDoc('new-comic');
    doc.settings = { ...doc.settings, quality: 'pro' };
    const patch = vi.fn();
    render(<FormatPanel doc={doc} patch={patch} />);
    const options = openStartingFormats();
    const long = options.getByRole('button', { name: 'Long-scroll webtoon' });
    expect(long).toHaveAttribute('aria-disabled', 'true');
    expect(long).toHaveAccessibleDescription(/supports 1:4/);
    fireEvent.click(long);
    expect(patch).not.toHaveBeenCalled();
    const strip = options.getByRole('button', { name: 'Daily comic strip' });
    expect(strip).toHaveAccessibleDescription(/21:9 · 1 page · 4 panels per page/);
    fireEvent.click(strip);
    expect(patch).toHaveBeenCalledExactlyOnceWith([{ op: 'format', patch: { kind: 'strip', pageAspect: '21:9', pageCount: 1, panelsPerPage: 4 } }]);
  });

  it('keeps the manual settings available for an existing comic and does not offer structural presets', () => {
    const doc = makeSampleDoc();
    render(<FormatPanel doc={doc} patch={vi.fn()} />);
    expect(screen.queryByText('Browse starting formats')).not.toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Comic kind' })).toBeInTheDocument();
  });
});

describe('FormatPanel — another kind', () => {
  const comic = (over: Partial<ComicDoc['format']> = {}): ComicDoc => {
    const doc = makeSampleDoc();
    return { ...doc, brief: { ...doc.brief, audience: 'adults' }, format: { ...doc.format, kind: 'comic', pageAspect: '2:3', readingDirection: 'ltr', layoutFamily: 'cinematic', layoutVariety: 'varied', ...over } };
  };
  const pickManga = (doc: ComicDoc) => {
    const patch = vi.fn();
    render(<FormatPanel doc={doc} patch={patch} />);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Comic kind' })).getByRole('radio', { name: 'Manga' }));
    return applyOps(doc, patch.mock.calls[0][0]).format;
  };

  it('brings the page layouts of that kind, in the same patch', () => {
    expect(pickManga(comic())).toMatchObject({ kind: 'manga', layoutFamily: 'manga', layoutVariety: 'varied' });
  });

  it('keeps the page layouts the person chose, and gives none to a comic without them', () => {
    expect(pickManga(comic({ layoutFamily: 'quiet' }))).toMatchObject({ kind: 'manga', layoutFamily: 'quiet' });
    cleanup();
    expect(pickManga(comic({ layoutFamily: undefined, layoutVariety: undefined })).layoutFamily).toBeUndefined();
  });
});

describe('FormatPanel — the shape pages are drawn at', () => {
  const locked = (drawnAt?: '3:4'): ComicDoc => {
    const doc = makeSampleDoc();
    doc.format = { ...doc.format, kind: 'comic', pageAspect: '4:5' };
    doc.imageModel = { modelId: 'gpt-image-2.6-sunburst', lockedAt: 1, origin: 'first_render' };
    doc.pages = doc.pages.map((p) => ({ ...p, render: emptyRender() }));
    doc.cover = { ...doc.cover, render: emptyRender() };
    if (drawnAt) {
      const page = doc.pages[0];
      page.render = { ...emptyRender(), status: 'ready', aspect: drawnAt, specHash: pageSpecHash(doc, page), asset: { path: 'u/1/p/1/img/a.webp', source: 'generated', at: 1 } };
    }
    return doc;
  };

  it('says so when a comic keeps the shape its pages already have, and nothing when pages get the shape asked for', () => {
    const { rerender } = render(<FormatPanel doc={locked('3:4')} patch={vi.fn()} />);
    expect(screen.getByText('New pages are drawn at 3:4, the shape of the pages this comic already has.')).toBeInTheDocument();
    rerender(<FormatPanel doc={locked()} patch={vi.fn()} />);
    expect(screen.queryByText(/New pages are drawn at/)).not.toBeInTheDocument();
    expect(screen.queryByText(/closest shape it supports/)).not.toBeInTheDocument();
  });
});

describe('FormatPanel — panels per page', () => {
  it('offers Auto (labelled "3–4 big panels") and 2, 3, 4, 5, 6 — 2 included', () => {
    render(<FormatPanel doc={makeSampleDoc()} patch={vi.fn()} />);
    const radios = within(group()).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual(['Auto · 3–4 big panels', '2 panels', '3 panels', '4 panels', '5 panels', '6 panels']);
    expect(radios.map((r) => r.textContent)).toEqual(['Auto3–4 big panels', '2', '3', '4', '5', '6']);
    expect(radios[0]).toHaveAccessibleName('Auto · 3–4 big panels');
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    expect(within(group()).getByRole('radio', { name: '2 panels' })).toBeInTheDocument();
    expect(PANEL_OPTIONS).toEqual(['auto', ...PANEL_LIMITS.uiChoices]);
    // What Auto plans, in words, under the choice.
    expect(screen.getByText(/^Auto: usually 3 big panels a page \(2–4; 5 only for a fast, nearly silent moment\)/)).toBeInTheDocument();
  });

  it('the Auto tile says what Auto plans for THIS kind, from the same rule as the hint under it (one source)', () => {
    const doc = makeSampleDoc();
    const story = { ...doc, format: { ...doc.format, kind: 'storybook' as const, pageAspect: '4:3' as const, panelsPerPage: 'auto' as const } };
    render(<FormatPanel doc={story} patch={vi.fn()} />);
    const auto = within(group()).getAllByRole('radio')[0];
    expect(auto).toHaveAccessibleName('Auto · 2–3 large panels');
    expect(auto).toHaveAttribute('title', 'Auto · 2–3 large panels — the story’s beats decide'.replace('’', "'"));
    expect(auto).toHaveTextContent('Auto2–3 large panels');
    expect(screen.getByText(panelChoiceHint(story.format))).toHaveTextContent('Auto: usually 2 large panels a page (at most 3)');
    // every kind's tile stays inside its own rule's range
    for (const kind of ['comic', 'manga', 'webtoon', 'strip', 'storybook'] as const) {
      const rule = panelCountRule({ kind, panelsPerPage: 'auto' });
      const nums = autoPanelsLabel(kind).match(/\d+/g)!.map(Number);
      expect(Math.min(...nums), kind).toBeGreaterThanOrEqual(rule.min);
      expect(Math.max(...nums), kind).toBe(rule.max);
    }
    expect(autoPanelsLabel('comic')).toBe('3–4 big panels');
    expect(autoPanelsLabel('webtoon')).toBe('3–5 panels');
  });

  it('choosing 2 is an instant, free format patch; arrow keys move and choose like a radio group', () => {
    const patch = vi.fn();
    const doc = makeSampleDoc();
    const { rerender } = render(<FormatPanel doc={doc} patch={patch} />);
    fireEvent.click(within(group()).getByRole('radio', { name: '2 panels' }));
    expect(patch).toHaveBeenLastCalledWith([{ op: 'format', patch: { panelsPerPage: 2 } }]);
    const two = { ...doc, format: { ...doc.format, panelsPerPage: 2 } };
    rerender(<FormatPanel doc={two} patch={patch} />);
    expect(within(group()).getByRole('radio', { name: '2 panels' })).toHaveAttribute('aria-checked', 'true');
    expect(within(group()).getByRole('radio', { name: '2 panels' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByText(/^2 panels on every new page\./)).toBeInTheDocument();
    fireEvent.keyDown(group(), { key: 'ArrowRight' });
    expect(patch).toHaveBeenLastCalledWith([{ op: 'format', patch: { panelsPerPage: 3 } }]);
    fireEvent.keyDown(group(), { key: 'ArrowLeft' });
    expect(patch).toHaveBeenLastCalledWith([{ op: 'format', patch: { panelsPerPage: 'auto' } }]);
  });

  it('a storybook set above 3 says new pages are planned with 3 (PD-2); an old count outside 2–6 stays visible', () => {
    const doc = makeSampleDoc();
    const story = { ...doc, format: { ...doc.format, kind: 'storybook' as const, pageAspect: '4:3' as const, panelsPerPage: 5 } };
    const { unmount } = render(<FormatPanel doc={story} patch={vi.fn()} />);
    expect(screen.getByRole('note')).toHaveTextContent(panelCountNote(story.format)!);
    expect(screen.getByRole('note')).toHaveTextContent('new pages are planned with 3');
    unmount();
    const old = { ...doc, format: { ...doc.format, panelsPerPage: 9 } };
    render(<FormatPanel doc={old} patch={vi.fn()} />);
    expect(screen.queryByRole('note')).toBeNull();
    expect(within(group()).getByRole('radio', { name: '9 panels (current)' })).toHaveAttribute('aria-checked', 'true');
  });

  it('the hint never contradicts the storybook note: both name the number new pages are planned with (3)', () => {
    const doc = makeSampleDoc();
    const story = { ...doc, format: { ...doc.format, kind: 'storybook' as const, pageAspect: '4:3' as const, panelsPerPage: 5 } };
    render(<FormatPanel doc={story} patch={vi.fn()} />);
    const note = screen.getByRole('note').textContent!;
    const hint = panelChoiceHint(story.format);
    expect(screen.getByText(hint)).toBeInTheDocument();
    expect(hint).toMatch(/^3 panels on every new page \(the storybook limit\)\./);
    expect(hint).not.toMatch(/\b5 panels\b/);
    const numberIn = (text: string) => Number(/(\d+) panels on every new page|planned with (\d+)/.exec(text)!.slice(1).find(Boolean));
    expect(numberIn(hint)).toBe(3);
    expect(numberIn(note)).toBe(3);
    expect(numberIn(hint)).toBe(panelCountRule(story.format).exact);
    // a storybook at 3 or fewer is not clamped: its own number, no note
    expect(panelChoiceHint({ kind: 'storybook', panelsPerPage: 2 })).toMatch(/^2 panels on every new page\. /);
  });

  it('the Auto hint states each kind’s own range: comic 2–4 (5 for a fast moment), webtoon 2–5, strip 3–4, storybook up to 3', () => {
    expect(panelChoiceHint({ kind: 'comic', panelsPerPage: 'auto' })).toBe(
      'Auto: usually 3 big panels a page (2–4; 5 only for a fast, nearly silent moment), so the art and the words both fit.'
    );
    expect(panelChoiceHint({ kind: 'manga', panelsPerPage: 'auto' })).toContain('(2–4; 5 only for a fast, nearly silent moment)');
    const webtoon = panelChoiceHint({ kind: 'webtoon', panelsPerPage: 'auto' });
    expect(webtoon).toBe('Auto: usually 3 big panels a page (2–5), so the art and the words both fit.');
    expect(webtoon).not.toMatch(/fast/);
    const strip = panelChoiceHint({ kind: 'strip', panelsPerPage: 'auto' });
    expect(strip).toBe('Auto: usually 3 big panels a page (3–4), so the art and the words both fit.');
    expect(strip).not.toMatch(/fast/);
    expect(panelChoiceHint({ kind: 'storybook', panelsPerPage: 'auto' })).toBe('Auto: usually 2 large panels a page (at most 3), so every picture has room.');
    // rendered under the choice for the doc's kind
    const doc = makeSampleDoc();
    render(<FormatPanel doc={{ ...doc, format: { ...doc.format, kind: 'webtoon', pageAspect: '9:16', panelsPerPage: 'auto' } }} patch={vi.fn()} />);
    expect(screen.getByText(webtoon)).toBeInTheDocument();
  });

  it('fits 320 px and the narrow recap card: a wrapping grid sized by the panel, Auto spans two cells, 44 px targets', () => {
    render(<FormatPanel doc={makeSampleDoc()} patch={vi.fn()} />);
    expect(group().className).toMatch(/grid-cols-\[repeat\(auto-fill,minmax\(/);
    expect(group().className).toMatch(/\bmin-w-0\b/);
    const radios = within(group()).getAllByRole('radio');
    expect(radios[0].className).toMatch(/\bcol-span-2\b/);
    for (const r of radios) {
      expect(r.className).toMatch(/coarse:min-h-\[44px\]/);
      expect(r.className).toMatch(/\bmin-w-0\b/);
    }
    // the Auto words truncate inside their tile instead of widening it
    for (const span of radios[0].querySelectorAll(':scope > span')) expect(span.className).toMatch(/\btruncate\b/);
  });
});
