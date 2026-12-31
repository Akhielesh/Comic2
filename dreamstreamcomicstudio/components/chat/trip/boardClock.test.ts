import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import { callWindows, countdownTo, gapOn, gapSentence, gapsOver, homeTime, hoursInWords, offsetOn, sunOn, zoneTime, zonesOf } from './boardClock';

const CHI = 'America/Chicago';
const LIS = 'Europe/Lisbon';

describe('zones', () => {
  it('reads the day and time of a zone at an instant', () => {
    expect(zoneTime('Asia/Tokyo', Date.parse('2027-05-15T20:30:00Z'))).toEqual({ day: '2027-05-16', minutes: 330 });
    expect(zoneTime('Nowhere/Land', 0)).toBeNull();
    expect(zoneTime(undefined, 0)).toBeNull();
  });

  it('knows the offset on the date, not today', () => {
    expect(offsetOn(LIS, '2027-01-15')).toBe(0);
    expect(offsetOn(LIS, '2027-07-15')).toBe(60);
    expect(offsetOn('Pacific/Auckland', '2027-01-15')).toBe(780);
    expect(offsetOn('Asia/Kolkata', '2027-01-15')).toBe(330);
  });

  it('counts the two weeks in March when only one side has moved its clocks', () => {
    // The United States changes on 14 March 2027, Portugal on 28 March.
    expect(gapOn(CHI, LIS, '2027-03-10')).toBe(360);
    expect(gapOn(CHI, LIS, '2027-03-20')).toBe(300);
    expect(gapOn(CHI, LIS, '2027-05-20')).toBe(360);
    expect(gapOn('Nowhere/Land', LIS, '2027-05-20')).toBeNull();
  });

  it('says the difference once, or names the day it changes', () => {
    expect(gapSentence(gapsOver(CHI, LIS, { start: '2027-05-10', nights: 6 }), 'Chicago')).toBe('6 hours ahead of Chicago');
    const runs = gapsOver(CHI, LIS, { start: '2027-03-25', nights: 6 });
    expect(runs).toEqual([{ from: '2027-03-25', minutes: 300 }, { from: '2027-03-28', minutes: 360 }]);
    expect(gapSentence(runs, 'Chicago')).toMatch(/^5 hours ahead of Chicago, then 6 hours ahead from .*28.*, when the clocks change$/);
    expect(gapSentence(gapsOver(LIS, 'Europe/London', { start: '2027-05-10', nights: 6 }), 'Lisbon')).toBe('Same time as Lisbon');
    expect(gapSentence(gapsOver(LIS, CHI, { start: '2027-05-10', nights: 6 }), 'Lisbon')).toBe('6 hours behind Lisbon');
  });

  it('writes part hours', () => {
    expect(hoursInWords(330)).toBe('5 hours 30 minutes');
    expect(hoursInWords(-60)).toBe('1 hour');
  });

  it('shows one clock for stops that share a zone, and leaves out a place without one', () => {
    const { brief } = sampleTripBoard();
    expect(zonesOf(brief).map((z) => [z.name, z.home])).toEqual([['Chicago', true], ['Lisbon and Porto', false]]);
    expect(zonesOf({ stops: [{ ...brief.stops[0], tz: undefined }] })).toEqual([]);
  });
});

describe('the sun', () => {
  it('puts sunrise and sunset on the local clock', () => {
    const { brief } = sampleTripBoard();
    // Lisbon, 21 June: about 06:12 to 21:05.
    const june = sunOn(brief.stops[0], '2027-06-21')!;
    expect(Math.abs(june.rise - (6 * 60 + 12))).toBeLessThan(6);
    expect(Math.abs(june.set - (21 * 60 + 5))).toBeLessThan(6);
    // 21 December: about 07:51 to 17:18.
    const december = sunOn(brief.stops[0], '2027-12-21')!;
    expect(Math.abs(december.rise - (7 * 60 + 51))).toBeLessThan(6);
    expect(Math.abs(december.set - (17 * 60 + 18))).toBeLessThan(6);
  });

  it('says when it never sets or never rises', () => {
    const tromso = { lat: 69.65, lng: 18.96, tz: 'Europe/Oslo' };
    expect(sunOn(tromso, '2027-06-21')?.always).toBe('up');
    expect(sunOn(tromso, '2027-12-21')?.always).toBe('down');
    expect(sunOn({ ...tromso, tz: undefined }, '2027-06-21')).toBeNull();
  });
});

describe('calling home', () => {
  it('finds the hours that suit both ends', () => {
    expect(callWindows(360)).toEqual([{ from: 840, to: 1320 }]);
    expect(callWindows(-360)).toEqual([{ from: 480, to: 960 }]);
    expect(callWindows(0)).toEqual([{ from: 480, to: 1320 }]);
    // Twelve hours apart there are two short windows: their morning and their evening.
    expect(callWindows(720)).toEqual([{ from: 480, to: 600 }, { from: 1200, to: 1320 }]);
    expect(homeTime(840, 360)).toBe(480);
    expect(homeTime(60, 360)).toBe(1140);
  });
});

describe('the countdown', () => {
  const when = { start: '2027-05-10', nights: 6 };
  it('counts days before, during and after', () => {
    expect(countdownTo(when, '2027-05-01')).toEqual({ state: 'before', days: 9 });
    expect(countdownTo(when, '2027-05-10')).toEqual({ state: 'during', days: 1 });
    expect(countdownTo(when, '2027-05-16')).toEqual({ state: 'during', days: 7 });
    expect(countdownTo(when, '2027-05-18')).toEqual({ state: 'after', days: 2 });
  });
});
