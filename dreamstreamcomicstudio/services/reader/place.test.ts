// @vitest-environment node
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { DetectedKind } from '../../packages/platform-read/src/detect';
import { atToPassage, atToPlace, cellsToRange, columnIndex, columnName, comparePlaces, passageToAt, placeLabel, placeToAt, rangeToCells, samePlace } from './place';
import type { ReaderKind, ReaderPlace } from './types';

const PLACES: [string, ReaderPlace, string][] = [
  ['p:12', { in: 'page', page: 12 }, 'Page 12'],
  ['p:12:0.4', { in: 'page', page: 12, down: 0.4 }, 'Page 12'],
  ['p:1:1', { in: 'page', page: 1, down: 1 }, 'Page 1'],
  ['s:3', { in: 'slide', slide: 3 }, 'Slide 3'],
  ['x:Sheet1!B4:D9', { in: 'cells', sheet: 'Sheet1', range: 'B4:D9' }, 'Sheet1, B4 to D9'],
  ['x:Q1%20%26%20Q2%21%3A%25!A1', { in: 'cells', sheet: 'Q1 & Q2!:%', range: 'A1' }, 'Q1 & Q2!:%, A1'],
  ['x:%E5%A3%B2%E4%B8%8A!XFD1048576', { in: 'cells', sheet: '売上', range: 'XFD1048576' }, '売上, XFD1048576'],
  ['b:p42', { in: 'block', block: 'p42' }, ''],
  ['b:ch3-p7:120', { in: 'block', block: 'ch3-p7', offset: 120 }, ''],
  ['b:OEBPS/ch%3A1.xhtml#p%254:9', { in: 'block', block: 'OEBPS/ch:1.xhtml#p%4', offset: 9 }, ''],
  ['c:0', { in: 'words', offset: 0 }, ''],
  ['c:1200', { in: 'words', offset: 1200 }, ''],
  ['l:120', { in: 'line', line: 120 }, 'Line 120'],
  ['j:$.a["b:c!d"][3]', { in: 'path', path: '$.a["b:c!d"][3]' }, '$.a["b:c!d"][3]'],
  ['j:', { in: 'path', path: '' }, 'The whole file'],
  ['t:63.5', { in: 'time', seconds: 63.5 }, '1:03'],
  ['t:3785', { in: 'time', seconds: 3785 }, '1:03:05']
];

describe('places', () => {
  it.each(PLACES)('%s, there and back', (at, place, label) => {
    expect(placeToAt(place)).toBe(at);
    expect(atToPlace(at)).toEqual(place);
    expect(placeLabel(place)).toBe(label);
  });

  it('writes down no more than it needs', () => {
    expect(placeToAt({ in: 'page', page: 4, down: 0.123456 })).toBe('p:4:0.123');
    expect(placeToAt({ in: 'page', page: 4, down: 0 })).toBe('p:4');
    expect(placeToAt({ in: 'page', page: 4, down: 3 })).toBe('p:4:1');
    expect(placeToAt({ in: 'block', block: 'p1', offset: 0 })).toBe('b:p1');
    expect(placeToAt({ in: 'cells', sheet: 'a\ud800b', range: 'A1' })).toBe('x:ab!A1');
    expect(atToPlace('x:S!$b$4:$d$9')).toEqual({ in: 'cells', sheet: 'S', range: 'B4:D9' });
  });

  it('takes nothing for a place that is none', () => {
    for (const at of [null, undefined, '', 'p', 'p:', 'p:0', 'p:-1', 'p:1.5', 'p:1:2', 'p:1:0.5:9', 'p:x', 's:0', 's:1e9', 'x:Sheet1', 'x:!A1', 'x:Sheet1!4B', 'x:%E0%A4%A!A1', 'b:', 'b:p1:x', 'c:-1', 'l:0', 't:-1', 't:Infinity', 'z:1', 'epubcfi(/6/4!/4/2)', 'page 12']) {
      expect(atToPlace(at), String(at)).toBeNull();
    }
  });

  it('keeps with a highlight which of the same words it is and where it ends, and is still a place', () => {
    const kept: [string, Parameters<typeof passageToAt>[0]][] = [
      ['p:12:0.5~2', { from: { in: 'page', page: 12, down: 0.5 }, nth: 2 }],
      ['p:12:0.9-14', { from: { in: 'page', page: 12, down: 0.9 }, to: { in: 'page', page: 14 } }],
      ['s:3~4', { from: { in: 'slide', slide: 3 }, nth: 4 }],
      ['s:3-5', { from: { in: 'slide', slide: 3 }, to: { in: 'slide', slide: 5 } }],
      ['l:7~2', { from: { in: 'line', line: 7 }, nth: 2 }],
      ['p:12', { from: { in: 'page', page: 12 } }]
    ];
    for (const [at, passage] of kept) {
      expect(passageToAt(passage)).toBe(at);
      expect(atToPassage(at)).toEqual(passage);
      expect(atToPlace(at)).toEqual(passage.from);
    }
    expect(passageToAt({ from: { in: 'page', page: 2 }, to: { in: 'page', page: 2 }, nth: 1 })).toBe('p:2');
    expect(passageToAt({ from: { in: 'block', block: 'p1~2-3', offset: 4 }, nth: 3 })).toBe('b:p1~2-3:4');
    expect(atToPassage('b:p1~2-3:4')).toEqual({ from: { in: 'block', block: 'p1~2-3', offset: 4 } });
    expect(atToPassage('x:S!A1')).toEqual({ from: { in: 'cells', sheet: 'S', range: 'A1' } });
    expect(atToPassage('p:x~2')).toBeNull();
  });

  it('names a chapter as its reader does', () => {
    expect(placeLabel({ in: 'block', block: 'x' }, 'Chapter 3')).toBe('Chapter 3');
  });

  it('knows cells and columns', () => {
    for (const [i, name] of [[0, 'A'], [25, 'Z'], [26, 'AA'], [701, 'ZZ'], [702, 'AAA'], [16383, 'XFD']] as const) {
      expect(columnName(i)).toBe(name);
      expect(columnIndex(name)).toBe(i);
    }
    expect(rangeToCells('D9:B4')).toEqual({ row: 3, column: 1, lastRow: 8, lastColumn: 3 });
    expect(cellsToRange({ row: 3, column: 1, lastRow: 8, lastColumn: 3 })).toBe('B4:D9');
    expect(cellsToRange(rangeToCells('C3')!)).toBe('C3');
    expect(rangeToCells('A0')).toBeNull();
  });

  it('puts places in the order of the file', () => {
    const order = (a: string, b: string): number => Math.sign(comparePlaces(atToPlace(a)!, atToPlace(b)!));
    expect(order('p:2', 'p:10')).toBe(-1);
    expect(order('p:2:0.9', 'p:2:0.1')).toBe(1);
    expect(order('b:x:5', 'b:x:90')).toBe(-1);
    expect(order('x:S!B2', 'x:S!A3')).toBe(-1);
    expect(samePlace(atToPlace('p:3'), { in: 'page', page: 3, down: 0 })).toBe(true);
    expect(samePlace(null, atToPlace('p:3'))).toBe(false);
  });

  it('the kinds a file can be are the kinds a reader knows', () => {
    expectTypeOf<DetectedKind>().toEqualTypeOf<ReaderKind>();
  });
});
