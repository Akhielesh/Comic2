// What is marked, block by block. A block that is on the page listens for its own marks only, so a sentence read aloud or
// the next hit draws two paragraphs again and not the book.
import type { ReaderMark } from '../../../services/reader/types';
import type { FlowDoc, Stretch } from './flowDoc';

export interface MarkPiece {
  id: string;
  as: ReaderMark['as'];
  hue: number;
  from: number;
  to: number;
  /** The end of a mark that has a note: its sign stands here. */
  sign: boolean;
}
const NONE: readonly MarkPiece[] = [];
/** Highlights lie under what is looked for at the moment. */
const ORDER: Record<ReaderMark['as'], number> = { highlight: 0, shown: 1, hit: 2, 'current-hit': 3 };

const same = (a: readonly MarkPiece[], b: readonly MarkPiece[]): boolean =>
  a.length === b.length && a.every((p, i) => p.id === b[i].id && p.as === b[i].as && p.hue === b[i].hue && p.from === b[i].from && p.to === b[i].to && p.sign === b[i].sign);

export class FlowMarks {
  private pieces = new Map<string, readonly MarkPiece[]>();
  private readonly listeners = new Map<string, Set<() => void>>();
  /** Looking words up in a whole book is done once for each. */
  private found = new Map<string, Stretch[]>();

  constructor(private readonly doc: FlowDoc) {}

  readonly of = (block: string): readonly MarkPiece[] => this.pieces.get(block) ?? NONE;
  readonly listen = (block: string, on: () => void): (() => void) => {
    const set = this.listeners.get(block) ?? new Set();
    this.listeners.set(block, set.add(on));
    return () => {
      set.delete(on);
      if (!set.size) this.listeners.delete(block);
    };
  };

  /** Where a mark stands now. Empty when its words are no longer in the file. */
  stretches(id: string): readonly Stretch[] {
    return this.byId.get(id) ?? [];
  }
  private byId = new Map<string, Stretch[]>();

  set(marks: readonly ReaderMark[]): void {
    const next = new Map<string, MarkPiece[]>();
    const found = new Map<string, Stretch[]>();
    this.byId = new Map();
    for (const mark of marks) {
      const { text, from, before } = mark.passage;
      const key = `${JSON.stringify(from)}|${before ?? ''}|${text}`;
      const stretches = this.found.get(key) ?? this.doc.locate(mark.passage);
      found.set(key, stretches);
      this.byId.set(mark.id, stretches);
      stretches.forEach((s, i) => {
        const piece: MarkPiece = { id: mark.id, as: mark.as, hue: Math.min(7, Math.max(1, mark.hue ?? 3)), from: s.from, to: s.to, sign: Boolean(mark.noted) && i === stretches.length - 1 };
        const list = next.get(s.leaf.id);
        if (list) list.push(piece);
        else next.set(s.leaf.id, [piece]);
      });
    }
    this.found = found;
    const changed: string[] = [];
    for (const [block, list] of next) {
      list.sort((a, b) => ORDER[a.as] - ORDER[b.as] || a.from - b.from);
      const was = this.pieces.get(block);
      if (was && same(was, list)) next.set(block, was as MarkPiece[]);
      else changed.push(block);
    }
    for (const block of this.pieces.keys()) if (!next.has(block)) changed.push(block);
    this.pieces = next;
    for (const block of changed) for (const on of [...(this.listeners.get(block) ?? [])]) on();
  }
}

/** The marks of a stretch cut at every place one begins or ends. */
export const cutAt = (pieces: readonly MarkPiece[], from: number, to: number): { from: number; to: number; on: MarkPiece[] }[] => {
  const over = pieces.filter((p) => p.from < to && p.to > from);
  if (!over.length) return [{ from, to, on: [] }];
  const cuts = [...new Set([from, to, ...over.flatMap((p) => [p.from, p.to]).filter((n) => n > from && n < to)])].sort((a, b) => a - b);
  return cuts.slice(0, -1).map((start, i) => ({ from: start, to: cuts[i + 1], on: over.filter((p) => p.from <= start && p.to >= cuts[i + 1]) }));
};
