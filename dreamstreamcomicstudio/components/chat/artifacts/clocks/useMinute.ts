import { useSyncExternalStore } from 'react';

// The time to the minute, for clocks: every card that shows one shares this timer, it moves on the full minute as a clock
// on the wall does, and it rests while the page is hidden.

let now = Date.now();
let timer: ReturnType<typeof setTimeout> | undefined;
const fans = new Set<() => void>();

const plan = () => {
  clearTimeout(timer);
  timer = fans.size && !document.hidden ? setTimeout(tick, 60_000 - (Date.now() % 60_000) + 30) : undefined;
};
const tick = () => {
  now = Date.now();
  fans.forEach((fan) => fan());
  plan();
};
const seen = () => (document.hidden ? plan() : tick());

const watch = (fan: () => void) => {
  if (!fans.size) document.addEventListener('visibilitychange', seen);
  fans.add(fan);
  plan();
  return () => {
    fans.delete(fan);
    if (!fans.size) document.removeEventListener('visibilitychange', seen);
    plan();
  };
};
/** Read while nobody listens yet (the first drawing of a card), it is the time right now. */
const read = () => (fans.size ? now : (now = Math.abs(Date.now() - now) > 1000 ? Date.now() : now));

export const useMinute = (): number => useSyncExternalStore(watch, read, read);
