// @vitest-environment jsdom
// The Look card (style-from-drawings.md § The Look card), on synthetic comics and made-up traits: nothing with the flag
// off; [Read my drawings · ≈X] is a direct ask carrying the one quote (dollars for a dollar reader, a share of usage for a
// governed one, never "$"); while studying the strip scans and the button goes; what I learned shows as chip radio groups
// whose taps are free ops with Undo; "Say it your way" refuses names; the kids card says "Yes, like that!" with no
// strength and no words; the panel variant shows the read's approval card when the read waits for one; and colour never
// sits beside the price.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc, Gate, RefAsset, StyleProfile, StyleTrait } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { STYLE_MEASURES } from '../../../shared/comic/style/fingerprint';
import { quoteStyleReadOf } from '../../../shared/comic/style/readQuote';
import { profileKeyOf } from '../../../shared/comic/style/sampleSet';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { makeFakeStudio, resetUsageStatus, showDollarPrices, showUsagePrices, type FakeStudio } from '../conversation/testing/fixtures';
import { approvedCopy } from '../conversation/cards/GateCard';
import { LookCard, lookCardShows } from './LookCard';

beforeEach(showDollarPrices);
afterEach(() => {
  cleanup();
  resetUsageStatus();
});

const ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, photo: false, ...extra });
const THREE = [drawing('u/style/d1.png'), drawing('u/style/d2.png'), drawing('u/style/d3.png')];
const KEY = profileKeyOf(THREE);
const trait = (id: string, axis: StyleTrait['axis'], value: string, alts: string[], extra: Partial<StyleTrait> = {}): StyleTrait => ({ id, axis, value, alts, conf: 0.8, ...extra });
const measured = (extra: Partial<StyleProfile> = {}): StyleProfile => {
  const centre = Object.fromEntries(STYLE_MEASURES.map((k) => [k, 0.4])) as StyleProfile['centre'];
  const bands = Object.fromEntries(STYLE_MEASURES.map((k) => [k, [0.3, 0.5]])) as StyleProfile['bands'];
  return { v: 1, key: KEY, status: 'measured', at: 1, samples: THREE.map((r) => r.path), bands, centre, palette: ['#d23c3c', '#2a5bd7'], ...extra };
};
const read = (extra: Partial<StyleProfile> = {}): StyleProfile => ({
  ...measured(),
  status: 'read',
  readKey: KEY,
  readAt: 2,
  medium: 'marker_crayon',
  finish: 'naive',
  colour: 'full',
  traits: [
    trait('t_lines', 'lines', 'thick wobbly marker outlines', ['thin neat outlines'], { evidence: { sample: 'u/style/d2.png', box: [100, 100, 400, 400] } }),
    trait('t_colour', 'colour', 'bright flat fills', ['soft pastel fills']),
    trait('t_faces', 'faces', 'dot eyes and a wide smile', ['big round eyes'])
  ],
  never: ['shading'],
  ...extra
});
const comic = (style: Partial<ComicDoc['style']> = {}, extra: Partial<ComicDoc> = {}): ComicDoc =>
  makeSampleDoc((d) => {
    d.style = { ...d.style, status: 'drafted', refs: THREE, lead: 'samples', ...style };
    d.pages = [];
    Object.assign(d, extra);
  });
const studioFor = (doc: ComicDoc, caps: StudioCaps = ON): FakeStudio => makeFakeStudio({ doc, caps });
const patched = (studio: FakeStudio, call = 0) => (studio.patch as ReturnType<typeof vi.fn>).mock.calls[call]?.[0] as DocOp[];

describe('LookCard: when it shows', () => {
  it('flag off, words leading or a handmade book: nothing at all', () => {
    const { container, rerender } = render(<LookCard studio={studioFor(comic({ profile: read() }), DEFAULT_CAPS)} />);
    expect(container.innerHTML).toBe('');
    rerender(<LookCard studio={studioFor(comic({ profile: read(), lead: undefined }))} />);
    expect(container.innerHTML).toBe('');
    expect(lookCardShows(studioFor(comic({ profile: read() })))).toBe(true);
    expect(lookCardShows(studioFor(comic({ profile: read() }), DEFAULT_CAPS))).toBe(false);
  });
});

describe('LookCard: Read my drawings', () => {
  it('measured: the button states the quote and the tap sends it as quotedUsd (a direct ask)', async () => {
    const doc = comic({ profile: measured() });
    const studio = studioFor(doc);
    render(<LookCard studio={studio} />);
    const usd = quoteStyleReadOf(doc).usd;
    expect(usd).toBeGreaterThan(0);
    const button = screen.getByRole('button', { name: /^Read my drawings · ≈/ });
    expect(button.textContent).toMatch(/\$/);
    expect(screen.getByText('A reading model looks at your drawings.')).toBeInTheDocument();
    fireEvent.click(button);
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'read_style', quotedUsd: usd }));
  });

  it('a governed reader sees a share of their usage, never "$"', () => {
    showUsagePrices(2);
    const { container } = render(<LookCard studio={studioFor(comic({ profile: measured() }))} />);
    const button = screen.getByRole('button', { name: /^Read my drawings · / });
    expect(button.textContent).toMatch(/usage/);
    expect(container.textContent).not.toMatch(/[$¢]/);
  });

  it('a refusal from the server shows as an alert; nothing else changes', async () => {
    const studio = studioFor(comic({ profile: measured() }));
    (studio.act as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, gated: false, error: 'Not enough usage left for this.' });
    render(<LookCard studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: /^Read my drawings/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Not enough usage left for this.');
  });

  it('a lost connection shows the card’s calm words, never the raw error text', async () => {
    const studio = studioFor(comic({ profile: measured() }));
    (studio.act as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new TypeError('fetch failed: ECONNRESET'));
    render(<LookCard studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: /^Read my drawings/ }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Reading didn’t start. Try again in a moment.');
    expect(alert).not.toHaveTextContent(/ECONNRESET|fetch failed/);
  });

  it('studying: the strip scans, the live line says so, and there is no button to read twice', () => {
    const { container } = render(<LookCard studio={studioFor(comic({ profile: { ...measured(), status: 'reading' } }))} />);
    expect(container.querySelector('[data-slot="look-card"]')).toHaveAttribute('data-state', 'studying');
    expect(container.querySelectorAll('[data-slot="look-strip"] .hm-scan')).toHaveLength(3);
    expect(container.querySelector('[data-slot="look-live"]')).toHaveTextContent('Looking at your lines… colours… faces…');
    expect(screen.queryByRole('button', { name: /Read my drawings|Read again/ })).toBeNull();
  });

  it('read: free to see again (no button); stale offers Read again at a price', () => {
    const { rerender } = render(<LookCard studio={studioFor(comic({ profile: read() }))} />);
    expect(screen.queryByRole('button', { name: /Read my drawings|Read again/ })).toBeNull();
    rerender(<LookCard studio={studioFor(comic({ profile: read(), refs: [...THREE, drawing('u/style/d4.png')] }))} />);
    expect(screen.getByText('Your drawings changed since I read them.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Read again · ≈/ })).toBeInTheDocument();
  });

  it('no hue, wash or spark beside the price; the palette sits in the header, away from the button', () => {
    const { container } = render(<LookCard studio={studioFor(comic({ profile: measured() }))} />);
    const footer = container.querySelector('[data-slot="look-footer"]')!;
    expect(footer.innerHTML).not.toMatch(/--ds-hue|--ds-spark|--ds-art|WASH|hue-/);
    expect(footer.querySelector('[data-slot="look-palette"]')).toBeNull();
    expect(container.querySelector('[data-slot="look-palette"]')).not.toBeNull();
  });
});

describe('LookCard: what I learned', () => {
  it('each trait is a radio group; picking an alternative is a free op with Undo', () => {
    const studio = studioFor(comic({ profile: read() }));
    render(<LookCard studio={studio} />);
    const lines = screen.getByRole('radiogroup', { name: 'Lines: pick the words' });
    expect(within(lines).getByRole('radio', { name: 'As drawn' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(within(lines).getByRole('radio', { name: 'thin neat outlines' }));
    expect(patched(studio)).toEqual([{ op: 'style_trait', id: 't_lines', choice: 0, custom: null }]);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('the evidence crop names the drawing it came from', () => {
    render(<LookCard studio={studioFor(comic({ profile: read() }))} />);
    expect(screen.getByRole('img', { name: 'Lines: thick wobbly marker outlines. From drawing 2' })).toBeInTheDocument();
  });

  it('a step writes the shared tune: Bolder lines', () => {
    const studio = studioFor(comic({ profile: read() }));
    render(<LookCard studio={studio} />);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Lines: a step either way' })).getByRole('radio', { name: 'Bolder' }));
    expect(patched(studio)).toEqual([{ op: 'style_tune', tune: { lines: 1 } }]);
  });

  it('"Say it your way" keeps plain words and refuses a brand; "Not this" strikes a trait', () => {
    const studio = studioFor(comic({ profile: read() }));
    render(<LookCard studio={studio} />);
    const row = screen.getByRole('radiogroup', { name: 'Colour: pick the words' }).closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Say it your way' }));
    const field = within(row).getByRole('textbox', { name: 'Say it your way: Colour' });
    fireEvent.change(field, { target: { value: 'like Disney films' } });
    fireEvent.click(within(row).getByRole('button', { name: 'Keep my words' }));
    expect(within(row).getByRole('alert')).toHaveTextContent('Leave out names, ages and brands (“disney”).');
    expect(studio.patch).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: 'sunny felt-tip colour' } });
    fireEvent.click(within(row).getByRole('button', { name: 'Keep my words' }));
    expect(patched(studio)).toEqual([{ op: 'style_trait', id: 't_colour', custom: 'sunny felt-tip colour' }]);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Faces: pick the words' }).closest('li')!).getByRole('button', { name: 'Not this' }));
    expect(patched(studio, 1)).toEqual([{ op: 'style_trait', id: 't_faces', off: true }]);
  });

  it('Looks right confirms; See the words shows the line the pages read', () => {
    const studio = studioFor(comic({ profile: read() }));
    render(<LookCard studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'See the words' }));
    expect(screen.getByText('What the Director and the pages read')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Looks right' }));
    expect(patched(studio)).toEqual([{ op: 'style_look', confirmed: true }]);
  });

  it('published art: strength locked to Inspired by them, with the reason', () => {
    render(<LookCard studio={studioFor(comic({ profile: read({ published: true }) }))} />);
    expect(screen.getByText('This looks like published art, so I’ll use it as inspiration only.')).toBeInTheDocument();
    expect(screen.getByText('Published art is followed loosely, as inspiration.')).toBeInTheDocument();
    const strength = screen.getByRole('radiogroup', { name: 'How close to your drawings' });
    expect(within(strength).getAllByRole('radio').every((r) => r.hasAttribute('disabled') || r.getAttribute('aria-disabled') === 'true')).toBe(true);
  });

  it('two styles: tapping one lets it lead (the others hidden, kept in Style)', () => {
    const studio = studioFor(comic({ profile: read({ groups: [['u/style/d1.png'], ['u/style/d2.png', 'u/style/d3.png']] }) }));
    render(<LookCard studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Let style 2 lead (2 drawings)' }));
    expect(patched(studio)).toEqual([{ op: 'style_sample', path: 'u/style/d1.png', hidden: true }]);
  });

  it('a failed read again keeps the rows an earlier read learned on the card', () => {
    const four = [...THREE, drawing('u/style/d4.png')];
    render(<LookCard studio={studioFor(comic({ refs: four, profile: read({ status: 'failed', key: profileKeyOf(four), samples: four.map((r) => r.path) }) }))} />);
    expect(screen.getAllByRole('radiogroup').map((g) => g.getAttribute('aria-label'))).toEqual(expect.arrayContaining(['Lines: pick the words', 'Colour: pick the words', 'Faces: pick the words']));
  });

  it('a photo or writing can be left out', () => {
    const studio = studioFor(comic({ profile: read({ notDrawings: ['u/style/d3.png'] }) }));
    render(<LookCard studio={studio} />);
    expect(screen.getByText(/Drawing 3: Looks like a photo or writing, not a drawing\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Leave it out' }));
    expect(patched(studio)).toEqual([{ op: 'style_sample', path: 'u/style/d3.png', hidden: true }]);
  });
});

describe('LookCard: the kids card', () => {
  it('Lines, Colours, Faces in big chips, "Yes, like that!", no strength, no words, no name field', () => {
    const studio = studioFor(comic({ profile: read() }), { ...ON, youngCreator: true });
    const { container } = render(<LookCard studio={studio} />);
    expect(container.querySelector('[data-slot="look-card"]')).toHaveAttribute('data-kids', '');
    expect(screen.getByRole('heading', { name: 'Your style' })).toBeInTheDocument();
    expect(screen.getAllByRole('radiogroup').map((g) => g.getAttribute('aria-label'))).toEqual(['Lines: pick the words', 'Colours: pick the words', 'Faces: pick the words']);
    expect(screen.queryByRole('radiogroup', { name: 'How close to your drawings' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'See the words' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Say it your way' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    // The question is on the card for a child who reads (and its answers are grouped under it), not only spoken.
    expect(screen.getByText('Is this how you draw?')).toBeVisible();
    const answers = screen.getByRole('group', { name: 'Is this how you draw?' });
    fireEvent.click(within(answers).getByRole('button', { name: 'Yes, like that!' }));
    expect(patched(studio)).toEqual([{ op: 'style_look', confirmed: true }]);
  });
});

describe('LookCard: the panel variant', () => {
  it('shows the read\'s approval card when the read waits for one (the chat card leaves that to the chat)', async () => {
    const gate: Gate = {
      id: 'gate_read',
      action: { type: 'read_style' },
      title: 'Read your drawings?',
      summary: 'Read 3 drawings · ≈ $0.02.',
      estimateUsd: 0.02,
      imageCount: 0,
      model: 'reading model',
      createdAt: 1,
      status: 'open',
      reason: 'policy'
    };
    const doc = comic({ profile: measured() }, { gate });
    const { container, unmount } = render(<LookCard variant="panel" studio={studioFor(doc)} />);
    expect(container.querySelector('[data-slot="look-panel"]')).not.toBeNull();
    expect(await screen.findByRole('button', { name: /Approve/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Read my drawings/ })).toBeNull();
    unmount();
    render(<LookCard variant="card" studio={studioFor(doc)} />);
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
    // Approved, the card says what is happening (not "drawing").
    expect(approvedCopy(gate)).toBe('Approved — studying your drawings now.');
  });
});
