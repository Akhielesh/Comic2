// The complete dashboard widget catalog — EVERY refreshable live-data tool the
// platform has, addable from the board's "Add widget" gallery (enforced by
// widgetCatalog.coverage.test.ts against REFRESHABLE_TOOLS, the same way the
// component gallery is enforced for artifact renderers).
//
// Each entry declares its category, an icon + blurb for the picker, the small
// form fields needed to configure it (shared by the add panel and the tile's
// in-place editor), one-tap presets, and an honest `note` when live data needs
// an optional key or AI-provided context.

import {
  ArrowRightLeft, Banknote, Bitcoin, BookOpen, CalendarClock, CalendarDays, CalendarRange, CandlestickChart, Car, ChartPie, ChefHat, Clapperboard,
  CloudSun, Coins, Gamepad2, Gauge, GraduationCap, Landmark, LineChart, Luggage, Mail, MailCheck, Map as MapIcon, MapPin, MessageCircle, Navigation,
  Newspaper, NotebookPen, PenSquare, PiggyBank, Pill, Plane, Repeat, Rocket, Route, Scale, ShieldCheck, ShoppingBag, Sparkles, Tag, Telescope, TramFront, TrendingUp, Trophy, Wallet, Youtube
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { WidgetDensity } from './artifacts/kit';
import type { DashboardTile } from '../../services/customDashboards';
import { coerceSymbol } from '../../services/symbolResolve';
import { personalTool, type PersonalTool } from './board/data/personalTiles';
import { personalTile } from '../../shared/board/tileKinds';

// 'ai_chat' is a special tile: a mini assistant box on the board (no live-data tool).
export const AI_CHAT_TILE = 'ai_chat';

// 'embed' is a special tile: a pinned, playable video (YouTube/Vimeo) — no live-data
// fetch, rendered from its `url` arg via the videoEmbed util.
export const EMBED_TILE = 'embed';

// 'play_game' is a special tile: a fully playable mini-game (no live-data fetch),
// rendered from its `game` arg by GameCard. Matches the server `play_game` tool.
export const GAME_TILE = 'play_game';

// Email tiles are special connector tiles: they render the live Gmail email terminal /
// compose widget against the user's connected (read-only) Gmail. No live-data tool
// refresh — the tile resolves the connection and self-fetches via services/emailApi.
export const EMAIL_TILE = 'email_inbox';
export const EMAIL_COMPOSE_TILE = 'email_compose';

// Calendar is a connector tile too: it resolves the user's connected Google Calendar
// at render time and self-fetches the live agenda (no live-data tool refresh). Its tool
// id matches the chat tool so pinning from chat lands on the same live tile.
export const CALENDAR_TILE = 'calendar_agenda';

export type WidgetCategory = 'Yours' | 'Essentials' | 'Markets' | 'Crypto' | 'Travel & places' | 'Calendars & more' | 'Connected' | 'Games';

export const WIDGET_CATEGORIES: WidgetCategory[] = ['Yours', 'Essentials', 'Markets', 'Crypto', 'Travel & places', 'Calendars & more', 'Connected', 'Games'];

export interface WidgetField {
  key: string;
  label: string;
  placeholder?: string;
  optional?: boolean;
  /** Comma-separated input stored as string[] in args. */
  list?: boolean;
  /** A figure: the tool gets a number ("$15" is 15, "15,000" is 15000), and it does not name the tile. */
  number?: boolean;
  /** Renders a <select> instead of a text input. */
  select?: { value: string; label: string }[];
  default?: string;
}

export interface WidgetPreset {
  label: string;
  args: Record<string, unknown>;
  tileLabel?: string;
}

export interface WidgetDef {
  tool: string;
  label: string;
  icon: LucideIcon;
  blurb: string;
  category: WidgetCategory;
  defaultDensity: WidgetDensity;
  /** Config fields ([] = add instantly with `{}` args). */
  fields: WidgetField[];
  /** One-tap starting points shown above the fields. */
  presets?: WidgetPreset[];
  /** Honest caveat (optional key, AI-provided data…) shown in the picker. */
  note?: string;
}

const own = (tool: string, icon: LucideIcon, blurb: string): WidgetDef => {
  const t = personalTool(tool) as PersonalTool;
  return {
    tool, icon, blurb, label: t.label, category: 'Yours', defaultDensity: 'compact',
    fields: t.views.length > 1 ? [{ key: 'view', label: 'Show', select: t.views.map((v) => ({ value: v.view, label: v.label })), default: t.views[0].view }] : [],
    presets: t.views.length > 1 ? t.views.map((v) => ({ label: v.label, args: { view: v.view }, tileLabel: v.label })) : undefined
  };
};

export const WIDGET_CATALOG: WidgetDef[] = [
  // --- The person's own data (components/chat/board/data): no live read, one dataset behind every view of a kind ---
  own('my_money', Wallet, 'Spending, bills and limits from your own bank file or typed in'),
  own('my_trip', Luggage, 'Bookings, days, packing and budget for one trip'),
  own('my_kitchen', ChefHat, 'Dinners, recipes with timers, and a shopping list by aisle'),
  own('my_study', GraduationCap, 'Deadlines, flashcards that come back in time, and study hours'),
  own('my_pad', NotebookPen, 'A note, a checklist or a countdown'),
  own('important_mail', MailCheck, 'The few emails that need you, and why'),
  own('my_habits', Repeat, 'Tick what you did, or follow one number'),
  own('my_holdings', ChartPie, 'Your shares at the latest prices'),
  // ----------------------------------------------------------- Essentials ----
  {
    tool: AI_CHAT_TILE,
    label: 'Ask AI',
    icon: MessageCircle,
    blurb: 'A mini chat box right on the board',
    category: 'Essentials',
    defaultDensity: 'detailed',
    fields: []
  },
  {
    tool: 'get_news',
    label: 'News',
    icon: Newspaper,
    blurb: 'Live headlines with an in-board reader',
    category: 'Essentials',
    defaultDensity: 'detailed',
    fields: [
      {
        key: 'topic',
        label: 'Section',
        select: [
          { value: 'top', label: 'Top stories' },
          { value: 'world', label: 'World' },
          { value: 'business', label: 'Business' },
          { value: 'technology', label: 'Technology' },
          { value: 'science', label: 'Science' },
          { value: 'sports', label: 'Sports' },
          { value: 'health', label: 'Health' }
        ],
        default: 'top',
        optional: true
      },
      { key: 'query', label: 'Or a topic search', placeholder: 'e.g. “AI chips” (overrides section)', optional: true }
    ],
    presets: [
      { label: 'Breaking now', args: { query: 'breaking news' }, tileLabel: 'Breaking news' },
      { label: 'Top stories', args: { topic: 'top' }, tileLabel: 'Top headlines' },
      { label: 'Business', args: { topic: 'business' }, tileLabel: 'Business news' },
      { label: 'Tech', args: { topic: 'technology' }, tileLabel: 'Tech news' }
    ]
  },
  {
    tool: 'get_weather',
    label: 'Weather',
    icon: CloudSun,
    blurb: 'Conditions + 5-day forecast',
    category: 'Essentials',
    defaultDensity: 'detailed',
    fields: [{ key: 'location', label: 'Location', placeholder: 'City or place — e.g. Tokyo or Austin, TX' }]
  },
  {
    tool: 'get_stock',
    label: 'Stock & commodities',
    icon: LineChart,
    blurb: 'Stocks, indices, gold, oil, FX pairs',
    category: 'Essentials',
    defaultDensity: 'compact',
    fields: [{ key: 'symbol', label: 'Symbol or asset', placeholder: 'AAPL, ^GSPC, gold, BTC-USD…' }],
    presets: [
      { label: 'S&P 500', args: { symbol: '^GSPC' } },
      { label: 'NVDA', args: { symbol: 'NVDA' } },
      { label: 'Gold', args: { symbol: 'gold' } },
      { label: 'Crude oil', args: { symbol: 'crude oil' } }
    ]
  },
  {
    tool: 'video_search',
    label: 'Videos',
    icon: Clapperboard,
    blurb: 'Tutorials, reviews and clips — plays in place',
    category: 'Essentials',
    defaultDensity: 'detailed',
    fields: [{ key: 'query', label: 'Search videos for', placeholder: 'how to make croissants…' }]
  },
  {
    tool: EMBED_TILE,
    label: 'Embed a video',
    icon: Youtube,
    blurb: 'Paste a YouTube or Vimeo link to play it on the board',
    category: 'Essentials',
    defaultDensity: 'detailed',
    fields: [{ key: 'url', label: 'Video link', placeholder: 'https://youtube.com/watch?v=…' }]
  },
  // ----------------------------------------------------------------- Games ----
  {
    tool: GAME_TILE,
    label: 'Games',
    icon: Gamepad2,
    blurb: 'Play Snake, Brick breaker, 2048 or the memory game Find the pairs right on the board',
    category: 'Games',
    defaultDensity: 'detailed',
    fields: [{
      key: 'game',
      label: 'Game',
      default: 'snake',
      select: [
        { value: 'snake', label: 'Snake' },
        { value: 'breakout', label: 'Brick breaker' },
        { value: '2048', label: '2048' },
        { value: 'memory', label: 'Find the pairs' }
      ]
    }],
    presets: [
      { label: 'Snake', args: { game: 'snake' }, tileLabel: 'Snake' },
      { label: 'Brick breaker', args: { game: 'breakout' }, tileLabel: 'Brick breaker' },
      { label: '2048', args: { game: '2048' }, tileLabel: '2048' },
      { label: 'Find the pairs', args: { game: 'memory' }, tileLabel: 'Find the pairs' }
    ]
  },
  // -------------------------------------------------------------- Markets ----
  {
    tool: 'get_ticker_tape',
    label: 'Market tape',
    icon: CandlestickChart,
    blurb: 'Several prices at once, with how each one moved',
    category: 'Markets',
    defaultDensity: 'detailed',
    fields: [{ key: 'symbols', label: 'Symbols (comma-separated)', placeholder: 'Blank = major indices', list: true, optional: true }],
    presets: [
      { label: 'Major indices', args: {}, tileLabel: 'Market tape' },
      { label: 'Metals & energy', args: { symbols: ['GC=F', 'SI=F', 'HG=F', 'PL=F', 'CL=F', 'NG=F'] }, tileLabel: 'Metals & energy' },
      { label: 'Crypto majors', args: { symbols: ['BTC-USD', 'ETH-USD', 'SOL-USD'] }, tileLabel: 'Crypto tape' },
      { label: 'Big tech', args: { symbols: ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'META'] }, tileLabel: 'Big tech' }
    ]
  },
  {
    tool: 'compare_stocks',
    label: 'Compare assets',
    icon: LineChart,
    blurb: 'Overlay 2–6 stocks, commodities or crypto on one trend chart',
    category: 'Markets',
    defaultDensity: 'detailed',
    fields: [{ key: 'symbols', label: 'Symbols to compare (comma-separated)', placeholder: 'AAPL, TSLA, NVDA', list: true }],
    presets: [
      { label: 'Big tech', args: { symbols: ['AAPL', 'MSFT', 'NVDA', 'GOOGL'] }, tileLabel: 'Big tech' },
      { label: 'Gold · oil · S&P', args: { symbols: ['GC=F', 'CL=F', '^GSPC'] }, tileLabel: 'Gold · oil · S&P' },
      { label: 'AI chips', args: { symbols: ['NVDA', 'AMD', 'INTC'] }, tileLabel: 'AI chips' },
      { label: 'Crypto majors', args: { symbols: ['BTC-USD', 'ETH-USD', 'SOL-USD'] }, tileLabel: 'Crypto' }
    ]
  },
  {
    tool: 'get_market_sentiment',
    label: 'Fear & Greed',
    icon: Gauge,
    blurb: 'How nervous or confident the crypto market is, once a day',
    category: 'Markets',
    defaultDensity: 'compact',
    fields: []
  },
  {
    tool: 'get_yield_curve',
    label: 'Yield curve',
    icon: TrendingUp,
    blurb: 'Live US Treasury curve + inversion flag',
    category: 'Markets',
    defaultDensity: 'compact',
    fields: []
  },
  {
    tool: 'get_cot_positioning',
    label: 'COT positioning',
    icon: Scale,
    blurb: 'How speculators are positioned (CFTC)',
    category: 'Markets',
    defaultDensity: 'compact',
    fields: []
  },
  {
    tool: 'get_national_debt',
    label: 'US debt clock',
    icon: Landmark,
    blurb: 'The national debt, counted on from the last published day',
    category: 'Markets',
    defaultDensity: 'compact',
    fields: []
  },
  {
    tool: 'exchange_rate',
    label: 'Exchange rate',
    icon: ArrowRightLeft,
    blurb: 'Daily fiat exchange rate (central banks)',
    category: 'Markets',
    defaultDensity: 'compact',
    fields: [
      { key: 'from', label: 'From', placeholder: 'USD' },
      { key: 'to', label: 'To', placeholder: 'EUR' }
    ]
  },
  {
    tool: 'convert_currency',
    label: 'Currency converter',
    icon: Banknote,
    blurb: 'Interactive converter with a 30-day trend',
    category: 'Markets',
    defaultDensity: 'detailed',
    fields: [
      { key: 'from', label: 'From', placeholder: 'USD' },
      { key: 'to', label: 'To', placeholder: 'INR' }
    ]
  },
  {
    tool: 'build_portfolio',
    label: 'Watchlist / portfolio',
    icon: PiggyBank,
    blurb: 'Live-priced watchlist of your symbols',
    category: 'Markets',
    defaultDensity: 'detailed',
    fields: [{ key: 'holdings', label: 'Symbols (comma-separated)', placeholder: 'AAPL, NVDA, BTC-USD', list: true }],
    note: 'For share counts and P&L, build it from a chat and pin it.'
  },
  {
    tool: 'get_predictions',
    label: 'Prediction markets',
    icon: Sparkles,
    blurb: 'Live Polymarket odds on big events',
    category: 'Markets',
    defaultDensity: 'compact',
    fields: [{ key: 'query', label: 'Topic (optional)', placeholder: 'election, fed, bitcoin… blank = top markets', optional: true }]
  },
  {
    tool: 'show_macro_tiles',
    label: 'Macro indicators',
    icon: Gauge,
    blurb: 'CPI, unemployment, Fed funds and more',
    category: 'Markets',
    defaultDensity: 'detailed',
    fields: [],
    presets: [
      {
        label: 'US core set',
        args: {
          tiles: [
            { label: 'Inflation', seriesId: 'CPIAUCSL' },
            { label: 'Unemployment', seriesId: 'UNRATE' },
            { label: 'Fed funds rate', seriesId: 'FEDFUNDS' },
            { label: '30-year mortgage', seriesId: 'MORTGAGE30US' }
          ]
        },
        tileLabel: 'US indicators'
      }
    ],
    note: 'Readings come from FRED, each with the month it is for.'
  },
  // --------------------------------------------------------------- Crypto ----
  {
    tool: 'crypto_price',
    label: 'Crypto price',
    icon: Bitcoin,
    blurb: 'A coin’s price, its change in 24 hours and what all of its coins are worth',
    category: 'Crypto',
    defaultDensity: 'compact',
    fields: [{ key: 'coin', label: 'Coin', placeholder: 'bitcoin, ethereum, solana…' }],
    presets: [
      { label: 'Bitcoin', args: { coin: 'bitcoin' } },
      { label: 'Ethereum', args: { coin: 'ethereum' } },
      { label: 'Solana', args: { coin: 'solana' } }
    ]
  },
  {
    tool: 'get_funding_rates',
    label: 'Perp funding',
    icon: Coins,
    blurb: 'Where leveraged crypto traders lean',
    category: 'Crypto',
    defaultDensity: 'compact',
    fields: []
  },
  {
    tool: 'get_stablecoins',
    label: 'Stablecoin watch',
    icon: Coins,
    blurb: 'Peg health of the big stablecoins',
    category: 'Crypto',
    defaultDensity: 'compact',
    fields: []
  },
  // ------------------------------------------------------ Travel & places ----
  {
    tool: 'find_places',
    label: 'Places',
    icon: MapPin,
    blurb: 'Restaurants, cafes, shops — or a specific spot by name',
    category: 'Travel & places',
    defaultDensity: 'detailed',
    fields: [
      { key: 'query', label: 'What to find', placeholder: 'coffee, ramen — or “mezeh”' },
      { key: 'near', label: 'Near', placeholder: 'Blank = my location', optional: true }
    ]
  },
  {
    tool: 'show_map',
    label: 'Map',
    icon: MapIcon,
    blurb: 'Pinned locations on a live map',
    category: 'Travel & places',
    defaultDensity: 'detailed',
    fields: [{ key: 'places', label: 'Places (comma-separated)', placeholder: 'Eiffel Tower, Louvre, Notre-Dame', list: true }]
  },
  {
    tool: 'get_directions',
    label: 'Directions',
    icon: Route,
    blurb: 'Drive / walk / bike routes with live ETAs',
    category: 'Travel & places',
    defaultDensity: 'detailed',
    fields: [
      { key: 'from', label: 'From', placeholder: 'Home, an address, a landmark…' },
      { key: 'to', label: 'To', placeholder: 'Where to?' }
    ]
  },
  {
    tool: 'get_flight_status',
    label: 'Flight status',
    icon: Plane,
    blurb: 'A flight’s live phase, gates and times',
    category: 'Travel & places',
    defaultDensity: 'compact',
    fields: [{ key: 'flightNumber', label: 'Flight number', placeholder: 'UA2402' }],
    note: 'Live tracking depends on provider availability.'
  },
  {
    tool: 'transit_departures',
    label: 'Departures',
    icon: TramFront,
    blurb: 'The next trains, trams and buses from a station',
    category: 'Travel & places',
    defaultDensity: 'compact',
    fields: [
      { key: 'station', label: 'Station or stop', placeholder: 'Oxford Circus, Zürich HB, Oslo S' },
      { key: 'place', label: 'City or country', placeholder: 'London, Switzerland, Norway', optional: true }
    ],
    note: 'Live for London, Switzerland and Norway.'
  },
  // --------------------------------------------------- Calendars & more ----
  {
    tool: 'space_launches',
    label: 'Rocket launches',
    icon: Rocket,
    blurb: 'A countdown to the next launch, anywhere',
    category: 'Calendars & more',
    defaultDensity: 'compact',
    fields: [{ key: 'about', label: 'Only this rocket or company', placeholder: 'Blank = all launches', optional: true }]
  },
  {
    tool: 'sky_tonight',
    label: 'Sky tonight',
    icon: Telescope,
    blurb: 'What is up, where to look, and the best hour to go out',
    category: 'Calendars & more',
    defaultDensity: 'compact',
    fields: [{ key: 'place', label: 'Place', placeholder: 'Blank = where you are', optional: true }],
    presets: [
      { label: 'Here', args: {}, tileLabel: 'Sky tonight' },
      { label: 'Northern lights', args: { focus: 'aurora' }, tileLabel: 'Northern lights' },
      { label: 'Next eclipse', args: { focus: 'eclipse' }, tileLabel: 'Next eclipse' }
    ]
  },
  {
    tool: 'sports_matches',
    label: 'Football',
    icon: Trophy,
    blurb: 'Fixtures, results and the table of a league or club',
    category: 'Calendars & more',
    defaultDensity: 'compact',
    fields: [
      { key: 'competition', label: 'League', placeholder: 'Premier League, La Liga, Serie A' },
      { key: 'team', label: 'Club', placeholder: 'Blank = the whole league', optional: true }
    ],
    note: 'Eight European leagues, from a list kept by volunteers. Results can come late, and the tile says up to when it has them.'
  },
  {
    tool: 'search_books',
    label: 'Books',
    icon: BookOpen,
    blurb: 'Covers to pick from, with free copies and editions',
    category: 'Calendars & more',
    defaultDensity: 'compact',
    fields: [
      { key: 'subject', label: 'About', placeholder: 'time travel, gardening', optional: true },
      { key: 'author', label: 'Author', placeholder: 'Blank = anyone', optional: true },
      { key: 'title', label: 'One book', placeholder: 'Blank = a list', optional: true }
    ],
    note: 'Fill in at least one. Books come from Open Library.',
    presets: [
      { label: 'Time travel', args: { subject: 'time travel' }, tileLabel: 'Books about time travel' },
      { label: 'Free classics', args: { subject: 'classic literature', free_only: true }, tileLabel: 'Free classics' }
    ]
  },
  {
    tool: 'find_products',
    label: 'Product finder',
    icon: ShoppingBag,
    blurb: 'Models that fit what you need, side by side',
    category: 'Essentials',
    defaultDensity: 'compact',
    fields: [
      { key: 'need', label: 'What you need', placeholder: 'quiet dishwasher under 700' },
      { key: 'what', label: 'Kind of thing', placeholder: 'dishwasher, running shoes, laptop' }
    ],
    note: 'Prices come from shops in one public list and are asked for when you open the board.',
    presets: [
      { label: 'Quiet dishwasher', args: { need: 'quiet dishwasher', what: 'dishwasher' }, tileLabel: 'Quiet dishwashers' },
      { label: 'Running shoes', args: { need: 'running shoes for flat feet', what: 'running shoes' }, tileLabel: 'Running shoes for flat feet' },
      { label: 'Laptop for video', args: { need: 'laptop for editing video', what: 'laptop' }, tileLabel: 'Laptops for video' }
    ]
  },
  {
    tool: 'check_recalls',
    label: 'Recall check',
    icon: ShieldCheck,
    blurb: 'Whether something you own is on an official recall list',
    category: 'Essentials',
    defaultDensity: 'compact',
    fields: [
      { key: 'brand', label: 'Brand', placeholder: 'Blank = any brand', optional: true },
      { key: 'product', label: 'What it is', placeholder: 'crib, space heater, peanut butter' },
      { key: 'model', label: 'Model', placeholder: 'From the label, if you have it', optional: true }
    ],
    note: 'Looks in the US, the EU and, for food, the UK. For a car, put the make in Brand, the model in What it is, and pick the year on the card.',
    presets: [
      { label: 'My things', args: { mine: true }, tileLabel: 'My things' },
      { label: 'Peanut butter', args: { product: 'peanut butter' }, tileLabel: 'Peanut butter recalls' },
      { label: 'Space heaters', args: { product: 'space heater' }, tileLabel: 'Space heater recalls' }
    ]
  },
  {
    tool: 'compare_cars',
    label: 'Car chooser',
    icon: Car,
    blurb: 'Which car costs least to run for you, its recalls, and the years to avoid',
    category: 'Essentials',
    defaultDensity: 'compact',
    fields: [
      { key: 'cars', label: 'Cars', placeholder: '2024 Honda CR-V, 2024 Toyota RAV4 hybrid', list: true },
      { key: 'miles_per_year', label: 'Miles a year', placeholder: 'Blank = 15,000', optional: true, number: true }
    ],
    note: 'US figures, for cars sold there. No open source has car prices, so you type yours on the card.',
    presets: [
      { label: 'CR-V or RAV4', args: { cars: ['Honda CR-V', 'Toyota RAV4'] }, tileLabel: 'CR-V or RAV4' },
      { label: 'Corolla or Civic', args: { cars: ['Toyota Corolla', 'Honda Civic'] }, tileLabel: 'Corolla or Civic' }
    ]
  },
  {
    tool: 'find_game_deals',
    label: 'Game deals',
    icon: Tag,
    blurb: 'PC game prices by store, the lowest ever, and your list',
    category: 'Essentials',
    defaultDensity: 'compact',
    fields: [
      { key: 'games', label: 'Games', placeholder: 'Up to 8 titles, or blank for what is on sale', list: true, optional: true },
      { key: 'max_price', label: 'Pay up to', placeholder: 'In US dollars', optional: true, number: true }
    ],
    note: 'US store prices from CheapShark. Prices are checked when you open the board. There are no alerts.',
    presets: [
      { label: 'My games', args: { mine: true }, tileLabel: 'My games' },
      { label: 'On sale now', args: {}, tileLabel: 'Games on sale' },
      { label: 'Good and under $15', args: { max_price: 15, min_rating: 85 }, tileLabel: 'Good games under $15' }
    ]
  },
  {
    tool: 'read_medicine_label',
    label: 'Medicine leaflet',
    icon: Pill,
    blurb: 'What the official US label says, and where one names another',
    category: 'Essentials',
    defaultDensity: 'compact',
    fields: [{ key: 'medicines', label: 'Medicines', placeholder: 'One to five names, with commas between' }],
    note: 'US labels, quoted word for word. It never says that something is safe, and it is not advice.',
    presets: [
      { label: 'My medicines', args: { mine: true }, tileLabel: 'My medicines' },
      { label: 'One label', args: { medicines: 'ibuprofen' }, tileLabel: 'Ibuprofen label' },
      { label: 'Two side by side', args: { medicines: 'ibuprofen, warfarin' }, tileLabel: 'Two labels side by side' }
    ]
  },
  {
    tool: 'get_econ_calendar',
    label: 'Econ calendar',
    icon: CalendarRange,
    blurb: 'Upcoming CPI, jobs and Fed releases',
    category: 'Calendars & more',
    defaultDensity: 'compact',
    fields: [],
    note: 'Dates come from FRED and Finnhub. When neither has any, the tile says so.'
  },
  {
    tool: 'get_earnings_calendar',
    label: 'Earnings calendar',
    icon: CalendarClock,
    blurb: 'Who reports earnings, and when',
    category: 'Calendars & more',
    defaultDensity: 'compact',
    fields: [],
    note: 'Dates come from Finnhub. When it has none, the tile says so.'
  },
  {
    tool: 'get_company_filings',
    label: 'Company reports',
    icon: Landmark,
    blurb: 'Sales, profit and filings of a US-listed company',
    category: 'Markets',
    defaultDensity: 'compact',
    fields: [{ key: 'company', label: 'Company or ticker', placeholder: 'Microsoft or MSFT' }],
    presets: [
      { label: 'Apple', args: { company: 'AAPL' }, tileLabel: 'Apple reports' },
      { label: 'Microsoft', args: { company: 'MSFT' }, tileLabel: 'Microsoft reports' },
      { label: 'Nvidia', args: { company: 'NVDA' }, tileLabel: 'Nvidia reports' }
    ]
  },
  // ----------------------------------------------------- Connected accounts ----
  {
    tool: EMAIL_TILE,
    label: 'Email',
    icon: Mail,
    blurb: 'Your Gmail inbox or unread — search and read right on the board',
    category: 'Connected',
    defaultDensity: 'detailed',
    fields: [
      {
        key: 'box',
        label: 'Show',
        default: 'inbox',
        select: [
          { value: 'inbox', label: 'Inbox' },
          { value: 'unread', label: 'Unread only' }
        ]
      }
    ],
    presets: [
      { label: 'Inbox', args: { box: 'inbox' }, tileLabel: 'Inbox' },
      { label: 'Unread', args: { box: 'unread' }, tileLabel: 'Unread email' }
    ],
    note: 'Needs your Gmail connected (read-only) in Settings → Connectors.'
  },
  {
    tool: EMAIL_COMPOSE_TILE,
    label: 'Compose email',
    icon: PenSquare,
    blurb: 'A quick draft pad that opens in Gmail to send',
    category: 'Connected',
    defaultDensity: 'detailed',
    fields: [
      { key: 'to', label: 'To', placeholder: 'recipient@example.com', optional: true },
      { key: 'subject', label: 'Subject', placeholder: 'Optional', optional: true }
    ]
  },
  {
    tool: CALENDAR_TILE,
    label: 'Calendar',
    icon: CalendarDays,
    blurb: 'Your Google Calendar — agenda, week & month views, create / RSVP right on the board',
    category: 'Connected',
    defaultDensity: 'detailed',
    fields: [
      {
        key: 'view',
        label: 'Default view',
        default: 'agenda',
        select: [
          { value: 'agenda', label: 'Agenda' },
          { value: 'week', label: 'Week' },
          { value: 'month', label: 'Month' }
        ]
      }
    ],
    presets: [
      { label: 'Agenda', args: { view: 'agenda' }, tileLabel: 'Agenda' },
      { label: 'This week', args: { view: 'week' }, tileLabel: 'Week' },
      { label: 'Month', args: { view: 'month' }, tileLabel: 'Month' }
    ],
    note: 'Needs your Google Calendar connected in Settings → Connectors (reconnect for edit access).'
  }
];

export const WIDGET_BY_TOOL: Record<string, WidgetDef> = Object.fromEntries(WIDGET_CATALOG.map((w) => [w.tool, w]));

export const TOOL_LABELS: Record<string, string> = Object.fromEntries(WIDGET_CATALOG.map((w) => [w.tool, w.label]));

/** Case-insensitive picker search across label, blurb, tool id and category. */
export const searchWidgets = (term: string): WidgetDef[] => {
  const q = term.trim().toLowerCase();
  if (!q) return WIDGET_CATALOG;
  return WIDGET_CATALOG.filter((w) =>
    [w.label, w.blurb, w.tool, w.category].some((s) => s.toLowerCase().includes(q))
  );
};

/** Build tile args + label from the def's field values; null while invalid. */
export const buildTileFromFields = (
  def: WidgetDef,
  values: Record<string, string>,
  density: WidgetDensity
): Omit<DashboardTile, 'id'> | null => {
  const args: Record<string, unknown> = {};
  const labelParts: string[] = [];
  for (const f of def.fields) {
    const raw = (values[f.key] ?? f.default ?? '').trim();
    if (!raw) {
      if (!f.optional) return null;
      continue;
    }
    if (f.list) {
      const items = raw.split(',').map((p) => p.trim()).filter(Boolean);
      if (!items.length) {
        if (!f.optional) return null;
        continue;
      }
      // build_portfolio expects holdings as [{ symbol }] watch-only entries.
      args[f.key] = def.tool === 'build_portfolio' ? items.map((symbol) => ({ symbol: symbol.toUpperCase() })) : items;
      labelParts.push(items.join(', '));
    } else if (f.number) {
      const n = Number(raw.replace(/[^\d.]/g, ''));
      if (n > 0) args[f.key] = n;
      else if (!f.optional) return null;
    } else {
      args[f.key] = raw;
      if (!f.select) labelParts.push(raw);
    }
  }
  // The person's own data: the view decides the label and the size it was drawn for.
  if (personalTool(def.tool)) {
    return personalTile(def.tool, typeof args.view === 'string' ? args.view : undefined);
  }
  // embed: a pinned video — keep the label clean ("Video") rather than the raw URL.
  if (def.tool === EMBED_TILE) {
    if (typeof args.url !== 'string' || !args.url) return null;
    return { tool: def.tool, args, label: 'Video', density };
  }
  // play_game: a local playable tile — label by the chosen game.
  if (def.tool === GAME_TILE) {
    const game = typeof args.game === 'string' && args.game ? args.game : 'snake';
    const labels: Record<string, string> = { snake: 'Snake', breakout: 'Brick breaker', '2048': '2048', memory: 'Find the pairs' };
    return { tool: def.tool, args: { game }, label: labels[game] ?? 'Game', density };
  }
  // email: a connector tile that resolves the user's Gmail at render time — label by box.
  if (def.tool === EMAIL_TILE) {
    const box = args.box === 'unread' ? 'unread' : 'inbox';
    return { tool: def.tool, args: { box }, label: box === 'unread' ? 'Unread email' : 'Inbox', density };
  }
  if (def.tool === EMAIL_COMPOSE_TILE) {
    return { tool: def.tool, args, label: 'Compose', density };
  }
  // calendar: a connector tile resolving the user's Google Calendar at render time.
  if (def.tool === CALENDAR_TILE) {
    const view = args.view === 'week' ? 'week' : args.view === 'month' ? 'month' : 'agenda';
    const labels: Record<string, string> = { agenda: 'Calendar', week: 'Week', month: 'Month' };
    return { tool: def.tool, args: { view }, label: labels[view], density };
  }
  // get_stock: accept a company name typed straight into the field ("rivian" → RIVN),
  // so the symbol box is forgiving instead of erroring on anything but an exact ticker.
  if (def.tool === 'get_stock' && typeof args.symbol === 'string') args.symbol = coerceSymbol(args.symbol);
  // get_news: a query overrides the section; drop the topic so the card is honest.
  if (def.tool === 'get_news' && typeof args.query === 'string' && args.query) delete args.topic;
  // show_macro_tiles requires a tile list — only its presets can add it.
  if (def.tool === 'show_macro_tiles' && !Object.keys(args).length) return null;
  const label = labelParts.length ? labelParts.slice(0, 2).join(' · ') : def.label;
  return { tool: def.tool, args, label: label.slice(0, 60), density };
};
