import type { CodeExerciseTest } from '../../../../apiTypes';
import type { JsRunResult } from '../../../../services/jsRunner';

// What an exercise says after a run: which checks hold, what the rows of a query lack, what an error means and on which
// line, and how one's own code differs from a solution.

// ── Checks ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What a check read, as the sandbox sends it back. */
export interface Reading {
  /** The value as JSON. Missing when it could not be read. */
  v?: unknown;
  /** Whether it counts as true in its own language. */
  t?: boolean;
  e?: string;
}
export interface CheckResult {
  say: string;
  ok: boolean;
  /** What went wrong, in words. */
  why?: string;
}

/** The code with its checks behind it. They read the code's own names and print one marked line. */
export const withChecks = (code: string, lang: 'javascript' | 'python', tests: readonly CodeExerciseTest[], mark: string): string => {
  const exprs = JSON.stringify(tests.map((t) => t.expr ?? 'null'));
  if (lang === 'javascript') {
    if (!tests.length) return code;
    return `${code}
;await (async (__m, __x) => { const __o = []; const __p = (k, v) => v instanceof Set ? [...v] : v instanceof Map ? Object.fromEntries(v) : typeof v === 'function' ? 'a function' : typeof v === 'bigint' ? Number(v) : v;
for (const __s of __x) { try { const v = await eval('(' + __s + ')'); __o.push({ v: v === undefined ? null : JSON.parse(JSON.stringify(v, __p) ?? 'null'), t: !!v }); } catch (e) { __o.push({ e: String((e && e.message) || e) }); } }
console.log(__m + JSON.stringify(__o)); })(${JSON.stringify(mark)}, ${exprs});`;
  }
  // A namespace of its own: a name from an earlier run must not make a check pass now.
  // Python here may wait at the top of a program (`await`), so the code is compiled to allow that and waited for.
  return `import ast as __a, inspect as __i, json as __j
__ns = {'__name__': '__main__'}
__run = eval(compile(${JSON.stringify(code)}, 'your code', 'exec', flags=__a.PyCF_ALLOW_TOP_LEVEL_AWAIT, dont_inherit=True), __ns)
if __i.iscoroutine(__run):
    await __run
def __check(names):
    out = []
    def plain(o):
        return sorted(o, key=str) if isinstance(o, (set, frozenset)) else list(o) if hasattr(o, '__iter__') else str(o)
    for text in names:
        try:
            v = eval(text, __ns)
            out.append({'v': __j.loads(__j.dumps(v, default=plain)), 't': bool(v)})
        except Exception as e:
            out.append({'e': type(e).__name__ + ': ' + str(e)})
    print(${JSON.stringify(mark)} + __j.dumps(out))
${tests.length ? `__check(${exprs})` : ''}`;
};

/** Takes the marked line out of what was printed. */
export const readChecks = (run: JsRunResult, mark: string): { run: JsRunResult; readings: Reading[] | null } => {
  let readings: Reading[] | null = null;
  const logs = run.logs.flatMap((l) => {
    const at = l.text.indexOf(mark);
    if (at < 0) return [l];
    try {
      readings = JSON.parse(l.text.slice(at + mark.length)) as Reading[];
    } catch {
      readings = null;
    }
    return at > 0 && l.text.slice(0, at).trim() ? [{ ...l, text: l.text.slice(0, at) }] : [];
  });
  return { run: { ...run, logs }, readings };
};

/** The same value, whatever the order of an object's names. Numbers may differ by a rounding error. */
export const sameValue = (a: unknown, b: unknown): boolean => {
  if (typeof a === 'number' && typeof b === 'number') return a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameValue(x, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
    const keys = Object.keys(x);
    return keys.length === Object.keys(y).length && keys.every((k) => k in y && sameValue(x[k], y[k]));
  }
  return a === b;
};
const show = (v: unknown): string => {
  const s = JSON.stringify(v) ?? 'nothing';
  return s === 'null' ? 'nothing' : s.length > 90 ? `${s.slice(0, 88)}…` : s;
};
export const judge = (tests: readonly CodeExerciseTest[], readings: readonly Reading[] | null, printed: string): CheckResult[] => {
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
  return tests.map((t, i): CheckResult => {
    if (t.prints !== undefined && !t.expr) {
      const ok = flat(printed).includes(flat(t.prints));
      return { say: t.say, ok, why: ok ? undefined : printed.trim() ? `It should print “${t.prints}”.` : `Nothing was printed. It should print “${t.prints}”.` };
    }
    const r = readings?.[i];
    if (!r) return { say: t.say, ok: false, why: 'The code stopped before this could be checked.' };
    if (r.e) {
      const name = /(?:name '([^']+)' is not defined|([\w$]+) is not defined)/.exec(r.e);
      return { say: t.say, ok: false, why: name ? `There is nothing called ${name[1] ?? name[2]} yet.` : r.e };
    }
    if (!('equals' in t)) return { say: t.say, ok: !!r.t, why: r.t ? undefined : typeof r.v === 'boolean' || r.v === null ? undefined : `It is ${show(r.v)}.` };
    const ok = sameValue(r.v, t.equals);
    return { say: t.say, ok, why: ok ? undefined : `It is ${show(r.v)}, and should be ${show(t.equals)}.` };
  });
};

// ── Errors ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ErrorWords {
  /** The language's own words, on one line. */
  text: string;
  line: number | null;
  /** What it usually means. */
  means: string | null;
}
const MEANS: ReadonlyArray<readonly [RegExp, (m: RegExpExecArray) => string]> = [
  [/Timed out/, () => 'It did not come to an end. Look at what stops the loop.'],
  [/(?:NameError: name '([^']+)'|ReferenceError: (?:Can't find variable: )?([\w$]+))/, (m) => `Nothing is called ${m[1] ?? m[2]} at that point. Check how it is spelled and that it is made further up.`],
  [/IndentationError|TabError/, () => 'The spaces at the start of a line do not line up with the lines around it.'],
  [/SyntaxError/, () => 'It could not be read. Look for a missing bracket, quote or comma, often just before that place.'],
  [/TypeError:.*is not a function/, () => 'Something that is not a function is called with brackets.'],
  [/TypeError: (?:Cannot read propert|undefined is not an object|null is not an object)/, () => 'Something is still empty there, and the code asks for a part of it.'],
  [/TypeError: Assignment to constant/, () => 'A const cannot get a new value. Use let when it has to change.'],
  [/TypeError: unsupported operand|TypeError: can only concatenate/, () => 'Two kinds of value are put together that do not mix, such as a word and a number.'],
  [/IndexError/, () => 'It asks for a place in the list that is not there. The first place is 0.'],
  [/KeyError: (.+)/, (m) => `The dictionary has no entry ${m[1]}.`],
  [/ZeroDivisionError/, () => 'Something is divided by zero.'],
  [/no such column: (\S+)/, (m) => `None of the tables you use has a column ${m[1]}. Words need single quotes, as in 'text'.`],
  [/no such table: (\S+)/, (m) => `There is no table ${m[1]}. The tables you can use are listed above.`],
  [/ambiguous column name: (\S+)/, (m) => `More than one table has a column ${m[1]}. Say which one, as in table.${m[1]}.`],
  [/misuse of aggregate/, () => 'A sum or a count cannot be used in WHERE. HAVING, after GROUP BY, can.'],
  [/near "([^"]*)": syntax error/, (m) => `It could not be read at ${m[1] || 'that point'}. The slip is often just before it.`],
  [/incomplete input/, () => 'It stops too early. Something is still open or missing at the end.']
];
export const readError = (raw: string): ErrorWords => {
  const rows = raw.trim().split('\n').map((r) => r.trim()).filter(Boolean);
  const python = /Traceback|File "/.test(raw);
  // Python says what went wrong at the end, JavaScript at the start.
  const text = (python ? rows[rows.length - 1] : rows[0]) ?? 'Something went wrong.';
  const py = [...raw.matchAll(/File "(?:your code|<exec>)", line (\d+)/g)].pop();
  // The sandbox puts two lines in front of the first line of the code.
  const js = /(?:<anonymous>|Function):(\d+):\d+/.exec(raw);
  const line = py ? Number(py[1]) : js && !python ? Number(js[1]) - 2 : null;
  const hit = MEANS.map(([re, say]) => ({ m: re.exec(text) ?? re.exec(raw), say })).find((x) => x.m);
  return { text, line: line && line > 0 ? line : null, means: hit ? hit.say(hit.m!) : null };
};

// ── Rows of a query ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface Rows {
  columns: string[];
  rows: unknown[][];
}
export interface RowsVerdict {
  ok: boolean;
  say: string;
  /** Rows of the try that are not in the answer, by their place. */
  extra: ReadonlySet<number>;
}
const cellKey = (v: unknown): string => (typeof v === 'number' ? String(Number(v.toPrecision(12))) : v === null ? '\u0000' : String(v));
const rows = (n: number): string => (n === 1 ? 'One row' : `${n} rows`);
/** How the rows of a try stand to the rows of the answer. Names of columns do not count, how many there are does. */
export const compareRows = (got: Rows, want: Rows, ordered = false): RowsVerdict => {
  const none = new Set<number>();
  if (got.columns.length !== want.columns.length) return { ok: false, extra: none, say: got.rows.length ? `It has ${got.columns.length} column${got.columns.length === 1 ? '' : 's'}. The answer has ${want.columns.length}: ${want.columns.join(', ')}.` : 'No rows came back.' };
  const key = (r: readonly unknown[]) => r.map(cellKey).join('\u0001');
  const left = new Map<string, number>();
  for (const r of want.rows) left.set(key(r), (left.get(key(r)) ?? 0) + 1);
  const extra = new Set<number>();
  got.rows.forEach((r, i) => {
    const n = left.get(key(r)) ?? 0;
    if (n) left.set(key(r), n - 1);
    else extra.add(i);
  });
  const missing = [...left.values()].reduce((a, n) => a + n, 0);
  if (!extra.size && !missing) {
    if (ordered && got.rows.some((r, i) => key(r) !== key(want.rows[i]))) return { ok: false, extra, say: 'These are the right rows, in another order than the task asks for.' };
    return { ok: true, extra, say: want.rows.length === 1 ? 'That is the right row.' : 'These are the right rows.' };
  }
  const parts = [extra.size ? `${rows(extra.size)} should not be there` : '', missing ? `${extra.size ? rows(missing).toLowerCase() : rows(missing)} ${missing === 1 ? 'is' : 'are'} missing` : ''].filter(Boolean);
  return { ok: false, extra, say: `${parts.join(', and ')}.` };
};

export interface TableInfo {
  name: string;
  columns: { name: string; type: string }[];
}
/** The tables an exercise makes, from its own CREATE TABLE lines. */
export const tablesOf = (schema: string): TableInfo[] =>
  [...schema.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?["'`[]?([\w$]+)["'`\]]?\s*\(((?:[^()]|\([^()]*\))*)\)/gi)].map((m) => ({
    name: m[1],
    columns: m[2].split(/,(?![^(]*\))/).map((c) => c.trim()).filter((c) => c && !/^(primary|foreign|unique|check|constraint)\b/i.test(c)).map((c) => {
      const [, name, type = ''] = /^(\S+)\s*(\w+(?:\s*\([^)]*\))?)?/.exec(c.replace(/["'`[\]]/g, '')) ?? ['', c];
      return { name, type: type.toLowerCase() };
    })
  }));

// ── One's own code beside a solution ─────────────────────────────────────────────────────────────────────────────────

export interface DiffLine {
  text: string;
  from: 'both' | 'yours' | 'solution';
}
export const lineDiff = (mine: string, theirs: string): DiffLine[] => {
  const [a, b] = [mine, theirs].map((s) => s.replace(/\s+$/, '').split('\n'));
  const same = (x: string, y: string) => x.trim() === y.trim();
  const best = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) best[i][j] = same(a[i], b[j]) ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1]);
  const out: DiffLine[] = [];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && same(a[i], b[j])) {
      out.push({ text: b[j], from: 'both' });
      i += 1;
      j += 1;
    } else if (i < a.length && (j >= b.length || best[i + 1][j] >= best[i][j + 1])) {
      out.push({ text: a[i], from: 'yours' });
      i += 1;
    } else {
      out.push({ text: b[j], from: 'solution' });
      j += 1;
    }
  }
  return out;
};

// ── What is kept between visits ──────────────────────────────────────────────────────────────────────────────────────

export interface ExerciseMemory {
  code?: string;
  tries: number;
  /** The try it was solved on. */
  solvedOn?: number;
  at: number;
}
const KEY = 'ds.exercises.v1';
const MOST = 40;
const all = (): Record<string, ExerciseMemory> => {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, ExerciseMemory>) : {};
  } catch {
    return {};
  }
};
export const exerciseId = (parts: readonly (string | undefined)[]): string => {
  let h = 5381;
  for (const c of parts.join('|')) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0;
  return h.toString(36);
};
export const loadExercise = (id: string): ExerciseMemory => {
  const m = all()[id];
  return m && typeof m.tries === 'number' ? m : { tries: 0, at: 0 };
};
export const saveExercise = (id: string, m: ExerciseMemory): void => {
  try {
    const kept = Object.entries({ ...all(), [id]: m }).sort((a, b) => b[1].at - a[1].at).slice(0, MOST);
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Private mode: it is kept only as long as the page.
  }
};
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth'];
export const solvedWords = (on: number): string => (on <= ORDINAL.length ? `Solved on the ${ORDINAL[on - 1]} try.` : `Solved after ${on} tries.`);
