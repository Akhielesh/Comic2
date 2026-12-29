// "5m ago" that stays true. One slow clock for every label on the page; it redraws words and reads nothing.
import React, { useSyncExternalStore } from 'react';
import { relativeTime } from '../artifacts/kit';

let now = Date.now();
let timer: number | undefined;
const labels = new Set<() => void>();

const subscribe = (label: () => void) => {
  labels.add(label);
  timer ??= window.setInterval(() => {
    now = Date.now();
    labels.forEach((l) => l());
  }, 30_000);
  return () => {
    labels.delete(label);
    if (!labels.size && timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
};

export const Ago: React.FC<{ iso?: string; className?: string; prefix?: string }> = ({ iso, className, prefix }) => {
  useSyncExternalStore(subscribe, () => now, () => now);
  const words = relativeTime(iso);
  if (!iso || !words) return null;
  return (
    <time dateTime={iso} title={new Date(iso).toLocaleString()} className={className}>
      {prefix}
      {words}
    </time>
  );
};
