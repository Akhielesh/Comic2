// What changed, put in order: the big things first, each with how far it moved. Pure.
import type { ChangeItem, WhatsChangedArtifact } from '../../../../apiTypes';
import type { IconName } from '../../../icons';
import { percentText } from './figures';
import { readMetrics, type Metric } from './metricModel';

export type ChangeKind = NonNullable<ChangeItem['kind']>;
export const KIND: Record<ChangeKind, { icon: IconName; many: string }> = {
  price: { icon: 'chart-line', many: 'Prices' },
  news: { icon: 'newspaper', many: 'News' },
  event: { icon: 'calendar', many: 'Dates' },
  metric: { icon: 'gauge', many: 'Figures' },
  other: { icon: 'info', many: 'Other' }
};

export interface Changed extends ChangeItem {
  id: string;
  kind: ChangeKind;
  big: boolean;
  move: Metric | null;
}

/** "NVDA +4.2%: above its high" and a change of 4.2 say the same thing: the figure in the title is enough. */
const saidIn = (title: string, c: ChangeItem): boolean => {
  const n = c.deltaPercent ?? c.delta;
  if (n === undefined) return false;
  const bare = Math.abs(n).toString();
  return title.includes(bare) || title.includes(percentText(Math.abs(n)).replace('%', ''));
};

/** No side is taken: a price that fell is good news to one and bad news to another. */
export const readChanges = (data: WhatsChangedArtifact): Changed[] =>
  (data.changes ?? [])
    .filter((c) => c?.title?.trim())
    .map((c, i) => {
      const [move] = readMetrics({ tiles: [{ label: c.title, value: '', delta: c.delta, deltaPercent: c.deltaPercent, goodWhen: 'neutral' }] });
      return { ...c, id: `change:${i}`, kind: c.kind && KIND[c.kind] ? c.kind : 'other', big: (c.weight ?? 1) >= 3, move: move?.moved && !saidIn(c.title, c) ? move : null } satisfies Changed;
    })
    .sort((a, b) => (b.weight ?? 1) - (a.weight ?? 1));

export const byTime = (changes: readonly Changed[]): Changed[] => [...changes].sort((a, b) => (Date.parse(b.at ?? '') || 0) - (Date.parse(a.at ?? '') || 0));

export const countWords = (n: number, since?: string): string => `${n} ${n === 1 ? 'change' : 'changes'}${since ? ` ${since.trim().replace(/^Since\b/, 'since')}` : ''}`;
