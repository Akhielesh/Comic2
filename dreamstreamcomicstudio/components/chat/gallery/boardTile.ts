import type { DashboardTile } from '../../../services/customDashboards';
import { buildTileFromFields, EMAIL_TILE, GAME_TILE, WIDGET_BY_TOOL, type WidgetDef } from '../widgetCatalog';
import { ARTIFACT_TOOLS } from '../widgetStudioMeta';
import type { WallItem } from './wallItems';

// Which gallery widgets can live on a dashboard, and the tile each one becomes. The tile is always a live one from the
// board's own catalog: a sample's made-up numbers never land on someone's real board.

/** The catalog entry behind a widget, or undefined when a board cannot run it by itself. */
export const boardWidgetFor = (type: string | undefined): WidgetDef | undefined => {
  if (!type) return undefined;
  if (type === 'game') return WIDGET_BY_TOOL[GAME_TILE];
  if (type === 'email_unread') return WIDGET_BY_TOOL[EMAIL_TILE];
  return WIDGET_BY_TOOL[ARTIFACT_TOOLS[type]?.[0] ?? ''] ?? WIDGET_BY_TOOL[type];
};

/** What each form starts with, matching the example on the tile, so one tap already adds something real. */
export const START: Record<string, Record<string, string>> = {
  weather: { location: 'New York' },
  stock_quote: { symbol: 'AAPL' },
  stock_comparison: { symbols: 'AAPL, TSLA, GC=F' },
  portfolio: { holdings: 'NVDA, AAPL, VTI' },
  currency_converter: { from: 'USD', to: 'JPY' },
  map: { places: 'Eiffel Tower, Louvre, Le Marais' },
  directions: { from: 'Lincoln Memorial', to: 'Georgetown Waterfront' },
  places_results: { query: 'restaurants' },
  video_results: { query: 'how neural networks work' },
  flight_status: { flightNumber: 'UA2402' },
  company_filings: { company: 'MSFT' },
  book_finder: { subject: 'time travel' },
  product_finder: { need: 'quiet dishwasher under 700', what: 'dishwasher' },
  recall_watch: { product: 'peanut butter' },
  medicine_leaflet: { medicines: 'ibuprofen' },
  car_chooser: { cars: '2021 Honda CR-V, 2021 Toyota RAV4' },
  game_deals: { max_price: '15' },
  sky_tonight: { place: 'New York' },
  sports_board: { competition: 'Premier League' },
  departure_board: { station: 'Oxford Circus', place: 'London' },
  email_unread: { box: 'unread' }
};

export const startValues = (item: Pick<WallItem, 'type' | 'label'>, def: WidgetDef): Record<string, string> => {
  const start = START[item.type ?? ''] ?? {};
  const named = def.tool === GAME_TILE ? def.presets?.find((p) => p.label === item.label)?.args : undefined;
  return Object.fromEntries(def.fields.map((f) => [f.key, String(named?.[f.key] ?? start[f.key] ?? f.default ?? '')]));
};

/** The tile for these values; null while something it needs is blank. */
export const boardTileFor = (def: WidgetDef, values: Record<string, string>): Omit<DashboardTile, 'id'> | null => {
  const made = buildTileFromFields(def, values, def.defaultDensity);
  if (made || def.fields.length) return made;
  // No form at all (the economy tiles): the catalog's own set is the starting point.
  const preset = def.presets?.[0];
  return preset ? { tool: def.tool, args: preset.args, label: preset.tileLabel ?? preset.label, density: def.defaultDensity } : null;
};
