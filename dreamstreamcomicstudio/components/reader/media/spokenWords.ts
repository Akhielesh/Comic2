// The captions as one text: what was said, line under line, with the moment of each letter. Find, highlights and asking
// about a passage all work on it.
import type { FindHit, ReaderPassage, ReaderPlace } from '../../../services/reader/types';
import { cueAt, clock, type Cue } from './captions';

const AROUND = 64;
/** For "this part": a little of what was just said, and what comes next. */
const [BEFORE_S, AFTER_S] = [30, 150];

const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export class SpokenWords {
  readonly text: string;
  /** Where each line begins in the text. */
  readonly starts: number[] = [];

  constructor(readonly cues: readonly Cue[]) {
    let at = 0;
    for (const cue of cues) {
      this.starts.push(at);
      at += cue.text.length + 1;
    }
    this.text = cues.map((c) => c.text).join('\n');
  }

  /** The line a letter is in. */
  lineOf(letter: number): number {
    let [low, high] = [0, this.starts.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.starts[middle] <= letter) low = middle + 1;
      else high = middle;
    }
    return Math.max(0, low - 1);
  }

  placeOf(letter: number): ReaderPlace {
    return { in: 'time', seconds: this.cues[this.lineOf(letter)]?.from ?? 0 };
  }

  passage(from: number, to: number): ReaderPassage | null {
    let [a, b] = [from, to];
    while (a < b && /\s/.test(this.text[a])) a += 1;
    while (b > a && /\s/.test(this.text[b - 1])) b -= 1;
    if (a >= b) return null;
    const [first, last] = [this.cues[this.lineOf(a)], this.cues[this.lineOf(b - 1)]];
    return {
      text: this.text.slice(a, b),
      from: { in: 'time', seconds: first.from },
      to: { in: 'time', seconds: last.to },
      before: this.text.slice(Math.max(0, a - AROUND), a),
      after: this.text.slice(b, b + AROUND),
      label: first === last ? clock(first.from) : `${clock(first.from)} to ${clock(last.to)}`
    };
  }

  /** Where a passage stands: the same words nearest to its moment. */
  locate(passage: Pick<ReaderPassage, 'text' | 'from'>): readonly [number, number] | null {
    const words = passage.text.trim();
    if (!words || !this.cues.length) return null;
    const near = passage.from.in === 'time' ? (this.starts[Math.max(0, cueAt(this.cues, passage.from.seconds))] ?? 0) : 0;
    const after = this.text.indexOf(words, near);
    const at = after >= 0 ? after : this.text.indexOf(words);
    return at < 0 ? null : [at, at + words.length];
  }

  async *find(query: string, how: { signal: AbortSignal; matchCase?: boolean }): AsyncGenerator<FindHit> {
    const words = query.trim();
    if (!words) return;
    let n = 0;
    for (let i = 0; i < this.cues.length; i += 1) {
      if (i % 500 === 499) await new Promise((next) => setTimeout(next, 0));
      how.signal.throwIfAborted();
      const { text, from } = this.cues[i];
      const folded = how.matchCase ? text : fold(text);
      // A letter that folds to more or fewer than it was would shift what is marked: then the line is searched as it is.
      const same = folded.length === text.length;
      const [line, wanted] = same ? [folded, how.matchCase ? words : fold(words)] : [text.toLowerCase(), words.toLowerCase()];
      for (let at = line.indexOf(wanted); at >= 0; at = line.indexOf(wanted, at + wanted.length)) {
        const letter = this.starts[i] + at;
        yield {
          id: `said-${(n += 1)}`,
          place: { in: 'time', seconds: from },
          before: this.text.slice(Math.max(0, letter - AROUND), letter),
          match: this.text.slice(letter, letter + wanted.length),
          after: this.text.slice(letter + wanted.length, letter + wanted.length + AROUND),
          label: clock(from)
        };
      }
    }
  }

  /** What is being said around a moment. */
  around(at: number): string {
    return this.cues.filter((c) => c.to > at - BEFORE_S && c.from < at + AFTER_S).map((c) => c.text).join('\n');
  }
}
