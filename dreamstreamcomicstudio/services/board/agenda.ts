// "What is due this week": every dated thing the tiles of a board know about, day by day. Read on the device, so it is
// instant, free and works without a connection.
import { viewOf } from '../../shared/board/tileKinds';
import type { Board, TileDate, TileDateKind, TileSummaries } from '../../shared/board/types';
import { dayOf, daysBetween, instantOf, sayDay, sayTime } from '../../shared/board/when';

/** The question in the many ways it is asked. The span is how far ahead to look, in days. */
const ASKED = [
  /^(?:what(?:'?s|\s+is|\s+are)?|anything|is\s+(?:there\s+)?anything|show\s+(?:me\s+)?what(?:'?s|\s+is))\s+(?:(?:is|are)\s+)?(?:due|next|coming(?:\s+up)?|up\s+next|planned)(?:\s+(?:on|for))?(?:\s+(today|tomorrow|this\s+week|next|soon))?\??$/i,
  /^what\s+(?:do|have)\s+i\s+(?:have|got|need\s+to\s+do)(?:\s+(?:on|planned|due))?\s+(today|tomorrow|this\s+week)\??$/i,
  /^what(?:'?s|\s+is)\s+(?:on|happening)\s+(today|tomorrow|this\s+week)\??$/i
];
const WEEK = 7;
const MOST = 8;
/** A full day of a trip must not push out what is planned on the days after it. */
const PER_DAY = 4;
/** What a person means by "due". A stop on a trip or a dinner is planned, not due. */
const DUE = new Set<TileDateKind | undefined>(['bill', 'exam', 'deadline', undefined]);

interface Dated extends TileDate {
  day: string;
  tileId: string;
}

/** Tiles that list dates. Another tile that knows the same bill does not show it, so these are named first. */
const LISTS = new Set(['upcoming', 'deadlines', 'next', 'checklist', 'timeline', 'today']);

const datedOn = (board: Board, summaries: TileSummaries): Dated[] => {
  const seen = new Set<string>();
  return [...board.tiles.filter((t) => LISTS.has(viewOf(t))), ...board.tiles.filter((t) => !LISTS.has(viewOf(t)))]
    .flatMap((t) => (summaries[t.id]?.dates ?? []).map((d) => ({ ...d, day: dayOf(d.at) ?? '', tileId: t.id })))
    .filter((d) => {
      const key = `${d.label}|${d.day}`;
      // The last day of a trip or a term is not something to do.
      if (!d.day || d.kind === 'end' || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => (a.day === b.day ? (sayTime(a.at) ? instantOf(a.at) : Infinity) - (sayTime(b.at) ? instantOf(b.at) : Infinity) || 0 : a.day < b.day ? -1 : 1));
};

/** Null when that is not what was asked, or when no tile here knows any dates. */
export const agendaAnswer = (text: string, board: Board, summaries: TileSummaries, now: Date): { answer: string; tileIds: string[] } | null => {
  const asked = ASKED.map((r) => text.match(r)).find(Boolean);
  if (!asked) return null;
  const all = datedOn(board, summaries);
  if (!all.length) return null;
  const span = (asked[1] ?? '').toLowerCase().replace(/\s+/g, ' ');
  const today = dayOf(now) ?? '';
  const onlyDue = /\bdue\b/i.test(text);
  const ahead = (d: Dated) => daysBetween(today, d.day);
  const list = all.filter((d) => {
    if (onlyDue && !DUE.has(d.kind)) return false;
    const n = ahead(d);
    if (n < 0 || (n === 0 && sayTime(d.at) && instantOf(d.at) < now.getTime())) return false;
    return span === 'today' ? n === 0 : span === 'tomorrow' ? n === 1 : n <= WEEK;
  });
  if (!list.length) return { answer: `Nothing on this board is ${onlyDue ? 'due' : 'planned'} ${span === 'today' || span === 'tomorrow' ? span : 'in the next 7 days'}.`, tileIds: [] };
  const shown = list.filter((d) => span === 'today' || span === 'tomorrow' || list.filter((x) => x.day === d.day).indexOf(d) < PER_DAY).slice(0, MOST);
  const lines = [...new Set(shown.map((d) => d.day))].map((day) => {
    const name = sayDay(day, today);
    return `${name.charAt(0).toUpperCase()}${name.slice(1)}: ${shown.filter((d) => d.day === day).map((d) => `${d.label}${sayTime(d.at) ? ` at ${sayTime(d.at)}` : ''}`).join(', ')}.`;
  });
  if (list.length > shown.length) lines.push(`And ${list.length - shown.length} more.`);
  return { answer: lines.join('\n'), tileIds: [...new Set(shown.map((d) => d.tileId))] };
};
