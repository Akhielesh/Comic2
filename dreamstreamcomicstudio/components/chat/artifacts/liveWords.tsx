import React, { useEffect, useState } from 'react';
import type { CardSource } from '../../../apiTypes';
import { GlanceMeta } from './kit';
import { QuietLink } from './MarketParts';
import { dayText, daysFromToday, whenText } from './marketWords';

// Words and small parts the live cards share (launches, matches, departures, films): when something is, how long until
// then, and who said so. The clock here only moves the words; it never asks a server.

/** The time now, renewed every `everyMs` while the card is on the page. */
export const useNow = (everyMs: number): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
};

/** "3:42 PM", in a zone when one is given. */
export const clockText = (at: string, tz?: string): string => {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) });
  } catch {
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
};

/** "Today", "Tomorrow", "Yesterday", "Sat, Jan 3", with the year when it is another one. */
export const dayName = (at: string, now: number): string => {
  const days = daysFromToday(at, now);
  if (Number.isNaN(days)) return '';
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(at) ? new Date(`${at}T12:00:00`) : new Date(at);
  const year = Math.abs(days) > 300 ? { year: 'numeric' as const } : {};
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...year });
};

/** In the middle of a sentence: "today", but "Sat, Jan 3". */
export const midSentence = (day: string): string => (/^(Today|Tomorrow|Yesterday)/.test(day) ? day.charAt(0).toLowerCase() + day.slice(1) : day);

/** "2 days 4 h", "3 h 12 min", "12 min 05 s", "40 s". The two parts that matter. */
export const spanText = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  const [d, h, m] = [Math.floor(s / 86_400), Math.floor((s % 86_400) / 3600), Math.floor((s % 3600) / 60)];
  if (d >= 10) return `${d} days`;
  if (d) return `${d} day${d === 1 ? '' : 's'}${h ? ` ${h} h` : ''}`;
  if (h) return `${h} h${m ? ` ${m} min` : ''}`;
  if (m) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${s} s`;
};

/** When the source was read, who it is, and what it asks to have said. */
export const readItems = (source: CardSource | undefined, now?: number): React.ReactNode[] => {
  if (!source) return [];
  const when = whenText(source.at, now);
  return [when ? (daysFromToday(source.at, now) === 0 ? `Read at ${when}` : `Read ${when}`) : null, <QuietLink key="who" href={source.url}>{source.name}</QuietLink>, source.note];
};
export const ReadLine: React.FC<{ source?: CardSource; more?: ReadonlyArray<React.ReactNode>; className?: string }> = ({ source, more = [], className }) => (
  <GlanceMeta items={[...readItems(source), ...more]} className={className} />
);

/** Puts words in the message box, for the person to look at and send. */
export const composeInChat = (text: string): void => void window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail: { text } }));

export { dayText };
