// The "Alerts" card (notify SPEC §6 NF-5): each control writes the prefs; Volume (and Play) wait while the chime is
// off; Play plays Ready, then Needs you, from one press; a change is counted with its new values only; the card is
// ink only (no hue, no spark, no price words). Below 300 px of card width the levels' Segmented stands up (vertical).
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const bus = vi.hoisted(() => ({ playChimeNow: vi.fn(async () => true) }));
vi.mock('../../services/alerts/bus', () => bus);
const telemetry = vi.hoisted(() => ({ captureEvent: vi.fn(), captureError: vi.fn() }));
vi.mock('../../services/telemetry', () => telemetry);

import { AlertSettingsCard, LEVELS, STACK_BELOW } from './AlertSettingsCard';
import { SEGMENTED_VERTICAL_ITEM } from '../ds/Segmented';
import { ALERT_PREFS_KEY, createMemoryPrefsStore, loadAlertPrefs, __resetAlertPrefsForTests } from '../../services/alerts/prefs';

beforeEach(() => {
  window.localStorage.clear();
  __resetAlertPrefsForTests();
  bus.playChimeNow.mockClear();
  telemetry.captureEvent.mockClear();
});
afterEach(() => cleanup());

const card = () => document.querySelector<HTMLElement>('[data-alert-settings]')!;

describe('AlertSettingsCard', () => {
  it('shows the four controls and says where it is saved', () => {
    render(<AlertSettingsCard />);
    expect(within(card()).getByRole('heading', { name: 'Alerts' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Play a chime' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radiogroup', { name: 'Volume' })).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Alert me for' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(card()).toHaveTextContent('Saved in this browser.');
  });

  it('each control writes the prefs in this browser and counts the new values', async () => {
    render(<AlertSettingsCard />);
    fireEvent.click(screen.getByRole('radio', { name: 'Soft' }));
    expect(loadAlertPrefs().volume).toBe('soft');
    fireEvent.click(screen.getByRole('radio', { name: 'Only when needed' }));
    expect(loadAlertPrefs().level).toBe('needs');
    fireEvent.click(screen.getByRole('switch', { name: 'Play a chime' }));
    expect(loadAlertPrefs().sound).toBe(false);
    expect(JSON.parse(window.localStorage.getItem(ALERT_PREFS_KEY)!)).toEqual({ sound: false, volume: 'soft', level: 'needs' });
    await waitFor(() =>
      expect(telemetry.captureEvent).toHaveBeenLastCalledWith(
        expect.objectContaining({ eventType: 'alert_settings', metadata: { sound: false, volume: 'soft', level: 'needs' } })
      )
    );
    expect(telemetry.captureEvent).toHaveBeenCalledTimes(3);
  });

  it('Volume and Play wait while the chime is off', () => {
    render(<AlertSettingsCard />);
    fireEvent.click(screen.getByRole('switch', { name: 'Play a chime' }));
    for (const radio of within(screen.getByRole('radiogroup', { name: 'Volume' })).getAllByRole('radio')) expect(radio).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
    // "Alert me for" still works: the toast and the tab count do not need the sound.
    for (const radio of within(screen.getByRole('radiogroup', { name: 'Alert me for' })).getAllByRole('radio')) expect(radio).not.toBeDisabled();
  });

  it('Play plays Ready, then Needs you, from the press', () => {
    render(<AlertSettingsCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(bus.playChimeNow).toHaveBeenCalledTimes(2);
    expect(bus.playChimeNow).toHaveBeenNthCalledWith(1, 'ready', { gesture: true, prefs: { sound: true, volume: 'normal' } });
    expect(bus.playChimeNow).toHaveBeenNthCalledWith(2, 'needsYou', { gesture: true, after: 0.75, prefs: { sound: true, volume: 'normal' } });
  });

  it('Play uses the card’s own store: Soft in a memory store plays Soft, whatever this browser saved', () => {
    window.localStorage.setItem(ALERT_PREFS_KEY, JSON.stringify({ sound: false, volume: 'normal', level: 'all' }));
    __resetAlertPrefsForTests();
    const store = createMemoryPrefsStore();
    render(<AlertSettingsCard store={store} onChanged={() => undefined} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Soft' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(bus.playChimeNow).toHaveBeenCalledTimes(2);
    for (const call of bus.playChimeNow.mock.calls as unknown as [string, { prefs?: unknown }][]) expect(call[1].prefs).toEqual({ sound: true, volume: 'soft' });
  });

  it('a memory store keeps the browser untouched (the QA scene)', () => {
    const store = createMemoryPrefsStore();
    const counted = vi.fn();
    render(<AlertSettingsCard store={store} onChanged={counted} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Soft' }));
    expect(store.get().volume).toBe('soft');
    expect(window.localStorage.getItem(ALERT_PREFS_KEY)).toBeNull();
    expect(counted).toHaveBeenCalledWith({ sound: true, volume: 'soft', level: 'all' });
    expect(telemetry.captureEvent).not.toHaveBeenCalled();
  });

  it('each segment is as wide as its own label, so "Normal" and "Only when needed" are never cut beside a shorter one', () => {
    render(<AlertSettingsCard />);
    for (const name of ['Volume', 'Alert me for']) {
      // flex-1 split the track equally (the longer label was cut while the row had room); flex-auto sizes by content.
      expect(screen.getByRole('radiogroup', { name }).className).toContain('[&>button]:flex-auto');
    }
  });

  it('the levels read "All alerts" and "Only when needed" (short enough for a phone’s nested card)', () => {
    expect(LEVELS.map((l) => l.label)).toEqual(['All alerts', 'Only when needed']);
    render(<AlertSettingsCard />);
    const group = screen.getByRole('radiogroup', { name: 'Alert me for' });
    expect(group).toHaveAttribute('data-slot', 'segmented');
    expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(['All alerts', 'Only when needed']);
    expect(card()).not.toHaveTextContent(/Everything|I'm needed/);
  });

  describe('in a card narrower than 300 px', () => {
    let width = 280;
    const observers = new Set<() => void>();
    const resize = () => observers.forEach((cb) => cb());
    beforeEach(() => {
      width = 280;
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const w = this.hasAttribute('data-alert-settings') ? width : 0;
        return { width: w, height: 0, top: 0, left: 0, right: w, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
      });
      vi.stubGlobal(
        'ResizeObserver',
        class {
          private readonly cb: () => void;
          constructor(cb: () => void) {
            this.cb = cb;
          }
          observe() {
            observers.add(this.cb);
          }
          disconnect() {
            observers.delete(this.cb);
          }
        }
      );
    });
    afterEach(() => {
      cleanup();
      observers.clear();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    it('stands the levels up as one vertical radio group (the ds Segmented), with the chosen row filled and checked', () => {
      expect(STACK_BELOW).toBe(300);
      render(<AlertSettingsCard />);
      expect(card()).toHaveAttribute('data-narrow', 'true');
      const groups = screen.getAllByRole('radiogroup', { name: 'Alert me for' });
      expect(groups).toHaveLength(1);
      const list = groups[0];
      // The primitive itself, standing up: no card-local copy of its radios and keys.
      expect(list).toHaveAttribute('data-slot', 'segmented');
      expect(list).toHaveAttribute('aria-orientation', 'vertical');
      for (const c of ['flex-col', 'w-full']) expect(list.classList.contains(c)).toBe(true);
      expect(list.className).not.toContain('[&>button]:flex-auto');
      expect(list.querySelector('[data-slot="segmented-pill"]')).toBeNull();
      const [all, needs] = within(list).getAllByRole('radio');
      expect(all).toHaveAccessibleName('All alerts');
      expect(all).toHaveAttribute('aria-checked', 'true');
      expect(all.querySelector('[data-mark="on"]')).not.toBeNull();
      expect(needs.querySelector('[data-mark="on"]')).toBeNull();
      // Labels wrap in a row; nothing is cut with an ellipsis.
      expect(SEGMENTED_VERTICAL_ITEM).toContain('whitespace-normal');
      expect(list.innerHTML).not.toContain('truncate');
      // Only the chosen row is a Tab stop.
      expect(all).toHaveAttribute('tabindex', '0');
      expect(needs).toHaveAttribute('tabindex', '-1');
      // Volume keeps its Segmented (two short words).
      expect(screen.getByRole('radiogroup', { name: 'Volume' })).toHaveAttribute('data-slot', 'segmented');
    });

    it('a click or the arrow keys choose, and the choice is saved', () => {
      render(<AlertSettingsCard />);
      const list = screen.getByRole('radiogroup', { name: 'Alert me for' });
      fireEvent.click(within(list).getByRole('radio', { name: 'Only when needed' }));
      expect(loadAlertPrefs().level).toBe('needs');
      const needs = within(list).getByRole('radio', { name: 'Only when needed' });
      expect(needs).toHaveAttribute('aria-checked', 'true');
      fireEvent.keyDown(needs, { key: 'ArrowUp' });
      expect(loadAlertPrefs().level).toBe('all');
      expect(within(list).getByRole('radio', { name: 'All alerts' })).toHaveFocus();
      fireEvent.keyDown(within(list).getByRole('radio', { name: 'All alerts' }), { key: 'End' });
      expect(loadAlertPrefs().level).toBe('needs');
    });

    it('lies back down when the card widens, keeping focus on the chosen level', () => {
      render(<AlertSettingsCard />);
      const group = screen.getByRole('radiogroup', { name: 'Alert me for' });
      expect(group).toHaveAttribute('data-orientation', 'vertical');
      const all = within(group).getByRole('radio', { name: 'All alerts' });
      all.focus();
      width = 340;
      act(() => resize());
      // The same group and radios, laid back down: a resize never drops the keyboard user's place.
      expect(screen.getByRole('radiogroup', { name: 'Alert me for' })).toBe(group);
      expect(group).toHaveAttribute('data-orientation', 'horizontal');
      expect(group).not.toHaveAttribute('aria-orientation');
      expect(group.className).toContain('[&>button]:flex-auto');
      expect(all).toHaveFocus();
      expect(all.querySelector('[data-mark="on"]')).toBeNull();
      expect(card()).not.toHaveAttribute('data-narrow');
    });
  });

  it('is ink only: no hue, spark, accent wash or status colour, and no price words', () => {
    render(<AlertSettingsCard />);
    // The primitives' own invalid-field edge (aria-[invalid=true]:…danger-mark) is a form state, not colour on the card.
    const html = card().outerHTML.replace(/aria-\[invalid=true\]:[^\s"]+/g, '');
    expect(html).not.toMatch(/--ds-hue-|hue-\d|--ds-spark|SPARK|--ds-art|--ds-success|--ds-warning|--ds-danger|--ds-info|wash/i);
    expect(html).not.toMatch(/\b(?:red|amber|orange|yellow|green|blue|indigo|violet|pink|rose|emerald|teal|sky)-\d{2,3}\b/);
    // tests/config/priceDetect.ts PRICE_TEXT (a node-only module): dollars, cents, a governed share of the allowance.
    expect(card().textContent).not.toMatch(/\$\s?\d|¢|\bof\s+your\s+(?:usage|month|allowance)\b/i);
    expect(card().textContent).not.toMatch(/\$|usage|credit|cost|price/i);
  });
});
