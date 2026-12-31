// @vitest-environment node
// The pieces of streamed tool calls, as services really send them.
import { describe, expect, it } from 'vitest';
import { createToolCallStream, withCallIds } from './toolCallStream.js';

type Piece = Parameters<ReturnType<typeof createToolCallStream>['piece']>[0];
const join = (...pieces: Piece[]) => {
  const stream = createToolCallStream();
  pieces.forEach((p) => stream.piece(p));
  return stream.calls();
};

describe('createToolCallStream', () => {
  it('joins the pieces of each call by index, whatever order they come in', () => {
    expect(
      join(
        { index: 0, id: 'a', function: { name: 'get_weather', arguments: '{"place":' } },
        { index: 1, id: 'b', function: { name: 'get_news', arguments: '{"query":' } },
        { index: 0, function: { arguments: '"Lisbon"}' } },
        { index: 1, function: { arguments: '"reef"}' } }
      )
    ).toEqual([
      { id: 'a', name: 'get_weather', arguments: '{"place":"Lisbon"}' },
      { id: 'b', name: 'get_news', arguments: '{"query":"reef"}' }
    ]);
  });
  it('without an index, two calls stay two calls and a split one still joins', () => {
    expect(
      join(
        { id: 'a', function: { name: 'run_python', arguments: '{"code":"print(1)"}' } },
        { id: 'b', function: { name: 'run_python', arguments: '{"code":' } },
        { function: { arguments: '"print(2)"}' } }
      )?.map((c) => c.arguments)
    ).toEqual(['{"code":"print(1)"}', '{"code":"print(2)"}']);
  });
  it('the same index for every call: a new id with a name is a new call', () => {
    expect(
      join(
        { index: 0, id: 'a', function: { name: 'x', arguments: '{}' } },
        { index: 0, id: 'b', function: { name: 'y', arguments: '{"n":' } },
        { index: 0, function: { arguments: '1}' } }
      )
    ).toEqual([
      { id: 'a', name: 'x', arguments: '{}' },
      { id: 'b', name: 'y', arguments: '{"n":1}' }
    ]);
  });
  it('the same id repeated with every piece is one call', () => {
    expect(join({ index: 0, id: 'a', function: { name: 'x', arguments: '{"a"' } }, { index: 0, id: 'a', function: { name: 'x', arguments: ':1}' } })).toEqual([
      { id: 'a', name: 'x', arguments: '{"a":1}' }
    ]);
  });
  it('two calls of one tool without ids get different ids, so each finds its own result', () => {
    const ids = join({ function: { name: 'x', arguments: '{}' } }, { function: { name: 'x', arguments: '{}' } })!.map((c) => c.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids.every(Boolean)).toBe(true);
  });
  it('nothing named is no call', () => {
    expect(join({ index: 0, function: { arguments: '{}' } })).toBeUndefined();
  });
});

it('withCallIds keeps good ids and replaces missing and repeated ones', () => {
  const call = (id: string) => ({ id, name: 'x', arguments: '{}' });
  expect(withCallIds([call('a'), call(''), call('a')], 'call_2').map((c) => c.id)).toEqual(['a', 'call_2_1_x', 'call_2_2_x']);
});
