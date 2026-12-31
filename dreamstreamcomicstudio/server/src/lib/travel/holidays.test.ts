import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../providerUsage.js';
import { __resetHolidays, listedHolidays, nagerHolidays, publicHolidays } from './holidays.js';

// Rows of Nager.Date v4 (the HolidayV4Dto of its public source): date, name, countryCode, nationalHoliday,
// subdivisionCodes, holidayTypes.
const row = (date: string, name: string, more: Record<string, unknown> = {}) => ({ date, name, localName: name, countryCode: 'PE', nationalHoliday: true, subdivisionCodes: null, holidayTypes: ['Public'], ...more });

const find = (code: string, year: number, name: RegExp) => listedHolidays(code, [year])!.holidays.filter((h) => name.test(h.name));

beforeEach(() => {
  __resetHolidays();
  __resetProviderUsage();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('listedHolidays', () => {
  it('has fixed days on the same date every year and moving ones on their own', () => {
    expect(find('US', 2027, /Independence/)[0]).toMatchObject({ from: '2027-07-04', to: '2027-07-04' });
    // Easter Sunday is 28 March 2027 and 16 April 2028.
    expect(find('DE', 2027, /Good Friday/)[0].from).toBe('2027-03-26');
    expect(find('DE', 2028, /Good Friday/)[0].from).toBe('2028-04-14');
    // The fourth Thursday of November.
    expect(find('US', 2027, /Thanksgiving/)[0].from).toBe('2027-11-25');
  });

  it('keeps holidays of several days together and marks those that follow the moon', () => {
    const eid = find('SA', 2027, /Fitr/)[0];
    expect(eid).toEqual({ name: 'End of Ramadan (Eid al-Fitr)', from: '2027-03-09', to: '2027-03-12', moon: true });
  });

  it('says which years it does not reach', () => {
    const list = listedHolidays('PE', [2029, 2030])!;
    expect(list.missingYears).toEqual([2030]);
    expect(list.holidays.every((h) => h.from.startsWith('2029'))).toBe(true);
    expect(list.holidays.length).toBeGreaterThan(8);
  });

  it('is honest about countries it does not have and lists with holes', () => {
    expect(listedHolidays('NP', [2027])).toBeNull();
    expect(listedHolidays('TH', [2027])!.incomplete).toBe(true);
    expect(listedHolidays('PE', [2027])!.incomplete).toBeUndefined();
  });

  it('is in order, and every row is a real day', () => {
    for (const code of ['PE', 'JP', 'FR', 'BR', 'TR', 'ID', 'ZA']) {
      const { holidays } = listedHolidays(code, [2026, 2027, 2028, 2029])!;
      expect(holidays.length).toBeGreaterThan(20);
      expect(holidays.map((h) => h.from)).toEqual(holidays.map((h) => h.from).sort());
      for (const h of holidays) {
        expect(new Date(`${h.from}T00:00:00Z`).toISOString().slice(0, 10)).toBe(h.from);
        expect(h.to >= h.from).toBe(true);
        expect(h.name.length).toBeGreaterThan(2);
      }
    }
  });
});

describe('publicHolidays', () => {
  it('uses the list and asks nobody without a sponsorship', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const list = await publicHolidays('pe', [2027]);
    expect(list!.source.credit).toBe('date-holidays, CC BY-SA 4.0');
    expect(list!.holidays.some((h) => h.from === '2027-07-28')).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    expect(await publicHolidays('', [2027])).toBeNull();
  });

  it('asks Nager.Date first with one, and falls back to the list when it has nothing', async () => {
    vi.stubEnv('NAGER_DATE_SPONSORED', 'true');
    const fetch = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith('/PE/2027')) return Response.json([row('2027-07-28', 'Independence Day'), row('2027-06-24', 'Inti Raymi', { nationalHoliday: false, subdivisionCodes: ['PE-CUS'] })]);
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetch);
    expect(await publicHolidays('PE', [2027])).toMatchObject({ holidays: [{ name: 'Independence Day', from: '2027-07-28' }], source: { title: 'Nager.Date public holidays' } });
    // No answer for one of the years: the whole question goes to the list, so the two are never mixed.
    const both = await publicHolidays('PE', [2027, 2028]);
    expect(both!.source.credit).toBe('date-holidays, CC BY-SA 4.0');
    expect(both!.holidays.some((h) => h.from.startsWith('2028'))).toBe(true);
  });
});

describe('nagerHolidays', () => {
  it('keeps days off for the whole country', () => {
    expect(nagerHolidays([row('2027-12-25', 'Christmas Day'), row('2027-12-24', 'Christmas Eve', { holidayTypes: ['Bank'] }), row('soon', 'Broken'), null])).toEqual([{ name: 'Christmas Day', from: '2027-12-25', to: '2027-12-25' }]);
    expect(nagerHolidays({ error: 'x' })).toEqual([]);
  });
});
