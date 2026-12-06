// Keys, taps and wheel (reader.md §2.3): direction-aware arrows, Space/PageUp/PageDown, Home/End,
// G/F/P/?/Esc, modifier chords ignored, webtoon scrolling, tap zones, double-tap, wheel accumulation
// with cooldown and RTL mirroring.
import { describe, expect, it } from 'vitest';
import { inOuterGrabZone, isDoubleTap, keyCommand, scrollsInside, SHORTCUTS, tapCommand, WheelAccumulator } from './readerInput';

const book = { rtl: false, layout: 'single' as const };
const manga = { rtl: true, layout: 'spread' as const };
const column = { rtl: false, layout: 'scroll' as const };

describe('keyCommand', () => {
  it('arrows follow the reading direction', () => {
    expect(keyCommand({ key: 'ArrowRight' }, book)).toEqual({ type: 'step', delta: 1 });
    expect(keyCommand({ key: 'ArrowLeft' }, book)).toEqual({ type: 'step', delta: -1 });
    expect(keyCommand({ key: 'ArrowRight' }, manga)).toEqual({ type: 'step', delta: -1 });
    expect(keyCommand({ key: 'ArrowLeft' }, manga)).toEqual({ type: 'step', delta: 1 });
  });

  it('Space / Shift+Space / PageDown / PageUp, Home / End', () => {
    expect(keyCommand({ key: ' ' }, book)).toEqual({ type: 'step', delta: 1 });
    expect(keyCommand({ key: ' ', shiftKey: true }, book)).toEqual({ type: 'step', delta: -1 });
    expect(keyCommand({ key: 'PageDown' }, manga)).toEqual({ type: 'step', delta: 1 });
    expect(keyCommand({ key: 'PageUp' }, book)).toEqual({ type: 'step', delta: -1 });
    expect(keyCommand({ key: 'Home' }, book)).toEqual({ type: 'home' });
    expect(keyCommand({ key: 'End' }, book)).toEqual({ type: 'end' });
  });

  it('F / ? / Esc are active and the former Guided shortcuts are ignored', () => {
    expect(keyCommand({ key: 'g' }, book)).toBeNull();
    expect(keyCommand({ key: 'G' }, book)).toBeNull();
    expect(keyCommand({ key: 'f' }, book)).toEqual({ type: 'fullscreen' });
    expect(keyCommand({ key: 'P' }, book)).toBeNull();
    expect(keyCommand({ key: '?' }, book)).toEqual({ type: 'shortcuts' });
    expect(keyCommand({ key: 'Escape' }, book)).toEqual({ type: 'escape' });
  });

  it('leaves browser shortcuts alone and ignores unknown keys', () => {
    expect(keyCommand({ key: 'f', ctrlKey: true }, book)).toBeNull();
    expect(keyCommand({ key: 'ArrowRight', metaKey: true }, book)).toBeNull();
    expect(keyCommand({ key: 'ArrowRight', altKey: true }, book)).toBeNull();
    expect(keyCommand({ key: 'x' }, book)).toBeNull();
    expect(keyCommand({ key: 'ArrowDown' }, book)).toBeNull();
  });

  it('a column scrolls by screens instead of turning', () => {
    expect(keyCommand({ key: ' ' }, column)).toEqual({ type: 'scroll', amount: 0.85 });
    expect(keyCommand({ key: 'PageUp' }, column)).toEqual({ type: 'scroll', amount: -0.85 });
    expect(keyCommand({ key: 'ArrowRight' }, column)).toEqual({ type: 'scroll', amount: 1 });
  });

  it('↑ / ↓ scroll the column a little; in a book they do nothing (the page stays put)', () => {
    expect(keyCommand({ key: 'ArrowDown' }, column)).toEqual({ type: 'scroll', amount: 0.3 });
    expect(keyCommand({ key: 'ArrowUp' }, column)).toEqual({ type: 'scroll', amount: -0.3 });
    expect(keyCommand({ key: 'ArrowDown' }, book)).toBeNull();
    expect(keyCommand({ key: 'ArrowUp' }, manga)).toBeNull();
  });
});

describe('taps', () => {
  it('outer 30 % turn (mirrored for RTL), the middle toggles the HUD', () => {
    expect(tapCommand(0.1, false)).toEqual({ type: 'step', delta: -1 });
    expect(tapCommand(0.9, false)).toEqual({ type: 'step', delta: 1 });
    expect(tapCommand(0.1, true)).toEqual({ type: 'step', delta: 1 });
    expect(tapCommand(0.5, false)).toEqual({ type: 'hud' });
  });

  it('grab zones and double-tap detection', () => {
    expect(inOuterGrabZone(0.7, 'right')).toBe(true);
    expect(inOuterGrabZone(0.5, 'right')).toBe(false);
    expect(inOuterGrabZone(0.3, 'left')).toBe(true);
    expect(isDoubleTap({ t: 0, x: 10, y: 10 }, { t: 250, x: 20, y: 15 })).toBe(true);
    expect(isDoubleTap({ t: 0, x: 10, y: 10 }, { t: 400, x: 10, y: 10 })).toBe(false);
    expect(isDoubleTap({ t: 0, x: 10, y: 10 }, { t: 100, x: 80, y: 10 })).toBe(false);
    expect(isDoubleTap(null, { t: 0, x: 0, y: 0 })).toBe(false);
  });
});

describe('WheelAccumulator', () => {
  it('steps when the accumulated delta reaches ±60, then cools down for 350 ms', () => {
    const w = new WheelAccumulator();
    expect(w.push(0, 30, 0, false)).toBeNull();
    expect(w.push(0, 35, 20, false)).toEqual({ type: 'step', delta: 1 });
    expect(w.push(0, 100, 100, false)).toBeNull(); // cooldown
    expect(w.push(0, -70, 400, false)).toEqual({ type: 'step', delta: -1 });
  });

  it('a pause resets the accumulation', () => {
    const w = new WheelAccumulator();
    expect(w.push(0, 40, 0, false)).toBeNull();
    expect(w.push(0, 40, 500, false)).toBeNull();
  });

  it('horizontal trackpad swipes step in the reading direction', () => {
    expect(new WheelAccumulator().push(80, 5, 0, false)).toEqual({ type: 'step', delta: 1 });
    expect(new WheelAccumulator().push(80, 5, 0, true)).toEqual({ type: 'step', delta: -1 });
    expect(new WheelAccumulator().push(-80, 5, 0, true)).toEqual({ type: 'step', delta: 1 });
  });

  it('the shortcuts sheet lists every key command', () => {
    const keys = SHORTCUTS.map((s) => s.keys);
    expect(keys).toEqual(['← →', 'Space · Shift+Space', 'Space (Read to me open)', 'Page Up · Page Down', 'Home · End', '↑ ↓', 'F', 'Esc', '?']);
  });
});

describe('scrollsInside (a long End card scrolls under the wheel instead of turning pages)', () => {
  const box = (scrollHeight: number, clientHeight: number, scrollTop: number) => {
    const el = document.createElement('div');
    el.style.overflowY = 'auto';
    Object.defineProperty(el, 'scrollHeight', { value: scrollHeight, configurable: true });
    Object.defineProperty(el, 'clientHeight', { value: clientHeight, configurable: true });
    el.scrollTop = scrollTop;
    Object.defineProperty(el, 'scrollTop', { value: scrollTop, configurable: true, writable: true });
    return el;
  };

  it('true while the overflowing content can still move that way; false at its end or outside it', () => {
    const stage = document.createElement('div');
    const card = box(900, 400, 0);
    const child = document.createElement('p');
    card.appendChild(child);
    stage.appendChild(card);
    expect(scrollsInside(child, stage, 40)).toBe(true); // can scroll down
    expect(scrollsInside(child, stage, -40)).toBe(false); // already at the top
    const bottom = box(900, 400, 500);
    stage.appendChild(bottom);
    expect(scrollsInside(bottom, stage, 40)).toBe(false); // at the end: the wheel turns the page again
    expect(scrollsInside(bottom, stage, -40)).toBe(true);
    expect(scrollsInside(stage, stage, 40)).toBe(false);
    expect(scrollsInside(null, stage, 40)).toBe(false);
  });
});
