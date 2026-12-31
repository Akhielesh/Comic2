// Finding words in a file of data: in the names and in the values, in the order of the file. One hit for a value.
import { holds, JSON_KIND, nameOf, stepWords, wordsAt, type JsonTape } from '../../../packages/platform-read/src/json';
import type { FindHit } from '../../../services/reader/types';
import { fold, places, unfold } from '../flow/flowWords';

const AROUND = 40;
const SLICE_MS = 12;
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export async function* findJson(tape: JsonTape, words: string, { signal, matchCase = false }: { signal: AbortSignal; matchCase?: boolean }): AsyncGenerator<FindHit> {
  const needle = fold(words.trim(), matchCase).text;
  if (!needle) return;
  // The holders around the value being looked at, and how many of theirs went by: its address, without counting again.
  const around: number[] = [];
  const gone: number[] = [];
  const steps: string[] = [];
  let until = performance.now() + SLICE_MS;
  for (let i = 0; i < tape.count; i += 1) {
    while (around.length && tape.next[around[around.length - 1]] <= i) {
      around.pop();
      gone.pop();
      steps.pop();
    }
    const level = around.length;
    const index = level ? gone[level - 1]++ : 0;
    const name = nameOf(tape, i);
    const holder = holds(tape, i);
    const value = holder ? '' : wordsAt(tape, i);
    // The name first; what it is called and what it says are read as one line.
    const inName = name !== null && fold(name, matchCase).text.includes(needle);
    const text = inName ? (name as string) : value;
    const folded = inName || value ? fold(text, matchCase) : null;
    const first = folded ? places(folded.text, needle).next() : { done: true as const, value: undefined };
    const step = level ? stepWords(name, index, level === 1) : '';
    if (folded && !first.done) {
      const [from, to] = unfold(folded, first.value as number, (first.value as number) + needle.length, text.length);
      const before = text.slice(0, from);
      const path = steps.join('') + step;
      yield {
        id: `j${i}`,
        place: { in: 'path', path },
        before: before.length > AROUND ? `…${before.slice(-AROUND)}` : before || (inName || name === null ? '' : `${name}: `),
        match: text.slice(from, to),
        after: `${text.slice(to, to + AROUND * 2)}${inName && !holder ? `: ${tape.kind[i] === JSON_KIND.string ? wordsAt(tape, i, AROUND * 2) : value.slice(0, AROUND * 2)}` : ''}`,
        label: path || 'The whole file'
      };
      if (signal.aborted) return;
    }
    if (holder) {
      around.push(i);
      gone.push(0);
      steps.push(step);
    }
    if ((i & 255) === 0 && performance.now() > until) {
      await breathe();
      if (signal.aborted) return;
      until = performance.now() + SLICE_MS;
    }
  }
}
