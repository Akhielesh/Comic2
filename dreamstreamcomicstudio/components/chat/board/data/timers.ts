// Cooking timers. They run from the time they end, so closing the page or sleeping the phone does not stop them.
// A timer belongs to the account that started it: it shows and rings only while that account is here.
import { useSyncExternalStore } from 'react';
import { BOARD_OWNER_CHANGED, boardOwner, canSee, ownerTag } from '../../../../services/board/owner';
import { announce } from '../../../ds';
import { toast } from '../accountToast';

export interface KitchenTimer { id: string; label: string; endsAt: number; seconds: number; done?: boolean; owner: string }
const KEY = 'ds.board.timers.v1';
/** Everybody's, as stored. Only `mine` may be shown or rung. */
let timers: KitchenTimer[] | null = null;
const fans = new Set<() => void>();
let wake: ReturnType<typeof setTimeout> | undefined;
let audio: AudioContext | null = null;

const read = (): KitchenTimer[] => {
  if (timers) return timers;
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    timers = Array.isArray(raw) ? (raw as KitchenTimer[]).filter((t) => t && typeof t.id === 'string' && typeof t.owner === 'string' && Number.isFinite(t.endsAt) && t.endsAt > Date.now() - 6 * 3_600_000) : [];
  } catch {
    timers = [];
  }
  return timers;
};
let view: { all: KitchenTimer[]; who: string | null; list: KitchenTimer[] } | null = null;
/** The same list for as long as nothing in it changed, so whoever shows it is not drawn again for nothing. */
const mine = (): KitchenTimer[] => {
  const all = read();
  const who = boardOwner();
  if (view?.all !== all || view.who !== who) view = { all, who, list: all.filter((t) => canSee(t.owner)) };
  return view.list;
};
const again = () => {
  for (const f of fans) f();
  schedule();
};
const write = (next: KitchenTimer[]) => {
  timers = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* still runs in this page */ }
  again();
};

const ring = () => {
  try {
    if (audio) for (const at of [0, 0.35, 0.7, 1.5, 1.85, 2.2]) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, audio.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + at + 0.25);
      o.connect(g).connect(audio.destination);
      o.start(audio.currentTime + at);
      o.stop(audio.currentTime + at + 0.3);
    }
    navigator.vibrate?.([200, 100, 200, 100, 400]);
  } catch { /* the notice still shows */ }
};
const check = () => {
  const now = Date.now();
  const over = mine().filter((t) => !t.done && t.endsAt <= now);
  if (!over.length) return schedule();
  write(read().map((t) => (over.includes(t) ? { ...t, done: true } : t)));
  ring();
  for (const t of over) {
    announce(`${t.label} is done`, 'assertive');
    toast({ title: `${t.label} is done`, duration: 0, action: { label: 'Stop', onClick: () => stopTimer(t.id) } });
  }
};
const schedule = () => {
  clearTimeout(wake);
  const next = Math.min(...mine().filter((t) => !t.done).map((t) => t.endsAt));
  if (Number.isFinite(next)) wake = setTimeout(check, Math.max(0, Math.min(next - Date.now(), 2 ** 30)));
};

export const startTimer = (label: string, seconds: number): void => {
  // Sound is only allowed after a press, and starting a timer is one.
  try { audio ??= new AudioContext(); void audio.resume(); } catch { /* silent timer */ }
  const id = `k${Date.now().toString(36)}${Math.floor(performance.now() % 1000)}`;
  write([...read().filter((t) => !t.done || !canSee(t.owner)), { id, label, seconds, endsAt: Date.now() + seconds * 1000, owner: ownerTag() }]);
  announce(`Timer started, ${label}`);
};
export const addMinute = (id: string): void => write(read().map((t) => (t.id === id ? { ...t, done: false, endsAt: Math.max(Date.now(), t.endsAt) + 60_000 } : t)));
export const stopTimer = (id: string): void => write(read().filter((t) => t.id !== id));

if (typeof window !== 'undefined') {
  window.addEventListener(BOARD_OWNER_CHANGED, again);
  // Another tab started or stopped one.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    timers = null;
    again();
  });
}

const subscribe = (f: () => void) => {
  if (!fans.size) {
    document.addEventListener('visibilitychange', check);
    schedule();
  }
  fans.add(f);
  return () => {
    fans.delete(f);
    if (!fans.size) document.removeEventListener('visibilitychange', check);
  };
};
const none: KitchenTimer[] = [];
export const useTimers = (): readonly KitchenTimer[] => useSyncExternalStore(subscribe, mine, () => none);
export const leftWords = (t: KitchenTimer, now: number): string => {
  const s = Math.max(0, Math.ceil((t.endsAt - now) / 1000));
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
};
/** Tests only. */
export const resetTimersForTests = (): void => { timers = null; view = null; clearTimeout(wake); };
