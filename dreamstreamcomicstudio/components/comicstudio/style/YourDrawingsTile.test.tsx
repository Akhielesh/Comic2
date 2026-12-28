// @vitest-environment jsdom
// "Your drawings" tile (style-from-drawings.md), on synthetic comics: hidden with the flag off; "3 drawings in Style" with
// Draw like these (and the out-of-date note when pages are drawn); "Led by your drawings (n)" with the strip (★ sent
// first, hide = kept not sent, remove with Undo), the Segmented strength (arrow keys) and Stop; a polite live region; and
// the same phone/landscape/tablet/desktop layout rules at 320, 768, 1440 and 852×393.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, RefAsset } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import { makeSampleDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import type { StudioController } from '../types';
import { YourDrawingsTile } from './YourDrawingsTile';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, photo: false, ...extra });
const THREE = [drawing('u/style/d1.png'), drawing('u/style/d2.png'), drawing('u/style/d3.png')];

/** A comic with no pages drawn (the sample's pages are left out) and the given Style. */
const comic = (style: Partial<ComicDoc['style']>, pages = false): ComicDoc =>
  makeSampleDoc((d) => {
    d.style = { ...d.style, status: 'drafted', ...style };
    if (!pages) d.pages = [];
  });
const studioFor = (doc: ComicDoc, caps = ON): StudioController => makeStudio(doc, { caps });
const opsOf = (studio: StudioController, call = 0) => (studio.patch as ReturnType<typeof vi.fn>).mock.calls[call]?.[0] as DocOp[];

describe('YourDrawingsTile', () => {
  it('flag off: nothing at all (today, byte for byte)', () => {
    const { container } = render(<YourDrawingsTile studio={studioFor(comic({ refs: THREE, lead: 'samples' }), DEFAULT_CAPS)} />);
    expect(container.innerHTML).toBe('');
  });

  it('before they lead: "3 drawings in Style" and Draw like these makes them lead, with an Undo toast', () => {
    const studio = studioFor(comic({ refs: THREE }));
    render(<YourDrawingsTile studio={studio} />);
    expect(screen.getByRole('heading', { name: '3 drawings in Style' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Draw like these' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'style_lead', lead: 'samples', strength: 'exact' }], { label: 'Draw like your drawings' });
    expect(screen.getByText('Your drawings lead the look.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('drawn pages: says they will show out of date and nothing is redrawn until approved', () => {
    const doc = comic({ refs: THREE }, true);
    const drawn = doc.pages.filter((p) => p.render.status === 'ready').length;
    expect(drawn).toBeGreaterThan(0);
    render(<YourDrawingsTile studio={studioFor(doc)} />);
    expect(screen.getByText(new RegExp(`will show out of date\\. Nothing is redrawn until you approve it\\.`))).toBeInTheDocument();
  });

  it('leading: the headline counts what is sent; ★ and hide are pressed buttons; badges say Sent first and Kept, not sent', () => {
    const studio = studioFor(comic({ refs: [drawing('u/style/d1.png', { best: true }), drawing('u/style/d2.png'), drawing('u/style/d3.png', { hidden: true })], lead: 'samples' }));
    render(<YourDrawingsTile studio={studio} />);
    expect(screen.getByRole('heading', { name: 'Led by your drawings (2)' })).toBeInTheDocument();
    const strip = screen.getByRole('list', { name: 'Your drawings in Style' });
    expect(within(strip).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Send drawing 1 first' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Send drawing 2 first' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: "Keep drawing 3 but don't send it" })).toHaveAttribute('aria-pressed', 'true');
    expect(within(strip).getByText('Sent first')).toBeInTheDocument();
    expect(within(strip).getByText('Kept, not sent')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Send drawing 2 first' }));
    expect(opsOf(studio, 0)).toEqual([{ op: 'style_sample', path: 'u/style/d2.png', best: true }]);
    fireEvent.click(screen.getByRole('button', { name: "Keep drawing 3 but don't send it" }));
    expect(opsOf(studio, 1)).toEqual([{ op: 'style_sample', path: 'u/style/d3.png', hidden: false }]);
  });

  it('a picture the upload check read as a photo is named one', () => {
    render(<YourDrawingsTile studio={studioFor(comic({ refs: [drawing('u/style/d1.png'), drawing('u/style/p2.png', { photo: true })], lead: 'samples' }))} />);
    expect(screen.getByRole('img', { name: 'Photo 2' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send photo 2 first' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Drawing 1' })).toBeInTheDocument();
  });

  it('Exactly like mine | Inspired by them: a Segmented control the arrow keys move', () => {
    const studio = studioFor(comic({ refs: THREE, lead: 'samples', strength: 'exact' }));
    render(<YourDrawingsTile studio={studio} />);
    const group = screen.getByRole('radiogroup', { name: 'How close to your drawings' });
    const exact = within(group).getByRole('radio', { name: 'Exactly like mine' });
    expect(exact).toHaveAttribute('aria-checked', 'true');
    exact.focus();
    fireEvent.keyDown(exact, { key: 'ArrowRight' });
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'style_lead', lead: 'samples', strength: 'inspired' }], { label: 'Inspired by them' });
    expect(within(group).getByRole('radio', { name: 'Inspired by them' })).toHaveFocus();
  });

  it('published art: the strength stays at Inspired by them, the control is locked and one line says why', () => {
    const profile = { v: 1, key: 'k', status: 'read', readKey: 'k', at: 1, samples: [], centre: {}, bands: {}, palette: [], traits: [], published: true } as unknown as NonNullable<ComicDoc['style']['profile']>;
    const studio = studioFor(comic({ refs: THREE, lead: 'samples', strength: 'exact', profile }));
    render(<YourDrawingsTile studio={studio} />);
    const group = screen.getAllByRole('radiogroup', { name: 'How close to your drawings' })[0];
    expect(within(group).getByRole('radio', { name: 'Inspired by them' })).toHaveAttribute('aria-checked', 'true');
    for (const radio of within(group).getAllByRole('radio')) expect(radio).toBeDisabled();
    fireEvent.click(within(group).getByRole('radio', { name: 'Exactly like mine' }));
    expect(studio.patch).not.toHaveBeenCalled();
    expect(screen.getAllByText('Published art is followed loosely, as inspiration.').length).toBeGreaterThan(0);
  });

  it('Stop drawing like these hands the look back to the style words, with Undo', () => {
    const studio = studioFor(comic({ refs: THREE, lead: 'samples' }));
    render(<YourDrawingsTile studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop drawing like these' }));
    expect(opsOf(studio)).toEqual([{ op: 'style_lead', lead: null }]);
    expect(screen.getByText('The style words lead again. Your drawings are kept in Style.')).toBeInTheDocument();
  });

  it('remove: gone with an Undo toast that puts it back', () => {
    const studio = studioFor(comic({ refs: THREE, lead: 'samples' }));
    render(<YourDrawingsTile studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove drawing 2' }));
    expect(opsOf(studio, 0)).toEqual([{ op: 'ref_remove', owner: { kind: 'style' }, path: 'u/style/d2.png' }]);
    expect(screen.getByText('Drawing removed. It stays in your uploads.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    const back = opsOf(studio, 1);
    expect(back.length).toBeGreaterThan(0);
    expect(back.some((op) => op.op === 'ref_remove')).toBe(false);
  });

  it('the kids’ version (a young creator): no strength switch, Exactly like mine, and the live line says no strength', () => {
    const young: StudioCaps = { ...ON, youngCreator: true };
    const studio = studioFor(comic({ refs: THREE, lead: 'samples', strength: 'exact' }), young);
    const { container } = render(<YourDrawingsTile studio={studio} />);
    expect(screen.queryByRole('radiogroup', { name: 'How close to your drawings' })).toBeNull();
    expect(container.querySelector('[data-slot="drawings-live"]')).toHaveTextContent(/^Led by your drawings \(3\)\.$/);
    cleanup();
    // Draw like these: Exactly, whatever the comic held before.
    const before = studioFor(comic({ refs: THREE, strength: 'inspired' }), young);
    render(<YourDrawingsTile studio={before} />);
    fireEvent.click(screen.getByRole('button', { name: 'Draw like these' }));
    expect(opsOf(before)).toEqual([{ op: 'style_lead', lead: 'samples', strength: 'exact' }]);
  });

  describe('a Library look in Style (a Studio Original’s crops)', () => {
    const crop = (path: string, alt: string): RefAsset =>
      drawing(path, { role: 'inspiration', caption: alt, provenance: { kind: 'original', key: 'harbor', title: 'Harbor Lights', item: 'original:harbor' } });
    const CROPS = [crop('u/style/k1.webp', 'Setting: a quiet harbour'), crop('u/style/k2.webp', 'Texture: wet stone')];

    it('alone it is named, never called your drawings; each picture is named by what it shows', () => {
      render(<YourDrawingsTile studio={studioFor(comic({ refs: CROPS, lead: 'samples', strength: 'inspired' }))} />);
      expect(screen.getByRole('heading', { name: 'Led by the look of Harbor Lights' })).toBeInTheDocument();
      expect(screen.getByRole('img', { name: 'Setting: a quiet harbour' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Send picture 1 first' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: "Keep picture 2 but don't send it" })).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Remove the look of Harbor Lights' })).toHaveLength(2);
    });

    it('mixed with their drawings: only theirs are counted', () => {
      render(<YourDrawingsTile studio={studioFor(comic({ refs: [...THREE, ...CROPS], lead: 'samples' }))} />);
      expect(screen.getByRole('heading', { name: 'Led by your drawings (3)' })).toBeInTheDocument();
    });

    it('remove takes the whole look away (off the undo stack), and its Undo adopts the look again, free', () => {
      const studio = studioFor(comic({ refs: [...THREE, ...CROPS], lead: 'samples' }));
      render(<YourDrawingsTile studio={studio} />);
      fireEvent.click(screen.getAllByRole('button', { name: 'Remove the look of Harbor Lights' })[1]);
      expect(opsOf(studio, 0)).toEqual([
        { op: 'ref_remove', owner: { kind: 'style' }, path: 'u/style/k1.webp' },
        { op: 'ref_remove', owner: { kind: 'style' }, path: 'u/style/k2.webp' }
      ]);
      expect((studio.patch as ReturnType<typeof vi.fn>).mock.calls[0]?.[1]).toMatchObject({ undo: false });
      expect(screen.getByText('The look of Harbor Lights is off. Your drawings lead.')).toBeInTheDocument();
      expect(screen.queryByText(/uploads/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
      expect(studio.act).toHaveBeenCalledWith({ type: 'library_use', itemId: 'original:harbor' });
      expect(studio.patch).toHaveBeenCalledTimes(1);
    });
  });

  it('every drawing hidden: says the style words lead for now', () => {
    render(<YourDrawingsTile studio={studioFor(comic({ refs: [drawing('u/style/d1.png', { hidden: true })], lead: 'samples' }))} />);
    expect(screen.getByText(/Every drawing is hidden, so the style words lead for now/)).toBeInTheDocument();
  });

  it('empty: says what drawings do, and Add drawings opens the picker', () => {
    render(<YourDrawingsTile studio={studioFor(comic({ refs: [] }))} />);
    expect(screen.getByRole('heading', { name: 'Your drawings' })).toBeInTheDocument();
    expect(screen.getByText(/every page is drawn the way you draw/)).toBeInTheDocument();
    const picker = screen.getByTestId('drawings-picker') as HTMLInputElement;
    const click = vi.spyOn(picker, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Add drawings' }));
    expect(click).toHaveBeenCalled();
  });

  it('the Style drawer leaves out the tile’s own add; All pictures in Style opens the drawer where given', () => {
    const onManage = vi.fn();
    render(<YourDrawingsTile studio={studioFor(comic({ refs: THREE }))} adds={false} onManage={onManage} />);
    expect(screen.queryByRole('button', { name: 'Add drawings' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All pictures in Style' }));
    expect(onManage).toHaveBeenCalled();
  });

  it('a polite live region reads the change (lead, count, strength)', () => {
    const doc = comic({ refs: THREE, lead: 'samples', strength: 'inspired' });
    const { container, rerender } = render(<YourDrawingsTile studio={studioFor(doc)} />);
    const live = container.querySelector('[data-slot="drawings-live"]')!;
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveTextContent('Led by your drawings (3). Inspired by them.');
    const after = { ...doc, style: { ...doc.style, lead: null } } as ComicDoc;
    act(() => rerender(<YourDrawingsTile studio={studioFor(after)} />));
    expect(live).toHaveTextContent('3 drawings in Style.');
  });

  describe.each([
    ['a phone at 320', 320, 640],
    ['a tablet at 768', 768, 1024],
    ['a desktop at 1440', 1440, 900],
    ['a phone on its side at 852×393', 852, 393]
  ])('%s', (_name, w, h) => {
    it('full width and shrinkable, the strip scrolls sideways, 44 px targets, its controls under it and what was learned beside where there is room, never clamped as a hero', () => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
      const { container } = render(<YourDrawingsTile studio={studioFor(comic({ refs: THREE, lead: 'samples' }))} variant="hero" />);
      const section = container.querySelector('[data-slot="your-drawings"]')!;
      expect(section.className).toContain('min-w-0');
      expect(section.className).not.toContain('max-w-');
      const strip = screen.getByRole('list', { name: 'Your drawings in Style' });
      for (const c of ['overflow-x-auto', 'snap-x', 'min-w-0']) expect(strip.className).toContain(c);
      const band = strip.parentElement!.parentElement!;
      expect(band.className).toContain('[@container(min-width:56rem)]:grid-cols-2');
      expect(strip.nextElementSibling).toContainElement(screen.getByRole('button', { name: 'Add drawings' }));
      for (const b of within(strip).getAllByRole('button')) {
        expect(b.className).toContain('h-11');
        expect(b.className).toContain('w-11');
      }
      for (const r of within(screen.getByRole('radiogroup')).getAllByRole('radio')) expect(r.className).toContain("coarse:min-h-[var(--ds-density-touch)]");
    });
  });
});
