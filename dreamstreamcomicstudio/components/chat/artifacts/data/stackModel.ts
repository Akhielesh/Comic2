// Several live cards in one: what each is about and what it says now, read from the cards themselves.
import type { ChartArtifact, ChatArtifact } from '../../../../apiTypes';
import { summarizeTile } from '../../../../shared/board/summarize';
import type { IconName } from '../../../icons';
import { toolWords } from '../../turnStage';
import { LIVE_ICON } from './boardModel';
import { readChart, tellChart } from './chart/model';
import { TOOL_ICON } from './workModel';

export interface StackLine {
  name: string;
  icon: IconName;
  /** "$142.10, up 2.3%", or nothing when the card has no one thing to say. */
  says?: string;
}

const CARD_ICON: Record<string, IconName> = { chart: 'chart-bar', metric_board: 'chart-bar', data_table: 'table', document: 'note', map: 'map', video_results: 'film', image_results: 'image' };

const textOf = (data: unknown, ...keys: string[]): string | undefined => {
  const d = (data ?? {}) as Record<string, unknown>;
  for (const key of keys) if (typeof d[key] === 'string' && (d[key] as string).trim()) return (d[key] as string).trim();
  return undefined;
};

/** A chart says its first true sentence: "Highest: Tue, 8,100". */
const chartSays = (data: ChartArtifact): string | undefined => {
  const chart = readChart(data, ['']);
  return chart ? tellChart(chart).split(/\.\s+(?=\p{Lu})|\.$/u)[0] || undefined : undefined;
};

export const lineOf = (item: ChatArtifact, label: string | undefined, now: Date): StackLine => {
  const tool = item.origin?.tool ?? '';
  const words = toolWords(tool || item.type);
  const said = summarizeTile({ tool, args: item.origin?.args ?? {}, label: '' }, { type: item.type, data: item.data }, now);
  const says = said.headline || (item.type === 'chart' ? chartSays(item.data as ChartArtifact) : undefined);
  return {
    name: label?.trim() || said.subject || textOf(item.data, 'title', 'name', 'location', 'label') || words.name,
    icon: LIVE_ICON[tool] ?? CARD_ICON[item.type] ?? (words.icon === 'tool' ? 'dashboard' : TOOL_ICON[words.icon]),
    ...(says ? { says } : {})
  };
};
