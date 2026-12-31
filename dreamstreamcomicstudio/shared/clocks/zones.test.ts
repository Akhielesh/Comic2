import { describe, expect, it } from 'vitest';
import type { WorldClockZone } from '../../apiTypes';
import { awakeWords, bandsOf, bestStarts, changeWords, DAY, doingAt, gapAt, gapWords, HOUR, lengthWords, nextChange, shortLabel, spansWhen, thereAt, weekendOf } from './zones';

const LONDON: WorldClockZone = { label: 'London', tz: 'Europe/London' };
const NEW_YORK: WorldClockZone = { label: 'New York', tz: 'America/New_York' };
const MUMBAI: WorldClockZone = { label: 'Mumbai, India', tz: 'Asia/Kolkata' };
const AUCKLAND: WorldClockZone = { label: 'Auckland', tz: 'Pacific/Auckland' };
const LISBON: WorldClockZone = { label: 'Lisbon', tz: 'Europe/Lisbon' };
/** A Thursday: 13:20 in London, 08:20 in New York, 17:50 in Mumbai. */
const NOW = Date.parse('2026-05-14T12:20:00Z');
const say = { clock: (s: string) => s.slice(11, 16), day: (d: string, today: string) => (d === today ? 'today' : d === new Date(Date.parse(`${today}T12:00:00Z`) + DAY).toISOString().slice(0, 10) ? 'tomorrow' : d) };
const date = (ms: number, tz: string) => thereAt(ms, tz).day;

describe('who is up', () => {
  it('knows the hours, the weekend and the weekend of the Gulf', () => {
    expect(doingAt(LONDON, NOW)).toBe('work');
    expect(doingAt(NEW_YORK, NOW)).toBe('awake');
    expect(doingAt(LONDON, NOW + 2 * DAY)).toBe('awake');
    expect(doingAt(AUCKLAND, NOW)).toBe('asleep');
    expect(weekendOf('Asia/Riyadh')).toEqual([5, 6]);
    expect(doingAt({ label: 'Riyadh', tz: 'Asia/Riyadh' }, NOW + DAY)).toBe('awake');
  });
  it('takes hours of their own, also over midnight', () => {
    const nurse: WorldClockZone = { ...LONDON, wakeStart: 16, wakeEnd: 8, workStart: 20, workEnd: 6 };
    expect(doingAt(nurse, NOW)).toBe('asleep');
    expect(doingAt(nurse, Date.parse('2026-05-14T22:00:00Z'))).toBe('work');
  });
  it('cuts a day into as few pieces as it has', () => {
    const start = Date.parse('2026-05-13T23:00:00Z');
    expect(bandsOf(LONDON, start, start + DAY).map((b) => [b.doing, (b.to - b.from) / HOUR])).toEqual([['asleep', 8], ['awake', 1], ['work', 8], ['awake', 5], ['asleep', 2]]);
  });
});

describe('a time that suits everyone', () => {
  it('finds the hours they share, with half-hour zones', () => {
    const all = spansWhen([LONDON, NEW_YORK, MUMBAI], NOW, NOW + 12 * HOUR, 'awake');
    expect(all.map((s) => [thereAt(s.from, 'Europe/London').stamp.slice(8, 16), thereAt(s.to, 'Europe/London').stamp.slice(8, 16)])).toEqual([['14T13:15', '14T17:30']]);
    expect(spansWhen([LONDON, NEW_YORK], NOW, NOW + 12 * HOUR, 'work').map((s) => thereAt(s.from, 'Europe/London').stamp.slice(11, 16))).toEqual(['14:00']);
  });
  it('gives the best start of each day, and the least bad one where none is good', () => {
    const [best] = bestStarts([LONDON, NEW_YORK], NOW, 4, 60);
    expect(best.worst).toBe('work');
    expect(thereAt(best.at, LONDON.tz).stamp).toBe('2026-05-14T14:00');
    const hard = bestStarts([LONDON, { label: 'Los Angeles', tz: 'America/Los_Angeles' }, AUCKLAND], NOW, 2, 60)[0];
    expect(hard).toBeDefined();
    // Nobody is woken in the middle of the night when an evening will do.
    for (const tz of ['Europe/London', 'America/Los_Angeles', 'Pacific/Auckland']) {
      const h = thereAt(hard.at, tz).minutes / 60;
      expect(h >= 6 || h < 1).toBe(true);
    }
  });
});

describe('words', () => {
  it('says who is awake and when they share an hour', () => {
    expect(awakeWords([LONDON, NEW_YORK], NOW, say)).toBe('Both are awake now, until 22:00 in London. The next working hours they share are today 14:00 to 17:00 in London.');
    expect(awakeWords([LONDON, NEW_YORK, AUCKLAND], NOW, say)).toMatch(/^It is night in Auckland\. Everyone is awake (today|tomorrow) \d\d:\d\d to \d\d:\d\d in London\.$/);
    expect(awakeWords([LONDON, LISBON], NOW, say)).toBe('Both are at work now, until 17:00 in London.');
  });
  it('says so when there is no such hour, and which one is fairest', () => {
    const early: WorldClockZone = { ...LONDON, wakeStart: 8, wakeEnd: 12 };
    const late: WorldClockZone = { ...LISBON, wakeStart: 14, wakeEnd: 20 };
    expect(awakeWords([{ ...early, workEnd: 12 }, { ...late, workStart: 14, workEnd: 18 }], NOW, say)).toMatch(/There is no hour when both are awake\. The fairest is /);
  });
  it('says when the clocks change and what that does to the difference', () => {
    const autumn = Date.parse('2026-10-20T12:00:00Z');
    expect(nextChange('Europe/London', autumn)).toEqual({ at: Date.parse('2026-10-25T01:00:00Z'), by: -60 });
    expect(nextChange('Asia/Kolkata', autumn)).toBeNull();
    expect(changeWords([LONDON, NEW_YORK], autumn, 60, date).map((c) => c.words)).toEqual([
      'Clocks go back an hour in London on 2026-10-25. From then New York is 4 hours behind London, not 5 hours.',
      'Clocks go back an hour in New York on 2026-11-01. From then New York is 5 hours behind London, not 4 hours.'
    ]);
    // Both change in the same night: one sentence, and nothing moves between them.
    expect(changeWords([LONDON, LISBON], autumn, 60, date).map((c) => c.words)).toEqual(['Clocks go back an hour in London and Lisbon on 2026-10-25.']);
    expect(changeWords([MUMBAI], autumn, 366, date)).toEqual([]);
  });
  it('writes differences and names as people say them', () => {
    expect(gapAt('Europe/London', 'Asia/Kolkata', NOW)).toBe(270);
    expect(gapWords(270, 'London')).toBe('4 and a half hours ahead of London');
    expect(gapWords(0, 'London')).toBe('the same time as London');
    expect([lengthWords(345), lengthWords(60), lengthWords(45), lengthWords(90)]).toEqual(['5 hours 45 minutes', '1 hour', '45 minutes', 'an hour and a half']);
    expect(shortLabel('Home \u2014 Washington DC')).toBe('Washington DC');
    expect(shortLabel('Mumbai, India')).toBe('Mumbai');
    expect(shortLabel('Home')).toBe('Home');
  });
});
