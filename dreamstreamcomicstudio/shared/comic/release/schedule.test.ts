import { describe, expect, it } from 'vitest';
import {
  checkReleaseAt,
  foldIcsLine,
  fromPickers,
  icsFor,
  isUnreleased,
  monthGrid,
  nextRhythmSlot,
  normalizeRhythm,
  outLine,
  outShort,
  pickerValues,
  readReleaseAt,
  releaseChips,
  releasedMembers,
  resolveReleaseAsk,
  rhythmSlots,
  rhythmWords,
  scheduleButton,
  scheduledFull,
  scheduledLine,
  spokenWhen,
  teaserLine,
  untilWords,
  wallOf,
  zonedEpoch,
  zoneLine
} from './schedule';

// Friday 11 December 2026, 10:00 in London (GMT, no summer time).
const NOW = Date.UTC(2026, 11, 11, 10, 0);
const LONDON = 'Europe/London';

describe('release bounds', () => {
  it('takes five minutes to sixty days ahead, and says why otherwise', () => {
    expect(checkReleaseAt(NOW + 5 * 60_000, NOW)).toBeNull();
    expect(checkReleaseAt(NOW + 60 * 86_400_000, NOW)).toBeNull();
    expect(checkReleaseAt(NOW + 4 * 60_000, NOW)).toMatch(/five minutes/);
    expect(checkReleaseAt(NOW + 61 * 86_400_000, NOW)).toMatch(/60 days/);
    expect(checkReleaseAt('soon', NOW)).toMatch(/Pick a day/);
  });
  it('reads only plausible instants, and knows when one is still ahead', () => {
    expect(readReleaseAt(NOW)).toBe(NOW);
    expect(readReleaseAt('1')).toBeUndefined();
    expect(readReleaseAt(12)).toBeUndefined();
    expect(isUnreleased(NOW + 1, NOW)).toBe(true);
    expect(isUnreleased(NOW, NOW)).toBe(false);
    expect(isUnreleased(undefined, NOW)).toBe(false);
    expect(releasedMembers([{ n: 1 }, { n: 2, releaseAt: NOW + 1 }, { n: 3, releaseAt: NOW - 1 }], NOW).map((m) => m.n)).toEqual([1, 3]);
  });
});

describe('zone maths (DST-safe)', () => {
  it('a wall time in a zone without summer time is plain', () => {
    expect(zonedEpoch({ y: 2026, m: 12, d: 5, h: 18, min: 0 }, 'Asia/Kolkata')).toBe(Date.UTC(2026, 11, 5, 12, 30));
    expect(zonedEpoch({ y: 2026, m: 12, d: 18, h: 18, min: 0 }, LONDON)).toBe(Date.UTC(2026, 11, 18, 18, 0));
  });
  it('a time the spring-forward skips moves forward by the gap', () => {
    // London jumps 01:00 GMT → 02:00 BST on Sunday 29 March 2026: 01:30 never happens, so it reads as 02:30 BST.
    const at = zonedEpoch({ y: 2026, m: 3, d: 29, h: 1, min: 30 }, LONDON);
    expect(at).toBe(Date.UTC(2026, 2, 29, 1, 30));
    expect(wallOf(at, LONDON)).toMatchObject({ h: 2, min: 30 });
    // New York jumps 02:00 → 03:00 on 8 March 2026.
    expect(wallOf(zonedEpoch({ y: 2026, m: 3, d: 8, h: 2, min: 30 }, 'America/New_York'), 'America/New_York')).toMatchObject({ h: 3, min: 30 });
  });
  it('a time the fall-back repeats is the first of the two', () => {
    // London 25 October 2026: 01:30 happens in BST (00:30 UTC) and again in GMT (01:30 UTC).
    expect(zonedEpoch({ y: 2026, m: 10, d: 25, h: 1, min: 30 }, LONDON)).toBe(Date.UTC(2026, 9, 25, 0, 30));
  });
  it('summer and winter keep the wall hour across the change (one a week)', () => {
    const r = normalizeRhythm({ every: 'week', weekday: 5, hour: 18, tz: LONDON })!;
    // From mid-October, weekly Friday 6 pm crosses the 25 October change: the wall hour stays 18:00.
    const slots = rhythmSlots(r, 3, Date.UTC(2026, 9, 14, 12, 0), LONDON);
    expect(slots.map((t) => wallOf(t, LONDON).h)).toEqual([18, 18, 18]);
    expect(slots[0]).toBe(Date.UTC(2026, 9, 16, 17, 0)); // BST
    expect(slots[2]).toBe(Date.UTC(2026, 9, 30, 18, 0)); // GMT
  });
  it('native picker values go both ways', () => {
    const at = fromPickers('2026-12-18', '18:00', LONDON)!;
    expect(at).toBe(Date.UTC(2026, 11, 18, 18, 0));
    expect(pickerValues(at, LONDON)).toEqual({ date: '2026-12-18', time: '18:00' });
    expect(fromPickers('2026-13-01', '18:00', LONDON)).toBeNull();
    expect(fromPickers('', '18:00', LONDON)).toBeNull();
  });
  it('an unknown zone reads as UTC, never throws', () => {
    expect(zonedEpoch({ y: 2026, m: 12, d: 18, h: 9, min: 0 }, 'Mars/Olympus')).toBe(Date.UTC(2026, 11, 18, 9, 0));
    expect(zoneLine('Mars/Olympus')).toBe('Your time · UTC');
  });
});

describe('words', () => {
  const FRI_6PM = Date.UTC(2026, 11, 18, 18, 0);
  it('say the day and time the same way everywhere', () => {
    expect(scheduleButton(FRI_6PM, LONDON)).toBe('Schedule · Fri 18 Dec, 6:00 pm');
    expect(outLine(FRI_6PM, LONDON)).toBe('Out Friday 18 December, 6:00 pm');
    expect(outShort(FRI_6PM, LONDON)).toBe('Out Fri 18 Dec');
    expect(teaserLine(FRI_6PM, LONDON)).toBe('Out Fri 18 Dec · 6:00 pm GMT');
    expect(spokenWhen(FRI_6PM, LONDON)).toBe('Friday 18 December at 6:00 pm, London time');
    expect(zoneLine(LONDON)).toBe('Your time · Europe/London');
  });
  it('the status line names the weekday this week, the date later', () => {
    expect(scheduledLine(Date.UTC(2026, 11, 11, 17, 0), LONDON, NOW)).toBe('Scheduled · Fri 5:00 pm');
    expect(scheduledLine(FRI_6PM + 7 * 86_400_000, LONDON, NOW)).toBe('Scheduled · Fri 25 Dec, 6:00 pm');
  });
  it('the reader sees the time in their own zone', () => {
    expect(outLine(FRI_6PM, 'Asia/Kolkata')).toBe('Out Friday 18 December, 11:30 pm');
    expect(outLine(FRI_6PM, 'America/Los_Angeles')).toBe('Out Friday 18 December, 10:00 am');
  });
  it('counts down in plain words', () => {
    expect(untilWords(NOW + 30_000, NOW)).toBe('any moment now');
    expect(untilWords(NOW + 12 * 60_000, NOW)).toBe('in 12 minutes');
    expect(untilWords(NOW + 5 * 3_600_000, NOW)).toBe('in 5 hours');
    expect(untilWords(NOW + 3 * 86_400_000, NOW)).toBe('in 3 days');
  });
});

describe('the When chips', () => {
  it('Now, Tonight 7 pm, Tomorrow 9 am, then the week by name and date', () => {
    const chips = releaseChips(NOW, LONDON);
    expect(chips.map((c) => [c.label, c.sub ?? ''])).toEqual([
      ['Now', ''],
      ['Tonight', '7 pm'],
      ['Tomorrow', '9 am'],
      ['Sun', '13 Dec'],
      ['Mon', '14 Dec'],
      ['Tue', '15 Dec'],
      ['Wed', '16 Dec'],
      ['Thu', '17 Dec'],
      ['Fri', '18 Dec']
    ]);
    expect(chips[1].at).toBe(Date.UTC(2026, 11, 11, 19, 0));
    expect(chips[2].at).toBe(Date.UTC(2026, 11, 12, 9, 0));
    expect(chips[2].spoken).toBe('Saturday 12 December at 9:00 am, London time');
  });
  it('kids get day chips only (no Tonight, no times)', () => {
    const chips = releaseChips(NOW, LONDON, { kids: true });
    expect(chips.map((c) => c.id)).not.toContain('tonight');
    expect(chips.find((c) => c.id === 'tomorrow')?.sub).toBe('Sat');
    expect(chips.every((c) => !/am|pm/.test(c.sub ?? ''))).toBe(true);
  });
  it('a series with a rhythm offers its usual day first, and Tonight goes once it is too late', () => {
    const chips = releaseChips(NOW, LONDON, { rhythm: { every: 'week', weekday: 2, hour: 18 } });
    expect(chips[1]).toMatchObject({ id: 'usual', label: 'Tue', sub: 'your usual day', at: Date.UTC(2026, 11, 15, 18, 0) });
    expect(releaseChips(Date.UTC(2026, 11, 11, 18, 58), LONDON).map((c) => c.id)).not.toContain('tonight');
  });
});

describe('rhythm', () => {
  it('normalizes, words, and finds the next slot', () => {
    expect(normalizeRhythm({ every: 'week', weekday: 7, hour: 9 })).toBeNull();
    expect(normalizeRhythm({ every: 'daily', weekday: 1, hour: 9 })).toBeNull();
    const weekly = normalizeRhythm({ every: 'week', weekday: 5, hour: 18, tz: LONDON })!;
    expect(rhythmWords(weekly)).toBe('Weekly on Friday at 6:00 pm');
    expect(nextRhythmSlot(weekly, NOW, LONDON)).toBe(Date.UTC(2026, 11, 11, 18, 0));
    expect(rhythmSlots(weekly, 3, NOW, LONDON)).toEqual([Date.UTC(2026, 11, 11, 18, 0), Date.UTC(2026, 11, 18, 18, 0), Date.UTC(2026, 11, 25, 18, 0)]);
    const monthly = { every: 'month' as const, weekday: 5, hour: 18, tz: LONDON };
    expect(rhythmWords(monthly)).toBe('Monthly, the first Friday at 6:00 pm');
    expect(rhythmSlots(monthly, 2, NOW, LONDON)).toEqual([Date.UTC(2027, 0, 1, 18, 0), Date.UTC(2027, 1, 5, 18, 0)]);
    expect(rhythmSlots({ every: 'fortnight', weekday: 5, hour: 18 }, 2, NOW, LONDON)[1]).toBe(Date.UTC(2026, 11, 25, 18, 0));
  });
  it('without a rhythm one a week starts tomorrow at 9 am, and stops at the sixty-day limit', () => {
    const slots = rhythmSlots(null, 12, NOW, LONDON);
    expect(slots[0]).toBe(Date.UTC(2026, 11, 12, 9, 0));
    expect(slots[1] - slots[0]).toBe(7 * 86_400_000);
    expect(slots.length).toBe(9);
    expect(slots.every((t) => !checkReleaseAt(t, NOW))).toBe(true);
  });
});

describe("the Director's ask", () => {
  const at = (ask: string) => {
    const r = resolveReleaseAsk(ask, NOW, LONDON);
    return 'at' in r ? r.at : r.error;
  };
  it('reads days and times in the person’s zone', () => {
    expect(at('sunday morning')).toBe(Date.UTC(2026, 11, 13, 9, 0));
    expect(at('Sunday 09:00')).toBe(Date.UTC(2026, 11, 13, 9, 0));
    expect(at('tonight')).toBe(Date.UTC(2026, 11, 11, 19, 0));
    expect(at('tomorrow 6pm')).toBe(Date.UTC(2026, 11, 12, 18, 0));
    expect(at('friday 18:00')).toBe(Date.UTC(2026, 11, 11, 18, 0));
    // Friday 9 am has passed: the next Friday.
    expect(at('friday')).toBe(Date.UTC(2026, 11, 18, 9, 0));
    expect(at('2026-12-24 18:30')).toBe(Date.UTC(2026, 11, 24, 18, 30));
    expect(resolveReleaseAsk('sunday 9am', NOW, 'America/New_York')).toEqual({ at: Date.UTC(2026, 11, 13, 14, 0) });
  });
  it('refuses what it cannot read, and times out of bounds', () => {
    expect(at('someday')).toMatch(/today, tomorrow, a weekday/);
    expect(at('friday 25:00')).toMatch(/doesn’t read/);
    expect(at('2027-06-01')).toMatch(/60 days/);
    expect(at('today 10:01')).toMatch(/five minutes/);
  });
});

describe('the calendar file (RFC 5545)', () => {
  it('is UTC, CRLF, escaped and folded', () => {
    const ics = icsFor({ uid: 'AbCdEfGhIjKlMnOpQ', title: 'Moon Pirates, Issue 3; the end', url: 'https://comics.dreamstreamstudio.ai/c/AbCdEfGhIjKlMnOpQ', at: Date.UTC(2026, 11, 18, 18, 0), now: NOW });
    const lines = ics.split('\r\n');
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/\n|\r/);
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines).toContain('VERSION:2.0');
    expect(lines).toContain('UID:AbCdEfGhIjKlMnOpQ@dreamstreamstudio.ai');
    expect(lines).toContain('DTSTAMP:20261211T100000Z');
    expect(lines).toContain('DTSTART:20261218T180000Z');
    expect(lines).toContain('DTEND:20261218T183000Z');
    expect(lines).toContain('SUMMARY:Out now: Moon Pirates\\, Issue 3\\; the end');
    expect(lines.filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(1);
    for (const l of lines) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
  });
  it('folds long lines at 75 octets without splitting a character', () => {
    const folded = foldIcsLine(`SUMMARY:${'é'.repeat(80)}`);
    for (const part of folded.split('\r\n')) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.split('\r\n ').join('')).toBe(`SUMMARY:${'é'.repeat(80)}`);
  });
});

describe('the published moment and the month preview', () => {
  it('"Scheduled · Fri 18 Dec, 6:00 pm" always names the date', () => {
    expect(scheduledFull(Date.UTC(2026, 11, 11, 17, 0), 'Europe/London')).toBe('Scheduled · Fri 11 Dec, 5:00 pm');
    expect(scheduledFull(Date.UTC(2026, 11, 18, 18, 0), 'America/New_York')).toBe('Scheduled · Fri 18 Dec, 1:00 pm');
  });
  it('lays a month out in Sunday-first weeks, in the zone asked', () => {
    const dec = monthGrid(Date.UTC(2026, 11, 18, 18, 0), 'Europe/London');
    expect(dec.title).toBe('December 2026');
    // 1 December 2026 is a Tuesday: two blank cells first; 31 days in five weeks.
    expect(dec.weeks[0].slice(0, 3)).toEqual([null, null, { y: 2026, m: 12, d: 1 }]);
    expect(dec.weeks.flat().filter(Boolean)).toHaveLength(31);
    expect(dec.weeks.every((w) => w.length === 7)).toBe(true);
    // The last instant of November in New York is already December in London.
    expect(monthGrid(Date.UTC(2026, 11, 1, 2, 0), 'America/New_York').title).toBe('November 2026');
  });
});
