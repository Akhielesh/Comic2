// VIS-4 (Show it with a drawing) on the client: the pose figure (one finger drags a joint, a second finger twists and
// never drags, a pen-first palm rejection, the keyboard's joints and arrow nudges), the pose sheet (presets, Flip,
// Facing, Raise / Lower / Bend that speak, Use this pose), the big-picture variant, the People tab's three pose ways (a
// saved figure, Sketch a pose and Pose from a picture where guides are on, a person photo's refusal), Draw it in Layout
// mode (boxes become frames, Use puts them on the page, a count that differs says what it does), the gallery demo and
// the QA scene. Synthetic comic only; nothing is drawn, uploaded or spent.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities';
import { boneLengths, J, packFigure, presetFigure, unpackFigure, type Figure } from '../../../../shared/comic/direct/pose/skeleton';
import { controlsProfile } from '../../../../shared/comic/direct/profile';
import { directEdit, type DirectChange } from '../../../../shared/comic/direct/ops';
import { applyOps } from '../../../../shared/comic/ops';
import type { EditResult } from '../../../../shared/comic/editor/scene';
import { makeStudio } from '../../board/__fixtures__/sampleDoc';
import { RefUploadError, type UploadTransport } from '../../refs/useRefUpload';
import { PoseFigure, TAB_ORDER } from './PoseFigure';
import { PoseSheet } from './PoseSheet';
import { PeopleTab } from './PeopleTab';
import { LayoutSketch } from './LayoutSketch';
import { PoseGallery, poseDemoDoc } from './PoseGallery';
import { directDemoDoc } from './DirectGallery';
import { ChangeCard, posesDroppedLine, posesHeldLine } from './ChangeCard';
import { poseRefusalWords, refusalWords } from './sketchRefusals';
import { POSE_REFUSALS } from '../../../../shared/comic/direct/pose/refusals';
import { DRAWINGS_OFF } from '../../../../shared/comic/direct/pins';
import { resetAnnouncer } from '../../../ds/announce';
import { feel } from '../../mobile/feedback';
import scene from '../../../../qa/app/scenes/pose';

// fn-feel's moments are watched, not played (each gesture's own moment is what these tests read).
vi.mock('../../mobile/feedback', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../mobile/feedback')>()), feel: vi.fn() }));
const moments = () => vi.mocked(feel).mock.calls.map((c) => c[0]);

const SQUARE = { left: 0, top: 0, right: 400, bottom: 400, width: 400, height: 400, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
const PAGE = { left: 0, top: 0, right: 200, bottom: 300, width: 200, height: 300, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(SQUARE);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A controlled figure host that keeps every change (the sheet's state). */
const Host: React.FC<{ start?: Figure; kids?: boolean; onLatest: (f: Figure) => void }> = ({ start = presetFigure('stand'), kids, onLatest }) => {
  const [f, setF] = React.useState(start);
  return (
    <div style={{ position: 'relative', width: 400, height: 400 }}>
      <PoseFigure
        figure={f}
        onChange={(n) => {
          setF(n);
          onLatest(n);
        }}
        kids={kids}
        name="Maya"
      />
    </div>
  );
};
const at = (f: Figure, joint: number) => ({ clientX: f.pts[joint].x * 400, clientY: f.pts[joint].y * 400 });
const lengthsKept = (a: Figure, b: Figure) => boneLengths(a).every((l, i) => Math.abs(l / boneLengths(b)[i] - 1) < 0.01);

describe('the pose figure', () => {
  it('one finger drags a hand: the arm keeps its length', () => {
    const start = presetFigure('stand');
    let latest = start;
    render(<Host onLatest={(f) => (latest = f)} />);
    const hand = screen.getByTestId(`pose-joint-${J.rHand}`);
    fireEvent.pointerDown(hand, { pointerId: 1, pointerType: 'touch', ...at(start, J.rHand) });
    fireEvent.pointerMove(screen.getByTestId('pose-figure'), { pointerId: 1, pointerType: 'touch', clientX: 120, clientY: 60 });
    fireEvent.pointerUp(screen.getByTestId('pose-figure'), { pointerId: 1, pointerType: 'touch', clientX: 120, clientY: 60 });
    expect(latest.pts[J.rHand].y).toBeLessThan(start.pts[J.rHand].y - 0.2);
    expect(lengthsKept(latest, start)).toBe(true);
  });

  it('a press on overlapping hit circles takes the nearest joint, not the circle painted last', () => {
    const start = presetFigure('stand');
    let latest = start;
    render(<Host onLatest={(f) => (latest = f)} />);
    // The press lands on the right shoulder's circle (painted after the neck's, so on top of it) but sits on the neck.
    const neck = at(start, J.neck);
    fireEvent.pointerDown(screen.getByTestId(`pose-joint-${J.rShoulder}`), { pointerId: 1, pointerType: 'touch', ...neck });
    expect(screen.getByTestId(`pose-joint-${J.neck}`).getAttribute('class')).toContain('cursor-grabbing');
    expect(screen.getByTestId(`pose-joint-${J.rShoulder}`).getAttribute('class')).not.toContain('cursor-grabbing');
    fireEvent.pointerMove(screen.getByTestId('pose-figure'), { pointerId: 1, pointerType: 'touch', clientX: neck.clientX + 30, clientY: neck.clientY });
    fireEvent.pointerUp(screen.getByTestId('pose-figure'), { pointerId: 1, pointerType: 'touch', clientX: neck.clientX + 30, clientY: neck.clientY });
    expect(latest).not.toBe(start);
    expect(latest.pts[J.neck]).not.toEqual(start.pts[J.neck]);
  });

  it('a second finger means a twist, never a drag; the big-picture variant has no twist', () => {
    const start = presetFigure('stand');
    let latest = start;
    render(<Host onLatest={(f) => (latest = f)} />);
    const svg = screen.getByTestId('pose-figure');
    fireEvent.pointerDown(screen.getByTestId(`pose-joint-${J.lHand}`), { pointerId: 1, pointerType: 'touch', ...at(start, J.lHand) });
    fireEvent.pointerDown(svg, { pointerId: 1, pointerType: 'touch', ...at(start, J.lHand) });
    fireEvent.pointerDown(svg, { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 200 });
    fireEvent.pointerMove(svg, { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 300 });
    // The figure turned as one piece: the hips stay, every bone keeps its length, the hand did not follow the finger.
    expect(latest.pts[J.hips].x).toBeCloseTo(start.pts[J.hips].x, 6);
    expect(lengthsKept(latest, start)).toBe(true);
    expect(latest.pts[J.head].x).not.toBeCloseTo(start.pts[J.head].x, 3);
    cleanup();
    let kid = start;
    render(<Host kids onLatest={(f) => (kid = f)} />);
    const svg2 = screen.getByTestId('pose-figure');
    fireEvent.pointerDown(svg2, { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 200 });
    fireEvent.pointerDown(svg2, { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 200 });
    fireEvent.pointerMove(svg2, { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 300 });
    expect(kid).toBe(start);
  });

  it('once a pen has been seen, fingers never drag a joint (palm rejection)', () => {
    const start = presetFigure('stand');
    let latest = start;
    render(<Host onLatest={(f) => (latest = f)} />);
    const svg = screen.getByTestId('pose-figure');
    const foot = screen.getByTestId(`pose-joint-${J.lFoot}`);
    fireEvent.pointerDown(foot, { pointerId: 1, pointerType: 'pen', ...at(start, J.lFoot) });
    fireEvent.pointerMove(svg, { pointerId: 1, pointerType: 'pen', clientX: 300, clientY: 300 });
    fireEvent.pointerUp(svg, { pointerId: 1, pointerType: 'pen' });
    const afterPen = latest;
    expect(afterPen).not.toBe(start);
    fireEvent.pointerDown(screen.getByTestId(`pose-joint-${J.rHand}`), { pointerId: 2, pointerType: 'touch', ...at(afterPen, J.rHand) });
    fireEvent.pointerMove(svg, { pointerId: 2, pointerType: 'touch', clientX: 20, clientY: 20 });
    expect(latest).toBe(afterPen);
  });

  it('fn-feel: a joint or a twist picked up lifts; put down, the figure settles (commit); a cancelled drag never does', () => {
    vi.mocked(feel).mockClear();
    const start = presetFigure('stand');
    render(<Host onLatest={() => undefined} />);
    const svg = screen.getByTestId('pose-figure');
    fireEvent.pointerDown(screen.getByTestId(`pose-joint-${J.rHand}`), { pointerId: 1, pointerType: 'touch', ...at(start, J.rHand) });
    expect(moments()).toEqual(['lift']);
    fireEvent.pointerMove(svg, { pointerId: 1, pointerType: 'touch', clientX: 120, clientY: 60 });
    fireEvent.pointerUp(svg, { pointerId: 1, pointerType: 'touch', clientX: 120, clientY: 60 });
    expect(moments()).toEqual(['lift', 'commit']);
    expect(vi.mocked(feel).mock.calls[1][1]).toBe(svg);
    // A drag the system took away (a call, a scroll) is no put-down.
    fireEvent.pointerDown(screen.getByTestId(`pose-joint-${J.lHand}`), { pointerId: 2, pointerType: 'touch', ...at(start, J.lHand) });
    fireEvent.pointerCancel(svg, { pointerId: 2, pointerType: 'touch' });
    expect(moments()).toEqual(['lift', 'commit', 'lift']);
    // Two fingers: the twist is picked up, and settles when a finger lifts.
    vi.mocked(feel).mockClear();
    fireEvent.pointerDown(svg, { pointerId: 3, pointerType: 'touch', clientX: 100, clientY: 200 });
    fireEvent.pointerDown(svg, { pointerId: 4, pointerType: 'touch', clientX: 300, clientY: 200 });
    fireEvent.pointerMove(svg, { pointerId: 4, pointerType: 'touch', clientX: 300, clientY: 300 });
    fireEvent.pointerUp(svg, { pointerId: 4, pointerType: 'touch', clientX: 300, clientY: 300 });
    expect(moments()).toEqual(['lift', 'commit']);
  });

  it('every joint is a keyboard stop that says what it is; arrows nudge it 1%, Shift 5%', () => {
    const start = presetFigure('stand');
    let latest = start;
    render(<Host onLatest={(f) => (latest = f)} />);
    const joints = screen.getAllByRole('button');
    expect(joints).toHaveLength(13);
    expect(joints.map((j) => Number(j.getAttribute('data-joint')))).toEqual([...TAB_ORDER]);
    expect(joints[0].getAttribute('aria-label')).toBe('Right hand: right arm down. Drag it, or use the arrow keys.');
    joints[0].focus();
    fireEvent.keyDown(joints[0], { key: 'ArrowUp' });
    const one = latest.pts[J.rHand].y;
    expect(one).toBeLessThan(start.pts[J.rHand].y);
    fireEvent.keyDown(joints[0], { key: 'ArrowUp', shiftKey: true });
    expect(one - latest.pts[J.rHand].y).toBeGreaterThan(0.02);
    expect(lengthsKept(latest, start)).toBe(true);
  });
});

describe('the pose sheet', () => {
  it('presets, Flip, Facing and the limb buttons change the figure and say so; Use this pose sends it with its words', () => {
    resetAnnouncer();
    const onUse = vi.fn();
    render(<PoseSheet name="Maya" panelN={2} start={presetFigure('stand')} onUse={onUse} onClose={() => undefined} />);
    const dialog = screen.getByRole('dialog', { name: 'How Maya stands · panel 2' });
    expect(within(dialog).getByTestId('pose-presets').querySelectorAll('button')).toHaveLength(16);
    fireEvent.click(within(dialog).getByRole('button', { name: /Wave/ }));
    expect(screen.getByTestId('pose-words').textContent).toBe('Wave: waving, facing us.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Raise right arm' }));
    expect(screen.getByTestId('pose-words').textContent).toMatch(/^Right arm, /);
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Right' }));
    fireEvent.click(screen.getByTestId('pose-flip'));
    fireEvent.click(screen.getByTestId('pose-use'));
    expect(onUse).toHaveBeenCalledTimes(1);
    // Said once: by the words line's own live region, never a second announcer.
    expect(screen.getByTestId('pose-words').getAttribute('aria-live')).toBe('polite');
    expect(document.querySelector('[data-ds-announcer]')).toBeNull();
    const [figure, words] = onUse.mock.calls[0];
    expect(figure.facing).toBe('left');
    expect(words).toMatch(/facing left$/);
  });

  it('the big-picture variant: six big presets and Flip, no facing or limb buttons', () => {
    render(<PoseSheet name="Leo" panelN={3} start={presetFigure('stand')} kids onUse={() => undefined} onClose={() => undefined} />);
    expect(screen.getByTestId('pose-presets').querySelectorAll('button')).toHaveLength(6);
    expect(screen.queryByRole('radiogroup', { name: 'Facing' })).toBeNull();
    expect(screen.queryByTestId('pose-limbs')).toBeNull();
    expect(screen.getByTestId('pose-sheet').querySelector('[data-kids]')).not.toBeNull();
  });

  it('Esc closes without changing anything', () => {
    const onClose = vi.fn();
    const onUse = vi.fn();
    render(<PoseSheet name="Maya" panelN={2} start={presetFigure('stand')} onUse={onUse} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
    expect(onUse).not.toHaveBeenCalled();
  });
});

describe('the People tab’s pose ways', () => {
  const setup = (opts: { guides?: boolean; transport?: UploadTransport; posed?: boolean } = {}) => {
    const doc = poseDemoDoc({ posed: opts.posed !== false });
    const studio = makeStudio(doc, { caps: { ...DEFAULT_CAPS, drawGuides: !!opts.guides } });
    const page = doc.pages[0];
    const panel = page.panels[1];
    const changes: DirectChange[] = [];
    const apply = (c: DirectChange) => changes.push(c);
    const profile = controlsProfile(studio.caps, doc, { widthClass: 'expanded', coarse: false });
    render(<PeopleTab doc={doc} page={page} panel={panel} profile={profile} kid={false} readOnly={false} apply={apply} studio={studio} {...(opts.transport ? { transport: opts.transport } : {})} />);
    return { doc, panel, changes };
  };

  it('a saved figure shows small with its words; Change opens the sheet; Clear the pose clears it', async () => {
    const { changes } = setup();
    expect(screen.getByTestId('pose-thumb')).toBeTruthy();
    expect(screen.getByTestId('direct-pose-now').textContent).toMatch(/The figure: left arm raised high/);
    fireEvent.click(screen.getByRole('button', { name: /Change the figure/ }));
    expect(await screen.findByRole('dialog', { name: /How Maya stands · panel 2/ })).toBeTruthy();
    fireEvent.click(screen.getByTestId('pose-use'));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0]).toMatchObject({ kind: 'figure', castId: 'c_maya' });
    fireEvent.click(screen.getByTestId('direct-pose-clear'));
    expect(changes[1]).toEqual({ kind: 'figure', castId: 'c_maya', guide: null });
    // Without COMIC_DRAW_GUIDES there is no sketch or picture (the figure is for everyone).
    expect(screen.queryByTestId('direct-pose-sketch')).toBeNull();
    expect(screen.queryByTestId('direct-pose-picture')).toBeNull();
  });

  it('with guides on, a pose picture is sent for this person in this panel; a person photo’s refusal says it in one line', async () => {
    const sent: unknown[] = [];
    const ok: UploadTransport = async ({ params }) => {
      sent.push(params);
      return { ops: [], urls: {} };
    };
    setup({ guides: true, transport: ok, posed: false });
    expect(screen.getByTestId('direct-pose-sketch')).toBeTruthy();
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'figurine.png', { type: 'image/png' });
    await act(async () => {
      fireEvent.change(screen.getByTestId('direct-pose-file'), { target: { files: [file] } });
    });
    expect(sent).toEqual([{ to: { kind: 'page', id: 'pg_direct_1' }, pose: { panelId: 'pn_direct_2', castId: 'c_maya' }, name: 'figurine.png' }]);
    cleanup();
    const refuse: UploadTransport = async () => {
      throw new RefUploadError(422, 'raw server words', 'PHOTO_OF_PERSON');
    };
    setup({ guides: true, transport: refuse, posed: false });
    await act(async () => {
      fireEvent.change(screen.getByTestId('direct-pose-file'), { target: { files: [file] } });
    });
    expect(screen.getByTestId('direct-pose-note').textContent).toBe('That’s a photo of a person, so use a drawing or the figure.');
  });

  it('a pose drawing says it waits while drawings aren’t on for the account (posing the figure still goes in words)', () => {
    const drawn = () => {
      const doc = poseDemoDoc({ posed: false });
      const panel = doc.pages[0].panels[1];
      panel.direction = { ...panel.direction, cast: { ...panel.direction?.cast, c_maya: { ...panel.direction?.cast?.c_maya, poseGuide: { v: 1, guide: 'guides/maya-pose.png' } } } };
      return doc;
    };
    const show = (guides: boolean) => {
      const doc = drawn();
      const studio = makeStudio(doc, { caps: { ...DEFAULT_CAPS, drawGuides: guides } });
      const profile = controlsProfile(studio.caps, doc, { widthClass: 'expanded', coarse: false });
      render(<PeopleTab doc={doc} page={doc.pages[0]} panel={doc.pages[0].panels[1]} profile={profile} kid={false} readOnly={false} apply={() => undefined} studio={studio} />);
      return screen.getByTestId('direct-pose-now-line').textContent;
    };
    expect(show(false)).toBe(`Maya’s pose drawing waits: ${DRAWINGS_OFF}. Pose the figure and its words go with the redraw.`);
    cleanup();
    expect(show(true)).toBe('From Maya’s pose drawing');
  });
});

describe('what a refused pose picture or doodle says', () => {
  it('each refusal by its own code: a person, a photo that is no figurine, a picture too small, a full panel', () => {
    expect(poseRefusalWords(new RefUploadError(422, 'x', 'PHOTO_OF_PERSON'))).toBe(POSE_REFUSALS.person);
    expect(poseRefusalWords(new RefUploadError(422, 'x', 'PHOTO_NOT_FIGURINE'))).toBe(POSE_REFUSALS.photo);
    // The upload's own size check is never read as "That's a photo".
    expect(poseRefusalWords(new RefUploadError(422, 'That image is too small to be useful (under 128 px).', 'BAD_REQUEST'))).toBe(POSE_REFUSALS.small);
    expect(poseRefusalWords(new RefUploadError(409, 'x', 'LIMIT'))).toMatch(/another pose drawing/);
    // A pin's doodle in a panel whose slots pose drawings hold: the way out is a pose drawing, not a pin.
    expect(refusalWords(new RefUploadError(409, 'x', 'LIMIT'))).toMatch(/send or remove one of them first/);
    expect(refusalWords(new RefUploadError(409, 'x', 'LIMIT'), { posesInPanel: true })).toBe('This panel already holds two drawings: remove a pin’s drawing or a pose drawing in it first.');
  });
});

describe('the Change card names a pose picture that could not go', () => {
  it('by name, as the figure’s words (never the pins’ spot wording)', () => {
    const doc = poseDemoDoc();
    const page = doc.pages[0];
    const taken: typeof doc = {
      ...doc,
      pages: [
        {
          ...page,
          render: {
            ...page.render,
            status: 'ready',
            asset: { path: 'gallery/direct-page-after.svg', source: 'generated', at: 2, w: 600, h: 900 },
            parentPath: 'gallery/direct-page.svg',
            origin: 'edit',
            change: { kind: 'direct', panelIds: ['pn_direct_2'], picks: ['pose:figure'], posesSent: 1, posesDropped: ['c_maya'] },
            history: [{ path: 'gallery/direct-page.svg', source: 'generated', at: 1, w: 600, h: 900 }]
          }
        }
      ]
    };
    render(<ChangeCard studio={makeStudio(taken)} doc={taken} page={taken.pages[0]} byok phone={false} rating="PG-13" />);
    expect(screen.getByTestId('change-poses-dropped').textContent).toBe('Maya’s pose figure couldn’t go with it (no room beside the page’s other pictures), so Maya’s pose was drawn from its words.');
    expect(screen.queryByTestId('change-guides-dropped')).toBeNull();
    const two = posesDroppedLine(taken, taken.pages[0].panels[1], ['c_maya', 'c_leo']);
    expect(two).toBe('The pose pictures of Maya and Leo couldn’t go with it (no room beside the page’s other pictures), so their poses were drawn from their words.');
    expect(posesDroppedLine(taken, taken.pages[0].panels[1], [])).toBeNull();
  });

  it('a pose drawing that waited (drawings not on) is named, never passed over in silence', () => {
    const doc = poseDemoDoc();
    const page = doc.pages[0];
    const taken: typeof doc = {
      ...doc,
      pages: [
        {
          ...page,
          render: {
            ...page.render,
            status: 'ready',
            asset: { path: 'gallery/direct-page-after.svg', source: 'generated', at: 2, w: 600, h: 900 },
            parentPath: 'gallery/direct-page.svg',
            origin: 'edit',
            change: { kind: 'direct', panelIds: ['pn_direct_2'], picks: ['mood:night'], posesHeld: ['c_maya'] },
            history: [{ path: 'gallery/direct-page.svg', source: 'generated', at: 1, w: 600, h: 900 }]
          }
        }
      ]
    };
    render(<ChangeCard studio={makeStudio(taken)} doc={taken} page={taken.pages[0]} byok phone={false} rating="PG-13" />);
    expect(screen.getByTestId('change-poses-held').textContent).toBe(
      `Maya’s pose drawing waited (${DRAWINGS_OFF}), so this redraw didn’t follow it. Pose the figure in the People tab and its words go with the next redraw.`
    );
    expect(screen.queryByTestId('change-poses-dropped')).toBeNull();
    expect(posesHeldLine(taken, ['c_maya', 'c_leo'])).toMatch(/^The pose drawings of Maya and Leo waited .*didn’t follow them\./);
    expect(posesHeldLine(taken, [])).toBeNull();
  });
});

describe('Draw it (Layout mode)', () => {
  const drawBox = (layer: HTMLElement, x0: number, y0: number, x1: number, y1: number, id: number) => {
    const pts = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0 + 2]
    ];
    fireEvent.pointerDown(layer, { pointerId: id, pointerType: 'mouse', button: 0, clientX: pts[0][0], clientY: pts[0][1] });
    for (const [i, [x, y]] of pts.entries()) {
      if (!i) continue;
      const [px, py] = pts[i - 1];
      for (let k = 1; k <= 8; k += 1) fireEvent.pointerMove(layer, { pointerId: id, pointerType: 'mouse', clientX: px + ((x - px) * k) / 8, clientY: py + ((y - py) * k) / 8 });
    }
    fireEvent.pointerUp(layer, { pointerId: id, pointerType: 'mouse', clientX: pts[4][0], clientY: pts[4][1] });
  };

  it('rough boxes become frames; Use puts them on the page as one edit; a count that differs says what it does', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(PAGE);
    const doc = directDemoDoc('planned');
    const page = doc.pages[0];
    const commits: EditResult[] = [];
    const done = vi.fn();
    const host = document.createElement('div');
    document.body.appendChild(host);
    render(<LayoutSketch doc={doc} page={page} compose presentation="dock" barHost={host} onCommit={(r) => commits.push(r)} onDone={done} />);
    // Each frame wears the number of the panel that stays in it.
    expect(screen.getAllByTestId('layout-sketch-frame').map((f) => f.textContent)).toEqual(['1', '2', '3']);
    // Start over: a blank page, then two rough panels.
    fireEvent.click(within(host).getByTestId('layout-sketch-clear'));
    const layer = screen.getByTestId('layout-sketch');
    drawBox(layer, 10, 10, 190, 140, 1);
    drawBox(layer, 10, 160, 190, 290, 2);
    expect(screen.getAllByTestId('layout-sketch-frame')).toHaveLength(2);
    expect(within(host).getByTestId('layout-sketch-count').textContent).toBe('2 panels · page 1 has 3');
    const use = within(host).getByTestId('layout-sketch-use');
    expect(use.textContent).toBe('Remove panel 3 · free');
    fireEvent.click(use);
    expect(commits).toHaveLength(1);
    expect(commits[0].ok).toBe(true);
    if (!commits[0].ok) return;
    const after = applyOps(doc, commits[0].ops);
    expect(after.pages[0].panels).toHaveLength(2);
    expect(after.pages[0].composition).toMatchObject({ id: 'custom', by: 'person' });
    expect(done).toHaveBeenCalled();
    // Undo takes back the last stroke.
    host.remove();
  });

  it('fn-feel: a stroke that makes a frame snaps, one the sketch can’t read is a refuse, Use this layout settles the page', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(PAGE);
    const doc = directDemoDoc('planned');
    const host = document.createElement('div');
    document.body.appendChild(host);
    render(
      <div data-moment-stage data-testid="stage">
        <LayoutSketch doc={doc} page={doc.pages[0]} compose presentation="dock" barHost={host} onCommit={() => undefined} onDone={() => undefined} />
      </div>
    );
    fireEvent.click(within(host).getByTestId('layout-sketch-clear'));
    vi.mocked(feel).mockClear();
    const layer = screen.getByTestId('layout-sketch');
    // A short line across a blank page splits nothing: nothing changed, a nudge says so.
    fireEvent.pointerDown(layer, { pointerId: 9, pointerType: 'mouse', button: 0, clientX: 20, clientY: 20 });
    for (let k = 1; k <= 8; k += 1) fireEvent.pointerMove(layer, { pointerId: 9, pointerType: 'mouse', clientX: 20 + k * 5, clientY: 20 });
    fireEvent.pointerUp(layer, { pointerId: 9, pointerType: 'mouse', clientX: 60, clientY: 20 });
    expect(moments()).toEqual(['refuse']);
    expect(vi.mocked(feel).mock.calls[0][1]).toBe(layer);
    drawBox(layer, 10, 10, 190, 140, 1);
    drawBox(layer, 10, 160, 190, 290, 2);
    expect(moments()).toEqual(['refuse', 'snap', 'snap']);
    fireEvent.click(within(host).getByTestId('layout-sketch-use'));
    expect(moments()).toEqual(['refuse', 'snap', 'snap', 'commit']);
    expect(vi.mocked(feel).mock.calls[3][1]).toBe(screen.getByTestId('stage'));
    host.remove();
  });
});

describe('the gallery demo and the QA scene', () => {
  it('the gallery shows the figure, its big-picture variant, the pose ways and Draw it', async () => {
    render(<PoseGallery />);
    for (const id of ['pose-demo-figure', 'pose-demo-kids', 'pose-demo-people', 'pose-demo-sketch']) expect(screen.getByTestId(id)).toBeTruthy();
    expect(screen.getAllByTestId('pose-figure')).toHaveLength(2);
    expect(screen.getByTestId('direct-pose-sketch')).toBeTruthy();
    // Draw it waits behind its button (its Esc and Undo keys never reach the other demos) and goes on Esc.
    expect(screen.queryByTestId('layout-sketch')).toBeNull();
    fireEvent.click(screen.getByTestId('pose-demo-sketch-start'));
    expect(screen.getByTestId('layout-sketch')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('layout-sketch')).toBeNull();
  });

  it('the QA scene opens on the pose sheet over the People tab', async () => {
    render(<scene.Scene />);
    expect(scene.id).toBe('pose');
    expect(await screen.findByRole('dialog', { name: /How Maya stands/ })).toBeTruthy();
    expect(screen.getByTestId('direct-pose-ways')).toBeTruthy();
  });

  it('the saved demo figure round-trips through the panel', () => {
    const doc = poseDemoDoc();
    const g = doc.pages[0].panels[1].direction!.cast!.c_maya.poseGuide!;
    expect(unpackFigure(g)).not.toBeNull();
    const r = directEdit(doc, { pageId: 'pg_direct_1', panelId: 'pn_direct_2' }, { kind: 'figure', castId: 'c_maya', guide: packFigure(presetFigure('run')) });
    expect(r.ok).toBe(true);
  });
});
