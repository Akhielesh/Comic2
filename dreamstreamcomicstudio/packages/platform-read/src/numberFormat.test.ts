// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { builtInFormat, isoMoment, momentOf, numberFormat, plainNumber, serialOf, writeWith } from './numberFormat';

const NYE = serialOf(2024, 12, 31, 14, 5, 9);

describe('numbers as a spreadsheet writes them', () => {
  const rows: [format: string, value: number | string | boolean, text: string][] = [
    // General
    ['General', 0, '0'], ['General', 1234.5, '1234.5'], ['General', -7, '-7'], ['General', 0.1 + 0.2, '0.3'], ['General', 1 / 3, '0.333333333'], ['General', 1234.56789012, '1234.56789'],
    ['General', 123456789012, '123456789012'], ['General', 4006381333931, '4006381333931'], ['General', 1.5e20, '1.5E+20'], ['General', 0.00012345, '0.00012345'], ['General', 1.2345e-10, '1.2345E-10'],
    ['General', 'words', 'words'], ['General', true, 'TRUE'], ['General" kg"', 12.5, '12.5 kg'], ['', 3.25, '3.25'],
    // Whole, decimals, thousands
    ['0', 2.5, '3'], ['0', -2.5, '-3'], ['0', 0.4, '0'], ['0.00', 1.005, '1.01'], ['0.00', 1234.5, '1234.50'], ['0.0', 0.05, '0.1'], ['0.00', 9.999, '10.00'], ['00000', 42, '00042'],
    ['#,##0', 1234567, '1,234,567'], ['#,##0', 999.5, '1,000'], ['#,##0', 0, '0'], ['#,##0.00', -1234.5, '-1,234.50'], ['#,###', 0, ''], ['#,##0.0#', 1234.5, '1,234.5'], ['#,##0.0#', 1234.567, '1,234.57'],
    ['#.##', 0.5, '.5'], ['#.##', 2, '2.'], ['0.###', 1.25, '1.25'], ['.00', 0.256, '.26'], ['0,000', 12, '0,012'], ['#,##0.00', 123456789.125, '123,456,789.13'],
    // Made smaller by commas
    ['#,##0,', 1234567, '1,235'], ['0.0,,"M"', 1234567, '1.2M'], ['#,##0.0,', 1234567, '1,234.6'], ['0,,', 25000000, '25'],
    // Percent
    ['0%', 0.256, '26%'], ['0.00%', 0.12345, '12.35%'], ['0.0%', -0.05, '-5.0%'], ['0%', 1, '100%'], ['#,##0%', 12.5, '1,250%'],
    // Money
    ['"$"#,##0.00', 1234.5, '$1,234.50'], ['$#,##0.00', -5, '-$5.00'], ['#,##0.00 [$€-407]', 1234.5, '1,234.50 €'], ['[$£-809]#,##0.00', 99.9, '£99.90'], ['[$CHF] #,##0.00', 5, 'CHF 5.00'], ['"R$" #,##0', 1000, 'R$ 1,000'],
    ['#,##0.00;[Red](#,##0.00)', -12.3, '(12.30)'], ['"$"#,##0_);("$"#,##0)', -1200, '($1,200)'], ['"$"#,##0_);("$"#,##0)', 1200, '$1,200'],
    // Accounting
    [builtInFormat(44), 1234.5, '$ 1,234.50'], [builtInFormat(44), -1234.5, '$ (1,234.50)'], [builtInFormat(44), 0, '$ -'], [builtInFormat(44), 'n/a', 'n/a'], [builtInFormat(43), -5, '(5.00)'], [builtInFormat(41), 1200, '1,200'],
    ['_-[$€-2]\\ * #,##0.00_-;\\-[$€-2]\\ * #,##0.00_-;_-[$€-2]\\ * "-"??_-;_-@_-', 1234.5, '€ 1,234.50'], ['_-* #,##0.00\\ "€"_-;\\-* #,##0.00\\ "€"_-', -7, '- 7.00 €'],
    // Parts: positive, negative, nothing, words
    ['0;-0;"none"', 0, 'none'], ['0;-0;"none";"said "@', 'yes', 'said yes'], ['0;-0;;@', 0, ''], [';;;', 5, ''], [';;;', 'secret', ''], ['0.0;(0.0)', -1.25, '(1.3)'], ['+0;-0;0', 5, '+5'], ['+0%;-0%', -0.12, '-12%'], ['"▲ "0.0%;"▼ "0.0%', -0.034, '▼ 3.4%'], ['0;', -5, ''], ['"Done"', 1, 'Done'], ['@', 12, '12'], ['@', 'as it is', 'as it is'],
    // Conditions and colours
    ['[>=1000000]0.0,,"M";[>=1000]0.0,"K";0', 2500000, '2.5M'], ['[>=1000000]0.0,,"M";[>=1000]0.0,"K";0', 2500, '2.5K'], ['[>=1000000]0.0,,"M";[>=1000]0.0,"K";0', 25, '25'], ['[<0]"loss "0;"gain "0', -3, 'loss 3'], ['[>100]"high";[<=100]"low"', 50, 'low'], ['[>=1000]#,##0,"K";0', -5, '-5'], ['[=1]"one";[=2]"two";0', 2, 'two'], ['[<=9999999]###-####;(###) ###-####', 5551234567, '(555) 123-4567'], ['[<=9999999]###-####;(###) ###-####', 5551234, '555-1234'],
    // Digits with words between them
    ['000-00-0000', 123456789, '123-45-6789'], ['(000) 000-0000', 5551234567, '(555) 123-4567'], ['0000 0000', 12345678, '1234 5678'], ['00":"00', 930, '09:30'], ['#"."##0', 1234, '1.234'],
    // Fractions
    ['# ?/?', 0.25, '1/4'], ['# ?/?', 1.5, '1 1/2'], ['# ??/??', 3.14159, '3 14/99'], ['# ?/?', 3.14159, '3 1/7'], ['# ?/?', 5, '5'], ['# ?/8', 2.375, '2 3/8'], ['# ??/16', 0.3125, '5/16'], ['# ?/?', -1.25, '-1 1/4'], ['?/?', 1.5, '3/2'], ['# ?/?', 0.99, '1'], ['# ???/???', 0.333333333, '1/3'], ['# ?/100', 0.07, '7/100'],
    // Scientific
    ['0.00E+00', 12345, '1.23E+04'], ['0.00E+00', 0.00012, '1.20E-04'], ['0E+0', 5000, '5E+3'], ['##0.0E+0', 12345, '12.3E+3'], ['##0.0E+0', 1234567, '1.2E+6'], ['0.00E-00', 12345, '1.23E04'], ['0.00E+00', 0, '0.00E+00'], ['0.0E+0', 9.99e9, '1.0E+10'], ['0.00E+00', -1500, '-1.50E+03']
  ];
  it.each(rows)('%s of %s is %s', (format, value, text) => expect(writeWith(format, value)).toBe(text));

  it('the colour a format asks for', () => {
    expect(numberFormat('#,##0;[Red]-#,##0').write(-5)).toEqual({ text: '-5', color: '#ff0000' });
    expect(numberFormat('#,##0;[Red]-#,##0').write(5)).toEqual({ text: '5' });
    expect(numberFormat('[Color10]0;[Color 3]0').write(-1).color).toBe('#ff0000');
    expect(numberFormat('[Blue]0;0;0;[Green]@').write('ok')).toEqual({ text: 'ok', color: '#00a000' });
  });
  it('the room of an accounting format is where the money ends', () => {
    expect(numberFormat(builtInFormat(44)).write(1234.5)).toEqual({ text: '$ 1,234.50', gap: 1 });
    expect(numberFormat(builtInFormat(44)).write(-3)).toMatchObject({ text: '$ (3.00)', gap: 1 });
  });
  it('a length of time, and the smallest difference a format shows', () => {
    expect(['[h]:mm', '[mm]:ss', 'h:mm', 'd/m/yyyy', '0.00'].map((f) => numberFormat(f).isLength)).toEqual([true, true, false, false, false]);
    expect(writeWith('[h]:mm', 1.260416666666667)).toBe('30:15');
    expect(['0', '0.00', '0%', '0.0%', '#,##0,', '0.0,,"M"', '#,##0.00;[Red](#,##0.00)', 'General', '# ?/?', '0.00E+00', 'h:mm'].map((f) => numberFormat(f).step)).toEqual([1, 0.01, 0.01, 0.001, 1000, 100000, 0.01, undefined, undefined, undefined, undefined]);
  });

  it('what kind of number a format is for', () => {
    expect(numberFormat('0.00%').isPercent).toBe(true);
    expect(numberFormat('"$"#,##0').money).toBe('$');
    expect(numberFormat('#,##0 [$€-407]').money).toBe('€');
    expect(numberFormat('#,##0.0 "kg"').money).toBeUndefined();
    for (const code of ['d-mmm-yy', 'yyyy\\-mm\\-dd', '[$-F800]dddd, mmmm dd, yyyy', 'hh:mm', '[h]:mm', 'mm:ss.0', builtInFormat(14)]) expect(numberFormat(code).isDate, code).toBe(true);
    for (const code of ['0.00', 'General', '#,##0 "days"', '"Day "0', '[Red]0', '0.00E+00', '@', '# ?/?', '#,##0 \\m\\²']) expect(numberFormat(code).isDate, code).toBe(false);
    expect(numberFormat('h:mm AM/PM').isTime).toBe(true);
    expect(numberFormat('d mmm h:mm').isTime).toBe(false);
  });
});

describe('days and times', () => {
  const rows: [format: string, value: number, text: string][] = [
    [builtInFormat(14), NYE, '12/31/2024'], ['d-mmm-yy', NYE, '31-Dec-24'], ['mmm-yy', NYE, 'Dec-24'], ['yyyy-mm-dd', NYE, '2024-12-31'], ['yyyy\\-mm\\-dd;@', NYE, '2024-12-31'], ['dddd, mmmm d, yyyy', NYE, 'Tuesday, December 31, 2024'], ['ddd', NYE, 'Tue'], ['mmmmm', NYE, 'D'],
    ['h:mm AM/PM', NYE, '2:05 PM'], ['hh:mm:ss', NYE, '14:05:09'], ['m/d/yyyy h:mm', NYE, '12/31/2024 14:05'], ['h:mm a/p', NYE, '2:05 p'], ['mm:ss', NYE, '05:09'], ['h "o\'clock"', NYE, "14 o'clock"], ['dd.mm.yyyy hh:mm', NYE, '31.12.2024 14:05'], ['yyyy"年"m"月"d"日"', NYE, '2024年12月31日'],
    ['[h]:mm:ss', 1.5, '36:00:00'], ['[mm]:ss', 0.0625, '90:00'], ['[h]:mm', -0.25, '-6:00'], ['[ss]', 0.001, '86'], ['mm:ss.0', 0.00055, '00:47.5'], ['h:mm:ss.000', 0.123456789, '2:57:46.667'], ['h:mm', 0, '0:00'], ['h:mm:ss', 0.99999999, '0:00:00'],
    ['[$-407]d. mmmm yyyy', NYE, '31. Dezember 2024'], ['[$-40C]d mmmm yyyy', NYE, '31 décembre 2024'], ['[$-419]mmmm', NYE, 'декабрь'],
    // The first calendar's own days
    ['yyyy-mm-dd', 1, '1900-01-01'], ['yyyy-mm-dd', 59, '1900-02-28'], ['yyyy-mm-dd', 60, '1900-02-29'], ['yyyy-mm-dd', 61, '1900-03-01'], ['ddd', 1, 'Sun'], ['yyyy-mm-dd', 45658, '2025-01-01'], ['yyyy-mm-dd', 2958465, '9999-12-31'], ['yyyy-mm-dd', -3, '-3']
  ];
  it.each(rows)('%s of %s is %s', (format, value, text) => expect(writeWith(format, value)).toBe(text));

  it('the other calendar, of old Mac files', () => {
    expect(writeWith('yyyy-mm-dd', 0, { date1904: true })).toBe('1904-01-01');
    expect(writeWith('yyyy-mm-dd', 45658 - 1462, { date1904: true })).toBe('2025-01-01');
    expect(writeWith('[h]:mm', 1.25, { date1904: true })).toBe('30:00');
  });
  it('the short date is written as the reader is used to', () => {
    expect(writeWith(builtInFormat(14), NYE, { locale: 'en-GB' })).toBe('31/12/2024');
    expect(writeWith(builtInFormat(14), NYE, { locale: 'de' })).toBe('31.12.2024');
    expect(writeWith('m/d/yyyy', NYE, { locale: 'de' })).toBe('12/31/2024');
    expect(writeWith(builtInFormat(14), NYE, { locale: 'not a language' })).toBe('12/31/2024');
  });
  it('there and back', () => {
    for (const day of [1, 59, 61, 366, 20000, 45658, 60000]) {
      const m = momentOf(day)!;
      expect(serialOf(m.year, m.month, m.day)).toBe(day);
    }
    expect(isoMoment(NYE)).toBe('2024-12-31 14:05:09');
    expect(isoMoment(45658)).toBe('2025-01-01');
    expect(isoMoment(0.5, false, true)).toBe('12:00');
    expect(isoMoment(-1)).toBeNull();
  });
});

describe('formats nobody should write', () => {
  it('end, and say something', () => {
    for (const code of ['"open', '[open', '\\', '_', '*', '[$', '[]', ';', ';;;;;;', '0.0.0', '////', 'E+', '%%%', '0'.repeat(5000), '#,'.repeat(3000), '[>x]0', '?'.repeat(900) + '/' + '?'.repeat(9)])
      for (const value of [0, -1.5, 12345.678, 1e300, 5e-324, 'words', true, null]) expect(typeof writeWith(code, value)).toBe('string');
    expect(plainNumber(Infinity)).toBe('Infinity');
  });
  it('are quick, however long the number', () => {
    const start = performance.now();
    for (let i = 0; i < 100_000; i += 1) writeWith('#,##0.00;[Red](#,##0.00)', i * 1.37 - 5000);
    expect(performance.now() - start).toBeLessThan(4000);
  });
});
