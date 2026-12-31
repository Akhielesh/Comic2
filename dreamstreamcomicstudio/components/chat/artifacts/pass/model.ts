// A boarding pass worked out: when it boards and leaves as moments, what to say about that, and what an airline's own
// code says (the standard text inside the square or striped code of every airline pass).
import type { BoardingPassArtifact, BoardingPassEndpoint } from '../../../../apiTypes';
import { dayPart } from '../../../../shared/clocks/trip';
import { momentOf, stampAt } from '../../../../shared/weather/time';
import { MINUTE, clockAt, dayThere, spanWords } from '../flight/model';

/** "9:15 AM", "09.15", "13:05 +1" as 24 hour clocks. */
export const clockIn = (text: string | undefined): string | null => {
  const m = /(\d{1,2})[:.](\d{2})\s*([ap])?\.?m?/i.exec(text ?? '');
  if (!m) return null;
  const half = m[3]?.toLowerCase();
  const hour = half ? (Number(m[1]) % 12) + (half === 'p' ? 12 : 0) : Number(m[1]);
  return hour < 24 && Number(m[2]) < 60 ? `${String(hour).padStart(2, '0')}:${m[2]}` : null;
};

const DAY = 24 * 60 * MINUTE;
const momentIn = (p: BoardingPassEndpoint | undefined, time: string | undefined, day = dayPart(p?.date)): number | null => {
  const clock = clockIn(time);
  return day && clock && p?.tz ? momentOf(`${day}T${clock}`, p.tz) : null;
};

export interface PassTimes {
  boards: number | null;
  leaves: number | null;
  lands: number | null;
}
/** Moments, where the day, the clock and the airport's zone are all known. */
export const timesOf = (d: BoardingPassArtifact): PassTimes => {
  const leaves = momentIn(d.from, d.from?.time);
  let boards = momentIn(d.from, d.boardingTime);
  // Boarding at 23:40 for a flight at 00:15.
  if (boards !== null && leaves !== null && boards > leaves) boards -= DAY;
  let lands = momentIn(d.to, d.to?.time);
  if (lands === null && leaves !== null && d.to?.tz) {
    if (d.durationMin) lands = leaves + d.durationMin * MINUTE;
    else {
      const day = stampAt(leaves, d.to.tz)?.slice(0, 10);
      lands = day ? momentIn(d.to, d.to.time, day) : null;
      if (lands !== null && lands <= leaves) lands += DAY;
    }
  }
  return { boards, leaves, lands: lands !== null && leaves !== null && lands <= leaves ? null : lands };
};

/** The clock as people here write it; the words as given when there is no clock in them. */
export const clockSaid = (text: string | undefined): string => {
  const clock = clockIn(text);
  return clock ? clockAt(null, `2000-01-01T${clock}`, undefined) : (text ?? '');
};

/** "Boards in 2 h 10 min", "Tomorrow, boards in 22 h"; by its own times, so never "boarding now". */
export const whenSaid = (d: BoardingPassArtifact, t: PassTimes, now: number): string => {
  const next = t.boards ?? t.leaves;
  if (next === null) return dayPart(d.from?.date) ? dayThere(Date.parse(`${dayPart(d.from.date)}T12:00:00Z`), 'UTC', now) : (d.from?.date ?? '');
  const verb = t.boards !== null ? 'boards' : 'leaves';
  const day = dayThere(t.leaves ?? next, d.from.tz, now);
  if (next > now) {
    const far = next - now > 2 * DAY;
    const words = far ? `${verb} in ${Math.round((next - now) / DAY)} days` : `${verb} in ${spanWords(next - now)}`;
    return day === 'today' ? words.charAt(0).toUpperCase() + words.slice(1) : `${day.charAt(0).toUpperCase()}${day.slice(1)}, ${words}`;
  }
  if (t.leaves !== null && now > t.leaves) return `Its planned departure was ${day === 'today' ? `${spanWords(now - t.leaves)} ago` : day}`;
  return `Boarding was planned to start ${spanWords(now - next)} ago`;
};

/** The standard text in an airline's code (IATA resolution 792): fixed places for the route, the flight and the seat. */
export interface PassCode {
  from: string;
  to: string;
  flight: string;
  seat: string;
}
export const readPassCode = (text: string): PassCode | null => {
  if (!/^M[1-9]/.test(text) || text.length < 58) return null;
  const part = (from: number, length: number) => text.slice(from, from + length).trim();
  const from = part(30, 3);
  const to = part(33, 3);
  const flight = `${part(36, 3)}${part(39, 5).replace(/^0+/, '')}`;
  const seat = part(48, 4).replace(/^0+/, '');
  return /^[A-Z]{3}$/.test(from) && /^[A-Z]{3}$/.test(to) && /^[A-Z0-9]{2,3}\d+[A-Z]?$/.test(flight) ? { from, to, flight, seat } : null;
};
const bare = (flight: string): string => flight.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^([A-Z0-9]{2})0+/, '$1');
/** What the airline's code says against the card. */
export const compareCode = (code: PassCode, d: BoardingPassArtifact): { right: boolean; words: string } => {
  if (bare(code.flight) !== bare(d.flightNumber)) return { right: false, words: `This picture is a pass for ${code.flight}, ${code.from} to ${code.to}, not for ${d.flightNumber}.` };
  if (code.seat && d.seat && code.seat !== d.seat.toUpperCase()) return { right: false, words: `The airline's code says seat ${code.seat}, this card says ${d.seat}. The airline's is right.` };
  return { right: true, words: `The airline's code is for ${code.flight}${code.seat ? `, seat ${code.seat}` : ''}.` };
};
