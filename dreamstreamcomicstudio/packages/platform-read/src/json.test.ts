// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { BookCells } from './cells';
import { fieldsOf, holdersOf, jsonTable, JSON_KIND, nameOf, nodeAt, nodeAtText, pathOf, prettyOf, readJson, tableFields, wordsAt, type JsonTape } from './json';

const tapeOf = (text: string, lines = false): JsonTape => {
  const read = readJson(text, undefined, lines);
  if (!read.tape) throw new Error(read.fault.say);
  return read.tape;
};
const TRIP = '{"title":"Trip","days":[{"city":"Porto","cost":12.50},{"city":"Braga","cost":7,"note":"rain"}],"a.b":{"":null},"big":12345678901234567890,"esc":"a\\u00e9\\n\\"x\\""}';

describe('JSON as a list of values', () => {
  it('holds each value with where it lies', () => {
    const t = tapeOf(TRIP);
    expect([t.count, t.size[0], t.kind[0]]).toEqual([14, 5, JSON_KIND.object]);
    expect(wordsAt(t, nodeAt(t, 'days[1].city') ?? -1)).toBe('Braga');
    expect(wordsAt(t, nodeAt(t, 'esc') ?? -1)).toBe('aé\n"x"');
  });

  it('keeps numbers as they are written', () => {
    const t = tapeOf(TRIP);
    expect([wordsAt(t, nodeAt(t, 'days[0].cost') ?? -1), wordsAt(t, nodeAt(t, 'big') ?? -1)]).toEqual(['12.50', '12345678901234567890']);
  });

  it('gives every value an address that leads back to it', () => {
    const t = tapeOf(TRIP);
    const paths = Array.from({ length: t.count }, (_, i) => pathOf(t, i));
    expect(paths.slice(0, 6)).toEqual(['', 'title', 'days', 'days[0]', 'days[0].city', 'days[0].cost']);
    expect(paths).toContain('["a.b"][""]');
    paths.forEach((p, i) => expect(nodeAt(t, p)).toBe(i));
    expect(nodeAt(t, '$.days[0]')).toBe(3);
    expect(nodeAt(t, 'days[9]')).toBeNull();
    expect(nodeAt(t, 'constructor')).toBeNull();
  });

  it('knows what holds a value, and which value stands at a place in the text', () => {
    const t = tapeOf(TRIP);
    const city = nodeAt(t, 'days[1].city') ?? -1;
    expect(holdersOf(t, city).map((i) => pathOf(t, i))).toEqual(['', 'days', 'days[1]']);
    expect(nodeAtText(t, TRIP.indexOf('Braga'))).toBe(city);
    expect(nodeAtText(t, TRIP.indexOf('"note"') + 2)).toBe(nodeAt(t, 'days[1].note'));
    expect(nameOf(t, city)).toBe('city');
  });

  it('writes a value out again, one line for each, without changing it', () => {
    const t = tapeOf(TRIP);
    expect(prettyOf(t, nodeAt(t, 'days') ?? -1)).toBe('[\n  {\n    "city": "Porto",\n    "cost": 12.50\n  },\n  {\n    "city": "Braga",\n    "cost": 7,\n    "note": "rain"\n  }\n]');
    expect(prettyOf(t, nodeAt(t, 'days[0]') ?? -1, Infinity, true)).toBe('{"city": "Porto", "cost": 12.50}');
    expect(JSON.parse(prettyOf(t, 0))).toEqual(JSON.parse(TRIP));
    expect(prettyOf(t, 0, 40).length).toBeLessThan(60);
    expect(prettyOf(tapeOf('{"a":[],"b":{}}'), 0)).toBe('{\n  "a": [],\n  "b": {}\n}');
  });
});

describe('JSON that is not quite right', () => {
  it.each([
    ['{\n  "a": 1\n  "b": 2\n}', 3, 3],
    ['[1, 2, 3,]', 1, 10],
    ['{"a": tru}', 1, 7],
    ["{'a': 1}", 1, 2],
    ['{"a": 1', 1, 1],
    ['{"a": 1} x', 1, 10],
    ['{"a": "one\ntwo"}', 1, 7],
    ['{"a": 01}', 1, 7]
  ])('says where %j goes wrong, in a sentence', (text, line, column) => {
    const read = readJson(text);
    expect(read.tape).toBeUndefined();
    expect(read.fault).toMatchObject({ line });
    expect(Math.abs((read.fault?.column ?? 0) - column)).toBeLessThanOrEqual(2);
    expect(read.fault?.say).toMatch(/^[A-Z][^!\u2014]*\.$/);
  });

  it('refuses lists inside lists without an end', () => {
    expect(() => readJson('['.repeat(200_000) + ']'.repeat(200_000))).toThrow(expect.objectContaining({ code: 'unsafe' }));
    expect(readJson('['.repeat(200) + ']'.repeat(200)).tape?.count).toBe(200);
  });

  it('stops at its limit and says so', () => {
    const { tape } = readJson(`[${Array.from({ length: 1000 }, (_, i) => i).join(',')}]`, 100);
    expect(tape?.cut).toBe(true);
    expect(tape?.count).toBeLessThanOrEqual(101);
  });

  it('reads one value on each line, and shows a line that is none as it is', () => {
    const t = tapeOf('{"a":1}\n\nnot json\n{"a":2}\n', true);
    expect([t.size[0], wordsAt(t, nodeAt(t, '[1]') ?? -1), t.kind[nodeAt(t, '[1]') ?? 0]]).toEqual([3, 'not json', JSON_KIND.broken]);
    expect(wordsAt(t, nodeAt(t, '[2].a') ?? -1)).toBe('2');
    // A file that only looks like one value is still found to be lines.
    expect(readJson('{"a":1}\n{"a":2}\n').tape?.lines).toBeTruthy();
  });
});

describe('a list of alike objects as a table', () => {
  const sheetOf = (t: JsonTape, node: number): BookCells => {
    const book = new BookCells();
    jsonTable(t, node, 'days', (p) => book.take(p));
    return book;
  };

  it('is offered for objects, not for a list of numbers', () => {
    const t = tapeOf(TRIP);
    expect(tableFields(t, nodeAt(t, 'days') ?? -1)).toEqual(['city', 'cost', 'note']);
    const numbers = tapeOf('[1,2,3]');
    expect(tableFields(numbers, 0)).toBeNull();
    expect(tableFields(t, 0)).toBeNull();
  });

  it('puts each name in a column, objects inside it as columns of their own', () => {
    const t = tapeOf('[{"id":1,"at":{"city":"Porto","zip":"4000"},"ok":true},{"id":2,"at":{"city":"Braga"},"tags":["a","b"]}]');
    const [s] = sheetOf(t, 0).sheets;
    const grid = Array.from({ length: s.rows }, (_, r) => Array.from({ length: s.columns }, (_c, c) => s.cell(r, c)?.shown ?? ''));
    expect(grid[0]).toEqual(expect.arrayContaining(['id', 'at.city', 'at.zip', 'ok', 'tags']));
    const by = (r: number, name: string): string => grid[r][grid[0].indexOf(name)];
    expect([by(1, 'id'), by(1, 'at.city'), by(1, 'at.zip'), by(1, 'ok')]).toEqual(['1', 'Porto', '4000', 'true']);
    expect([by(2, 'at.zip'), by(2, 'tags')]).toEqual(['', '["a", "b"]']);
    expect([...fieldsOf(t, nodeAt(t, '[0]') ?? -1)].map(([name, , path]) => [name, path])).toContainEqual(['at.city', '.at.city']);
  });
});
