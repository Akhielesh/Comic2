// Every VIN here is made up, or the example every guide prints.
import { describe, expect, it } from 'vitest';
import { findVin, readVin } from './vin';

const VIN = '1M8GDM9AXKP042788';

describe('a VIN in a text', () => {
  it('is found whole, in groups, with dashes and behind its name', () => {
    for (const text of [VIN, VIN.toLowerCase(), '1M8GDM9AXKP-042788', '1M8GD M9AX KP042788', `VIN ${VIN}`, `VIN: ${VIN}`, `check ${VIN} please`]) {
      const found = findVin(text)!;
      expect(found.vin.toUpperCase().replace(/[\s-]/g, ''), text).toBe(VIN);
      expect(found.rest, text).not.toMatch(/\d|vin/i);
    }
    expect(findVin(`2021 Honda CR-V ${VIN} hybrid`)!.rest).toBe('2021 Honda CR-V hybrid');
  });
  it('is found when a character is missing or one is too many, and says so', () => {
    for (const [text, n] of [[VIN.slice(0, 16), 16], [`${VIN}7`, 18], [`VIN ${VIN.slice(0, 15)}`, 15], ['1M8GD M9AX KP04278', 16]] as const) {
      const found = findVin(text)!;
      expect(readVin(found.vin), text).toEqual({ ok: false, why: `A VIN has 17 characters, and this one has ${n}. Read it again.` });
    }
  });
  it('is not the name of a car, whatever its length', () => {
    for (const text of ['2021 Toyota RAV4 XLE', '2019 Toyota Camry XLE', '2021 Honda Civic EX', '2022 BMW 330i 4dr AWD', 'GLC300 4MATIC SUV 4DR', 'RAV4 2021 LE AWD 4DR', '2021 Ford F-150 SuperCrew', '2016 Mazda 3 2.5 5dr', '', 'CR-V']) expect(findVin(text), text).toBeNull();
  });
  it('is read in good time in a long text', () => {
    const start = performance.now();
    findVin('1A '.repeat(33_000));
    findVin('A1B2C3-'.repeat(15_000));
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});
