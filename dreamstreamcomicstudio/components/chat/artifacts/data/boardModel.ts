// The parts of a live board as the card in the chat shows them: what each one follows and what it read first. Pure.
import type { FlightPhase, LiveBoardSeen, LiveBoardTile } from '../../../../apiTypes';
import type { IconName } from '../../../icons';
import { toolWords } from '../../turnStage';
import { formatPrice } from '../kit/format';
import { unitsOf } from '../../../../shared/weather/units';
import { formatDatum } from './figures';
import { readMetrics, type Metric } from './metricModel';

/** One icon for each live lookup, by its tool. */
export const LIVE_ICON: Record<string, IconName> = {
  get_weather: 'cloud', sky_tonight: 'telescope', get_stock: 'chart-line', compare_stocks: 'chart-line', build_portfolio: 'portfolio', get_ticker_tape: 'chart-line', crypto_price: 'bitcoin',
  get_news: 'newspaper', find_places: 'pin', show_map: 'map', get_directions: 'route', get_flight_status: 'plane', convert_currency: 'exchange', exchange_rate: 'exchange',
  calendar_agenda: 'calendar', email_inbox: 'mail'
};
/** The person's own calendar and mail: the server never reads them for a card. */
const OWN = new Set(['calendar_agenda', 'email_inbox']);
const FLIGHT: Partial<Record<FlightPhase, string>> = { scheduled: 'On time', active: 'In the air', landed: 'Landed', cancelled: 'Cancelled', diverted: 'Diverted' };

export interface BoardPart {
  id: string;
  name: string;
  icon: IconName;
  /** "$142.10", "18°, clear", "On time". */
  value?: string;
  move?: Metric;
  /** A headline, which reads as words and not as a figure. */
  story?: string;
  own: boolean;
}

const valueOf = (s: LiveBoardSeen, language: string | undefined): string | undefined => {
  if (s.price !== undefined) return s.currency ? formatPrice(s.price, s.currency) : formatDatum(s.price);
  if (s.tempC !== undefined) {
    const f = unitsOf(language).temp === 'F';
    return `${Math.round(f ? (s.tempC * 9) / 5 + 32 : s.tempC)}°${s.sky ? `, ${s.sky.toLowerCase()}` : ''}`;
  }
  if (s.rate !== undefined) return `${formatDatum(s.rate)}${s.currency ? ` ${s.currency}` : ''}`;
  if (s.status) return s.status === 'scheduled' && (s.delayMin ?? 0) >= 15 ? `${Math.round(s.delayMin!)} min late` : FLIGHT[s.status];
  return undefined;
};

export const partsOf = (tiles: readonly LiveBoardTile[], language = typeof navigator === 'undefined' ? undefined : navigator.language): BoardPart[] =>
  tiles.map((t, i) => {
    const seen = t.seen ?? {};
    const [move] = seen.changePct === undefined ? [] : readMetrics({ tiles: [{ label: t.label ?? '', value: '', deltaPercent: seen.changePct, goodWhen: 'up' }] });
    const value = valueOf(seen, language);
    return {
      id: `part:${i}`,
      name: t.label || toolWords(t.tool).name,
      icon: LIVE_ICON[t.tool] ?? 'refresh',
      ...(value ? { value } : {}),
      ...(move?.moved ? { move } : {}),
      ...(seen.story ? { story: seen.story } : {}),
      own: OWN.has(t.tool)
    };
  });

