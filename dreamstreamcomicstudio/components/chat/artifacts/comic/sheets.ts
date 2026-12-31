// A comic's pages as they stand. Its status holds counts and never which page is which (shared/comic/stage.ts), so the
// sheets stand in groups, the finished ones first, and the card says so.
import type { StageFacts } from '../../../../shared/comic/stage';

export type SheetState = 'drawn' | 'old' | 'now' | 'trouble' | 'planned' | 'open';
export interface SheetGroup {
  state: SheetState;
  count: number;
  words: string;
}
const some = (n: number | undefined): number => (typeof n === 'number' && n > 0 ? Math.floor(n) : 0);

export const sheetsOf = (facts: StageFacts): SheetGroup[] => {
  const pages = some(facts.pages);
  const counts: [SheetState, number, string][] = [
    ['drawn', some(facts.current), 'drawn'],
    ['old', some(facts.outOfDate), 'drawn, but the words changed since'],
    ['now', some(facts.drawing) + some(facts.redrawing), 'being drawn'],
    ['trouble', some(facts.failed) + some(facts.redrawFailed) + some(facts.withheld), 'did not come out'],
    ['planned', some(facts.planned) - some(facts.drawn) - some(facts.drawing) - some(facts.failed) - some(facts.withheld), 'planned']
  ];
  let left = pages;
  const out: SheetGroup[] = [];
  for (const [state, n, words] of counts) {
    const count = Math.max(0, Math.min(left, n));
    if (count) out.push({ state, count, words });
    left -= count;
  }
  if (left) out.push({ state: 'open', count: left, words: 'not planned yet' });
  return out;
};
/** How wide a sheet may be for them all to be seen at once. */
export const sheetWidth = (pages: number, small: boolean): number => (pages <= 12 ? (small ? 14 : 28) : pages <= 32 ? (small ? 10 : 20) : small ? 7 : 12);
