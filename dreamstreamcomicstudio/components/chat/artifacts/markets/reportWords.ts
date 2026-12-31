// Company results in words: when they come, what is expected, and what came in against it.
import type { EarningsItem, EarningsSession } from '../../../../apiTypes';
import { parseDate } from '../kit/timeAxis';
import { dayText, daysFromToday } from '../marketWords';
import { bigWords, plainName } from './model';

const finite = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n);
const WHEN: Record<EarningsSession, string> = { pre: 'before the open', after: 'after the close', during: 'during trading', unknown: '' };

export const perShare = (n: number): string => `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2)}`;
export const reporter = (i: EarningsItem): string => plainName(i.name || i.symbol);
export const sessionOf = (i: EarningsItem): string => (i.session ? (WHEN[i.session] ?? '') : '');
export const isOut = (i: EarningsItem): boolean => finite(i.epsActual);

export const dayName = (date: string, now: number): string => {
  const days = daysFromToday(date, now);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return `${parseDate(date).toLocaleDateString(undefined, { weekday: 'short' })}, ${dayText(date, now)}`;
};
export const dueText = (date: string, now: number): string => {
  const days = daysFromToday(date, now);
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : days === -1 ? 'yesterday' : days < 0 ? `${-days} days ago` : `in ${days} days`;
};

/** What is expected, or what came in and how it compares. */
export const figures = (i: EarningsItem): { text: string; by?: number } => {
  if (!finite(i.epsActual)) return { text: finite(i.epsEstimate) ? `${perShare(i.epsEstimate)} per share expected` : '' };
  const came = `${perShare(i.epsActual)} per share`;
  if (!finite(i.epsEstimate)) return { text: came };
  const by = i.epsActual - i.epsEstimate;
  if (Math.abs(by) < 0.005) return { text: `${came}, as expected`, by: 0 };
  return { text: `${came}, ${by > 0 ? 'more' : 'less'} than the ${perShare(i.epsEstimate)} expected`, by };
};

export const salesWords = (i: EarningsItem): string => {
  if (finite(i.revenueActual)) return `Sales of ${bigWords(i.revenueActual, '$')}${finite(i.revenueEstimate) ? `, ${bigWords(i.revenueEstimate, '$')} expected` : ''}`;
  return finite(i.revenueEstimate) ? `Sales of ${bigWords(i.revenueEstimate, '$')} expected` : '';
};

/** "Last quarter it earned $1.30, more than the $1.25 expected." */
export const lastTime = (i: EarningsItem): string => {
  const last = [...(i.history ?? [])].reverse().find((q) => finite(q.actual));
  if (!last) return '';
  const by = finite(last.expected) ? last.actual! - last.expected : undefined;
  return `The quarter before it earned ${perShare(last.actual!)}${by === undefined ? '' : Math.abs(by) < 0.005 ? ', as expected' : `, ${by > 0 ? 'more' : 'less'} than the ${perShare(last.expected!)} expected`}.`;
};
