// @vitest-environment jsdom
// The 3D design instrument around the stage: what it shows over the flat drawing (a browser with no 3D), and what
// it asks of the live stage (a stand-in here, so no WebGL): filters ghost parts, a report's mark colours them, the
// tools cut, measure and assemble, and the keys of the 3D view do what the help says.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeDesignData } from '../../../../shared/design3d/normalize';
import { runDesignEngines } from '../../../../shared/design3d/engines';
import { solveDesign } from '../../../../shared/design3d/solve';
import '../../../../shared/design3d/engines/index';
import { DensityProvider } from '../kit';
import { Design3DCard } from '../Design3DCard';
import { DRONE_DESIGN_DEMO } from './demoDesign';
import { partLevels, withAttached } from './uiModel';

type StageProps = Record<string, any>;
const stage = vi.hoisted(() => ({
  props: null as Record<string, any> | null,
  handle: {
    frame: vi.fn(),
    setView: vi.fn(),
    exportStl: vi.fn(),
    exportGlb: vi.fn(),
    snapshot: vi.fn(() => ''),
    playBuild: vi.fn(),
    stopBuild: vi.fn(),
    clearMeasure: vi.fn()
  }
}));

vi.mock('./Design3DStage', async () => {
  const R = await import('react');
  return {
    default: R.forwardRef((props: StageProps, ref: React.Ref<unknown>) => {
      stage.props = props;
      R.useImperativeHandle(ref, () => stage.handle, []);
      return R.createElement('canvas', { 'data-testid': 'stage' });
    })
  };
});

const data = normalizeDesignData(DRONE_DESIGN_DEMO)!;
const solved = solveDesign(data);
const named = [...partLevels(runDesignEngines(data, solved)).keys()].filter((id) => solved.parts.some((p) => p.part.id === id));
const total = solved.parts.length;

/** jsdom has no layout and no 3D: a stand-in observer says every card is in view, and a WebGL name makes the card try. */
class InView {
  constructor(private cb: (entries: { isIntersecting: boolean }[]) => void) {}
  observe() {
    this.cb([{ isIntersecting: true }]);
  }
  unobserve() {}
  disconnect() {}
}

const live = () => {
  vi.stubGlobal('IntersectionObserver', InView);
  vi.stubGlobal('WebGLRenderingContext', function WebGLRenderingContext() {});
};

beforeEach(() => {
  window.localStorage.clear();
  stage.props = null;
  Object.values(stage.handle).forEach((fn) => fn.mockClear());
  // Reduced motion: figures are written at once and panels open at once, so a test reads the settled card.
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const row = (name: string) => within(screen.getByRole('region', { name: 'Parts' })).getByRole('button', { name: new RegExp(`^${name}, `) });
/** Draw a full card and wait for its interface: the workspace around the stage is a chunk of its own. */
const mount = async (ui: React.ReactElement) => {
  render(ui);
  // The first card of a run also pays for loading that chunk.
  await waitFor(() => expect(document.querySelector('[data-part-count]')).not.toBeNull(), { timeout: 20_000 });
};

const shown = () => document.querySelector('[data-part-count]')!.textContent;
const stageBox = () => screen.getByRole('group', { name: /^3D view of/ });
const tool = (name: string) => within(screen.getByRole('toolbar', { name: 'Tools' })).getByRole('button', { name: new RegExp(`^${name}`) });

describe('over the flat drawing (no 3D in this browser)', () => {
  it('shows the key figures, says why there is no 3D view and offers no tool it cannot do', async () => {
    await mount(<Design3DCard data={DRONE_DESIGN_DEMO} />);
    expect(screen.getByText('This browser cannot show the 3D view. The drawing shows every part.')).toBeTruthy();
    expect(screen.getByRole('img', { name: /^3D model of Five-inch camera quadcopter: 13 parts/ })).toBeTruthy();
    const figures = document.querySelector('[data-hud="figures"]')!;
    expect(figures.textContent).toContain('342 × 342 × 96.1 mm');
    expect(figures.textContent).toContain('about 533 g');
    expect(figures.textContent).toContain(`${total}, ${solved.instanceCount} placed`);
    expect(screen.queryByRole('toolbar', { name: 'Tools' })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'How the model is drawn' })).toBeNull();
    // The view's angle and scale come from the live stage only: nothing is shown in their place.
    expect(document.querySelector('[data-hud="view"]')).toBeNull();
    expect(document.querySelector('[data-hud="scale"]')).toBeNull();
  });

  it('filters the list, counts what is left and clears with one control', async () => {
    await mount(<Design3DCard data={DRONE_DESIGN_DEMO} />);
    expect(shown()).toBe(`${total} parts`);
    fireEvent.click(screen.getByRole('button', { name: /^Named by a check/ }));
    expect(shown()).toBe(`${named.length} of ${total} shown`);
    const ghosted = [...document.querySelectorAll('[data-part][data-ghost]')].map((el) => el.getAttribute('data-part'));
    expect(ghosted.length).toBe(total - named.length);
    expect(ghosted).not.toContain(named[0]);
    fireEvent.click(screen.getByRole('button', { name: /^Changed in this version/ }));
    expect(shown()).toContain(`of ${total} shown`);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(shown()).toBe(`${total} parts`);
    expect(document.querySelectorAll('[data-part][data-ghost]').length).toBe(0);
  });

  it('searches the parts by name', async () => {
    await mount(<Design3DCard data={DRONE_DESIGN_DEMO} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the parts by name' }), { target: { value: 'standoff' } });
    expect(shown()).toBe(`2 of ${total} shown`);
  });

  it('orders the list as designed, by mass or by name', async () => {
    await mount(<Design3DCard data={DRONE_DESIGN_DEMO} />);
    const names = () => [...document.querySelectorAll('[data-part]')].map((el) => el.getAttribute('data-part'));
    expect(names().slice(0, 2)).toEqual(['bottom-plate', 'arm']);
    expect(screen.getByRole('heading', { name: 'Propulsion' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Mass' }));
    expect(names().slice(0, 2)).toEqual(['battery', 'motor']);
    expect(screen.queryByRole('heading', { name: 'Propulsion' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Name' }));
    expect(names()[0]).toBe('arm');
  });

  it('reads a picked part closely: sizes by axis, mass and share, what it sits on and what sits on it', async () => {
    await mount(<Design3DCard data={DRONE_DESIGN_DEMO} />);
    fireEvent.click(row('Motor'));
    const part = screen.getByRole('region', { name: 'Part: Motor' });
    expect(part.textContent).toContain('4 of them');
    expect(part.textContent).toContain('X: 28\u00a0mm');
    expect(part.textContent).toContain('Z: 18\u00a0mm');
    expect(part.textContent).toContain('33 g');
    expect(part.textContent).toContain('the figure given for it');
    expect(part.textContent).toContain('132 g, 24.8%');
    expect(part.textContent).toContain('Pushes up to 1.4 kg');
    // What it sits on and what sits on it are ways to those parts.
    expect(within(part).getByText('On top of')).toBeTruthy();
    fireEvent.click(within(part).getByRole('button', { name: 'Propeller' }));
    const next = screen.getByRole('region', { name: 'Part: Propeller' });
    expect(next.textContent).toContain('What sits on itNothing');
    fireEvent.click(within(next).getByRole('button', { name: 'Motor' }));
    expect(screen.getByRole('region', { name: 'Part: Motor' })).toBeTruthy();
  });

  it('fills the message box from Ask about it and Change it', async () => {
    const heard: string[] = [];
    const listen = (e: Event) => heard.push((e as CustomEvent<{ text: string }>).detail.text);
    window.addEventListener('dreamstream:compose', listen);
    await mount(<Design3DCard data={DRONE_DESIGN_DEMO} />);
    fireEvent.click(row('Battery'));
    fireEvent.click(screen.getByRole('button', { name: 'Ask about it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Change it' }));
    window.removeEventListener('dreamstream:compose', listen);
    expect(heard).toEqual(['About the Battery in my 3D design "Five-inch camera quadcopter": ', 'In my 3D design "Five-inch camera quadcopter", change the Battery: ']);
  });

  it('opens a report with its figures, its checks and what it took as given', async () => {
    await mount(<Design3DCard data={DRONE_DESIGN_DEMO} />);
    const checks = screen.getByRole('region', { name: 'Checks' });
    expect(within(checks).getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected')).toBe('true');
    // The report that found something leads the tabs.
    expect(within(checks).getAllByRole('tab')[1].textContent).toContain('Heat');
    fireEvent.click(within(checks).getByRole('tab', { name: /^Heat/ }));
    const panel = within(checks).getByRole('tabpanel');
    expect(panel.textContent).toContain('Heat to shed');
    expect(panel.textContent).toContain('Flight controller stack would reach about 93 °C');
    const given = within(panel).getByRole('button', { name: 'What this takes as given' });
    expect(given.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(given);
    expect(panel.textContent).toContain('A first check, not a thermal simulation');
    // "Show it" picks the part the check names.
    fireEvent.click(within(panel).getByRole('button', { name: 'Show it' }));
    expect(screen.getByRole('region', { name: 'Part: Flight controller stack' })).toBeTruthy();
  });

  it('opens on the report with a problem', async () => {
    const hot = { ...DRONE_DESIGN_DEMO, parts: DRONE_DESIGN_DEMO.parts.map((p) => (p.id === 'stack' ? { ...p, specs: { ...p.specs, maxTempC: 60 } } : p)) };
    await mount(<Design3DCard data={hot} />);
    const checks = screen.getByRole('region', { name: 'Checks' });
    expect(within(checks).getByRole('tab', { selected: true }).textContent).toContain('Heat');
    expect(within(checks).getByRole('tabpanel').textContent).toContain('over its limit of 60 °C');
  });

  it('the small card is the drawing with the key figures, a mark per engine and the worst finding', async () => {
    render(
      <DensityProvider value="compact">
        <Design3DCard data={DRONE_DESIGN_DEMO} />
      </DensityProvider>
    );
    expect(screen.getByRole('img', { name: 'Drawing of Five-inch camera quadcopter' })).toBeTruthy();
    expect(screen.getByText('342 × 342 × 96.1 mm')).toBeTruthy();
    expect(screen.getByText('about 533 g')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Checks' })).getAllByRole('listitem')[0].textContent).toBe('Heat: Look at this');
    expect(screen.getByText(/Flight controller stack would reach about 93 °C/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Parts' })).toBeNull();
  });
});

describe('over the live stage', () => {
  const open = async () => {
    live();
    await mount(<Design3DCard data={DRONE_DESIGN_DEMO} />);
    await screen.findByTestId('stage');
    return stage.props!;
  };

  it('starts with nothing ghosted, coloured or cut, and the pointer picking', async () => {
    const props = await open();
    expect(props.ghost.size).toBe(0);
    expect(props.tints).toBeUndefined();
    expect(props.section).toBeNull();
    expect(props.tool).toBe('pick');
    expect(props.mode).toBe('hologram');
  });

  it('ghosts on the stage exactly the parts the filters leave out', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: /^Named by a check/ }));
    expect([...stage.props!.ghost].sort()).toEqual(solved.parts.map((p) => p.part.id).filter((id) => !named.includes(id)).sort());
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(stage.props!.ghost.size).toBe(0);
  });

  it("a report's mark opens the report and colours the parts its checks name; again to stop", async () => {
    await open();
    const mark = screen.getAllByRole('button', { name: 'Heat: Look at this' })[0];
    fireEvent.click(mark);
    expect([...stage.props!.tints]).toEqual([['stack', 'warn']]);
    expect(mark.getAttribute('aria-pressed')).toBe('true');
    expect(within(screen.getByRole('region', { name: 'Checks' })).getByRole('tab', { selected: true }).textContent).toContain('Heat');
    fireEvent.click(mark);
    expect(stage.props!.tints).toBeUndefined();
  });

  it('"Show it" picks, frames and colours the parts of one check, and brings them back from behind a filter', async () => {
    await open();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the parts by name' }), { target: { value: 'propeller' } });
    expect(stage.props!.ghost.has('stack')).toBe(true);
    fireEvent.click(within(screen.getByRole('region', { name: 'Checks' })).getByRole('tab', { name: /^Heat/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Show it' }));
    expect(stage.props!.selected).toBe('stack');
    expect(stage.handle.frame).toHaveBeenCalledWith(['stack']);
    expect([...stage.props!.tints]).toEqual([['stack', 'warn']]);
    expect(stage.props!.ghost.size).toBe(0);
  });

  it('isolates a part with what is attached to it, and shows every part again', async () => {
    await open();
    fireEvent.click(row('Arm'));
    fireEvent.click(screen.getByRole('button', { name: 'Isolate' }));
    const keep = withAttached(solved, 'arm');
    expect([...stage.props!.hidden].sort()).toEqual(solved.parts.map((p) => p.part.id).filter((id) => !keep.has(id)).sort());
    expect(screen.getByText('Showing only Arm and what is attached to it.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show every part' }));
    expect(stage.props!.hidden.size).toBe(0);
  });

  it('cuts the design open: axis, position, flip and off', async () => {
    await open();
    fireEvent.click(tool('Section'));
    expect(stage.props!.section).toEqual({ axis: 'x', at: 0.5 });
    expect(tool('Section').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('171 mm from the left')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Z' }));
    fireEvent.click(screen.getByRole('button', { name: 'Flip' }));
    expect(stage.props!.section).toEqual({ axis: 'z', at: 0.5, flip: true });
    fireEvent.click(screen.getByRole('switch'));
    expect(stage.props!.section).toBeNull();
    expect(screen.getByText('The cut is off')).toBeTruthy();
  });

  it('keeps a cut while another tool is in hand, and marks the tool that is still at work', async () => {
    await open();
    fireEvent.click(tool('Section'));
    fireEvent.click(tool('Measure'));
    expect(stage.props!.tool).toBe('measure');
    expect(stage.props!.section).toEqual({ axis: 'x', at: 0.5 });
    expect(tool('Section').textContent).toContain(', on');
    expect(tool('Section').getAttribute('aria-pressed')).toBe('false');
  });

  it('measures: says how, shows the distance the stage reports, and clears it', async () => {
    await open();
    fireEvent.click(tool('Measure'));
    expect(screen.getByText('Click two points on the model to measure between them.')).toBeTruthy();
    act(() => stage.props!.onMeasure({ distance: 212.4, from: [0, 0, 0], to: [208, 44.9, 0] }));
    const readout = screen.getByRole('group', { name: 'Measure' });
    expect(readout.textContent).toContain('Distance212 mm');
    expect(readout.textContent).toContain('X208 mm');
    expect(readout.textContent).toContain('Y44.9 mm');
    fireEvent.click(within(readout).getByRole('button', { name: 'Clear' }));
    expect(stage.handle.clearMeasure).toHaveBeenCalledTimes(1);
    expect(readout.textContent).not.toContain('Distance');
    // Putting the tool down puts its measurement away too.
    act(() => stage.props!.onMeasure({ distance: 10, from: [0, 0, 0], to: [10, 0, 0] }));
    fireEvent.click(tool('Pick'));
    expect(stage.handle.clearMeasure).toHaveBeenCalledTimes(2);
    expect(stage.props!.tool).toBe('pick');
  });

  it('assembles: plays and stops, with the part being placed and how far it is', async () => {
    await open();
    fireEvent.click(tool('Assemble'));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(stage.handle.playBuild).toHaveBeenCalledTimes(1);
    act(() => stage.props!.onBuild({ share: 0.4, part: 'motor', playing: true }));
    expect(screen.getByText('Placing Motor')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Assembly' }).getAttribute('aria-valuenow')).toBe('40');
    expect(tool('Assemble').textContent).toContain(', on');
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(stage.handle.stopBuild).toHaveBeenCalledTimes(1);
    act(() => stage.props!.onBuild({ share: 1, part: null, playing: false }));
    expect(screen.getByText(`All ${total} parts placed`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Play again' })).toBeTruthy();
  });

  // Measured in Chromium: on a 360 px phone five equal tools leave 52 px for a name, and "Assemble" needs 54.
  it('names every tool in full: a tool is as wide as its name, and no name is cut', async () => {
    await open();
    const tools = within(screen.getByRole('toolbar', { name: 'Tools' })).getAllByRole('button');
    expect(tools).toHaveLength(5);
    for (const t of tools) {
      expect(t).toHaveClass('flex-auto');
      expect(t).not.toHaveClass('min-w-0');
      expect(t.querySelector('.truncate, .overflow-hidden')).toBeNull();
    }
  });

  // Measured in Chromium: the text of a chat may break anywhere, and in a card of a 320 px phone the names did ("Measur/e").
  // Whole, the five need 15.6rem; in less room the icons stand alone, each still with its name for a screen reader.
  it('breaks no name inside a word on the narrowest phone, and says in full what assembling does', async () => {
    await open();
    const rail = screen.getByRole('toolbar', { name: 'Tools' });
    expect(rail).toHaveClass('[overflow-wrap:normal]');
    for (const t of within(rail).getAllByRole('button')) expect(t.querySelector('span.text-center')).toHaveClass('[@container(max-width:15.6rem)]:sr-only');
    fireEvent.click(tool('Assemble'));
    expect(screen.getByText(/^Puts the design together part by part/)).not.toHaveClass('truncate');
    act(() => stage.props!.onBuild({ share: 0.4, part: 'motor', playing: true }));
    expect(screen.getByText('Placing Motor')).toHaveClass('truncate');
  });

  it('pulls the design apart and puts it back', async () => {
    await open();
    fireEvent.click(tool('Pull apart'));
    fireEvent.change(screen.getByRole('slider'), { target: { value: '0.5' } });
    expect(stage.props!.explode).toBe(0.5);
    expect(screen.getByText('50%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Put back' }));
    expect(stage.props!.explode).toBe(0);
  });

  it('shows how the view is turned and a round length at this zoom, from what the stage reports', async () => {
    await open();
    expect(document.querySelector('[data-hud="view"]')).toBeNull();
    act(() => stage.props!.onView({ azimuth: -30.2, elevation: 24.6, scale: 1.2 }));
    expect(document.querySelector('[data-hud="view"]')!.textContent).toContain('330°');
    expect(document.querySelector('[data-hud="view"]')!.textContent).toContain('25°');
    expect(document.querySelector('[data-hud="scale"]')!.textContent).toContain('100 mm');
    act(() => stage.props!.onView({ azimuth: 0, elevation: 0, scale: 0.02 }));
    expect(document.querySelector('[data-hud="scale"]')!.textContent).toContain('1 mm');
  });

  it('names the part under the pointer once the model is in use', async () => {
    await open();
    fireEvent.pointerDown(stageBox());
    act(() => stage.props!.onHover('lens'));
    expect(document.querySelector('[data-hud="hover"]')!.textContent).toBe('Lens');
    act(() => stage.props!.onHover(null));
    expect(document.querySelector('[data-hud="hover"]')).toBeNull();
  });

  it('the keys of the 3D view: looks, fit, measure, the cut, labels and Escape', async () => {
    await open();
    const box = stageBox();
    fireEvent.keyDown(box, { key: '2' });
    expect(stage.props!.mode).toBe('solid');
    fireEvent.keyDown(box, { key: '4' });
    expect(stage.props!.mode).toBe('blueprint');
    fireEvent.keyDown(box, { key: 'f' });
    expect(stage.handle.frame).toHaveBeenCalledWith();
    fireEvent.keyDown(box, { key: 'm' });
    expect(stage.props!.tool).toBe('measure');
    fireEvent.keyDown(box, { key: 'm' });
    expect(stage.props!.tool).toBe('pick');
    fireEvent.keyDown(box, { key: 'x' });
    expect(stage.props!.section).toEqual({ axis: 'x', at: 0.5 });
    fireEvent.keyDown(box, { key: ']' });
    expect(stage.props!.section.at).toBe(0.52);
    fireEvent.keyDown(box, { key: 'x' });
    expect(stage.props!.section).toBeNull();
    const labels = stage.props!.labels.length;
    expect(labels).toBeGreaterThan(0);
    fireEvent.keyDown(box, { key: 'l' });
    expect(stage.props!.labels.length).toBe(0);
    act(() => stage.props!.onSelect('motor'));
    expect(stage.props!.selected).toBe('motor');
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(stage.props!.selected).toBeNull();
  });

  it('leaves the keys alone while a control inside the view has the keyboard', async () => {
    await open();
    fireEvent.keyDown(screen.getAllByRole('button', { name: 'Heat: Look at this' })[0], { key: '2' });
    expect(stage.props!.mode).toBe('hologram');
  });

  it('offers the full screen only where the browser gives it to a part of a page', async () => {
    await open();
    expect(screen.queryByRole('button', { name: 'Full screen' })).toBeNull();
    cleanup();
    Object.defineProperty(document, 'fullscreenEnabled', { value: true, configurable: true });
    try {
      await open();
      expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument();
    } finally {
      Reflect.deleteProperty(document, 'fullscreenEnabled');
    }
  });

  it('opens its menus inside the instrument, so they show in full screen too', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Choose a view' }));
    const menu = screen.getByRole('menu', { name: 'Choose a view' });
    expect(stageBox().parentElement!.parentElement!.contains(menu)).toBe(true);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'From above' }));
    expect(stage.handle.setView).toHaveBeenCalledWith('top');
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Choose a view' }));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Choose a view' }));
  });
});
