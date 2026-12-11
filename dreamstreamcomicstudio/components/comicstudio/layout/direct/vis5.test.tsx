// VIS-5 on the client (docs/features/direct.md § The Director in pictures, § Words): picture questions drawn by the
// Panel sheet's glyphs at phone and tablet widths; the chat's Change card; the Words tab's try-on (a hold previews with
// no op, a tap is one undoable edit, the gallery letters this page's own lines, painted-in lettering says one line).
// Synthetic comic only.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Card, ComicDoc } from '../../../../shared/comic/doc';
import { makeSampleDoc, makeStudio } from '../../board/__fixtures__/sampleDoc';
import { resetFormFactorStore } from '../../mobile/useFormFactor';
import { OptionsCard } from '../../conversation/cards/OptionsCard';
import { __resetKeptTakes, keepTake } from './ChangeCard';
import { ChatChangeCard } from './ChatChangeCard';
import { IN_ART_WORDS, speakerShapeOps, textSizeOps, WordsTab } from './WordsTab';
import { DirectPanel } from './DirectPanel';

vi.mock('../../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-vis5' } }) }));

const setWidth = (w: number) => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: w });
  resetFormFactorStore();
};

beforeEach(() => {
  __resetKeptTakes();
  setWidth(1024);
});
afterEach(() => {
  cleanup();
  setWidth(1024);
});

type Options = Extract<Card, { type: 'options' }>;
const closerOrWider: Options = {
  type: 'options',
  id: 'card_cw',
  question: 'Closer or wider?',
  choices: [
    { id: 'o1', label: 'Closer', consequence: 'Recommended · her face fills the panel', visual: { kind: 'shot', shot: 'close_up', angle: 'low' } },
    { id: 'o2', label: 'Wider', visual: { kind: 'shot', shot: 'wide' } },
    { id: 'o3', label: 'At night', visual: { kind: 'mood', mood: 'night' } },
    { id: 'o4', label: 'Laughing', visual: { kind: 'face', face: 'laughing' } }
  ]
};

describe('picture questions (OptionsCard)', () => {
  for (const width of [320, 768]) {
    it(`draws shot, light, pose and face pictures with the Panel sheet's glyphs at ${width} px; a tap answers`, async () => {
      setWidth(width);
      const studio = makeStudio(makeSampleDoc());
      const card: Options = { ...closerOrWider, choices: [...closerOrWider.choices.slice(0, 3), { id: 'o5', label: 'Running', visual: { kind: 'pose', pose: 'run' } }] };
      const { container } = render(<OptionsCard card={card} studio={studio as never} />);
      await waitFor(() => expect(container.querySelector('[data-visual="shot"]')).toBeTruthy());
      for (const kind of ['shot', 'mood', 'pose']) expect(container.querySelector(`[data-visual="${kind}"] svg`), kind).toBeTruthy();
      // The shot's angle is its own small glyph; colour never carries it (ink only).
      expect(container.querySelectorAll('[data-visual="shot"] svg').length).toBeGreaterThanOrEqual(2);
      // Sized by the tile, never in pixels (a fixed 72 px glyph overflowed the 88 px phone tile): every glyph fills a
      // share of its box, and the angle is a corner badge over the shot, not a second glyph beside it.
      for (const svg of container.querySelectorAll('[data-visual] svg')) expect(svg.getAttribute('width'), svg.outerHTML.slice(0, 60)).toBe('72%');
      const badge = container.querySelector('[data-visual="shot"] [data-slot="picture-angle"]');
      expect(badge?.className).toMatch(/\babsolute\b/);
      expect(badge?.querySelector('svg')).toBeTruthy();
      expect(container.querySelector('[data-visual="shot"]')?.className).toMatch(/\brelative\b/);
      fireEvent.click(screen.getByRole('button', { name: /Closer/ }));
      expect(studio.send).toHaveBeenCalledWith('Closer', expect.objectContaining({ card: { id: 'card_cw', choiceIds: ['o1'] } }));
    });
  }

  it('a stored picture this build does not know draws nothing; the option still works', async () => {
    const studio = makeStudio(makeSampleDoc());
    const card: Options = { ...closerOrWider, choices: [{ id: 'x', label: 'Dolly', visual: { kind: 'shot', shot: 'dolly' } as never }, closerOrWider.choices[1]] };
    const { container } = render(<OptionsCard card={card} studio={studio as never} />);
    await waitFor(() => expect(container.querySelector('[data-visual="shot"]')).toBeTruthy());
    expect(container.querySelectorAll('[data-visual="shot"]')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Dolly/ })).toBeTruthy();
  });
});

/** Page 1 drawn, its newest take a directed redraw of panel 2 (landed this visit). */
const takeDoc = (): ComicDoc =>
  makeSampleDoc((doc) => {
    const page = doc.pages[0];
    page.render = {
      ...page.render,
      status: 'ready',
      asset: { path: 'u/proj/p1-new.png', source: 'generated', at: 2, w: 600, h: 900, safety: { assessed: 'G', at: 2 } },
      parentPath: 'u/proj/p1-old.png',
      change: { kind: 'direct', panelIds: [page.panels[1].id], picks: ['shot:close_up'] },
      history: [{ path: 'u/proj/p1-old.png', source: 'generated', at: 1 }]
    };
  });

describe('the chat Change card', () => {
  const cardFor = (doc: ComicDoc, path = 'u/proj/p1-new.png'): Extract<Card, { type: 'change' }> => ({
    type: 'change', id: 'card_change', pageId: doc.pages[0].id, panelIds: [doc.pages[0].panels[1].id], path, parentPath: 'u/proj/p1-old.png'
  });

  it('shows Before/After with Keep, Back · Free and Try another while the page still shows that take', () => {
    const doc = takeDoc();
    render(<ChatChangeCard card={cardFor(doc)} message={{ id: 'm', role: 'assistant', text: '', at: 1 }} studio={makeStudio(doc)} />);
    expect(screen.getByTestId('chat-change-card').getAttribute('data-state')).toBe('live');
    expect(screen.getByTestId('change-keep')).toBeTruthy();
    expect(screen.getByTestId('change-back').textContent).toMatch(/Back to the earlier take.*Free/);
  });

  it('settles to one quiet line once the page moved on or the take was kept', () => {
    const doc = takeDoc();
    const message = { id: 'm', role: 'assistant' as const, text: '', at: 1 };
    const moved = render(<ChatChangeCard card={cardFor(doc, 'u/proj/older.png')} message={message} studio={makeStudio(doc)} />);
    expect(moved.getByTestId('chat-change-card').textContent).toBe('Panel 2 on page 1 changed since this take. Every take stays in Versions.');
    moved.unmount();
    keepTake(doc.id, 'u/proj/p1-new.png');
    render(<ChatChangeCard card={cardFor(doc)} message={message} studio={makeStudio(doc)} />);
    expect(screen.getByTestId('chat-change-card').textContent).toBe('Panel 2 on page 1 redrawn · kept.');
  });
});

describe('the Words tab', () => {
  it('a hold previews a style on this page with no op; letting go reverts; a tap is ONE undoable edit', async () => {
    vi.useFakeTimers();
    try {
      const doc = makeSampleDoc();
      const studio = makeStudio(doc);
      render(<WordsTab studio={studio} doc={doc} page={doc.pages[0]} kid={false} />);
      const radios = screen.getAllByRole('radio').filter((r) => r.closest('[aria-label="Lettering style"]'));
      const noir = radios.find((r) => /Noir/.test(r.textContent ?? ''))!;
      fireEvent.pointerDown(noir, { pointerType: 'touch' });
      act(() => void vi.advanceTimersByTime(400));
      expect(screen.getByTestId('words-tab').getAttribute('data-trying')).toBe('noir');
      expect(screen.getByTestId('words-page').querySelector('[data-sample-style="noir"]')).toBeTruthy();
      fireEvent.pointerUp(noir, { pointerType: 'touch' });
      fireEvent.click(noir);
      expect(screen.getByTestId('words-tab').getAttribute('data-trying')).toBeNull();
      expect(studio.patch).not.toHaveBeenCalled();
      // A plain tap commits one letter_style, as one labelled undo entry.
      fireEvent.click(noir);
      expect(studio.patch).toHaveBeenCalledTimes(1);
      const [ops, opts] = vi.mocked(studio.patch).mock.calls[0];
      expect(ops).toEqual([{ op: 'letter_style', patch: { presetId: 'noir', keepOverrides: false, auto: null } }]);
      expect(opts).toMatchObject({ undo: true, label: 'Change lettering style' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('the gallery letters this page’s own lines (not the built-in sample)', () => {
    const doc = makeSampleDoc();
    const page = doc.pages[0];
    const { container } = render(<WordsTab studio={makeStudio(doc)} doc={doc} page={page} kid={false} />);
    const ownWords = page.panels.flatMap((p) => p.lines.map((l) => l.text)).filter(Boolean);
    expect(ownWords.length).toBeGreaterThan(0);
    const text = container.textContent ?? '';
    expect(ownWords.some((w) => text.includes(w.slice(0, 12)))).toBe(true);
    expect(text).not.toContain('Meanwhile…');
  });

  it('on a phone the styles are one sideways row (Text size stays in reach); tablets and desktops keep the grid', () => {
    const doc = makeSampleDoc();
    const group = () => screen.getAllByRole('radiogroup', { name: 'Lettering style' })[0];
    setWidth(320);
    const phone = render(<WordsTab studio={makeStudio(doc)} doc={doc} page={doc.pages[0]} kid={false} />);
    expect(group().className).toMatch(/overflow-x-auto/);
    expect(screen.getByTestId('words-size')).toBeTruthy();
    phone.unmount();
    setWidth(768);
    render(<WordsTab studio={makeStudio(doc)} doc={doc} page={doc.pages[0]} kid={false} />);
    expect(group().className).not.toMatch(/overflow-x-auto/);
  });

  it('kids on a phone keep their four big cards (not the row)', () => {
    setWidth(320);
    const doc = makeSampleDoc();
    render(<WordsTab studio={makeStudio(doc)} doc={doc} page={doc.pages[0]} kid />);
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.getAllByRole('radiogroup', { name: 'Lettering style' })[0].className).not.toMatch(/overflow-x-auto/);
  });

  it('a translated edition (the editor’s language switch) reaches Words through the Panel sheet: styles shown, none chosen', () => {
    const doc = makeSampleDoc();
    const studio = makeStudio(doc);
    const page = doc.pages[0];
    render(<DirectPanel studio={studio} pageId={page.id} panelId={page.panels[0].id} onPanel={() => undefined} onClose={() => undefined} initialTab="words" edition />);
    const radios = screen.getAllByRole('radio').filter((r) => r.closest('[aria-label="Lettering style"]'));
    expect(radios.length).toBeGreaterThan(0);
    expect(radios.every((r) => (r as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByText(/belongs to the original language/)).toBeTruthy();
    fireEvent.click(radios.find((r) => /Noir/.test(r.textContent ?? ''))!);
    expect(studio.patch).not.toHaveBeenCalled();
  });

  it('painted-in lettering says so in one line and shows nothing to tap', () => {
    const doc = makeSampleDoc((d) => {
      d.format = { ...d.format, lettering: 'in_art' };
    });
    const { container } = render(<WordsTab studio={makeStudio(doc)} doc={doc} page={doc.pages[0]} kid={false} />);
    expect(screen.getByTestId('words-in-art').textContent).toBe(IN_ART_WORDS);
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  it('kids see four big style cards and nothing else to set', () => {
    const doc = makeSampleDoc();
    render(<WordsTab studio={makeStudio(doc)} doc={doc} page={doc.pages[0]} kid />);
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.queryByText(/talks$/)).toBeNull();
    expect(screen.queryByTestId('words-size')).toBeNull();
  });

  it('per-speaker shapes and text size are single free edits; Auto keeps the speaker’s other keys', () => {
    const doc = makeSampleDoc((d) => {
      d.letterStyle = { ...(d.letterStyle ?? { presetId: 'classic' }), speakers: { c_x: { shape: 'cloud', fill: '#ffffff' } } } as never;
    });
    expect(speakerShapeOps(doc, 'c_y', 'oval')).toEqual([{ op: 'letter_style', patch: { speakers: { c_y: { shape: 'oval' } } } }]);
    expect(speakerShapeOps(doc, 'c_x', 'auto')).toEqual([
      { op: 'letter_style', patch: { speakers: { c_x: null } } },
      { op: 'letter_style', patch: { speakers: { c_x: { fill: '#ffffff' } } } }
    ]);
    expect(textSizeOps(doc, 1)).toEqual([]);
    expect(textSizeOps(doc, 1.2)).toEqual([{ op: 'letter_style', patch: { base: { sizeScale: 1.2 } } }]);
  });
});
