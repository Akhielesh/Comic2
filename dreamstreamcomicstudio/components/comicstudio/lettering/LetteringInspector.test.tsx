import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, act, screen, within } from '@testing-library/react';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { estimateMeasure, planLettering } from '../../../shared/comic/lettering/layout';
import { LetteringInspector, MIN_BESIDE_W, clampIntoBounds, placeBeside, placeInspector, roomBesidePage } from './LetteringInspector';
import { resolvePlacements } from './useLetterPlans';
import { computeSnap, snapTargets } from './SnapGuides';
import { nextSelection, useLetteringSelection } from './useLetteringSelection';
import { CoverTitleLayer, planCoverTitle } from './CoverTitleLayer';
import { EDITION_LETTERING_NOTE, PresetGallery } from './PresetGallery';
import { LetteringSvg } from './LetteringSvg';
import { ShapePicker, TailPicker } from './ShapePicker';
import { BUBBLE_SHAPES, TAIL_STYLES } from '../../../shared/comic/lettering/style';

const ASPECT = 2 / 3;
const H = 1000 / ASPECT;

const inspector = (lineIds: string[], extra: Partial<React.ComponentProps<typeof LetteringInspector>> = {}, doc = makeSampleDoc()) => {
  const page = doc.pages[0];
  const plans = planLettering(doc, page, ASPECT, estimateMeasure);
  const placements = resolvePlacements(doc, page, ASPECT, estimateMeasure);
  const apply = vi.fn();
  const utils = render(
    <LetteringInspector
      doc={doc}
      page={page}
      lineIds={lineIds}
      plans={plans}
      placements={placements}
      H={H}
      apply={apply}
      onEditText={vi.fn()}
      onAskAI={vi.fn()}
      onDeselect={vi.fn()}
      mode="easy"
      onModeChange={vi.fn()}
      canPro
      anchor={{ left: 100, top: 100, right: 200, bottom: 160 }}
      compact={false}
      onClose={vi.fn()}
      {...extra}
    />
  );
  return { ...utils, apply, doc, page };
};

describe('placeInspector (stays inside the viewport)', () => {
  const size = { w: 320, h: 400 };
  const vp = { w: 1280, h: 800 };
  it('prefers the right of the selection', () => {
    expect(placeInspector({ left: 100, top: 100, right: 200, bottom: 160 }, size, vp)).toEqual({ left: 212, top: 100, side: 'right' });
  });
  it('flips to the left near the right edge', () => {
    const p = placeInspector({ left: 1000, top: 100, right: 1200, bottom: 160 }, size, vp);
    expect(p.side).toBe('left');
    expect(p.left + size.w).toBeLessThanOrEqual(1000);
  });
  it('goes below/above when neither side fits, and is clamped as a last resort', () => {
    expect(placeInspector({ left: 100, top: 50, right: 1200, bottom: 120 }, size, vp).side).toBe('below');
    expect(placeInspector({ left: 100, top: 600, right: 1200, bottom: 780 }, size, vp).side).toBe('above');
    const last = placeInspector({ left: 0, top: 0, right: 1280, bottom: 800 }, size, vp);
    expect(last.left).toBeGreaterThanOrEqual(8);
    expect(last.top + size.h).toBeLessThanOrEqual(800 - 8);
  });
  it('clamps the vertical position near the bottom', () => {
    const p = placeInspector({ left: 100, top: 700, right: 200, bottom: 760 }, size, vp);
    expect(p.top + size.h).toBeLessThanOrEqual(800 - 8);
  });
});

describe('LetteringInspector', () => {
  it('Easy shows 8 presets and 6 shapes and hides the Pro tabs', () => {
    inspector(['pg_1_l4']);
    const panel = screen.getByTestId('lettering-inspector');
    expect(within(panel).getByRole('radiogroup', { name: 'Lettering style' }).querySelectorAll('[role="radio"]')).toHaveLength(8);
    expect(within(panel).getByRole('radiogroup', { name: 'Balloon type' }).querySelectorAll('[role="radio"]')).toHaveLength(6);
    expect(within(panel).queryByRole('tablist')).toBeNull();
    // The original language: the style chips are live and nothing says otherwise.
    expect(within(within(panel).getByRole('radiogroup', { name: 'Lettering style' })).getAllByRole('radio').some((r) => (r as HTMLButtonElement).disabled)).toBe(false);
    expect(within(panel).queryByText(EDITION_LETTERING_NOTE)).toBeNull();
  });

  it('Easy in a translated edition: the style chips are shown disabled with one line saying why, and a tap changes nothing', () => {
    // The style is the whole comic's, in every language: a pick from an edition would restyle the original too.
    const { apply } = inspector(['pg_1_l4'], { editionLang: 'te' });
    const row = screen.getByRole('region', { name: 'Comic lettering style' });
    const chips = within(within(row).getByRole('radiogroup', { name: 'Lettering style' })).getAllByRole('radio');
    expect(chips).toHaveLength(8);
    expect(chips.every((c) => (c as HTMLButtonElement).disabled)).toBe(true);
    expect(within(row).getByText(EDITION_LETTERING_NOTE)).toBeInTheDocument();
    fireEvent.click(within(row).getByRole('radio', { name: 'Manga' }));
    expect(apply).not.toHaveBeenCalled();
  });

  it('Easy: transparent bubbles, opacity steps and preset switching are one free op each', () => {
    const { apply } = inspector(['pg_1_l4']);
    fireEvent.click(screen.getByRole('radio', { name: 'See-through' }));
    expect(apply).toHaveBeenLastCalledWith([{ op: 'line_style', pageId: 'pg_1', lineIds: ['pg_1_l4'], patch: { fill: '#ffffff99' } }], { label: 'Bubble opacity' });
    fireEvent.click(screen.getByRole('radio', { name: 'Clear' }));
    expect(apply).toHaveBeenLastCalledWith([{ op: 'line_style', pageId: 'pg_1', lineIds: ['pg_1_l4'], patch: { fill: 'none' } }], { label: 'See-through bubble' });
    fireEvent.click(screen.getByRole('radio', { name: 'Kids storybook' }));
    expect(apply).toHaveBeenLastCalledWith([{ op: 'letter_style', patch: { presetId: 'storybook', keepOverrides: false, auto: null } }], { label: 'Change lettering style', coalesce: 'lettering-style' });
  });

  it('Easy offers the six drawn sound styles and applies a visible curve through one undoable line edit', () => {
    const { apply } = inspector(['pg_1_l5']);
    const styles = screen.getByRole('radiogroup', { name: 'Sound effect style' });
    expect(within(styles).getAllByRole('radio')).toHaveLength(6);
    expect(within(styles).getByRole('radio', { name: 'Filled' })).toBeChecked();
    fireEvent.click(within(styles).getByRole('radio', { name: 'Arched' }));
    expect(apply).toHaveBeenLastCalledWith([{ op: 'line_style', pageId: 'pg_1', lineIds: ['pg_1_l5'], patch: { sfxEffect: 'arched', arc: 0.4 } }], { label: 'Sound effect style' });
    expect(screen.queryByRole('radiogroup', { name: 'Pro sound effect style' })).toBeNull();
  });

  it('Easy leaves joined sound lettering intact and offers effects that work on the whole word', () => {
    const doc = makeSampleDoc((d) => (d.format.language = 'te'));
    const { apply } = inspector(['pg_1_l5'], {}, doc);
    const styles = screen.getByRole('radiogroup', { name: 'Sound effect style' });
    expect(within(styles).getByRole('radio', { name: 'Arched' })).toBeDisabled();
    expect(within(styles).getByRole('radio', { name: 'Pop' })).toBeDisabled();
    expect(styles).toHaveAccessibleDescription(/separate joined letters/);
    fireEvent.click(within(styles).getByRole('radio', { name: 'Outlined' }));
    expect(apply).toHaveBeenLastCalledWith([{ op: 'line_style', pageId: 'pg_1', lineIds: ['pg_1_l5'], patch: { sfxEffect: 'outlined', textColor: '#ffffff', textStroke: { color: '#111111', width: 0.14 } } }], { label: 'Sound effect style' });
  });

  it('multi-select colour → ONE line_style with both ids', () => {
    const { apply } = inspector(['pg_1_l2', 'pg_1_l4']);
    expect(screen.getByText('2 balloons')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Text colour: #e63946' }));
    expect(apply).toHaveBeenLastCalledWith([{ op: 'line_style', pageId: 'pg_1', lineIds: ['pg_1_l2', 'pg_1_l4'], patch: { textColor: '#e63946' } }], { label: 'Text colour' });
  });

  it('Pro “Apply to all speech in the comic” writes letter_style.kinds.speech', () => {
    const doc = makeSampleDoc((d) => (d.pages[0].panels[2].lines[1].style = { fill: '#ffd84a', font: 'andika' }));
    const { apply } = inspector(['pg_1_l4'], { mode: 'pro' }, doc);
    fireEvent.click(screen.getByRole('tab', { name: 'Apply' }));
    fireEvent.click(screen.getByRole('radio', { name: 'All speech in the comic' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    const [ops] = apply.mock.calls.at(-1)!;
    expect(ops[0]).toEqual({ op: 'letter_style', patch: { kinds: { speech: { fill: '#ffd84a', font: 'andika' } } } });
  });

  it('Pro bubble tab: shape, fill opacity, border style, padding', () => {
    const { apply } = inspector(['pg_1_l4'], { mode: 'pro' });
    fireEvent.click(screen.getByRole('tab', { name: 'Bubble' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Explosion' }));
    expect(apply).toHaveBeenLastCalledWith([{ op: 'line_style', pageId: 'pg_1', lineIds: ['pg_1_l4'], patch: { shape: 'explosion' } }], { label: 'Bubble shape' });
    fireEvent.change(screen.getAllByLabelText('Opacity')[0], { target: { value: '40' } });
    const [ops, opts] = apply.mock.calls.at(-1)!;
    expect(ops[0].patch).toEqual({ fill: '#ffffff66' });
    expect(opts.coalesce).toMatch(/^style:pg_1:pg_1_l4:fill/);
    fireEvent.click(screen.getByRole('radio', { name: 'Double' }));
    expect(apply.mock.calls.at(-1)![0][0].patch).toEqual({ borderStyle: 'double' });
  });

  it('Pro text tab disables italics and letter-spacing for complex scripts, with a reason', () => {
    const doc = makeSampleDoc((d) => (d.format.language = 'te'));
    inspector(['pg_1_l4'], { mode: 'pro' }, doc);
    expect(screen.getByRole('switch', { name: 'Italic' })).toBeDisabled();
    expect(screen.getByLabelText('Letter spacing')).toBeDisabled();
    expect(screen.getByText(/Spacing would break this script/)).toBeInTheDocument();
  });

  it('honest warnings with free fixes: outside the safe area', () => {
    const doc = makeSampleDoc((d) => (d.pages[0].balloons[0] = { lineId: 'pg_1_l1', x: 0.7904, y: 0.04, w: 0.2096, pinned: true }));
    const { apply } = inspector(['pg_1_l1'], {}, doc);
    fireEvent.click(screen.getByRole('button', { name: 'Fix' }));
    expect(apply.mock.calls.at(-1)![0][0]).toMatchObject({ op: 'balloon', lineId: 'pg_1_l1' });
  });

  it('crowded panel: free fixes — shorten, keep it here (pins the drawn balloon), or move it to another panel', () => {
    const doc = makeSampleDoc();
    const base = resolvePlacements(doc, doc.pages[0], ASPECT, estimateMeasure);
    const id = [...base.fallback][0];
    expect(id).toBeTruthy();
    const onEditText = vi.fn();
    // The drawn plan says it is crowded (and why): here it still overlaps another balloon.
    const plans = planLettering(doc, doc.pages[0], ASPECT, estimateMeasure).map((p) => (p.lineId === id ? { ...p, crowded: true, crowdedReason: 'overlap' as const } : p));
    const { apply } = inspector([id], { plans, placements: { ...base, crowded: new Set([id]) }, onEditText }, doc);
    expect(screen.getByText(/Crowded panel — this balloon overlaps another/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Shorten' }));
    expect(onEditText).toHaveBeenCalledWith(id);
    fireEvent.click(screen.getByRole('button', { name: 'Keep here' }));
    const [ops, opts] = apply.mock.calls.at(-1)!;
    expect(opts).toEqual({ label: 'Keep balloon here' });
    // A software-placed balloon: the FULL drawn balloon is stored, pinned (no jump to a default width).
    expect(ops[0]).toMatchObject({ op: 'balloon', lineId: id, patch: { ...(({ lineId: _l, ...rest }) => rest)(base.balloons.get(id)!), pinned: true } });
    expect(screen.getByRole('button', { name: /^Move to panel \d+$/ })).toBeInTheDocument();
  });

  it('overflow "Widen" never narrows the balloon', () => {
    const doc = makeSampleDoc();
    const page = doc.pages[0];
    const plans = planLettering(doc, page, ASPECT, estimateMeasure).map((p) => (p.lineId === 'pg_1_l4' ? { ...p, overflow: true } : p));
    const { apply } = inspector(['pg_1_l4'], { plans }, doc);
    fireEvent.click(screen.getByRole('button', { name: 'Widen' }));
    const patch = apply.mock.calls.at(-1)![0][0].patch as { w: number };
    expect(patch.w).toBeGreaterThan(plans.find((p) => p.lineId === 'pg_1_l4')!.w / 1000);
  });

  it('caps.proEditor false hides the Pro view (Easy keeps every capability)', () => {
    inspector(['pg_1_l4'], { mode: 'pro', canPro: false });
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Pro' })).toBeNull();
    expect(screen.getByTestId('easy-lettering')).toBeInTheDocument();
  });

  it('is a bottom sheet on narrow screens', () => {
    inspector(['pg_1_l4'], { compact: true });
    expect(screen.getByTestId('lettering-inspector').dataset.presentation).toBe('sheet');
  });
});

describe('selection and snapping', () => {
  it('Shift-click toggles; a plain click replaces', () => {
    expect(nextSelection(['a'], 'b', true)).toEqual(['b', 'a']);
    expect(nextSelection(['b', 'a'], 'b', true)).toEqual(['a']);
    expect(nextSelection(['b', 'a'], 'c')).toEqual(['c']);
    expect(nextSelection(['a'], null)).toEqual([]);
  });

  it('mirrors the selection to the studio (chat focus) and clears it on unmount', () => {
    const setStudioSelection = vi.fn();
    const { result, unmount } = renderHook(() => useLetteringSelection({ pageId: 'pg_1', setStudioSelection, panelOf: () => 3 }));
    act(() => result.current.select('l1'));
    expect(setStudioSelection).toHaveBeenLastCalledWith({ pageId: 'pg_1', lineIds: ['l1'], surface: 'page_editor', panelN: 3 });
    act(() => {
      result.current.cycle(['l1', 'l2', 'l3'], 1);
    });
    expect(result.current.ids).toEqual(['l2']);
    unmount();
    expect(setStudioSelection).toHaveBeenLastCalledWith(null);
  });

  it('an empty balloon selection keeps an overlay or panel selection on this page; closing still clears it (PE-SHELL (m))', () => {
    const setStudioSelection = vi.fn();
    const overlays = { pageId: 'pg_1', lineIds: [], layerIds: ['ly_1'], surface: 'page_editor' as const };
    const { result, rerender, unmount } = renderHook((p: { sel: Parameters<typeof useLetteringSelection>[0]['studioSelection'] }) => useLetteringSelection({ pageId: 'pg_1', setStudioSelection, studioSelection: p.sel }), {
      initialProps: { sel: overlays }
    });
    // Mounting with no balloon selected leaves the Layers part's selection alone.
    expect(setStudioSelection).not.toHaveBeenCalled();
    act(() => result.current.select('l1'));
    expect(setStudioSelection).toHaveBeenLastCalledWith({ pageId: 'pg_1', lineIds: ['l1'], surface: 'page_editor' });
    setStudioSelection.mockClear();
    rerender({ sel: { pageId: 'pg_1', lineIds: [], panelIds: ['pn_1'], surface: 'page_editor' } });
    act(() => result.current.clear());
    expect(setStudioSelection).not.toHaveBeenCalled();
    // Overlays on another page do not count: the empty selection clears as before.
    rerender({ sel: { ...overlays, pageId: 'pg_2' } });
    act(() => result.current.select('l2'));
    act(() => result.current.clear());
    expect(setStudioSelection).toHaveBeenLastCalledWith(null);
    setStudioSelection.mockClear();
    rerender({ sel: overlays });
    unmount();
    expect(setStudioSelection).toHaveBeenLastCalledWith(null);
  });

  it('snaps an outline edge or centre to the nearest guide within the threshold', () => {
    const targets = snapTargets({ panels: [{ x: 0.02, y: 0.02, w: 0.5, h: 0.4 }], others: [{ x: 0.6, y: 0.1, w: 0.2, h: 0.1 }], safe: { x: 0.03, y: 0.02, w: 0.94, h: 0.96 } });
    const s = computeSnap({ x: 0.596, y: 0.3, w: 0.2, h: 0.1 }, targets, { x: 0.01, y: 0.01 });
    expect(s.dx).toBeCloseTo(0.004, 6);
    expect(s.guides).toContainEqual({ axis: 'x', at: 0.6 });
    expect(computeSnap({ x: 0.3, y: 0.7, w: 0.05, h: 0.05 }, { x: [0.9], y: [0.1] }, { x: 0.01, y: 0.01 })).toEqual({ dx: 0, dy: 0, guides: [] });
  });
});

describe('previews and the cover title', () => {
  it('the preset gallery draws every preset with the real engine (free, exact)', () => {
    const onChange = vi.fn();
    const { container } = render(<PresetGallery value="classic" onChange={onChange} />);
    expect(container.querySelectorAll('[role="radio"]')).toHaveLength(8);
    // Three kinds per style (a caption, a speech balloon and a shout): 8 × 3.
    expect(container.querySelectorAll('svg [data-testid="balloon"]').length).toBeGreaterThanOrEqual(24);
    fireEvent.click(screen.getByRole('radio', { name: /Noir/ }));
    expect(onChange).toHaveBeenCalledWith('noir');
  });

  it('shape and tail pickers offer the whole vector library', () => {
    render(
      <>
        <ShapePicker value="squircle" onChange={vi.fn()} />
        <TailPicker value="auto" onChange={vi.fn()} />
      </>
    );
    expect(screen.getByRole('radiogroup', { name: 'Bubble shape' }).querySelectorAll('[role="radio"]')).toHaveLength(BUBBLE_SHAPES.length);
    expect(screen.getByRole('radiogroup', { name: 'Tail style' }).querySelectorAll('[role="radio"]')).toHaveLength(TAIL_STYLES.length);
  });

  it('LetteringSvg renders nothing for no plans and marks selections', () => {
    const doc = makeSampleDoc();
    const plans = planLettering(doc, doc.pages[0], ASPECT, estimateMeasure);
    const { container, rerender } = render(<LetteringSvg plans={[]} aspect={ASPECT} />);
    expect(container.innerHTML).toBe('');
    rerender(<LetteringSvg plans={plans} aspect={ASPECT} selectedLineIds={new Set(['pg_1_l4'])} />);
    expect(container.querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 1000 1500');
    expect(container.querySelectorAll('[data-selection]')).toHaveLength(1);
  });

  it('overlay covers letter the (localized) title and tagline; painted covers render nothing', () => {
    const painted = makeSampleDoc();
    const { container, rerender } = render(<CoverTitleLayer doc={painted} aspect={ASPECT} />);
    expect(container.innerHTML).toBe('');
    const overlay = makeSampleDoc((d) => {
      d.cover = { ...d.cover, lettering: 'overlay', title: 'The Saffron Thief', tagline: 'One tin too many' };
    });
    rerender(<CoverTitleLayer doc={overlay} aspect={ASPECT} />);
    const svg = screen.getByTestId('cover-title');
    expect(svg).toHaveAttribute('aria-label', 'THE SAFFRON THIEF — One tin too many');
    const plan = planCoverTitle(overlay, ASPECT, estimateMeasure);
    expect(plan.title!.lines.join(' ')).toBe('THE SAFFRON THIEF');
    // The title block stays inside its box.
    expect(plan.title!.ys[plan.title!.ys.length - 1]).toBeLessThan((0.04 + 0.2) * H + 1);
    expect(plan.tagline!.fontSize).toBeLessThan(plan.title!.fontSize);
  });

  it('a Telugu overlay cover loads the Telugu script face it is drawn in (not only the Latin title face)', async () => {
    const families: string[] = [];
    vi.stubGlobal('FontFace', class { constructor(family: string) { families.push(family); } load() { return Promise.resolve(this); } });
    Object.defineProperty(document, 'fonts', { value: { load: vi.fn(async () => []), check: () => true, forEach: () => undefined, add: vi.fn(), addEventListener: vi.fn() }, configurable: true });
    try {
      const te = makeSampleDoc((d) => {
        d.format = { ...d.format, language: 'te' };
        d.cover = { ...d.cover, lettering: 'overlay', title: 'కుంకుమపువ్వు దొంగ' };
      });
      render(<CoverTitleLayer doc={te} aspect={ASPECT} />);
      const plan = planCoverTitle(te, ASPECT, estimateMeasure);
      expect(plan.title!.style.font).toBe('noto-sans-telugu');
      // Self-hosted (PE-FONTS): the Telugu slices are registered from our origin; no stylesheet is added.
      await vi.waitFor(() => expect(families).toContain('Noto Sans Telugu'));
      expect(document.head.querySelector('link[href*="googleapis"]')).toBeNull();
    } finally {
      document.head.querySelectorAll('link[data-ds-lettering-fonts]').forEach((l) => l.remove());
      delete (document as unknown as { fonts?: unknown }).fonts;
      vi.unstubAllGlobals();
    }
  });
});

describe('clampIntoBounds (dual-screen: the floating inspector stays on one segment)', () => {
  it('a panel placed right of a balloon on the left screen moves wholly onto the right segment; no bounds, no change', () => {
    // fold5-dual: hinge at 441 px; the tools segment starts at 441 + gap.
    const placed = placeInspector({ left: 300, top: 600, right: 420, bottom: 640 }, { w: 320, h: 400 }, { w: 884, h: 1104 });
    expect(placed.left).toBeLessThan(441); // straddled the hinge before
    const segment = { left: 447, top: 60, right: 884, bottom: 1104 };
    const p = clampIntoBounds(placed, { w: 320, h: 400 }, segment);
    expect(p.left).toBeGreaterThanOrEqual(segment.left + 8);
    expect(p.left + 320).toBeLessThanOrEqual(segment.right - 8);
    expect(p.top + 400).toBeLessThanOrEqual(segment.bottom - 8);
    expect(clampIntoBounds(placed, { w: 320, h: 400 }, null)).toEqual(placed);
  });
});

describe('placeBeside (fx-editor: the floating panel never covers the page)', () => {
  const size = { w: 320, h: 420 };
  const area = { left: 0, top: 50, right: 1280, bottom: 800 };
  const overlaps = (p: { left: number; width: number }, page: { left: number; right: number }) => p.left < page.right && p.left + p.width > page.left;

  it('right of the page, else left of it, lined up with the selection and inside the area', () => {
    const page = { left: 300, top: 60, right: 760, bottom: 790 };
    const right = placeBeside(page, 200, size, area)!;
    expect(right).toEqual({ left: 772, top: 200, width: 320, side: 'right' });
    const wide = { left: 700, top: 60, right: 1100, bottom: 790 };
    const left = placeBeside(wide, 700, size, area)!;
    expect(left.side).toBe('left');
    expect(left.left + left.width).toBe(688);
    expect(left.top).toBe(800 - 420 - 8); // clamped into the area
    expect(overlaps(left, wide)).toBe(false);
  });

  it('narrows to the room on the roomier side (never under MIN_BESIDE_W), and gives up below it', () => {
    // A landscape phone with the side sheet collapsed: 255 px on the left, 244 on the right.
    const phone = { left: 59, top: 50, right: 793, bottom: 393 };
    const page = { left: 334, top: 60, right: 529, bottom: 380 };
    const p = placeBeside(page, 100, size, phone, 12, 8, 240)!;
    expect(p.side).toBe('left');
    expect(p.width).toBe(255);
    expect(overlaps(p, page)).toBe(false);
    expect(placeBeside(page, 100, size, phone)).toBeNull(); // 255 < MIN_BESIDE_W (260)
    expect(MIN_BESIDE_W).toBe(260);
  });

  it('roomBesidePage: a landscape phone zoomed in with its side collapsed has no room (the editor opens the side); with the side open it does', () => {
    // 844 × 390, the page pinched to 2× fills the stage: the rail (56 px) on the left, the 44 px side tab on the right.
    const editor = { left: 0, top: 48, right: 844, bottom: 390 };
    const zoomedCollapsed = { left: 56, top: 48, right: 800, bottom: 390 };
    expect(roomBesidePage(zoomedCollapsed, editor)).toBe(false);
    // Unzoomed on a 667 × 375 phone, side collapsed: 214 px right of the page, 228 left — both under 260.
    expect(roomBesidePage({ left: 248, top: 60, right: 433, bottom: 350 }, { left: 0, top: 48, right: 667, bottom: 375 })).toBe(false);
    // The side opened (320 px): the stage ends at 524, so ≈ 300 px beside even a page that fills it.
    expect(roomBesidePage({ left: 56, top: 48, right: 524, bottom: 390 }, editor)).toBe(true);
    // A foldable's page on the other screen is never in the way.
    expect(roomBesidePage({ left: 40, top: 100, right: 420, bottom: 680 }, { left: 447, top: 60, right: 884, bottom: 1104 })).toBe(true);
  });

  it('a page outside the area (a foldable: the page on the other screen) puts the panel at the area start', () => {
    const segment = { left: 447, top: 60, right: 884, bottom: 1104 };
    const page = { left: 40, top: 100, right: 420, bottom: 680 };
    expect(placeBeside(page, 300, size, segment)).toEqual({ left: 455, top: 300, width: 320, side: 'outside' });
  });
});

describe('LetteringInspector presentations (fx-editor)', () => {
  it('floating beside the page: placed by placeBeside, narrowed when the room is narrower than the panel', () => {
    const [w, h] = [window.innerWidth, window.innerHeight];
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 852 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 393 });
    try {
      inspector(['pg_1_l4'], { avoid: { left: 334, top: 60, right: 529, bottom: 380 }, anchor: { left: 340, top: 100, right: 400, bottom: 130 }, bounds: { left: 0, top: 40, right: 852, bottom: 393 } });
      const panel = screen.getByTestId('lettering-inspector');
      expect(panel).toHaveAttribute('data-presentation', 'floating');
      // Right of the page there are 852 − 8 − (529 + 12) = 303 px, left of it 334 − 12 − 8 = 314: the roomier left
      // side, the panel narrowed to 314 px, ending 12 px before the page.
      expect(panel.style.left).toBe('8px');
      expect(panel.style.width).toBe('314px');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
    }
  });

  it('docked in the Page tools aside: in the flow, its own close button and free footer; Esc closes it', () => {
    const onClose = vi.fn();
    inspector(['pg_1_l4'], { docked: 'aside', anchor: null, onClose, panelRef: { current: null } });
    const panel = screen.getByTestId('lettering-inspector');
    expect(panel).toHaveAttribute('data-presentation', 'aside');
    expect(panel.className).not.toMatch(/\bfixed\b/);
    expect(panel).toHaveAttribute('tabindex', '-1');
    expect(panel).toHaveAttribute('aria-keyshortcuts', 'F6');
    expect(within(panel).getByText(/Free — done by the editor/)).toBeInTheDocument();
    // Flag off (no proEdit): the Easy | Pro switch, as the floating panel had.
    expect(within(panel).getByRole('radiogroup', { name: 'Editor view' })).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'Close the lettering panel' }));
    fireEvent.keyDown(panel, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('the Pro dock (no panel ref from the page editor) claims no F6', () => {
    inspector(['pg_1_l4'], { docked: true, anchor: null });
    expect(screen.getByTestId('lettering-inspector')).not.toHaveAttribute('aria-keyshortcuts');
  });

  it('a sheet standing on the tablet tools handle leaves the home-indicator inset to the handle', () => {
    inspector(['pg_1_l4'], { compact: true, sheetBottom: 'calc(44px + var(--sa-bottom-eff, 0px))' });
    const sheet = screen.getByTestId('lettering-inspector');
    expect(sheet).toHaveAttribute('data-presentation', 'sheet');
    expect(sheet.style.bottom).toBe('calc(44px + var(--sa-bottom-eff, 0px))');
    expect(sheet.style.paddingBottom).toBe('');
    expect(sheet.className).toContain('max-w-[720px]');
  });

  it('a phone sheet pads the home indicator itself', () => {
    inspector(['pg_1_l4'], { compact: true });
    expect(screen.getByTestId('lettering-inspector').style.paddingBottom).toContain('--sa-bottom-eff');
  });
});
