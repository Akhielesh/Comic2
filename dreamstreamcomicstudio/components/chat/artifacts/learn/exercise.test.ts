import { beforeEach, describe, expect, it } from 'vitest';
import type { CodeExerciseTest } from '../../../../apiTypes';
import { indentEdit, newlineEdit, tokens } from './codeTokens';
import { compareRows, judge, lineDiff, loadExercise, readChecks, readError, sameValue, saveExercise, solvedWords, tablesOf, withChecks } from './exercise';

const MARK = '@@m@@';
/** As the worker does it: an async function, with the console listened to. */
const runJs = async (code: string, tests: CodeExerciseTest[]) => {
  const logs: { level: 'log'; text: string }[] = [];
  const fake = { log: (...a: unknown[]) => logs.push({ level: 'log', text: a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') }) };
  let error: string | undefined;
  try {
    await new Function('console', `"use strict"; return (async () => {${withChecks(code, 'javascript', tests, MARK)}\n})();`)(fake);
  } catch (e) {
    error = String((e as Error).stack);
  }
  const { run, readings } = readChecks({ logs, error }, MARK);
  return { run, results: judge(tests, readings, run.logs.map((l) => l.text).join('\n')) };
};

describe('checks', () => {
  it('read the names of the code, and say what they are instead', async () => {
    const { run, results } = await runJs('const a = [1, 2];\nconsole.log("hi", a.length); // done', [
      { say: 'Two', expr: 'a.length', equals: 2 },
      { say: 'Sum', expr: 'a.reduce((x, y) => x + y)', equals: 4 },
      { say: 'Made', expr: 'total', equals: 3 },
      { say: 'True', expr: 'a.includes(2)' },
      { say: 'Broken', expr: 'a.(' },
      { say: 'Greets', prints: 'hi  2' },
      { say: 'Set', expr: 'new Set(a)', equals: [1, 2] }
    ]);
    expect(results.map((r) => r.ok)).toEqual([true, false, false, true, false, true, true]);
    expect(results[1].why).toBe('It is 3, and should be 4.');
    expect(results[2].why).toBe('There is nothing called total yet.');
    // The marked line is not part of what the person printed.
    expect(run.logs.map((l) => l.text)).toEqual(['hi 2']);
  });
  it('say so when the code stopped first', async () => {
    const { run, results } = await runJs('null.x', [{ say: 'Two', expr: '1', equals: 1 }]);
    expect(results[0]).toMatchObject({ ok: false, why: 'The code stopped before this could be checked.' });
    expect(readError(run.error!).means).toContain('still empty');
  });
  it('compares values, not how they are written', () => {
    expect([sameValue(0.1 + 0.2, 0.3), sameValue({ a: 1, b: [2] }, { b: [2], a: 1 }), sameValue([1], [1, 2]), sameValue('1', 1), sameValue(null, {})]).toEqual([true, true, false, false, false]);
  });
});

describe('errors', () => {
  it('finds the line of the person’s own code and what it means', () => {
    const js = readError("ReferenceError: nmaes is not defined\n    at eval (eval at self.onmessage (blob:x), <anonymous>:7:13)");
    expect([js.text, js.line]).toEqual(['ReferenceError: nmaes is not defined', 5]);
    expect(js.means).toContain('Nothing is called nmaes');
    const py = readError('Traceback (most recent call last):\n  File "<exec>", line 3, in <module>\n  File "your code", line 4, in <module>\n  File "your code", line 2, in total\nZeroDivisionError: division by zero');
    expect(py).toEqual({ text: 'ZeroDivisionError: division by zero', line: 2, means: 'Something is divided by zero.' });
    expect(readError('no such column: Engineering').means).toContain('single quotes');
    expect(readError('something odd')).toEqual({ text: 'something odd', line: null, means: null });
  });
});

describe('rows', () => {
  const want = { columns: ['name', 'n'], rows: [['a', 2], ['b', 1], ['b', 1]] };
  it('right, in another order, too many, missing, other columns', () => {
    expect(compareRows({ columns: ['x', 'y'], rows: [['b', 1], ['a', 2], ['b', 1]] }, want).ok).toBe(true);
    expect(compareRows({ columns: ['x', 'y'], rows: [['b', 1], ['a', 2], ['b', 1]] }, want, true).say).toContain('another order');
    const v = compareRows({ columns: ['x', 'y'], rows: [['a', 2], ['b', 1], ['c', 0]] }, want);
    expect([v.ok, v.say, [...v.extra]]).toEqual([false, 'One row should not be there, and one row is missing.', [2]]);
    expect(compareRows({ columns: ['x', 'y'], rows: [] }, want).say).toBe('3 rows are missing.');
    expect(compareRows({ columns: ['x'], rows: [['a']] }, want).say).toBe('It has 1 column. The answer has 2: name, n.');
  });
  it('reads the tables an exercise makes', () => {
    expect(tablesOf('CREATE TABLE IF NOT EXISTS "orders" (id INTEGER PRIMARY KEY, price DECIMAL(10, 2) NOT NULL, FOREIGN KEY (id) REFERENCES x(id)); create table b(x);')).toEqual([
      { name: 'orders', columns: [{ name: 'id', type: 'integer' }, { name: 'price', type: 'decimal(10, 2)' }] },
      { name: 'b', columns: [{ name: 'x', type: '' }] }
    ]);
  });
});

describe('one’s own code beside a solution', () => {
  it('marks only what differs', () => {
    expect(lineDiff('a\nb\nc', 'a\n  x\nc\n').map((d) => `${d.from}:${d.text.trim()}`)).toEqual(['both:a', 'yours:b', 'solution:x', 'both:c']);
  });
});

describe('the editor', () => {
  it('colours without losing a letter', () => {
    for (const [code, lang] of [['const x = `a${1}`; // hé\n"open', 'javascript'], ['def f():\n    """doc\n    return 1_000 # n', 'python'], ["SELECT 'it''s' -- c\nFROM t", 'sql'], ['fn main() {}', 'other']] as const) {
      expect(tokens(code, lang).map((t) => t.text).join('')).toBe(code);
    }
    expect(tokens("select 'a'", 'sql').map((t) => t.kind)).toEqual(['key', 'plain', 'text']);
  });
  it('Tab moves lines in and out, Enter keeps the indentation', () => {
    expect(indentEdit('a\nb', 0, 3, false, '  ')).toEqual({ value: '  a\n  b', start: 2, end: 7 });
    expect(indentEdit('  a\n b', 3, 6, true, '  ').value).toBe('a\nb');
    expect(newlineEdit('if x:', 5, 5, 'python', '    ').value).toBe('if x:\n    ');
    const braces = newlineEdit('  f({})', 5, 5, 'javascript', '  ');
    expect([braces.value, braces.start]).toEqual(['  f({\n    \n  })', 10]);
  });
});

describe('what is kept', () => {
  beforeEach(() => window.localStorage.clear());
  it('comes back, and only the last forty are kept', () => {
    for (let i = 0; i < 45; i += 1) saveExercise(`e${i}`, { tries: 1, at: i + 1 });
    expect(loadExercise('e0')).toEqual({ tries: 0, at: 0 });
    expect(loadExercise('e44').tries).toBe(1);
    expect([solvedWords(1), solvedWords(8)]).toEqual(['Solved on the first try.', 'Solved after 8 tries.']);
  });
});
