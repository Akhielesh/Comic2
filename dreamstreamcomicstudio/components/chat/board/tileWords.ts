// What a tile is called, which icon it carries, and what the board says while it loads.
import { CalendarDays, LayoutGrid, Luggage, Pin, type LucideIcon } from 'lucide-react';
import type { BoardTile } from '../../../shared/board/types';
import { PINNED_TILE } from '../../../services/customDashboards';
import { TOOL_LABELS, WIDGET_BY_TOOL } from '../widgetCatalog';
import { PERSONAL_TILE_KINDS, viewOf } from '../../../shared/board/tileKinds';

type T = Pick<BoardTile, 'tool' | 'args' | 'label' | 'view'>;

/** Tiles that are not in the catalog, and the calendar under a shorter name. */
const OTHERS: Record<string, { name: string; icon: LucideIcon }> = {
  calendar_agenda: { name: 'Calendar', icon: CalendarDays },
  trip_board: { name: 'Trip board', icon: Luggage },
  [PINNED_TILE]: { name: 'Pinned card', icon: Pin }
};

export const tileIcon = (tool: string): LucideIcon => WIDGET_BY_TOOL[tool]?.icon ?? OTHERS[tool]?.icon ?? LayoutGrid;
export const kindName = (tool: string): string => TOOL_LABELS[tool] ?? OTHERS[tool]?.name ?? 'Card';
export const tileName = (tile: T): string => tile.label || PERSONAL_TILE_KINDS[tile.tool]?.views[viewOf(tile)!]?.label || kindName(tile.tool);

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
    case 'search_books': {
      const about = text(a.title) || text(a.subject) || text(a.author) || topic;
      return about ? `Looking for books: ${about}` : 'Looking for books';
    }
    case 'find_products':
      return text(a.need) ? `Comparing products: ${text(a.need)}` : 'Comparing products';
    case 'compare_cars':
      return 'Comparing cars';
    case 'find_game_deals':
      return a.mine ? 'Opening your list of games' : 'Checking game prices';
    case 'read_medicine_label':
      return 'Reading the official label';
    case 'check_recalls': {
      const what = [text(a.brand), text(a.product)].filter(Boolean).join(' ');
      return what ? `Checking recall lists for ${what}` : 'Checking recall lists';
    }
    case 'sky_tonight':
      return text(a.place) ? `Working out the sky over ${text(a.place)}` : 'Working out the night sky';
    case 'video_search':
      return topic ? `Finding videos on ${topic}` : 'Finding videos';
    default:
      return `Getting ${tileName(tile)}`;
  }
};
