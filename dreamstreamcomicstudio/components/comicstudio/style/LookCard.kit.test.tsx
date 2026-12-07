// @vitest-environment jsdom
// The Look card with a Studio Original's look (STY-5; style-from-drawings.md § Studio Originals as looks), on synthetic
// comics: only the Original leads → "The look", its crops named for what they show, its words and palette and
// "From: West of the Glass Hills", Inspired by default (Exactly allowed); the person's drawings lead too → each row says
// where it comes from, a tap swaps it (free, with Undo), and the card asks once "Your drawings and … both lead." with
// [Mix them] and [Only my drawings] (whose Undo adds the look back, free). Right to left, the tag keeps its words. No price.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc, RefAsset, StyleProfile, StyleTrait } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { ORIGINAL_STYLE_KITS, originalLookOf } from '../../../shared/comic/originalStyles';
import { STYLE_MEASURES } from '../../../shared/comic/style/fingerprint';
import { profileKeyOf } from '../../../shared/comic/style/sampleSet';
import { resetToastsForTests } from '../../ds/Toast';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { makeFakeStudio, resetUsageStatus, showDollarPrices, type FakeStudio } from '../conversation/testing/fixtures';
import { LookCard } from './LookCard';
import { lookView } from './lookModel';

beforeEach(showDollarPrices);
afterEach(() => {
  cleanup();
  resetUsageStatus();
  act(() => resetToastsForTests());
});

const ON: StudioCaps = { ...DEFAULT_CAPS, styleSamples: true };
const KIT = ORIGINAL_STYLE_KITS['glass-hills'];
const TITLE = KIT.title;

const crop = (i: number): RefAsset => ({
  path: `u/o/p/x/ref/glass-${i}.webp`,
  source: 'upload',
  at: 1,
  w: 600,
  h: 400,
  photo: false,
  role: 'inspiration',
  addedBy: 'library',
  caption: KIT.crops[i]!.alt,
  provenance: { kind: 'original', key: KIT.key, title: TITLE, item: `original:${KIT.key}` }
});
const CROPS = KIT.crops.map((_, i) => crop(i));
const drawing = (path: string): RefAsset => ({ path, source: 'upload', at: 1, w: 800, h: 800, photo: false });
const MINE = [drawing('u/style/d1.png'), drawing('u/style/d2.png'), drawing('u/style/d3.png')];

const base = (refs: readonly RefAsset[], extra: Partial<StyleProfile> = {}): StyleProfile => {
  const centre = Object.fromEntries(STYLE_MEASURES.map((k) => [k, 0.4])) as StyleProfile['centre'];
  const bands = Object.fromEntries(STYLE_MEASURES.map((k) => [k, [0.3, 0.5]])) as StyleProfile['bands'];
  return { v: 1, key: profileKeyOf(refs), status: 'measured', at: 1, samples: refs.map((r) => r.path), bands, centre, palette: ['#d23c3c'], ...extra };
};
const trait = (id: string, axis: StyleTrait['axis'], value: string, alts: string[]): StyleTrait => ({ id, axis, value, alts, conf: 0.8 });
const readMine = (extra: Partial<StyleProfile> = {}): StyleProfile => ({
  ...base(MINE),
  status: 'read',
  readKey: profileKeyOf(MINE),
  readAt: 2,
  medium: 'marker_crayon',
  finish: 'naive',
  colour: 'full',
  traits: [
    trait('t_lines', 'lines', 'thick wobbly marker outlines', ['thin neat outlines']),
    trait('t_colour', 'colour', 'bright flat fills', ['soft pastel fills']),
    trait('t_faces', 'faces', 'dot eyes and a wide smile', ['big round eyes'])
  ],
  never: ['shading'],
  ...extra
});

/** Only the Original leads: the kit's crops in Style, the profile carries the kit. */
const kitOnlyComic = (): ComicDoc =>
  makeSampleDoc((d) => {
    d.style = { ...d.style, status: 'drafted', refs: CROPS, lead: 'samples', strength: 'inspired', profile: { ...base([]), samples: [], original: originalLookOf(KIT) } };
    d.pages = [];
  });

/** The drawings (read) and the Original both lead. */
const mixedComic = (look: Partial<ReturnType<typeof originalLookOf>> = {}): ComicDoc =>
  makeSampleDoc((d) => {
    d.style = { ...d.style, status: 'drafted', refs: [...MINE, ...CROPS], lead: 'samples', strength: 'exact', profile: { ...readMine(), original: { ...originalLookOf(KIT), ...look } } };
    d.pages = [];
  });

const studioFor = (doc: ComicDoc, caps: StudioCaps = ON): FakeStudio => makeFakeStudio({ doc, caps });
const patched = (studio: FakeStudio, call = 0) => (studio.patch as ReturnType<typeof vi.fn>).mock.calls[call]?.[0] as DocOp[];
const rowOf = (axis: string) => document.querySelector<HTMLElement>(`[data-trait$="-${axis}"], [data-trait="t_${axis}"]`)!;

describe('Look card: only a Studio Original leads (Start a comic like this)', () => {
  it('"The look", the crops named for what they show, the kit’s words and palette, and "From: <title>"', () => {
    const studio = studioFor(kitOnlyComic());
    render(<LookCard studio={studio} />);
    const card = screen.getByRole('region', { name: 'The look you picked' });
    expect(within(card).getByText('The look')).toBeInTheDocument();
    expect(within(card).getByText(`From: ${TITLE}`)).toBeInTheDocument();
    const crops = within(card).getByRole('list', { name: `What the look of ${TITLE} is taken from` });
    expect(within(crops).getAllByRole('img').map((img) => img.getAttribute('alt') ?? img.getAttribute('aria-label'))).toEqual(KIT.crops.map((c) => c.alt));
    // The kit's own words, as rows (the person can still correct them).
    expect(within(card).getByText('indigo shadows, ochre grass and vermilion accents')).toBeInTheDocument();
    expect(within(card).getByText('fine lithograph grain')).toBeInTheDocument();
    expect(card.querySelector('[data-slot="look-palette"]')!.children.length).toBe(KIT.profile.palette.slice(0, 8).length);
    // No tags (one source), no read to buy, no "measured your lines" note.
    expect(card.querySelector('[data-source]')).toBeNull();
    expect(within(card).queryByRole('button', { name: /Read my drawings/ })).toBeNull();
    expect(within(card).queryByText(/I measured your lines/)).toBeNull();
    expect(card.textContent).not.toMatch(/\$|credit/i);
  });

  it('strength is Inspired by default and Exactly is allowed', () => {
    const studio = studioFor(kitOnlyComic());
    render(<LookCard studio={studio} />);
    const group = screen.getByRole('radiogroup', { name: 'How close to your drawings' });
    expect(within(group).getByRole('radio', { name: /Inspired/ })).toBeChecked();
    const exactly = within(group).getByRole('radio', { name: /Exactly/ });
    expect(exactly).not.toBeDisabled();
    fireEvent.click(exactly);
    expect(patched(studio)).toEqual(expect.arrayContaining([expect.objectContaining({ op: 'style_lead', strength: 'exact' })]));
  });

  it('a kit trait’s alternative is a free op on the kit’s own trait', () => {
    const studio = studioFor(kitOnlyComic());
    render(<LookCard studio={studio} />);
    fireEvent.click(within(rowOf('colour')).getByRole('radio', { name: 'warmer ochres' }));
    expect(patched(studio)).toEqual([{ op: 'style_trait', id: 'o-glass-hills-colour', choice: 0, custom: null }]);
  });

  it('nothing with the flag off', () => {
    const { container } = render(<LookCard studio={studioFor(kitOnlyComic(), DEFAULT_CAPS)} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('Look card: your drawings and an Original both lead (Mix with my drawings)', () => {
  it('lines and faces from the drawings, colour, fill and texture from the Original, each with its tag', () => {
    render(<LookCard studio={studioFor(mixedComic())} />);
    const tag = (axis: string) => rowOf(axis).querySelector('[data-source]')!;
    expect(tag('lines').getAttribute('data-source')).toBe('samples');
    expect(tag('lines').textContent).toBe('Your drawings');
    expect(tag('faces').getAttribute('data-source')).toBe('samples');
    expect(tag('colour').getAttribute('data-source')).toBe('original');
    expect(tag('colour').textContent).toBe('Original');
    expect(tag('fill').getAttribute('data-source')).toBe('original');
    expect(tag('texture').getAttribute('data-source')).toBe('original');
    expect(within(rowOf('lines')).getByText('thick wobbly marker outlines')).toBeInTheDocument();
    expect(within(rowOf('colour')).getByText('indigo shadows, ochre grass and vermilion accents')).toBeInTheDocument();
    // The crops show with where they are from.
    expect(screen.getByText(`From: ${TITLE}`)).toBeInTheDocument();
  });

  it('a tap on a tag swaps that row to the other source (free, with Undo); a row the other has not stays a plain tag', () => {
    const studio = studioFor(mixedComic());
    render(<LookCard studio={studio} />);
    const colour = within(rowOf('colour')).getByRole('button', { name: `Colour from ${TITLE}. Use your drawings instead` });
    fireEvent.click(colour);
    expect(patched(studio)).toEqual([{ op: 'style_mix', axis: 'colour', from: 'samples' }]);
    expect(screen.getByText('Colour: from your drawings.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Undo/ })).toBeInTheDocument();
    // Lines: the Original has lines too, so it can swap; faces: the Original has no faces row, so the tag is words only.
    expect(within(rowOf('lines')).getByRole('button', { name: `Lines from your drawings. Use ${TITLE} instead` })).toBeInTheDocument();
    expect(rowOf('faces').querySelector('button[data-source]')).toBeNull();
  });

  it('a swapped row reads from its new source', () => {
    render(<LookCard studio={studioFor(mixedComic({ mix: { colour: 'samples' } }))} />);
    expect(rowOf('colour').querySelector('[data-source]')!.getAttribute('data-source')).toBe('samples');
    expect(within(rowOf('colour')).getByText('bright flat fills')).toBeInTheDocument();
  });

  it('asks once: Mix them answers it (free, with Undo)', () => {
    const studio = studioFor(mixedComic());
    render(<LookCard studio={studio} />);
    const ask = screen.getByRole('group', { name: `Your drawings and ${TITLE} both lead.` });
    expect(within(ask).getByText(TITLE).tagName).toBe('EM');
    fireEvent.click(within(ask).getByRole('button', { name: 'Mix them' }));
    expect(patched(studio)).toEqual([{ op: 'style_mix', confirmed: true, at: expect.any(Number) }]);
    cleanup();
    render(<LookCard studio={studioFor(mixedComic({ mixedAt: 5 }))} />);
    expect(screen.queryByRole('group', { name: /both lead/ })).toBeNull();
  });

  it('Only my drawings takes the Original’s crops out; its Undo adds the look back, free', async () => {
    const studio = studioFor(mixedComic());
    render(<LookCard studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Only my drawings' }));
    expect(patched(studio)).toEqual(CROPS.map((r) => ({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path })));
    expect((studio.patch as ReturnType<typeof vi.fn>).mock.calls[0]?.[1]).toMatchObject({ undo: false });
    expect(screen.getByText(`The look of ${TITLE} is off. Your drawings lead.`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'library_use', itemId: 'original:glass-hills' });
  });

  it('right to left: the tags keep their words and stay beside their row’s name', () => {
    render(
      <div dir="rtl">
        <LookCard studio={studioFor(mixedComic())} />
      </div>
    );
    const head = rowOf('colour').querySelector('[data-source]')!.parentElement!;
    expect(head.className).toContain('flex-wrap');
    expect(head.querySelector('p')!.textContent).toBe('Colour');
    expect(head.querySelector('[data-source]')!.textContent).toBe('Original');
  });

  it('kids: the rows and the question, without tags to swap', () => {
    render(<LookCard studio={studioFor(mixedComic())} kids />);
    expect(document.querySelector('button[data-source]')).toBeNull();
    expect(screen.getByRole('group', { name: `Your drawings and ${TITLE} both lead.` })).toBeInTheDocument();
  });
});

describe('lookView with a Studio Original', () => {
  it('older comics without a kit read exactly as before', () => {
    const doc = makeSampleDoc((d) => {
      d.style = { ...d.style, refs: MINE, lead: 'samples', profile: readMine() };
    });
    const view = lookView(doc, ON, { kids: false });
    expect(view.kit).toBeNull();
    expect(view.kitOnly).toBe(false);
    expect(view.mixOffer).toBe(false);
    expect(view.rows.every((r) => r.source === undefined && r.swap === undefined)).toBe(true);
    expect(view.from).toBe('Learned from 3 drawings');
  });

  it('a mix with drawings not read yet: the Original’s rows show; the drawings are still "measured"', () => {
    const doc = makeSampleDoc((d) => {
      d.style = { ...d.style, refs: [...MINE, ...CROPS], lead: 'samples', profile: { ...base(MINE), original: originalLookOf(KIT) } };
    });
    const view = lookView(doc, ON, { kids: false });
    expect(view.from).toBe('Measured from 3 drawings');
    expect(view.rows.find((r) => r.axis === 'colour')?.source).toBe('original');
    // Nothing of the drawings' to swap to yet.
    expect(view.rows.find((r) => r.axis === 'colour')?.swap).toBeUndefined();
    expect(view.mixOffer).toBe(true);
    expect(view.canRead).toBe(true);
  });
});
