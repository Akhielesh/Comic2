// The Director Dock (dr-dock): its four states (working, held, queued, idle), its gestures (tap, swipe up, press and
// hold to talk, slide away), the rail pill, and the ask sheet (the last three entries, the whole chat, the approval).
import React, { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mic = vi.hoisted(() => ({ start: vi.fn(() => true) }));
// The mic is a stand-in that registers its control as the real one does (its own tests cover the take itself).
vi.mock('../../../chat/DictationButton', async () => {
  const R = await import('react');
  return {
    DictationButton: (props: { controlRef?: { current: { start: () => boolean } | null } }) => {
      R.useLayoutEffect(() => {
        const ref = props.controlRef;
        if (!ref) return;
        ref.current = { start: () => mic.start() };
        return () => {
          ref.current = null;
        };
      }, [props.controlRef]);
      return <button type="button">mock-mic</button>;
    }
  };
});
vi.mock('../../../../hooks/useDictation', () => ({
  voiceInputSupported: () => true,
  webSpeechSupported: () => false,
  loadDictationSettings: () => ({ engine: 'whisper', model: 'base' })
}));

import type { Gate, Msg } from '../../../../shared/comic/doc';
import type { ComicStudioController } from '../../useStudio';
import type { StudioComposerHandle } from '../../conversation/StudioComposer';
import type { QueuedNote } from '../../messageQueue';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showUsagePrices } from '../../conversation/testing/fixtures';
import { FormFactorProvider, formFactorFor } from '../useFormFactor';
import { resetBackStack } from '../backStack';
import { labelInName } from '../testing/labelInName';
import { DirectorDock, DirectorSheet, approvalMessageId, askSheetDetentFor, askSheetStart } from './DirectorDock';
import { DOCK_HELD_LINE, DOCK_HOLD_LINE } from './dockModel';

const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });
const MONEY = /[$€£]\s?\d|\d\s?%|\bApprove\b/i;

const openGate = (): Gate => ({
  id: 'gate_1',
  action: { type: 'render_pages', pageIds: ['pg_2'] },
  title: 'Draw 1 page?',
  summary: '1 page on Nano Banana 2.1 (2K) · ≈ $0.21.',
  estimateUsd: 0.21,
  imageCount: 1,
  model: 'Nano Banana 2.1',
  createdAt: 1,
  status: 'open',
  reason: 'first_render'
});
const say = (id: string, text: string, extra: Partial<Msg> = {}): Msg => ({ id, role: 'assistant', text, at: 1, ...extra });
const ask = (id: string, text: string): Msg => ({ id, role: 'user', text, at: 1 });
const notes = [{ id: 'n1', text: 'Make it night', at: 1 }, { id: 'n2', text: 'And rain', at: 2 }] as QueuedNote[];

const renderDock = (studio: ComicStudioController, variant: 'bar' | 'rail' = 'bar') => {
  const onOpen = vi.fn();
  const onDictate = vi.fn();
  const utils = render(
    <FormFactorProvider value={PHONE}>
      <DirectorDock studio={studio} variant={variant} open={false} onOpen={onOpen} onDictate={onDictate} />
    </FormFactorProvider>
  );
  const dock = document.querySelector('[data-director-dock]') as HTMLElement;
  return { ...utils, onOpen, onDictate, dock, button: within(dock).getByRole('button') };
};

beforeEach(() => {
  mic.start.mockClear();
  resetBackStack();
});
afterEach(() => {
  vi.useRealTimers();
  resetUsageStatus();
});

describe('DirectorDock states', () => {
  it('working: the chat’s live line, a clock beside it, the live dot; never a Stop on the dock', () => {
    const studio = makeFakeStudio({ busy: true, activity: [{ id: 'a1', label: 'Drawing page 3', phase: 'start', at: Date.now() - 42_000 }] });
    const { dock, button } = renderDock(studio);
    expect(dock).toHaveAttribute('data-dock-state', 'working');
    expect(within(dock).getByText('Drawing page 3…')).toBeInTheDocument();
    // The line names the button, and sits beside it rather than inside it: a long line is clipped to the row as a
    // read-out of the conversation, never as a cut control label (clean-and-smooth.md C6).
    expect(button).toHaveAccessibleName('Drawing page 3…');
    expect(button.contains(dock.querySelector('[data-dock-line]'))).toBe(false);
    expect(dock.querySelector('[data-dock-clock]')).toHaveTextContent(/· 0:4\d/);
    // The clock is beside the button, never in its name (it would change every second).
    expect(button).not.toHaveAccessibleName(/0:4/);
    expect(dock.querySelector('[data-slot="live-dot"]')).not.toBeNull();
    expect(within(dock).queryByRole('button', { name: /Stop/ })).toBeNull();
    expect(labelInName(button).ok).toBe(true);
  });

  it('held: "Waiting for your OK" in plain ink, with no price, no Approve and no colour on the dock', () => {
    showUsagePrices(1);
    const doc = makeSampleDoc({ gate: openGate(), conversation: [say('m1', 'Drawing page 2 costs ≈2% of your usage.', { cards: [{ type: 'gate', id: 'c1', gateId: 'gate_1' }] })] });
    const { dock, button } = renderDock(makeFakeStudio({ doc }));
    expect(dock).toHaveAttribute('data-dock-state', 'held');
    expect(dock.querySelector('[data-dock-line]')).toHaveTextContent(DOCK_HELD_LINE);
    expect(button).toHaveAccessibleName(DOCK_HELD_LINE);
    expect(dock.textContent).not.toMatch(MONEY);
    expect(dock.querySelector('[data-slot="live-dot"]')).toBeNull();
    // Ink only: no accent, hue, spark or status ink anywhere in the dock.
    expect(dock.innerHTML).not.toMatch(/--ds-(?:accent|hue|spark|warning|success|danger)|STATUS|bg-amber|text-amber/);
    expect(dock.querySelector('[data-dock-clock]')).toBeNull();
  });

  it('queued: "Up next · 2" beside the line, and the button names the notes', () => {
    const { dock, button } = renderDock(makeFakeStudio({ queue: notes, busy: true, activity: [{ id: 'a1', label: 'Drawing page 3', phase: 'start', at: Date.now() }] }));
    expect(dock.querySelector('[data-dock-queue]')).toHaveTextContent('Up next · 2');
    expect(button).toHaveAccessibleName(/2 notes up next/);
    expect(labelInName(button).ok).toBe(true);
  });

  it('idle: the last thing the Director said, clipped to one line; a polite status line for screen readers', () => {
    const doc = makeSampleDoc({ conversation: [ask('u1', 'Draw page 1'), say('m1', 'Page 1 is drawn. Want me to draw page 2 next?')] });
    const { dock, button } = renderDock(makeFakeStudio({ doc }));
    expect(dock).toHaveAttribute('data-dock-state', 'idle');
    const line = dock.querySelector('[data-dock-line]') as HTMLElement;
    expect(line).toHaveTextContent('Want me to draw page 2 next?');
    expect(line.className).toContain('truncate');
    expect(within(dock).getByRole('status')).toHaveTextContent('Want me to draw page 2 next?');
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    expect(button).toHaveAccessibleDescription(/Press and hold to talk/);
  });

  it('hides while the on-screen keyboard is up, as the tab bar does; the row is one 52 px target', () => {
    const { dock, button } = renderDock(makeFakeStudio());
    expect(dock.className).toContain('[html.kb-open_&]:hidden');
    expect(dock.className).toContain('h-[var(--dock-h,52px)]');
    expect(button.className).toContain('after:inset-0');
    expect(button.className).toContain('touch-none');
  });

  it('lifts the app’s toasts above the row while it shows (never for the rail pill), and lets them down after', () => {
    const lift = () => document.documentElement.style.getPropertyValue('--dock-lift');
    const bar = renderDock(makeFakeStudio());
    expect(lift()).toBe('52px');
    bar.unmount();
    expect(lift()).toBe('');
    const rail = renderDock(makeFakeStudio(), 'rail');
    expect(lift()).toBe('');
    rail.unmount();
  });
});

describe('DirectorDock gestures', () => {
  it('a tap opens the sheet', () => {
    const { button, onOpen, onDictate } = renderDock(makeFakeStudio());
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onDictate).not.toHaveBeenCalled();
  });

  it('a swipe up opens it once (the click that follows is not a second open)', () => {
    const { button, onOpen } = renderDock(makeFakeStudio());
    fireEvent.pointerDown(button, { pointerId: 1, button: 0, clientX: 100, clientY: 700, pointerType: 'touch' });
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 102, clientY: 660, pointerType: 'touch' });
    fireEvent.pointerUp(button, { pointerId: 1, clientX: 104, clientY: 640, pointerType: 'touch' });
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('a swipe or a hold whose touch sent no click never eats the next Enter or screen-reader activation', () => {
    vi.useFakeTimers();
    const { button, onOpen, onDictate } = renderDock(makeFakeStudio());
    // A swipe up on a touch screen: the browser sends no click for a finger that moved.
    fireEvent.pointerDown(button, { pointerId: 1, button: 0, clientX: 100, clientY: 700, pointerType: 'touch' });
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 102, clientY: 660, pointerType: 'touch' });
    fireEvent.pointerUp(button, { pointerId: 1, clientX: 104, clientY: 640, pointerType: 'touch' });
    expect(onOpen).toHaveBeenCalledTimes(1);
    // Later, the person reaches the dock with the keyboard (or switch access): Enter is the button's click.
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(2);
    // The same after a hold (a long press sends no click either).
    fireEvent.pointerDown(button, { pointerId: 2, button: 0, clientX: 100, clientY: 700, pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(460);
    });
    fireEvent.pointerUp(button, { pointerId: 2, clientX: 100, clientY: 700, pointerType: 'touch' });
    expect(onDictate).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  it('press and hold: the mark lifts and the line says "Let go to talk"; letting go dictates, with no tap after', () => {
    vi.useFakeTimers();
    const { dock, button, onOpen, onDictate } = renderDock(makeFakeStudio());
    fireEvent.pointerDown(button, { pointerId: 1, button: 0, clientX: 100, clientY: 700, pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(460);
    });
    expect(button).toHaveAttribute('data-armed', 'true');
    expect(within(dock).getByText(DOCK_HOLD_LINE)).toBeInTheDocument();
    expect(dock.querySelector('.ds-lifted')).not.toBeNull();
    fireEvent.pointerUp(button, { pointerId: 1, clientX: 101, clientY: 701, pointerType: 'touch' });
    fireEvent.click(button);
    expect(onDictate).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    expect(button).not.toHaveAttribute('data-armed');
  });

  it('sliding away from a held press puts the mic down: nothing happens on release', () => {
    vi.useFakeTimers();
    const { button, onOpen, onDictate } = renderDock(makeFakeStudio());
    fireEvent.pointerDown(button, { pointerId: 1, button: 0, clientX: 100, clientY: 700, pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(460);
    });
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 180, clientY: 700, pointerType: 'touch' });
    expect(button).not.toHaveAttribute('data-armed');
    fireEvent.pointerUp(button, { pointerId: 1, clientX: 180, clientY: 700, pointerType: 'touch' });
    fireEvent.click(button);
    expect(onDictate).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('a second finger while one is down (a pinch, a palm) is never a press: nothing happens', () => {
    vi.useFakeTimers();
    const { button, onOpen, onDictate } = renderDock(makeFakeStudio());
    fireEvent.pointerDown(button, { pointerId: 1, button: 0, clientX: 100, clientY: 700, pointerType: 'touch' });
    fireEvent.pointerDown(button, { pointerId: 2, button: 0, clientX: 200, clientY: 700, pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(460);
    });
    expect(button).not.toHaveAttribute('data-armed');
    fireEvent.pointerUp(button, { pointerId: 1, clientX: 100, clientY: 650, pointerType: 'touch' });
    fireEvent.pointerUp(button, { pointerId: 2, clientX: 200, clientY: 650, pointerType: 'touch' });
    expect(onDictate).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('a long press never opens the browser’s own menu over the dock', () => {
    const { button } = renderDock(makeFakeStudio());
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    button.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe('the rail pill (a phone held sideways)', () => {
  it('shows one word per state and the Up next count on the mark; the button says the whole line', () => {
    const { dock, button } = renderDock(makeFakeStudio({ queue: notes, busy: true, activity: [{ id: 'a1', label: 'Drawing page 3', phase: 'start', at: Date.now() }] }), 'rail');
    expect(dock).toHaveAttribute('data-director-dock', 'rail');
    expect(button).toHaveTextContent(/^Working/);
    expect(button).toHaveAccessibleName(/Drawing page 3…, 2 notes up next\. Open the Director/);
    expect(dock.querySelector('[data-dock-queue]')).toHaveTextContent('2');
    expect(labelInName(button).ok).toBe(true);
  });

  it('held reads "Waiting", idle reads "Ask"', () => {
    const held = renderDock(makeFakeStudio({ doc: makeSampleDoc({ gate: openGate() }) }), 'rail');
    expect(held.button).toHaveTextContent(/^Waiting/);
    held.unmount();
    expect(renderDock(makeFakeStudio(), 'rail').button).toHaveTextContent(/^Ask/);
  });
});

describe('the ask sheet', () => {
  const Sheet: React.FC<{ studio: ComicStudioController; detent?: number; onComposer?: (h: StudioComposerHandle | null) => void }> = ({ studio, detent: start = 0, onComposer }) => {
    const [detent, setDetent] = useState(start);
    const composerRef = useRef<StudioComposerHandle | null>(null);
    onComposer?.(composerRef.current);
    return (
      <FormFactorProvider value={PHONE}>
        <DirectorSheet studio={studio} open onClose={vi.fn()} detent={detent} onDetent={setDetent} composerRef={composerRef} />
        <span data-testid="composer-ready">{String(!!composerRef.current)}</span>
      </FormFactorProvider>
    );
  };
  const conversation = (): Msg[] => [
    ask('u1', 'Hi'),
    say('m1', 'Hello there.'),
    ask('u2', 'Plan six pages'),
    say('m2', 'Here is the plan.'),
    ask('u3', 'Make it night'),
    say('m3', 'Done — it is night now. Shall I draw page 1?')
  ];

  it('half: the last three entries, "Show the whole chat" for the rest, and the box', () => {
    render(<Sheet studio={makeFakeStudio({ doc: makeSampleDoc({ conversation: conversation() }) })} />);
    const sheet = screen.getByRole('dialog', { name: 'Ask the Director' });
    expect(sheet).toHaveAttribute('data-detent', 'half');
    const log = within(sheet).getByRole('log', { name: 'Messages' });
    expect(log).toHaveTextContent('Make it night');
    expect(log).toHaveTextContent('Shall I draw page 1?');
    expect(log).toHaveTextContent('Here is the plan.');
    expect(log).not.toHaveTextContent('Hello there.');
    // The box is the sheet's fixed foot, outside what scrolls: the messages never pass under it.
    const box = within(sheet).getByLabelText('Message the Comic Director');
    expect(box.closest('[data-sheet-footer]')).not.toBeNull();
    expect(log.closest('[data-sheet-footer]')).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: /Show the whole chat/ }));
    expect(sheet).toHaveAttribute('data-detent', 'full');
    expect(log).toHaveTextContent('Hello there.');
    expect(within(sheet).queryByRole('button', { name: /Show the whole chat/ })).toBeNull();
  });

  it('a held approval older than the last three still shows, and takes the focus (its price stated once, in the card)', async () => {
    showUsagePrices(1);
    const conv: Msg[] = [
      say('m0', 'Here is what I would draw.', { cards: [{ type: 'gate', id: 'c_gate', gateId: 'gate_1' }] }),
      ask('u1', 'One more thing'),
      say('m1', 'Sure.'),
      ask('u2', 'And another'),
      say('m2', 'Noted.')
    ];
    const doc = makeSampleDoc({ gate: openGate(), conversation: conv });
    expect(approvalMessageId(doc)).toBe('m0');
    // The studio opens it at full while an approval waits (askSheetDetentFor), half otherwise.
    expect(askSheetDetentFor(doc)).toBe(1);
    expect(askSheetDetentFor(makeSampleDoc({ conversation: conv }))).toBe(0);
    expect(askSheetStart(conv.map((m) => m.id), 'm0')).toBe(0);
    render(<Sheet studio={makeFakeStudio({ doc })} />);
    const sheet = screen.getByRole('dialog', { name: 'Ask the Director' });
    const card = sheet.querySelector('[data-approval-open]') as HTMLElement;
    expect(card).not.toBeNull();
    // A frame after the sheet mounts (so the sheet first notes the opener it hands focus back to on close).
    await waitFor(() => expect(document.activeElement).toBe(card));
    expect(within(card).getByRole('button', { name: /^Approve/ })).toBeInTheDocument();
  });

  it('the sheet box can start its own mic in the gesture that asks (the dock’s hold), and refuses where it cannot', () => {
    let handle: StudioComposerHandle | null = null;
    const { rerender } = render(<Sheet studio={makeFakeStudio()} onComposer={(h) => (handle = h)} />);
    rerender(<Sheet studio={makeFakeStudio()} onComposer={(h) => (handle = h)} />);
    expect(handle).not.toBeNull();
    expect(handle!.dictate?.()).toBe(true);
    expect(mic.start).toHaveBeenCalledTimes(1);
    // No comic yet: the box takes no words, so the mic does not start.
    let empty: StudioComposerHandle | null = null;
    const second = render(<Sheet studio={makeFakeStudio({ doc: null })} onComposer={(h) => (empty = h)} />);
    second.rerender(<Sheet studio={makeFakeStudio({ doc: null })} onComposer={(h) => (empty = h)} />);
    expect(empty!.dictate?.()).toBe(false);
    expect(mic.start).toHaveBeenCalledTimes(1);
  });

  it('helpers: the half window reaches back to an approval, never past the last three otherwise', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    expect(askSheetStart(ids, null)).toBe(2);
    expect(askSheetStart(ids, 'd')).toBe(2);
    expect(askSheetStart(ids, 'b')).toBe(1);
    expect(askSheetStart(ids, 'zz')).toBe(2);
    expect(askSheetStart(['a'], null)).toBe(0);
  });
});
