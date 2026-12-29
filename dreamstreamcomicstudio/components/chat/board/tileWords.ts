// What a tile is called, which icon it carries, and what the board says while it loads.
import { BookOpen, Briefcase, CalendarDays, ChefHat, ListChecks, Mail, Map as MapIcon, NotebookPen, Pin, Wallet, LayoutGrid, type LucideIcon } from 'lucide-react';
import type { BoardTile } from '../../../shared/board/types';
import { PINNED_TILE } from '../../../services/customDashboards';
import { TOOL_LABELS, WIDGET_BY_TOOL } from '../widgetCatalog';

type T = Pick<BoardTile, 'tool' | 'args' | 'label'>;

const PERSONAL: Record<string, { name: string; icon: LucideIcon }> = {
  my_money: { name: 'My money', icon: Wallet },
  my_trip: { name: 'My trip', icon: MapIcon },
  my_holdings: { name: 'My holdings', icon: Briefcase },
  my_kitchen: { name: 'My kitchen', icon: ChefHat },
  my_study: { name: 'My study', icon: BookOpen },
  my_habits: { name: 'My habits', icon: ListChecks },
  my_pad: { name: 'My notes', icon: NotebookPen },
  important_mail: { name: 'Important mail', icon: Mail },
  calendar_agenda: { name: 'Calendar', icon: CalendarDays },
  [PINNED_TILE]: { name: 'Pinned card', icon: Pin }
};

export const tileIcon = (tool: string): LucideIcon => WIDGET_BY_TOOL[tool]?.icon ?? PERSONAL[tool]?.icon ?? LayoutGrid;
export const kindName = (tool: string): string => TOOL_LABELS[tool] ?? PERSONAL[tool]?.name ?? 'Card';
export const tileName = (tile: T): string => tile.label || kindName(tile.tool);

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');

/** Named, so a wait says what is coming: "Getting the forecast for Lisbon". */
export const loadingWords = (tile: T): string => {
  const a = tile.args ?? {};
  const place = text(a.location) || text(a.near);
  const topic = text(a.query) || (text(a.topic) === 'top' ? '' : text(a.topic));
  switch (tile.tool) {
    case 'get_weather':
      return place ? `Getting the forecast for ${place}` : 'Getting the forecast';
    case 'get_stock':
      return `Getting the latest ${tile.label || text(a.symbol) || 'market'} price`;
    case 'crypto_price':
      return `Getting the latest ${tile.label || text(a.coin) || 'coin'} price`;
    case 'get_news':
      return topic ? `Getting news on ${topic}` : 'Getting the top headlines';
    case 'find_places':
      return `Looking for ${text(a.query) || 'places'}${place ? ` near ${place}` : ' nearby'}`;
    case 'exchange_rate':
    case 'convert_currency':
      return text(a.from) && text(a.to) ? `Getting the ${text(a.from).toUpperCase()} to ${text(a.to).toUpperCase()} rate` : 'Getting the exchange rate';
    case 'get_flight_status':
      return `Checking flight ${text(a.flight) || text(a.flight_number) || text(a.flightNumber) || tile.label || ''}`.trim();
    case 'get_directions':
      return text(a.to) || text(a.destination) ? `Finding the way to ${text(a.to) || text(a.destination)}` : 'Finding the way';
    case 'show_map':
      return 'Drawing the map';
    case 'video_search':
      return topic ? `Finding videos on ${topic}` : 'Finding videos';
    default:
      return `Getting ${tileName(tile)}`;
  }
};
