// Shared tool catalogue — the single source of truth for every live tool the AI
// chat agent can call. Imported by BOTH the client (settings dashboard, connector
// chips, smart auto-routing) and the server (relevance narrowing before the model
// sees the toolset). Framework-agnostic: no React, no Node — just data + helpers.
//
// Honesty note: `rateLimit` values are the documented/observed free-tier limits of
// each upstream provider as of integration; they are advisory, not enforced by us.
// `auth` reflects what the tool needs to run: 'none' works out of the box, 'optional'
// runs keyless but a configured env key lifts limits, 'required' needs a key.

export type ToolKind = 'api' | 'mcp' | 'builtin';

export type ToolCategory =
  | 'search'
  | 'news'
  | 'weather'
  | 'finance'
  | 'places'
  | 'travel'
  | 'knowledge'
  | 'words'
  | 'geo'
  | 'space'
  | 'food'
  | 'entertainment'
  | 'dev'
  | 'dataviz'
  | 'codegen'
  | 'learning'
  | 'productivity'
  | 'media'
  | 'agents';

export type ToolAuth = 'none' | 'optional' | 'required';

/**
 * Commercial-use licensing posture of a tool's PRIMARY data source (verified against
 * provider terms, June 2026 audit):
 *   'commercial-ok' — free for commercial use, no strings (e.g. government/public data).
 *   'attribution'   — free for commercial use with required visible credit (CC BY etc.).
 *   'conditional'   — free tier is personal/non-commercial; a key or paid plan unlocks
 *                     commercial rights (the tool degrades honestly until configured).
 *   'unofficial'    — unofficial/scrape endpoint with no license to rely on; never the
 *                     sole source for anything compliance-critical.
 */
export type ToolLicense = 'commercial-ok' | 'attribution' | 'conditional' | 'unofficial';

export const LICENSE_META: Record<ToolLicense, { label: string; blurb: string }> = {
  'commercial-ok': { label: 'COMMERCIAL OK', blurb: 'Free for commercial use, verified.' },
  attribution: { label: 'ATTRIBUTION', blurb: 'Free for commercial use with visible credit.' },
  conditional: { label: 'KEY FOR COMMERCIAL', blurb: 'Free tier is personal-use; a key/plan unlocks commercial rights.' },
  unofficial: { label: 'UNOFFICIAL', blurb: 'Unofficial endpoint — best-effort, no license guarantee.' }
};

export interface ToolMeta {
  /** Tool name the model and client reference (matches the server registry). */
  name: string;
  /** Human label for UI. */
  label: string;
  category: ToolCategory;
  /** API = direct REST call, MCP = Model Context Protocol server, builtin = first-party. */
  kind: ToolKind;
  /** Upstream data provider. */
  provider: string;
  /** What the tool does and when to use it (mirrors the model-facing description). */
  description: string;
  auth: ToolAuth;
  /** Env var that unlocks/raises limits, when auth is optional/required. */
  authEnv?: string;
  /** Documented/observed free-tier rate limit (honest, advisory). */
  rateLimit: string;
  /** The shape of data the tool returns to the model. */
  dataShape: string;
  /** Provider docs / homepage. */
  docsUrl: string;
  /** Routing keywords used by the smart selector to decide relevance. */
  keywords: string[];
  /** Commercial-use posture of the primary source (set on audited connectors). */
  license?: ToolLicense;
  /** One-line licensing/fallback note shown in the dashboard. */
  licenseNote?: string;
  /**
   * Behind a rollout: 'platform-docs' tools (the shared platform's drafts) exist only for a person the PLATFORM_DOCS
   * kill switch and the rollout stage admit (server: platformDocsFor(req); client: platformDocsVisible). The server
   * never routes or builds them for anyone else; a UI listing tools should hide them the same way.
   */
  rollout?: 'platform-docs';
}

export interface CategoryMeta {
  id: ToolCategory;
  label: string;
  /** lucide-react icon name (resolved in the UI). */
  icon: string;
  blurb: string;
}

export const CATEGORY_META: CategoryMeta[] = [
  { id: 'search', label: 'Web & media search', icon: 'Search', blurb: 'Live web, image and video search.' },
  { id: 'news', label: 'News', icon: 'Newspaper', blurb: 'Real headlines by topic and region.' },
  { id: 'weather', label: 'Weather', icon: 'CloudSun', blurb: 'Current conditions and forecasts.' },
  { id: 'finance', label: 'Finance & markets', icon: 'LineChart', blurb: 'Stocks, crypto and currency rates.' },
  { id: 'places', label: 'Places & maps', icon: 'MapPin', blurb: 'Nearby places, geocoding and maps.' },
  { id: 'travel', label: 'Travel widgets', icon: 'Plane', blurb: 'Boarding passes, countdowns, packing lists, world clocks.' },
  { id: 'knowledge', label: 'Knowledge & reference', icon: 'BookOpen', blurb: 'Encyclopedia, books, papers, tech news.' },
  { id: 'words', label: 'Words & language', icon: 'Type', blurb: 'Definitions and word associations.' },
  { id: 'geo', label: 'Geography & civic', icon: 'Globe', blurb: 'Countries, holidays, time, postal, IP.' },
  { id: 'space', label: 'Space & science', icon: 'Rocket', blurb: 'ISS, launches, earthquakes, astronomy.' },
  { id: 'food', label: 'Food & drink', icon: 'UtensilsCrossed', blurb: 'Recipes and cocktail mixing.' },
  { id: 'entertainment', label: 'Entertainment & fun', icon: 'Gamepad2', blurb: 'TV, anime, games, trivia, jokes.' },
  { id: 'dev', label: 'Developer & utility', icon: 'Code2', blurb: 'GitHub, packages, QR codes, demographics.' },
  { id: 'dataviz', label: 'Data & charts', icon: 'BarChart3', blurb: 'Turn data into charts and KPI boards.' },
  { id: 'media', label: 'Media & images', icon: 'Image', blurb: 'Convert and resize images (deterministic, non-AI).' },
  { id: 'codegen', label: 'App builder', icon: 'AppWindow', blurb: 'Generate full multi-file apps with a live preview.' },
  { id: 'learning', label: 'Learning', icon: 'GraduationCap', blurb: 'Interactive quizzes and practice for studying any topic.' },
  { id: 'productivity', label: 'Goals & monitors', icon: 'Target', blurb: 'Goal trackers, live monitors, what-changed briefs.' },
  { id: 'agents', label: 'Agents', icon: 'Network', blurb: 'Delegate complex tasks to a swarm.' }
];

export const TOOL_CATALOG: ToolMeta[] = [
  // ---------------------------------------------------------------- search ------
  {
    name: 'web_search', label: 'Web search', category: 'search', kind: 'builtin', provider: 'DuckDuckGo, Bing, SearXNG and Wikipedia (free, keyless) · Tavily, Brave, Exa and Serper if keyed',
    description: 'Search the live web for current, factual or post-training information with ranked results and citations.',
    auth: 'optional', authEnv: 'SEARXNG_URL', rateLimit: 'Free keyless sources for settled subjects; for news, prices and research the keyed ones first, each inside its free month: TAVILY_API_KEY (1k/mo), BRAVE_API_KEY ($5 credit ≈ 1k/mo), EXA_API_KEY, SERPER_API_KEY, or your own SearXNG via SEARXNG_URL',
    license: 'conditional', licenseNote: 'Keyless scrapers are best-effort and block-prone from datacenter IPs; production should run a self-hosted SearXNG plus one keyed, non-scraping provider (Tavily/Brave).',
    dataShape: 'Ranked results: title, URL, date when known, snippet + citations.', docsUrl: 'https://duckduckgo.com',
    // Deliberately distinctive keywords only — web_search is also a guaranteed
    // backstop in routing/fallback, so it shouldn't win ties on generic words.
    keywords: ['search the web', 'web search', 'look up', 'google', 'search for', 'find online', 'browse', 'website']
  },
  {
    name: 'read_url', label: 'Read page', category: 'search', kind: 'builtin', provider: 'Direct fetch + own extraction (Jina Reader when a page does not answer or has no text)',
    description: 'Fetch a web page/article and return its full readable text. Reads the page behind a search result (the search→read chain) or any URL the user pastes — search alone only returns short snippets.',
    auth: 'none', rateLimit: 'Best-effort direct fetch. A page kept for subscribers, or a site that refuses, is never read another way: the answer says so and names the same story at open publishers.',
    dataShape: 'Extracted article: title, byline, date, headings, paragraphs, lists, quotes, tables and picture captions (capped), with a citation.',
    docsUrl: 'https://r.jina.ai',
    keywords: ['read', 'read this', 'read the page', 'read the article', 'read this url', 'open the link', 'open this link', 'summarize this', 'summarize the article', 'summarize this page', 'what does this say', 'full text', 'full article', 'fetch the page', 'this link', 'this url', 'reader mode']
  },
  {
    name: 'image_search', label: 'Image search', category: 'search', kind: 'builtin', provider: 'DuckDuckGo → Wikimedia Commons (→ Openverse with an app)',
    description: 'Find images/photos/pictures of something on the web, or only ones with an open licence, each with its author.',
    auth: 'none', rateLimit: 'Fair use (no key); Openverse 10,000 calls a day with OPENVERSE_CLIENT_ID and OPENVERSE_CLIENT_SECRET',
    dataShape: 'Image results: URL, title, thumbnail, and the licence and author when the source states them.', docsUrl: 'https://duckduckgo.com',
    keywords: ['image', 'photo', 'picture', 'pic', 'show me', 'what does', 'look like']
  },
  {
    name: 'video_search', label: 'Video search', category: 'search', kind: 'builtin', provider: 'YouTube Data API (keyed) → DuckDuckGo (keyless)',
    description: 'Find videos, tutorials, how-tos, reviews and clips, by length and age, with the chapter that holds what was asked.',
    auth: 'none', rateLimit: 'YouTube 10/min, 80/day; then DuckDuckGo, fair use',
    dataShape: 'Video cards: title, maker, length, date, chapters, whether each still plays, URL (plays inline).', docsUrl: 'https://developers.google.com/youtube/v3',
    keywords: ['video', 'youtube', 'watch', 'tutorial', 'how to', 'clip', 'trailer']
  },
  {
    name: 'check_video', label: 'Check a video link', category: 'search', kind: 'builtin', provider: 'YouTube Data API (keyed) → YouTube oEmbed (keyless)',
    description: 'Check a YouTube link: whether the video is there and public, with its title, channel, length and date.',
    auth: 'optional', authEnv: 'YOUTUBE_API_KEY', rateLimit: 'Own budget: 30/min, 1,000/day (1 unit each of the key\'s 10,000)',
    license: 'conditional', licenseNote: 'YouTube API terms; details are kept for an hour at most.',
    dataShape: 'One playable video card, or why the link has none.', docsUrl: 'https://developers.google.com/youtube/v3/docs/videos/list',
    // Offered only when the message holds a video link (server: ai/capability/toolset.ts).
    keywords: ['is this video real', 'check this video', 'youtube link', 'video still up']
  },
  // ----------------------------------------------------------------- news -------
  {
    name: 'get_news', label: 'News', category: 'news', kind: 'builtin', provider: 'Google News RSS → GDELT Project → web search',
    description: 'Latest news headlines from real outlets by topic or region, one row per story with every outlet that carries it.',
    auth: 'none', rateLimit: 'Fair use (public RSS); lists kept for 10 minutes. GDELT is asked once every 5 seconds at most.',
    license: 'unofficial', licenseNote: 'Google News is an unofficial public RSS: fine as a headline pointer (links go to the outlets), never the sole source for a paid feature. GDELT stands behind it and is credited with a link.',
    dataShape: 'News card: dated, sourced headlines grouped by story, a reader for each, citations that name the source that answered.', docsUrl: 'https://news.google.com',
    keywords: ['news', 'headline', 'breaking', 'happening', 'latest on', 'updates', 'press']
  },
  // ---------------------------------------------------------------- weather -----
  {
    name: 'get_weather', label: 'Weather', category: 'weather', kind: 'builtin', provider: 'MET Norway, Open-Meteo when keyed',
    description: 'Current weather, forecast, UV and air quality for a place.',
    auth: 'optional', authEnv: 'OPEN_METEO_API_KEY', rateLimit: 'MET Norway ~20 req/s fair use (keyless). Open-Meteo free hosts are non-commercial and never asked: set OPEN_METEO_API_KEY or OPEN_METEO_BASE_URL (self-host) to use it first',
    license: 'attribution', licenseNote: 'MET Norway is free for commercial use (CC BY 4.0, credit shown as a citation). Places come from GeoNames (CC BY 4.0) and OpenStreetMap (ODbL).',
    dataShape: 'Weather card: temp, conditions, 5-day forecast.', docsUrl: 'https://api.met.no',
    keywords: ['weather', 'temperature', 'forecast', 'rain', 'snow', 'humidity', 'wind', 'uv', 'air quality', 'hot', 'cold']
  },
  // ---------------------------------------------------------------- finance -----
  {
    name: 'get_stock', label: 'Markets (stocks, commodities, FX)', category: 'finance', kind: 'builtin', provider: 'Yahoo Finance → Alpaca, CoinGecko, central banks or FRED',
    description: 'Price of a stock, fund, index, commodity (gold, oil, metals), currency pair or coin, with its time, source and whether it is delayed. Shows charts from one day to all years, the 52-week range, peers and headlines. When no live price comes, it gives the last one with its date and a link to the exchange page.',
    auth: 'optional', authEnv: 'ALPACA_API_KEY_ID', rateLimit: 'Yahoo: fair use. Alpaca free plan: about 200 requests a minute',
    license: 'conditional', licenseNote: 'Yahoo Finance is an unofficial endpoint. Set free Alpaca keys for a licensed backup for US stocks (IEX feed). Currencies fall back to central bank rates, and indices and commodities to FRED daily closes when its key is set.',
    dataShape: 'Market card: price, time and source, range timeline, 52 weeks, peers, news.', docsUrl: 'https://finance.yahoo.com',
    keywords: ['stock', 'share', 'ticker', 'nasdaq', 's&p', 'dow', 'index', 'equity', 'market', 'gold', 'silver', 'platinum', 'copper', 'oil', 'crude', 'brent', 'commodity', 'commodities', 'metals', 'natural gas', 'futures']
  },
  {
    name: 'crypto_price', label: 'Crypto prices', category: 'finance', kind: 'api', provider: 'CoinGecko → Yahoo Finance → Alpaca',
    description: 'Current price, market cap and 24h change of a cryptocurrency.',
    auth: 'optional', authEnv: 'COINGECKO_API_KEY', rateLimit: '~10-30 calls/min keyless · 10k calls/mo with a free Demo key · 100k credits/mo on Basic ($35/mo)',
    license: 'conditional', licenseNote: 'Keyless/Demo tiers are non-commercial; commercial display rights start at CoinGecko Basic ($35/mo) and require the "Data provided by CoinGecko" credit (always attached). Exchange-direct "free" feeds (Binance/Coinbase) prohibit commercial display — not a legal fallback.',
    dataShape: 'Interactive price card (chart) + 24h %, market cap, rank.', docsUrl: 'https://www.coingecko.com/en/api',
    keywords: ['crypto', 'bitcoin', 'btc', 'ethereum', 'eth', 'coin', 'token', 'solana', 'dogecoin', 'altcoin']
  },
  {
    name: 'exchange_rate', label: 'Currency exchange', category: 'finance', kind: 'api', provider: 'Frankfurter (central banks) → exchange-api',
    description: 'Convert between currencies with daily reference rates. Each rate comes with its own date and source, and any currency nobody publishes is named.',
    auth: 'none', rateLimit: 'Unlimited fair use (no key)',
    license: 'commercial-ok', licenseNote: 'Frankfurter is an open service over reference rates published by central banks. Currencies it leaves out come from exchange-api, daily files released under CC0.',
    dataShape: 'Text: converted amount(s), with each rate\'s date.', docsUrl: 'https://frankfurter.dev',
    keywords: ['currency', 'exchange', 'convert', 'usd', 'eur', 'gbp', 'forex', 'rate', 'money']
  },
  {
    name: 'build_finance_terminal', label: 'Finance terminal', category: 'finance', kind: 'builtin', provider: 'DreamStream (same prices as Markets)',
    description: 'Assemble a live finance terminal — focus quote, index/KPI ribbon, watchlist table, sector heatmap and news — for a dashboard/overview of multiple tickers at once.',
    auth: 'none', rateLimit: 'Fair use (keyless quotes)',
    dataShape: 'Composite terminal: quote + KPIs + table + heatmap + news.', docsUrl: 'https://dreamstream.app',
    keywords: ['terminal', 'dashboard', 'watchlist', 'portfolio', 'markets today', 'market overview', 'track stocks', 'movers', 'indices', 'my stocks', 'finance dashboard']
  },
  {
    name: 'get_ticker_tape', label: 'Ticker tape', category: 'finance', kind: 'builtin', provider: 'Yahoo Finance → Alpaca, CoinGecko, central banks or FRED',
    description: 'A strip of prices for a set of symbols (or the main markets): price, change today and a small chart each, with source and time. Symbols that do not answer are named.',
    auth: 'none', rateLimit: 'Fair use (keyless quotes)',
    dataShape: 'Marquee strip + rows: symbol, price, Δ%, sparkline.', docsUrl: 'https://finance.yahoo.com',
    keywords: ['ticker tape', 'ticker', 'tape', 'market strip', 'watchlist strip', 'tickers', 'prices at a glance', 'marquee', 'how are markets']
  },
  {
    name: 'compare_stocks', label: 'Compare assets', category: 'finance', kind: 'builtin', provider: 'Yahoo Finance → Alpaca, CoinGecko, central banks or FRED',
    description: 'Overlay 2–6 assets (stocks, ETFs, indices, commodities, FX, crypto) on ONE interactive chart to compare TRENDS — % change rebased to the window start (the right way to compare different price scales, e.g. gold vs oil vs the S&P) or absolute price, with 1D…MAX range tabs and a legend that toggles each line. The go-to for "compare X vs Y", "X vs Y vs Z" and "how have gold, oil and the S&P moved".',
    auth: 'none', rateLimit: 'Fair use (keyless quotes)',
    dataShape: 'One overlay chart: rebased %/price lines + range tabs + legend toggle.', docsUrl: 'https://finance.yahoo.com',
    keywords: ['compare', 'comparison', 'versus', 'vs', 'overlay', 'relative performance', 'against', 'gold vs oil', 'trend comparison', 'outperform', 'correlation']
  },
  {
    name: 'get_market_sentiment', label: 'Fear & Greed', category: 'finance', kind: 'api', provider: 'alternative.me',
    description: 'How nervous or confident the crypto market is: an index from 0 (fear) to 100 (greed), set once a day, with the past month. The index for shares is CNN\'s: it is linked, and the VIX can be shown instead.',
    auth: 'none', rateLimit: 'One look-up a question (its own limit is 60 a minute)',
    license: 'attribution', licenseNote: 'alternative.me allows commercial use with its name right next to the figure. CNN\'s index is not read: it turns programs away and offers no terms for showing it elsewhere.',
    dataShape: 'Gauge 0–100, the past month as a small chart, the day it was set.', docsUrl: 'https://alternative.me/crypto/fear-and-greed-index/',
    keywords: ['fear and greed', 'fear & greed', 'sentiment', 'market mood', 'greedy', 'fearful', 'risk appetite', 'market sentiment']
  },
  {
    name: 'get_yield_curve', label: 'Yield curve', category: 'finance', kind: 'api', provider: 'US Treasury',
    description: 'The US Treasury yield curve (1 month to 30 years) with its date, next to one month and one year ago, the gap between 10 and 2 years, and whether it is inverted. FRED takes over when the Treasury is slow and a key is set.',
    auth: 'none', rateLimit: 'Fair use (public XML feed)',
    dataShape: 'Morphing curve chart + spread + inversion badge.', docsUrl: 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates',
    keywords: ['yield curve', 'treasury yields', 'inversion', 'inverted curve', '10 year', '2 year', 'bond yields', 'rates curve', 'recession signal']
  },
  {
    name: 'build_portfolio', label: 'Portfolio (live-priced)', category: 'finance', kind: 'builtin', provider: 'DreamStream (same prices as Markets)',
    description: 'Turn listed holdings into a priced portfolio card: the server prices every position and works out value, change today, total gain and share of the whole. Holdings in other currencies are converted, with the rate and its date.',
    auth: 'none', rateLimit: 'Fair use (keyless quotes)',
    dataShape: 'Portfolio hero: totals, allocation donut, holdings table.', docsUrl: 'https://dreamstream.app',
    keywords: ['portfolio', 'holdings', 'positions', 'i own', 'my stocks', 'allocation', 'p&l', 'pnl', 'gains', 'cost basis', 'net worth']
  },
  {
    name: 'convert_currency', label: 'Currency converter (widget)', category: 'finance', kind: 'api', provider: 'Frankfurter (central banks) → exchange-api',
    description: 'A currency converter card: the latest daily rate with its date and source, an amount you can edit, the last 30 days, and how today compares with their average.',
    auth: 'none', rateLimit: 'Unlimited fair use (no key)',
    dataShape: 'Converter card: rate, amount ⇄, 30-day sparkline, verdict.', docsUrl: 'https://frankfurter.dev',
    keywords: ['convert currency', 'currency converter', 'exchange rate widget', 'good time to exchange', 'fx trend', 'money for trip', 'convert money']
  },
  {
    name: 'show_macro_tiles', label: 'Macro indicator tiles', category: 'finance', kind: 'api', provider: 'FRED (Federal Reserve Bank of St. Louis)',
    description: 'US economy figures as tiles (inflation, unemployment, growth, interest rates and more): the latest reading and its month, the change, a small chart and the next release. Every figure comes from FRED; without its key the assistant links the official pages instead.',
    auth: 'required', authEnv: 'FRED_API_KEY', rateLimit: 'FRED free key: 120 requests a minute',
    license: 'attribution', licenseNote: 'FRED\'s terms ask for its notice and for care with series other people own: series whose notes restrict reuse are not shown.',
    dataShape: 'Tile wall: reading, change, small chart, next release.', docsUrl: 'https://fred.stlouisfed.org/docs/api/fred/',
    keywords: ['macro', 'cpi', 'inflation', 'unemployment', 'gdp', 'economy', 'economic indicators', 'fed funds', 'jobs report', 'pmi', 'macro dashboard']
  },
  {
    name: 'get_econ_calendar', label: 'Economic calendar', category: 'finance', kind: 'api', provider: 'Finnhub → FRED release dates',
    description: 'The economic releases of the coming days, grouped by day: how much each matters, the forecast, the last figure and the result once it is out. When Finnhub does not answer, FRED\'s official release dates are shown without forecasts.',
    auth: 'required', authEnv: 'FINNHUB_API_KEY', rateLimit: 'Finnhub free: 60 calls a minute (its calendar may need a paid plan)',
    dataShape: 'Timeline by day, with result, forecast and last figure.', docsUrl: 'https://finnhub.io/docs/api/economic-calendar',
    keywords: ['economic calendar', 'econ calendar', 'fomc', 'nfp', 'cpi release', 'data this week', 'releases', 'economic events', 'jobs friday']
  },
  {
    name: 'get_earnings_calendar', label: 'Earnings countdown', category: 'finance', kind: 'api', provider: 'Finnhub',
    description: 'Which companies report earnings soon: the date, before or after the market, and what analysts expect per share. Dates and estimates come from Finnhub only.',
    auth: 'required', authEnv: 'FINNHUB_API_KEY', rateLimit: 'Finnhub free: 60 calls a minute',
    dataShape: 'Cards by date: countdown, before or after the market, expected earnings per share.', docsUrl: 'https://finnhub.io/docs/api/earnings-calendar',
    keywords: ['earnings', 'earnings calendar', 'who reports', 'earnings this week', 'reports after close', 'eps estimate', 'earnings season', 'implied move']
  },
  {
    name: 'get_national_debt', label: 'National debt clock', category: 'finance', kind: 'api', provider: 'US Treasury FiscalData',
    description: 'The US national debt as the Treasury last published it, drawn as a counter that moves on at the average pace of the last twelve months (an estimate).',
    auth: 'none', rateLimit: 'Fair use (public API)',
    dataShape: 'Counter: published amount and day, average pace per second over a year, change since the figure before.', docsUrl: 'https://fiscaldata.treasury.gov/datasets/debt-to-the-penny/',
    keywords: ['national debt', 'debt clock', 'us debt', 'deficit', 'debt to the penny', 'how much debt']
  },
  {
    name: 'render_central_banks', label: 'Central bank watch', category: 'finance', kind: 'api', provider: 'Bank for International Settlements (BIS)',
    description: 'The policy rate of each central bank (Fed, ECB, Bank of Japan and more), when it last changed and by how much, its path over the past years, and a link to the bank\'s own meeting calendar.',
    auth: 'none', rateLimit: 'Fair use (public statistics)',
    license: 'attribution', licenseNote: 'BIS statistics may be used, commercially too, with the source named and nobody charged for the figures themselves; the card names it.',
    dataShape: 'Bank rows: rate, last change, rate path.', docsUrl: 'https://data.bis.org/topics/CBPOL',
    keywords: ['fed', 'central bank', 'ecb', 'boj', 'rate decision', 'fomc meeting', 'interest rate', 'rate cut', 'rate hike', 'monetary policy', 'when does the fed meet']
  },
  {
    name: 'get_predictions', label: 'Prediction markets', category: 'finance', kind: 'api', provider: 'Polymarket (Gamma API)',
    description: 'What people bet on at Polymarket: the open questions with the most money on them, or those about a topic, with the chance the bets give, the money of the last day and the closing date. Bets, not forecasts.',
    auth: 'none', rateLimit: 'Fair use (public API)',
    license: 'conditional', licenseNote: 'The API is open to programs, but its pages do not say whether a commercial product may show the figures.',
    dataShape: 'Sortable table: question, chance, money in the last day, close date.', docsUrl: 'https://docs.polymarket.com',
    keywords: ['odds', 'prediction market', 'polymarket', 'probability of', 'will x happen', 'election odds', 'betting markets', 'implied probability']
  },
  {
    name: 'get_funding_rates', label: 'Perp funding rates', category: 'finance', kind: 'api', provider: 'Binance → OKX (public)',
    description: 'Funding rates of crypto perpetual futures: the rate, how often it is paid, what it comes to in a year and the mark price. Above zero means buyers pay sellers.',
    auth: 'none', rateLimit: 'Public limits of each exchange',
    dataShape: 'Table: contract, rate and how often it is paid, yearly rate, mark, next payment.', docsUrl: 'https://binance-docs.github.io/apidocs/futures/en/',
    keywords: ['funding rate', 'funding', 'perp', 'perpetual', 'crowded long', 'crypto positioning', 'overheated', 'basis']
  },
  {
    name: 'get_stablecoins', label: 'Stablecoin board', category: 'finance', kind: 'api', provider: 'DefiLlama',
    description: 'Live stablecoin supplies, prices and peg deviation in bps for the largest USD stablecoins; depegs over 30 bps flagged.',
    auth: 'none', rateLimit: 'Fair use (public API)',
    license: 'conditional', licenseNote: 'DefiLlama\'s free terms cover personal, non-commercial use; a commercial product needs its paid plan.',
    dataShape: 'Table: coin, supply, price, peg Δ bps, mechanism.', docsUrl: 'https://defillama.com/docs/api',
    keywords: ['stablecoin', 'usdt', 'usdc', 'dai', 'depeg', 'peg', 'tether', 'stablecoin supply']
  },
  {
    name: 'get_cot_positioning', label: 'COT positioning', category: 'finance', kind: 'api', provider: 'CFTC (Socrata public API)',
    description: 'Weekly Commitments of Traders speculative positioning — non-commercial net longs and weekly change for major futures (gold, oil, S&P, FX, rates, BTC).',
    auth: 'none', rateLimit: 'Fair use (public API; weekly data)',
    license: 'commercial-ok', licenseNote: 'Open US government data; the card names the CFTC and the day the positions are from.',
    dataShape: 'Table: market, net spec, Δ week, long/short, open interest.', docsUrl: 'https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm',
    keywords: ['cot', 'commitments of traders', 'positioning', 'net longs', 'speculators', 'cftc', 'crowded trade', 'futures positioning']
  },
  {
    name: 'get_company_filings', label: 'Company filings', category: 'finance', kind: 'api', provider: 'SEC EDGAR',
    description: 'What a US-listed company reported to its regulator: revenue, profit, earnings per share, cash, debt and more over years and quarters, and its latest filings. Every figure links to the filing it is from.',
    auth: 'none', rateLimit: '10 requests a second at most (we stay far under it)',
    license: 'commercial-ok', licenseNote: 'Filings and reported figures are open US government data; the SEC asks programs to name themselves and keep to its request limit.',
    dataShape: 'Company card: key figures, a chart by year or quarter, filings with links.', docsUrl: 'https://www.sec.gov/search-filings/edgar-application-programming-interfaces',
    keywords: ['sec', 'edgar', '10-k', '10-q', '8-k', 'annual report', 'quarterly report', 'filing', 'filings', 'fundamentals', 'revenue', 'net income', 'profit', 'balance sheet', 'cash flow', 'financials', 'how much did they make']
  },
  {
    name: 'check_recalls', label: 'Recall check', category: 'knowledge', kind: 'api', provider: 'CPSC, NHTSA, FDA, USDA, EU Safety Gate, UK FSA',
    description: 'Check a product, a car, a food or a medicine against the official recall lists of the US, the EU and the UK. Each notice says how well it fits, the hazard, what to do and where it is published. A list that did not answer is named.',
    auth: 'optional', authEnv: 'OPENFDA_API_KEY', rateLimit: 'FDA: 1,000 a day without a key; the others state none (we stay low and keep answers)',
    license: 'attribution', licenseNote: 'US government data is free to use; Safety Gate and the UK Food Standards Agency ask for credit, which each notice shows. FDA data is for looking things up, not for alerts.',
    dataShape: 'Recall card: notices by how well they fit, hazard, what to do, official link, and the list of things the person owns.', docsUrl: 'https://www.cpsc.gov/Recalls/CPSC-Recalls-Application-Program-Interface-API-Information',
    keywords: ['recall', 'recalls', 'recalled', 'recalling', 'recall notice', 'recall check', 'safety notice', 'safety recall', 'product safety', 'is it safe to use', 'safe to use', 'safe to eat', 'lot number', 'batch number', 'cpsc', 'nhtsa', 'safety gate', 'defective', 'contaminated', 'salmonella', 'listeria', 'fire hazard', 'my things']
  },
  {
    name: 'compare_cars', label: 'Car chooser', category: 'knowledge', kind: 'api', provider: 'FuelEconomy.gov, NHTSA, EIA',
    description: 'Compare two to four cars, or check one, with official US data: fuel use or electricity, crash tests, recalls, what owners report by part and by model year, and what a year costs for the miles, city share and prices the person sets. Starts from names or a VIN, which is never kept. No car prices: no open source has them.',
    auth: 'optional', authEnv: 'EIA_API_KEY', rateLimit: 'No stated limit at NHTSA or FuelEconomy.gov (we stay low and keep answers a day to a week)',
    license: 'attribution', licenseNote: 'US government data, free to use with the source named. Read the EPA data licence before launch. Owner reports are unchecked and the card says so.',
    dataShape: 'Car card: yearly cost with sliders, crash stars, recalls, a grid of owner reports by part and model year.', docsUrl: 'https://www.fueleconomy.gov/feg/ws/',
    keywords: ['compare cars', 'which car', 'used car', 'suv', 'pickup truck', 'minivan', 'electric car', 'hybrid car', 'ev', 'mpg', 'fuel economy', 'gas mileage', 'running cost', 'cost to run a car', 'crash rating', 'crash test', 'years to avoid', 'reliable car', 'vin', 'vin check', 'model year', 'car complaints', 'commute cost']
  },
  {
    name: 'rent_or_buy', label: 'Rent or buy', category: 'knowledge', kind: 'api', provider: 'FHFA, HUD USER',
    description: 'Rent against buy, year by year: the first year buying comes out ahead, what each year costs both ways, and which three guesses decide it, all to drag. Also what a monthly figure can pay for, and one loan on its own with extra payments. A calculation, not advice.',
    auth: 'optional', authEnv: 'HUD_API_TOKEN', rateLimit: 'FHFA publishes a file each quarter; HUD USER allows 60 a minute. Both are kept a week',
    license: 'commercial-ok', licenseNote: 'US government data. Past prices are the FHFA House Price Index; rents are HUD fair market rents, shown only with a key. No loan rates: the only open series may not be stored or used here, so the person types theirs.',
    dataShape: 'Home card: the crossing year, both paths, sliders for every figure with where it came from, the tax switch, versions kept to compare.', docsUrl: 'https://www.fhfa.gov/data/hpi',
    keywords: ['rent or buy', 'rent vs buy', 'renting or buying', 'buy a house', 'buy a home', 'buying a home', 'mortgage', 'mortgage payment', 'mortgage calculator', 'home loan', 'down payment', 'house deposit', 'first home', 'afford a house', 'afford a home', 'how much house', 'home affordability', 'property tax', 'break even', 'pay off mortgage', 'extra payments', 'amortization']
  },
  {
    name: 'find_game_deals', label: 'Game deals', category: 'search', kind: 'api', provider: 'CheapShark',
    description: 'PC game prices in US stores: what each store asks now, the lowest price ever and its date, how good the sale is, player ratings, and the games on sale by price and rating. The person keeps a list with target prices, checked when they open it.',
    auth: 'none', rateLimit: 'No stated limit (we stay under 45 a minute and 2,500 a day, and keep answers 15 minutes to a day)',
    license: 'attribution', licenseNote: 'CheapShark asks that every link goes through its own redirect and that it is credited; the card does both. US stores and US dollars only. It has no price history, so none is drawn.',
    dataShape: 'Game card: art, price by store, the lowest ever with its date, player rating, filters, the list the person keeps.', docsUrl: 'https://apidocs.cheapshark.com/',
    keywords: ['game deals', 'game sale', 'games on sale', 'steam sale', 'steam deals', 'pc game', 'pc games', 'video game price', 'cheap games', 'lowest price ever', 'historical low', 'all time low', 'gog', 'epic games store', 'humble bundle', 'steam wishlist', 'game wishlist', 'co-op games', 'indie games', 'buy now or wait']
  },
  {
    name: 'check_claim', label: 'Evidence board', category: 'knowledge', kind: 'api', provider: 'Web search, Crossref, OpenAlex, published fact checks',
    description: 'Look into one claim: what was found for it, against it and unclear, each with the exact quote, who said it and when, how strong the evidence is, and whether a paper was withdrawn. Copies of one story count once. Not for private people.',
    auth: 'optional', authEnv: 'GOOGLE_FACTCHECK_API_KEY', rateLimit: 'Crossref: one list a second for everyone; each answer is kept a day',
    license: 'attribution', licenseNote: 'Paper records are open facts (Crossref, OpenAlex CC0). Quotes are short and link to their page. Published fact checks keep their publisher\u2019s name and words, link to it, and are never kept.',
    dataShape: 'Evidence card: findings on two sides and unclear, with quote, source, date, kind and strength.', docsUrl: 'https://www.crossref.org/documentation/retrieve-metadata/rest-api/',
    keywords: ['fact check', 'fact-check', 'factcheck', 'is it true', 'is this true', 'true or false', 'evidence', 'evidence for', 'evidence against', 'debunk', 'debunked', 'myth', 'hoax', 'rumour', 'rumor', 'claim', 'misinformation', 'retracted', 'retraction', 'studies show', 'proven', 'both sides']
  },
  {
    name: 'read_medicine_label', label: 'Medicine leaflet', category: 'knowledge', kind: 'api', provider: 'openFDA drug labels, DailyMed links',
    description: 'Read the official US label of a medicine in parts a person can use: warnings first, who should not take it, how to take it, side effects, what not to mix, pregnancy, storing. For two to five medicines it quotes the sentences in which one label names the other. It gives no score and no advice.',
    auth: 'optional', authEnv: 'OPENFDA_API_KEY', rateLimit: '1,000 a day without a key, shared with the recall check; 120,000 with a free one',
    license: 'commercial-ok', licenseNote: 'openFDA data is free to use (CC0) and credited on the card. The FDA asks that it is not used to decide on medical care, and the card says so. DailyMed is only linked to.',
    dataShape: 'Leaflet card: the label in parts, boxed warnings, search in the label, pairs of medicines with quoted sentences, emergency number, the person\u2019s own list on their device.', docsUrl: 'https://open.fda.gov/apis/drug/label/',
    keywords: ['medicine', 'medicines', 'medication', 'medications', 'drug label', 'leaflet', 'package insert', 'patient information', 'side effects', 'side effect', 'drug interaction', 'drug interactions', 'contraindications', 'boxed warning', 'dosage', 'overdose', 'painkiller', 'antibiotic', 'prescription', 'over the counter', 'mix medicines', 'pharmacist', 'my medicines', 'drug shortage']
  },
  {
    name: 'find_products', label: 'Product finder', category: 'search', kind: 'api', provider: 'Shopify Global Catalog, the web, recall registers',
    description: 'Choose something to buy: two to six real models side by side with live offers from several shops, specs with the page each is from, what testers liked and disliked, and whether a recall names it. The person changes budget and what matters, and the order moves.',
    auth: 'optional', authEnv: 'SHOPIFY_CATALOG_CLIENT_ID', rateLimit: '5 questions a second; without a key the limit is shared by everyone at one address',
    license: 'attribution', licenseNote: 'Every offer names its shop and links to it. Prices and stock are kept ten minutes at most, so a saved card asks again when it is opened. Specs and quotes are short, copied from the page they link to.',
    dataShape: 'Product card: ranked models, offers with price, shop and stock, specs with sources, liked and disliked quotes, recall check.', docsUrl: 'https://shopify.dev/docs/agents/catalog',
    keywords: ['product', 'products', 'shopping', 'which one should i buy', 'should i buy', 'worth buying', 'good price', 'good deal', 'best price', 'where to buy', 'in stock', 'cheapest', 'alternatives to', 'compare products', 'product comparison', 'product review', 'gift', 'gift ideas', 'laptop', 'headphones', 'dishwasher', 'running shoes', 'appliance', 'gadget']
  },
  // ----------------------------------------------------------------- places -----
  {
    name: 'find_places', label: 'Places / local', category: 'places', kind: 'builtin', provider: 'OpenStreetMap / Foursquare',
    description: 'Find nearby restaurants, cafes, hotels, shops and POIs with distance, hours and a map.',
    auth: 'optional', authEnv: 'FOURSQUARE_API_KEY', rateLimit: 'OSM fair use; Foursquare lifts ratings/photos',
    dataShape: 'Local card: name, distance, hours, website + map.', docsUrl: 'https://www.openstreetmap.org',
    keywords: ['restaurant', 'food', 'eat', 'cafe', 'coffee', 'bar', 'hotel', 'pharmacy', 'atm', 'shop', 'near me', 'nearby', 'places']
  },
  {
    name: 'show_map', label: 'Maps', category: 'places', kind: 'builtin', provider: 'OpenStreetMap (Leaflet)',
    description: 'Show an interactive map with markers and optional routes.',
    auth: 'none', rateLimit: 'Nominatim ~1 req/s geocoding',
    dataShape: 'Interactive map artifact with markers/route.', docsUrl: 'https://leafletjs.com',
    keywords: ['map', 'where is', 'directions', 'route', 'navigate', 'located', 'location of']
  },
  {
    name: 'get_directions', label: 'Directions', category: 'places', kind: 'builtin', provider: 'FOSSGIS OSRM (OpenStreetMap)',
    description: 'Real drive/walk/bike routes between two places with ETAs, distances and alternatives, on an animated map with a transport-mode toggle. Transit deep-links to Google Maps.',
    auth: 'none', rateLimit: 'FOSSGIS demo server fair use (budgeted 20/min)',
    dataShape: 'Directions card: mode pills, ETA/distance, animated route + alternatives.', docsUrl: 'https://routing.openstreetmap.de/about.html',
    keywords: ['directions', 'route', 'how do i get to', 'travel time', 'drive time', 'commute', 'walk', 'bike', 'eta', 'navigation']
  },
  // ----------------------------------------------------------------- travel -----
  {
    name: 'render_boarding_pass', label: 'Boarding pass', category: 'travel', kind: 'builtin', provider: 'DreamStream (in-app)',
    description: 'A wallet-style boarding pass card — route, gate/seat/group, status glow, QR code, and a flip side with fare class, baggage and tips.',
    auth: 'none', rateLimit: 'Unlimited (renders locally; QR via goqr.me)',
    dataShape: 'Flip card: pass front + details back, status-tinted.', docsUrl: 'https://dreamstream.app',
    keywords: ['boarding pass', 'flight', 'my flight', 'gate', 'seat', 'departure', 'check in', 'flight details', 'plane ticket']
  },
  {
    name: 'render_world_clocks', label: 'World clocks', category: 'travel', kind: 'builtin', provider: 'DreamStream (in-app, Intl)',
    description: 'Live ticking clocks for several places with day/night + sleep shading and a "good time to call home?" indicator for two zones.',
    auth: 'none', rateLimit: 'Unlimited (ticks locally, no API)',
    dataShape: 'Analog + digital clocks per zone, call-window hint.', docsUrl: 'https://dreamstream.app',
    keywords: ['world clock', 'time zones', 'timezone twins', 'time at home', 'call home', 'what time is it there', 'jet lag', 'time difference clock']
  },
  {
    name: 'render_packing_list', label: 'Packing list', category: 'travel', kind: 'builtin', provider: 'DreamStream (in-app, progress saved locally)',
    description: 'An interactive packing checklist generated from the trip (weather, length, activities) — grouped items the user checks off, progress persists.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Grouped checklist + progress ring + tips.', docsUrl: 'https://dreamstream.app',
    keywords: ['packing list', 'what to pack', 'pack for', 'suitcase', 'luggage list', 'packing checklist', 'travel checklist']
  },
  {
    name: 'render_trip_countdown', label: 'Trip countdown', category: 'travel', kind: 'builtin', provider: 'DreamStream + Open-Meteo weather',
    description: 'A live ticking countdown to departure with destination, a live destination weather strip and a prep checklist.',
    auth: 'none', rateLimit: 'Weather fair use (Open-Meteo, keyless)',
    dataShape: 'Countdown hero: D/H/M/S, weather strip, checklist.', docsUrl: 'https://dreamstream.app',
    keywords: ['countdown', 'days until', 'how long until my trip', 'trip countdown', 'departure countdown', 'days to go', 'upcoming trip']
  },
  {
    name: 'get_flight_status', label: 'Flight tracker', category: 'travel', kind: 'builtin', provider: 'aviationstack (HTTPS key only)',
    description: 'Track a flight — status, delays, terminal/gate and a route-progress arc, live from aviationstack. Without a live source the card shows the flight number and a link to check it on the web, never times, gates or delays.',
    auth: 'optional', authEnv: 'AVIATIONSTACK_API_KEY', rateLimit: 'Per aviationstack plan; only plans with HTTPS work (a free HTTP-only key counts as no key); budgeted 5/min, 30/day (PROVIDER_BUDGETS raises it)',
    license: 'conditional', licenseNote: 'aviationstack data needs a paid plan for HTTPS; the key is never sent over plain HTTP.',
    dataShape: 'Tracker card: route arc with plane position, times, delays, gates (live); flight number + web link (no live source).', docsUrl: 'https://aviationstack.com/documentation',
    keywords: ['flight status', 'track flight', 'is my flight on time', 'flight delayed', 'where is flight', 'arrival time', 'departure status', 'flight tracker']
  },
  {
    name: 'search_flights', label: 'Flight deals', category: 'travel', kind: 'builtin', provider: 'Ignav, then Travelpayouts (when keyed)',
    description: 'Search flights for a route and exact dates (one way or round trip). ALWAYS use this for flight price, deal and option questions instead of web_search: even without a key it returns a card with a link that opens the exact route and dates (web snippets are NOT about those dates). With IGNAV_API_KEY it shows live fares: airline, price per person, total time, stops and layovers, cheapest first. With TRAVELPAYOUTS_TOKEN it shows fares travellers have seen lately, marked as not live.',
    auth: 'optional', authEnv: 'IGNAV_API_KEY', rateLimit: 'Ignav: 1,000 searches free once, then from $2 per 1,000; budgeted 20/min, 32/day (PROVIDER_BUDGETS raises it). Travelpayouts: free token.',
    license: 'conditional', licenseNote: 'Ignav says commercial use is allowed; read its terms before launch. Prices are kept for minutes only. Travelpayouts fares are cached, not live, and are labelled so.',
    dataShape: 'Flight-deals card: rows of airline, price, total duration, stops/layovers; cheapest & fastest badged.', docsUrl: 'https://ignav.com/docs',
    keywords: ['flight', 'flights', 'flight to', 'flight from', 'plane ticket', 'flight deals', 'cheap flights', 'cheapest flight', 'book a flight', 'flights to', 'flights from', 'airfare', 'one way flight', 'round trip flight', 'flight prices', 'best flights', 'plane tickets', 'find flights', 'one way', 'one-way', 'round trip', 'round-trip', 'roundtrip', 'fly to', 'fly from', 'flying to', 'flying from', 'fly', 'flying', 'nonstop', 'non-stop', 'layover', 'airline', 'airlines', 'tickets to', 'deal from', 'deal to']
  },
  {
    name: 'render_trip_budget', label: 'Trip budget burn', category: 'travel', kind: 'builtin', provider: 'DreamStream (in-app)',
    description: 'What a trip has cost against its budget: what a day may still cost, by day and by kind, in two currencies, and what is not counted.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Spent against budget by day and by kind, expenses, what is left a day.', docsUrl: 'https://dreamstream.app',
    keywords: ['trip budget', 'travel budget', 'am i on budget', 'spending on trip', 'budget burn', 'overspend', 'travel expenses', 'vacation budget']
  },
  {
    name: 'render_cheatsheet', label: 'Destination cheat-sheet', category: 'travel', kind: 'builtin', provider: 'Checked list and Wikidata',
    description: 'Phrases to show large or hear, checked emergency numbers, plugs and mains for a country from Wikidata, and tipping, cash and tap water as told.',
    auth: 'none', rateLimit: 'Wikimedia\'s own limits; kept for a week',
    dataShape: 'Facts grid + phrases + warnings + etiquette.', docsUrl: 'https://dreamstream.app',
    keywords: ['cheat sheet', 'what should i know about', 'emergency number', 'tipping in', 'plug type', 'local customs', 'phrases', 'scams in', 'travel tips for']
  },
  {
    name: 'render_loyalty_wallet', label: 'Loyalty wallet', category: 'travel', kind: 'builtin', provider: 'DreamStream (in-app)',
    description: 'Airline, hotel and shop points in one place: what expires first, how far the next tier is, and what a point is worth for a booking with two prices.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Balances, tiers on one scale, a year of expiry dates, points against money.', docsUrl: 'https://dreamstream.app',
    keywords: ['loyalty', 'miles', 'points balance', 'frequent flyer', 'hotel points', 'status tier', 'redeem points', 'membership', 'rewards']
  },
  // -------------------------------------------------------------- knowledge -----
  {
    name: 'wiki_lookup', label: 'Wikipedia', category: 'knowledge', kind: 'api', provider: 'Wikipedia REST',
    description: 'Encyclopedic summary of a topic, person, place, event or concept.',
    auth: 'none', rateLimit: '~200 req/s per IP (no key)',
    dataShape: 'Document card: image, extract + source link (downloadable).', docsUrl: 'https://www.mediawiki.org/wiki/API:REST_API',
    keywords: ['wikipedia', 'who is', 'history of', 'about', 'encyclopedia', 'biography', 'background']
  },
  {
    name: 'search_books', label: 'Books', category: 'knowledge', kind: 'api', provider: 'Open Library',
    description: 'Find a book by title, author, subject or a line somebody remembers, choose an edition by language, length and year, and get it: free text, free recording, a library or a shop. No key needed. Recordings come from LibriVox.',
    auth: 'none', rateLimit: 'Up to 3 requests a second for an app that names itself (we stay under it)',
    license: 'commercial-ok', licenseNote: 'Open Library asks for light use and a link back; LibriVox recordings are public domain in the USA. Free texts are linked, never copied by the server.',
    dataShape: 'Book card: covers to browse, editions, reading time, a player and ways to get it.', docsUrl: 'https://openlibrary.org/developers/api',
    keywords: ['books', 'novel', 'novels', 'author', 'isbn', 'audiobook', 'audiobooks', 'paperback', 'translation of', 'edition of', 'book about', 'book like', 'book by', 'a book', 'who wrote']
  },
  {
    name: 'show_reading_shelf', label: 'Reading shelf', category: 'knowledge', kind: 'builtin', provider: 'DreamStream (in-app), Open Library',
    description: 'Your own shelf: want to read, reading and finished, with pages logged, the day you will finish and help to pick the next one. Only you can see it; the assistant can offer books for it but cannot read it.',
    auth: 'none', rateLimit: 'Unlimited (the shelf is yours; books are looked up at Open Library)',
    dataShape: 'Shelf card: progress, spines to put in order, pages by week, a yearly goal.', docsUrl: 'https://openlibrary.org/developers/api',
    keywords: ['reading list', 'bookshelf', 'my shelf', 'reading shelf', 'read next', 'finished reading', 'started reading', 'pages today', 'reading goal', 'am i reading', 'on page']
  },
  {
    name: 'search_papers', label: 'Research papers', category: 'knowledge', kind: 'api', provider: 'arXiv',
    description: 'Search academic/research papers across sciences with abstracts.',
    auth: 'none', rateLimit: '1 request / 3s suggested',
    dataShape: 'Document card: linked papers with authors + abstracts.', docsUrl: 'https://info.arxiv.org/help/api',
    keywords: ['paper', 'papers', 'research', 'arxiv', 'study', 'academic', 'scientific', 'preprint', 'citation']
  },
  {
    name: 'hacker_news', label: 'Hacker News', category: 'knowledge', kind: 'api', provider: 'HN (Algolia)',
    description: 'Tech, startup and programming stories the dev community is discussing.',
    auth: 'none', rateLimit: '~10,000 req/hr (no key)',
    dataShape: 'News card (split reader): stories with points/comments.', docsUrl: 'https://hn.algolia.com/api',
    keywords: ['hacker news', 'hn', 'tech news', 'startup', 'show hn', 'developer community', 'trending tech']
  },
  // ----------------------------------------------------------------- words ------
  {
    name: 'define_word', label: 'Dictionary', category: 'words', kind: 'api', provider: 'Free Dictionary',
    description: 'Definitions, part of speech, examples, phonetics and synonyms of a word.',
    auth: 'none', rateLimit: 'Fair use (no key)',
    dataShape: 'Document card: phonetics, senses, examples, synonyms.', docsUrl: 'https://dictionaryapi.dev',
    keywords: ['define', 'definition', 'meaning', 'what does', 'mean', 'dictionary', 'pronounce', 'spelling']
  },
  {
    name: 'word_assoc', label: 'Word associations', category: 'words', kind: 'api', provider: 'Datamuse',
    description: 'Synonyms, antonyms, rhymes and related words for brainstorming and writing.',
    auth: 'none', rateLimit: '100,000 req/day (no key)',
    dataShape: 'Text: list of associated words.', docsUrl: 'https://www.datamuse.com/api',
    keywords: ['synonym', 'antonym', 'rhyme', 'rhymes with', 'similar word', 'related word', 'thesaurus', 'word for']
  },
  // ------------------------------------------------------------------ geo -------
  {
    name: 'country_info', label: 'Country facts', category: 'geo', kind: 'api', provider: 'Wikidata (+ flagcdn.com flag image)',
    description: 'Capital, population, continent, official languages, currency, area and flag of a country.',
    auth: 'none', rateLimit: 'Keyless; budgeted 30/min, 1,000/day (up to 6 calls a look-up, usually 2-3; answers cached a day)',
    license: 'commercial-ok', licenseNote: 'Wikidata data is CC0. When it does not answer, the tool says the source is offline, never "not found".',
    dataShape: 'Metric board: population, area, capital, continent, currency, languages + flag.', docsUrl: 'https://www.wikidata.org/wiki/Wikidata:Data_access',
    keywords: ['country', 'capital', 'population', 'currency of', 'flag', 'nation', 'demographics']
  },
  {
    name: 'ip_lookup', label: 'IP geolocation', category: 'geo', kind: 'api', provider: 'IPinfo Lite',
    description: 'Geolocate an IP address or domain — country, continent and network/ISP. Needs a free IPinfo token; without one it says IP lookup needs a configured data source.',
    auth: 'required', authEnv: 'IPINFO_TOKEN', rateLimit: 'IPinfo Lite: unlimited (free token, HTTPS)',
    license: 'attribution', licenseNote: 'IPinfo Lite is free for commercial use with attribution. No keyless fallback (ip-api.com was plain HTTP and non-commercial).',
    dataShape: 'Text: country, continent, ASN and network.', docsUrl: 'https://ipinfo.io/lite',
    keywords: ['ip', 'ip address', 'geolocate', 'whois', 'server location', 'hostname', 'isp']
  },
  {
    name: 'public_holidays', label: 'Public holidays', category: 'geo', kind: 'builtin', provider: 'date-holidays (list in the app)',
    description: 'National/public holidays for a country and year.',
    auth: 'none', rateLimit: 'None for the years in the list',
    license: 'attribution', licenseNote: 'date-holidays is an open list (CC BY-SA 4.0), credited beside the answer.',
    dataShape: 'Data table: date, holiday, weekday.', docsUrl: 'https://github.com/commenthol/date-holidays',
    keywords: ['holiday', 'holidays', 'public holiday', 'bank holiday', 'day off', 'national day']
  },
  {
    name: 'sun_times', label: 'Sunrise / sunset', category: 'geo', kind: 'builtin', provider: 'Worked out in the app',
    description: 'Sunrise, sunset, solar noon and day length for a place, today or on a date.',
    auth: 'none', rateLimit: 'None (a small place may need one look-up)',
    license: 'attribution', licenseNote: 'The sun is computed. Places come from GeoNames (CC BY 4.0) and OpenStreetMap (ODbL).',
    dataShape: 'Metric board: sunrise, sunset, solar noon, day length, in the time of the place.', docsUrl: 'https://gml.noaa.gov/grad/solcalc/',
    keywords: ['sunrise', 'sunset', 'golden hour', 'daylight', 'day length', 'solar noon', 'dawn', 'dusk']
  },
  {
    name: 'world_time', label: 'World time', category: 'geo', kind: 'builtin', provider: 'Time zones in the app',
    description: 'Current local date/time and UTC offset for a place, country or timezone.',
    auth: 'none', rateLimit: 'None (a small place may need one look-up)',
    license: 'attribution', licenseNote: 'The time is computed. Places come from GeoNames (CC BY 4.0) and OpenStreetMap (ODbL).',
    dataShape: 'Live world-clock card + local time text.', docsUrl: 'https://www.iana.org/time-zones',
    keywords: ['time in', 'what time', 'timezone', 'current time', 'utc offset', 'time difference', 'clock']
  },
  {
    name: 'zip_lookup', label: 'Postal codes', category: 'geo', kind: 'api', provider: 'Zippopotam',
    description: 'Resolve a postal/ZIP code to place, region and coordinates.',
    auth: 'none', rateLimit: 'Fair use (no key)',
    dataShape: 'Data table: place, region, coordinates.', docsUrl: 'https://www.zippopotam.us',
    keywords: ['zip', 'zip code', 'postal code', 'postcode', 'area code', 'what city is']
  },
  // ----------------------------------------------------------------- space ------
  {
    name: 'iss_location', label: 'ISS tracker', category: 'space', kind: 'api', provider: 'Where the ISS at?',
    description: "Where the International Space Station is at the moment you ask, with the time, altitude and speed.",
    auth: 'none', rateLimit: '~1 req/s (no key)',
    dataShape: 'Map: the point under the station, with its time, altitude and speed.', docsUrl: 'https://wheretheiss.at/w/developer',
    keywords: ['iss', 'space station', 'international space station', 'where is the iss', 'satellite position']
  },
  {
    name: 'earthquakes', label: 'Earthquakes', category: 'space', kind: 'api', provider: 'USGS',
    description: 'Recent earthquakes with magnitude and a map: the strongest worldwide, or those around one place.',
    auth: 'none', rateLimit: 'Fair use (no key)',
    dataShape: 'Map: quake pins (magnitude/place, depth/time).', docsUrl: 'https://earthquake.usgs.gov/fdsnws/event/1',
    keywords: ['earthquake', 'earthquakes', 'seismic', 'tremor', 'magnitude', 'quake', 'richter']
  },
  {
    name: 'space_launches', label: 'Rocket launches', category: 'space', kind: 'api', provider: 'Launch Library 2 (The Space Devs)',
    description: 'Upcoming or recent rocket launches of any country or company: when, from where, what flies, how it went and where to watch.',
    auth: 'optional', authEnv: 'LAUNCH_LIBRARY_KEY', rateLimit: '15 an hour without a key; two lists for everyone, kept 15 minutes',
    license: 'attribution', licenseNote: 'Free in products that add something of their own; credited on the card. A picture is shown only with its own credit.',
    dataShape: 'Launch card: countdown, how sure the time is, rocket, pad, mission, webcast.', docsUrl: 'https://thespacedevs.com/llapi',
    keywords: ['rocket', 'rocket launch', 'launch', 'launches', 'spacex', 'falcon', 'starship', 'ariane', 'mission', 'liftoff', 'space flight']
  },
  {
    name: 'sky_tonight', label: 'Sky tonight', category: 'space', kind: 'api', provider: 'Worked out here; MET Norway, NOAA, CelesTrak',
    description: 'The night sky over one place on one night: which planets are up and where to look, the Moon, how dark it gets, meteors, eclipses to come, northern lights and crossings of the space station. Also says what a bright light in one direction is.',
    auth: 'none', rateLimit: 'No key. Positions are worked out here; cloud is kept half an hour for a place, storms and the station orbit are read once for everyone',
    license: 'attribution', licenseNote: 'MET Norway CC BY 4.0, credited on the card. NOAA is US government data. The use terms of CelesTrak for a paid product are not stated: it can be left out with SKY_STATION=off.',
    dataShape: 'Sky card: a map of the sky with an hour slider, what is up, what spoils the night, dates ahead.', docsUrl: 'https://www.swpc.noaa.gov/content/data-access',
    keywords: ['night sky', 'stargazing', 'stars', 'planets', 'planet', 'constellation', 'constellations', 'moon phase', 'full moon', 'new moon', 'moonrise', 'eclipse', 'lunar eclipse', 'solar eclipse', 'meteor shower', 'shooting stars', 'perseids', 'geminids', 'northern lights', 'southern lights', 'aurora', 'milky way', 'venus', 'jupiter', 'saturn', 'telescope', 'binoculars', 'space station pass', 'bright light in the sky', 'sky tonight']
  },
  {
    name: 'nasa_apod', label: 'NASA picture of the day', category: 'space', kind: 'api', provider: 'NASA APOD',
    description: "NASA's Astronomy Picture of the Day with an expert explanation.",
    auth: 'optional', authEnv: 'NASA_API_KEY', rateLimit: 'DEMO_KEY: 30/hr, 50/day · key: 1,000/hr',
    dataShape: 'Image + explanation + date.', docsUrl: 'https://api.nasa.gov',
    keywords: ['apod', 'astronomy picture', 'nasa', 'space image', 'space photo', 'picture of the day']
  },
  // ------------------------------------------------------------------ food ------
  {
    name: 'find_recipe', label: 'Recipes', category: 'food', kind: 'api', provider: 'Recipe pages (schema.org), TheMealDB with a key',
    description: 'Real recipes for a dish, or for what is in the kitchen in the order of what is missing, each with its ingredients, times and a link.',
    auth: 'optional', authEnv: 'THEMEALDB_API_KEY', rateLimit: 'A few recipe pages for each question, kept for a day',
    license: 'conditional', licenseNote: 'Ingredients and times only, with a link: the method stays on its page. TheMealDB is asked only with a supporter key.',
    dataShape: 'Cooking card: recipes to choose from, what is missing, times, links.', docsUrl: 'https://schema.org/Recipe',
    keywords: ['recipe', 'recipes', 'cook', 'cooking', 'how to make', 'dish', 'meal', 'ingredients', 'food recipe', 'what can i make', 'what can i cook', 'in my fridge', 'for dinner']
  },
  {
    name: 'cook_along', label: 'Cook along', category: 'food', kind: 'builtin', provider: 'DreamStream (in-app), recipe pages (schema.org)',
    description: 'One recipe on a kitchen screen: scale it, weigh it or use cups, follow it step by step with timers, swap what is missing, and send the rest to the shopping list.',
    auth: 'none', rateLimit: 'Unlimited; a page is read once a day',
    license: 'commercial-ok', licenseNote: 'Cup weights from the USDA and safe temperatures from FoodSafety.gov are public domain.',
    dataShape: 'Cooking card: ingredients, steps, timers, swaps, safe temperatures.', docsUrl: 'https://www.foodsafety.gov/food-safety-charts/safe-minimum-internal-temperatures',
    keywords: ['recipe', 'cook', 'cooking', 'bake', 'baking', 'how to make', 'how do i cook', 'step by step recipe', 'servings', 'scale the recipe', 'ingredients', 'cooking timer', 'cups to grams', 'substitute for']
  },
  {
    name: 'find_cocktail', label: 'Cocktails', category: 'food', kind: 'api', provider: 'Recipe pages (schema.org), TheCocktailDB with a key',
    description: 'Real recipes for a cocktail or another mixed drink, with measures and a link.',
    auth: 'optional', authEnv: 'THECOCKTAILDB_API_KEY', rateLimit: 'A few recipe pages for each question, kept for a day',
    license: 'conditional', licenseNote: 'Ingredients and measures only, with a link: the method stays on its page. TheCocktailDB is asked only with a supporter key.',
    dataShape: 'Cooking card: drinks to choose from, measures, links.', docsUrl: 'https://schema.org/Recipe',
    keywords: ['cocktail', 'drink', 'mocktail', 'bartender', 'mixology', 'how to make a', 'margarita', 'mojito']
  },
  // ------------------------------------------------------------ entertainment ---
  {
    name: 'pokemon_info', label: 'Pokémon', category: 'entertainment', kind: 'api', provider: 'PokéAPI',
    description: 'Pokémon types, stats, height/weight and artwork.',
    auth: 'none', rateLimit: 'Fair use (caching encouraged)',
    dataShape: 'Metric board: base-stat gauges, type, size + artwork.', docsUrl: 'https://pokeapi.co',
    keywords: ['pokemon', 'pokémon', 'pikachu', 'pokedex', 'pokémon stats', 'pokemon type']
  },
  {
    name: 'trivia_questions', label: 'Trivia / quiz', category: 'entertainment', kind: 'api', provider: 'Open Trivia DB',
    description: 'Trivia/quiz questions with answers across categories and difficulties.',
    auth: 'none', rateLimit: '1 req / 5s per IP',
    dataShape: 'Text: questions, options, answers.', docsUrl: 'https://opentdb.com/api_config.php',
    keywords: ['trivia', 'quiz', 'quiz me', 'questions', 'ask me', 'game night', 'trivia questions']
  },
  {
    name: 'play_game', label: 'Mini-games', category: 'entertainment', kind: 'builtin', provider: 'DreamStream (in-app, plays locally)',
    description: 'Drop a fully playable mini-game into the chat — Snake, Brick breaker (paddle), 2048 or Memory match — with keyboard + touch controls, Compact/Medium/Large sizes and a fullscreen toggle.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Interactive game card: canvas/DOM game, score + best, resizable, fullscreen.', docsUrl: 'https://dreamstream.app',
    keywords: ['game', 'games', 'play', 'play a game', 'snake', 'breakout', 'brick breaker', '2048', 'memory', 'memory match', 'concentration', 'matching game', 'arcade', 'mini game', 'bored', 'take a break']
  },
  {
    name: 'tv_show', label: 'TV shows', category: 'entertainment', kind: 'api', provider: 'TVmaze',
    description: 'A series: the next episode and when, every episode with what viewers gave it, seasons, cast, who made it, channel, critics and what it is about. The trailer plays in the card.',
    auth: 'none', rateLimit: '~20 calls / 10s (no key)',
    license: 'attribution', licenseNote: 'CC BY-SA 4.0: free for commercial use with credit and a link, both on the card.',
    dataShape: 'Series card: next episode, all episodes rated on one scale, trailer, critics, where to watch, cast.', docsUrl: 'https://www.tvmaze.com/api',
    keywords: ['tv show', 'series', 'episode', 'next episode', 'season', 'sitcom', 'show about', 'aired', 'tv series', 'renewed', 'cancelled show']
  },
  {
    name: 'film_lookup', label: 'Films', category: 'entertainment', kind: 'api', provider: 'Wikidata and Wikipedia',
    description: 'A film: year, director, cast and roles, length, genre, what critics gave it and plot. The trailer plays in the card. For cinema times it finds and reads the cinema or listings page.',
    auth: 'none', rateLimit: 'Fair use; answers kept a day',
    license: 'attribution', licenseNote: 'Facts from Wikidata (CC0), words from Wikipedia (CC BY-SA 4.0, credited). Posters are not free to use, so only Wikimedia Commons pictures are shown.',
    dataShape: 'Film card: trailer, critics on one scale with their counts, where to watch, cast, summary, links.', docsUrl: 'https://www.wikidata.org/wiki/Wikidata:Data_access',
    keywords: ['film', 'films', 'movie', 'movies', 'directed', 'cast of', 'actor', 'actress', 'who plays', 'cinema', 'showtimes', 'box office']
  },
  {
    name: 'sports_matches', label: 'Sports', category: 'entertainment', kind: 'api', provider: 'openfootball, official league sites',
    description: 'Football fixtures, results and tables of eight European leagues. For any other sport or competition, and for the latest scores, it finds and reads the official page.',
    auth: 'none', rateLimit: 'None (files; kept an hour)',
    license: 'commercial-ok', licenseNote: 'openfootball is public domain, kept by volunteers: results come late, and the card says up to when. The free live score feeds we checked do not allow a commercial app.',
    dataShape: 'Match card: fixtures, results, table, link to the league.', docsUrl: 'https://github.com/openfootball/football.json',
    keywords: ['football', 'soccer', 'match', 'matches', 'fixture', 'fixtures', 'scores', 'final score', 'league table', 'standings', 'premier league', 'champions league', 'bundesliga', 'la liga', 'serie a', 'nba', 'nfl', 'mlb', 'nhl', 'formula 1', 'grand prix', 'cricket', 'tennis', 'kick off', 'who won']
  },
  {
    name: 'transit_departures', label: 'Departures', category: 'geo', kind: 'api', provider: 'TfL, opentransportdata.swiss, Entur',
    description: 'The next trains, trams, buses and boats from a station: live for London, Switzerland and Norway. Elsewhere it finds and reads the operator page.',
    auth: 'optional', authEnv: 'TFL_APP_KEY', rateLimit: 'TfL ~50 a minute without a key; a board is kept 30 seconds',
    license: 'attribution', licenseNote: 'TfL open data ("Powered by TfL Open Data"), Swiss timetable data (opentransportdata.swiss), Entur (NLOD): commercial use with the credit on the card.',
    dataShape: 'Departure board: line, destination, planned and expected time, platform, delays.', docsUrl: 'https://api.tfl.gov.uk',
    keywords: ['departure', 'departures', 'next train', 'next bus', 'next tram', 'train from', 'train station', 'timetable', 'tube', 'metro', 'subway', 'train times', 'bus times', 'public transport']
  },
  {
    name: 'anime_info', label: 'Anime', category: 'entertainment', kind: 'api', provider: 'Jikan (MyAnimeList)',
    description: 'Anime score, episodes, year, genres and synopsis.',
    auth: 'none', rateLimit: '3 req/s, 60 req/min (no key)',
    dataShape: 'Document card: poster, facts, synopsis.', docsUrl: 'https://jikan.moe',
    keywords: ['anime', 'manga', 'myanimelist', 'mal', 'otaku', 'anime about', 'studio ghibli']
  },
  {
    name: 'random_joke', label: 'Jokes', category: 'entertainment', kind: 'api', provider: 'icanhazdadjoke',
    description: 'A random clean joke.',
    auth: 'none', rateLimit: 'Fair use (no key)',
    dataShape: 'Text: one joke.', docsUrl: 'https://icanhazdadjoke.com',
    keywords: ['joke', 'jokes', 'make me laugh', 'funny', 'pun', 'dad joke']
  },
  {
    name: 'random_advice', label: 'Advice', category: 'entertainment', kind: 'api', provider: 'Advice Slip',
    description: 'A random piece of advice or wisdom.',
    auth: 'none', rateLimit: 'Fair use (no key)',
    dataShape: 'Text: one piece of advice.', docsUrl: 'https://api.adviceslip.com',
    keywords: ['advice', 'tip', 'wisdom', 'give me advice', 'words of wisdom']
  },
  {
    name: 'useless_fact', label: 'Random facts', category: 'entertainment', kind: 'api', provider: 'uselessfacts',
    description: 'A random interesting trivia fact.',
    auth: 'none', rateLimit: 'Fair use (no key)',
    dataShape: 'Text: one fact + source.', docsUrl: 'https://uselessfacts.jsph.pl',
    keywords: ['random fact', 'fun fact', 'interesting fact', 'tell me a fact', 'did you know']
  },
  // ------------------------------------------------------------------- dev ------
  {
    name: 'github_repo', label: 'GitHub repos', category: 'dev', kind: 'api', provider: 'GitHub',
    description: 'Search GitHub repositories by popularity — stars, language, license.',
    auth: 'optional', authEnv: 'GITHUB_TOKEN', rateLimit: '10 req/min keyless · 30/min with token',
    dataShape: 'Data table: repos × stars/forks/issues/language.', docsUrl: 'https://docs.github.com/rest',
    keywords: ['github', 'repo', 'repository', 'open source', 'library for', 'package on github', 'star']
  },
  {
    name: 'official_page', label: 'GitHub page, filled in', category: 'dev', kind: 'builtin', provider: 'GitHub (link only)',
    description: 'A button that opens a GitHub codespace or the new repository page with the details filled in. The person finishes it there.',
    auth: 'none', rateLimit: 'No provider call',
    dataShape: 'Next steps card with an official link.', docsUrl: 'https://docs.github.com/en/codespaces/setting-up-your-project-for-codespaces/setting-up-your-repository/facilitating-quick-creation-and-resumption-of-codespaces',
    keywords: ['codespace', 'codespaces', 'new repo', 'create a repo', 'create a repository']
  },
  {
    name: 'npm_package', label: 'npm packages', category: 'dev', kind: 'api', provider: 'npm registry',
    description: 'npm package version, license, homepage and weekly downloads.',
    auth: 'none', rateLimit: 'Fair use (no key)',
    dataShape: 'Metric board: version, weekly downloads, license, deps.', docsUrl: 'https://github.com/npm/registry',
    keywords: ['npm', 'node package', 'javascript library', 'npm package', 'yarn', 'pnpm']
  },
  {
    name: 'pypi_package', label: 'PyPI packages', category: 'dev', kind: 'api', provider: 'PyPI',
    description: 'PyPI (Python) package version, summary, author and license.',
    auth: 'none', rateLimit: 'Fair use (no key)',
    dataShape: 'Metric board: version, license, author.', docsUrl: 'https://warehouse.pypa.io/api-reference/json.html',
    keywords: ['pypi', 'pip', 'python package', 'python library', 'pip install']
  },
  {
    name: 'qr_code', label: 'QR codes', category: 'dev', kind: 'api', provider: 'goqr.me',
    description: 'Generate a QR code image encoding text, a URL or Wi-Fi credentials.',
    auth: 'none', rateLimit: 'Fair use (no key)',
    dataShape: 'Generated QR code image.', docsUrl: 'https://goqr.me/api',
    keywords: ['qr code', 'qr', 'generate qr', 'barcode', 'make a qr']
  },
  {
    name: 'predict_name', label: 'Name demographics', category: 'dev', kind: 'api', provider: 'Agify / Genderize / Nationalize',
    description: 'Predict likely age, gender and nationality of a first name (statistical).',
    auth: 'none', rateLimit: '100 names/day each (no key)',
    dataShape: 'Text: age, gender, nationality estimates.', docsUrl: 'https://agify.io',
    keywords: ['age of name', 'gender of name', 'nationality of name', 'name origin', 'how old is the name']
  },
  {
    name: 'nango_search_integrations', label: 'API connectors (discover)', category: 'dev', kind: 'api', provider: 'Nango (self-hosted)',
    description: 'List the third-party API integrations connectable through Nango (Slack, Google, Notion, Stripe, GitHub, …, 800+). Discover a provider before connecting it.',
    auth: 'required', authEnv: 'NANGO_SECRET_KEY', rateLimit: 'Self-hosted (your infra)',
    dataShape: 'Text: provider names + their integration ids (provider_config_key).', docsUrl: 'https://nango.dev/docs',
    keywords: ['integration', 'connector', 'oauth', 'connect api', 'third party', 'slack', 'notion', 'stripe', 'salesforce', 'nango']
  },
  {
    name: 'nango_connect_integration', label: 'API connectors (authorize)', category: 'dev', kind: 'api', provider: 'Nango (self-hosted)',
    description: 'Start an OAuth/connect flow so an end user authorizes a provider; returns a short-lived connect session token the app hands to the Nango Connect UI.',
    auth: 'required', authEnv: 'NANGO_SECRET_KEY', rateLimit: 'Self-hosted (your infra)',
    dataShape: 'Text: connect session token + link (30-min expiry).', docsUrl: 'https://nango.dev/docs/guides/api-authorization/authorize-in-your-app-default-ui',
    keywords: ['authorize', 'oauth', 'connect account', 'sign in with', 'link account', 'grant access', 'nango']
  },
  {
    name: 'nango_call_api', label: 'API connectors (proxy)', category: 'dev', kind: 'api', provider: 'Nango (self-hosted)',
    description: "Make an authenticated request to a connected provider's API via the Nango proxy (Nango injects the user's credentials and refreshes tokens). Verify real response shapes or call APIs at runtime.",
    auth: 'required', authEnv: 'NANGO_SECRET_KEY', rateLimit: "Self-hosted + the provider's own limits",
    dataShape: "Text: the provider's HTTP status + response body.", docsUrl: 'https://nango.dev/docs/guides/proxy-requests',
    keywords: ['call api', 'proxy', 'fetch from', 'api request', 'get data from', 'post to', 'nango']
  },
  {
    name: 'generate_image', label: 'Image generation', category: 'dev', kind: 'builtin', provider: 'Gemini · OpenAI · OpenRouter · Ideogram · Flux · xAI (BYOK — your account)',
    description: 'Generate a real image from a text prompt using your own account key (Gemini, OpenAI, OpenRouter, Ideogram, Flux or xAI). Name a model to pick one: Nano Banana 3, Nano Banana 2.1 or GPT Image 2.6. For illustrations, hero/cover images, icons, OG/share images.',
    auth: 'required', authEnv: 'GEMINI_API_KEY', rateLimit: "Your provider account's limits",
    dataShape: 'An image (shown to the user) + a short confirmation.', docsUrl: 'https://ai.google.dev/gemini-api/docs/image-generation',
    keywords: ['image', 'generate image', 'illustration', 'picture', 'art', 'hero image', 'icon', 'og image', 'cover', 'render image', 'imagen', 'ideogram', 'flux']
  },
  {
    name: 'offer_picture', label: 'Draw button', category: 'dev', kind: 'builtin', provider: 'DreamStream Images',
    description: 'Put a draw button in the chat for a picture the person asked for. It draws only on their tap, with the price shown first.',
    auth: 'none', rateLimit: 'No provider call',
    dataShape: 'Next steps card with one draw button.', docsUrl: 'https://ai.google.dev/gemini-api/docs/image-generation',
    keywords: ['draw me']
  },
  {
    name: 'render_video', label: 'HTML → MP4 video', category: 'dev', kind: 'api', provider: 'HyperFrames render worker (self-hosted)',
    description: 'Render a self-contained HTML/CSS/GSAP animation to an MP4 via a self-hosted headless-Chromium + ffmpeg worker. For motion graphics, promos, explainers.',
    auth: 'required', authEnv: 'STUDIO_VIDEO_RENDER_URL', rateLimit: 'Self-hosted (your infra)',
    dataShape: 'Text: a URL/path to the rendered MP4.', docsUrl: 'https://github.com/nexu-io/html-video',
    keywords: ['video', 'mp4', 'render', 'animation', 'motion graphics', 'hyperframes', 'html to video', 'promo', 'explainer']
  },
  {
    name: 'render_live_template', label: 'Live data artifact', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (html_template_v1)',
    description: 'Render a data-driven HTML artifact from an html_template_v1 template ({{ dot.path }} bindings, no JS) + a data object — for live dashboards/reports that re-render from data.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Safe, HTML-escaped interpolated HTML.', docsUrl: 'https://dreamstream.app',
    keywords: ['live', 'dashboard', 'template', 'data-driven', 'report', 'binding', 'interpolate', 'live artifact']
  },
  // ---------------------------------------------------------------- dataviz -----
  {
    name: 'render_chart', label: 'Charts', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (in-app SVG)',
    description: 'Render an interactive chart (line, area, bar, grouped/stacked bar, pie, donut, scatter) from data the model provides — visualize trends, comparisons, breakdowns and distributions.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Chart card with legend + hover tooltips.', docsUrl: 'https://dreamstream.app',
    keywords: ['chart', 'graph', 'plot', 'visualize', 'visualise', 'bar chart', 'line chart', 'pie chart', 'donut', 'scatter', 'trend', 'breakdown', 'distribution']
  },
  {
    name: 'render_ui', label: 'Generative UI', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (in-app SVG)',
    description: 'Compose a bespoke in-chat layout from building blocks (stack/row/grid + text, metrics, charts, tables, images, callouts) when no single fixed card fits — a mini dashboard or a structured, well-aligned response.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'A composed card built from the Primitive Kit (whitelisted blocks).', docsUrl: 'https://dreamstream.app',
    keywords: ['layout', 'dashboard', 'compose', 'custom', 'arrange', 'panel', 'structure', 'align', 'build ui', 'overview', 'summary card', 'side by side', 'comparison layout']
  },
  {
    name: 'render_react', label: 'Custom React component', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (sandboxed Sandpack)',
    description: 'Render a fully-custom interactive widget by writing a self-contained React (TSX) component, run in a sandboxed iframe. For genuinely bespoke interactions/visualizations, small single-screen apps, games and prototypes beyond the render_ui block kit. The substrate where a 21st.dev / shadcn MCP\'s generated component lands.',
    auth: 'none', rateLimit: 'Unlimited (runs client-side in a sandbox)',
    dataShape: 'A self-contained React component, rendered in a sandboxed iframe (tap to run).', docsUrl: 'https://dreamstream.app',
    keywords: ['react', 'component', 'custom widget', 'tsx', 'jsx', 'interactive', 'code widget', 'build component', 'bespoke', 'simulator', 'calculator', 'sandbox', '21st.dev', 'shadcn', 'build an app', 'make an app', 'mini app', 'prototype', 'mockup']
  },
  {
    name: 'build_3d_design', label: '3D design', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (in-app 3D)',
    description: 'Build or change an interactive 3D model of a physical object (a product, device, drone, robot, enclosure, piece of furniture, mechanism) from named parts with real sizes in millimetres and a material each. The person can turn it, zoom in, pull it apart and click any part; later messages change it part by part. Sizes and mass are estimates from simple shapes, not an engineering drawing.',
    auth: 'none', rateLimit: 'Unlimited (placed and checked in-app, no API, no model call of its own)',
    dataShape: 'An interactive 3D model card: named parts with sizes and materials, the overall size, the estimated mass and what the checks found.', docsUrl: 'https://dreamstream.app',
    // Phrases and words that mean a physical thing in 3D. Left out on purpose: bare "cad" (the Canadian dollar),
    // "stl" (an airport code), "prototype" (apps: render_react) and everyday words such as model, design, build, part.
    keywords: ['3d', '3d model', '3-d model', 'three dimensional', '3d print', 'cad model', 'cad drawing', 'cad file', 'stl file', 'hologram', 'holographic', 'exploded view', 'product design', 'industrial design', 'physical prototype', 'hardware prototype', 'enclosure', 'drone', 'quadcopter', 'robot arm']
  },
  {
    name: 'convert_data', label: 'Convert data', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (in-app, deterministic)',
    description: 'Deterministically parse and convert raw tabular data (CSV / TSV / JSON) between formats and preview it as a table — no hand-transcription. For "turn this into a CSV", "parse this data", "convert this JSON to a table", or reshaping pasted data before charting.',
    auth: 'none', rateLimit: 'Unlimited (parses locally, no API)',
    dataShape: 'Converted text + a sortable table preview.', docsUrl: 'https://dreamstream.app',
    keywords: ['convert', 'csv', 'tsv', 'json', 'parse', 'reshape', 'transform', 'to csv', 'to json', 'tabular', 'spreadsheet', 'clean data', 'format data']
  },
  {
    name: 'analyze_data', label: 'Analyze data', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (in-app, deterministic)',
    description: 'Deterministically compute statistics or group-by aggregations over raw tabular data (CSV/TSV/JSON) — descriptive stats per numeric column, or sum/avg/count/min/max grouped by a column. No model arithmetic. Returns a results table to chart.',
    auth: 'none', rateLimit: 'Unlimited (computes locally, no API)',
    dataShape: 'A statistics / aggregation results table.', docsUrl: 'https://dreamstream.app',
    keywords: ['analyze', 'analyse', 'statistics', 'stats', 'average', 'mean', 'median', 'sum', 'total', 'aggregate', 'group by', 'summarize', 'summarise', 'count by', 'min', 'max']
  },
  {
    name: 'transform_data', label: 'Transform data', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (in-app, deterministic)',
    description: 'Reshape tabular data deterministically — filter rows, sort, select/drop columns, limit. Clean or narrow raw CSV/TSV/JSON before charting or analyzing it (e.g. "top 10 by revenue", "only active rows", "keep name + score sorted desc"). Returns the reshaped data to chain into render_chart / analyze_data.',
    auth: 'none', rateLimit: 'Unlimited (transforms locally, no API)',
    dataShape: 'The reshaped data + a table preview.', docsUrl: 'https://dreamstream.app',
    keywords: ['filter', 'sort', 'select', 'top', 'limit', 'reshape', 'where', 'order by', 'columns', 'rows', 'narrow', 'clean', 'wrangle', 'subset']
  },
  {
    name: 'convert_image', label: 'Convert image', category: 'media', kind: 'builtin', provider: 'DreamStream (sharp, non-AI)',
    description: 'Deterministically convert or resize a JPG, PNG, WebP or GIF image to PNG/JPEG/WebP/AVIF with sharp — no AI touches the pixels. Takes an https URL or a data:image URI; SVG, HEIC, TIFF and PDF inputs are refused. For "convert this jpg to png", "make a webp", "resize to 512px".',
    auth: 'none', rateLimit: 'Unlimited (local libvips, no API)',
    dataShape: 'The converted image, shown inline.', docsUrl: 'https://dreamstream.app',
    keywords: ['convert image', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'resize', 'thumbnail', 'image format', 'compress image', 'shrink image', 'to png', 'to jpg']
  },
  {
    name: 'create_dashboard', label: 'Glass dashboard', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (in-app SVG)',
    description: 'Compose a customizable, drag-to-rearrange dashboard of live widgets — clocks across time zones, countdowns, stats, charts, checklists, progress rings, a minimalist globe with flight arcs, notes and links. Built for trackers, trip plans, study boards and overviews.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Widget board: clock, countdown, stat, chart, progress, list, globe, note, links.', docsUrl: 'https://dreamstream.app',
    keywords: ['dashboard', 'widgets', 'tracker', 'overview', 'planner', 'trip', 'flight', 'countdown', 'clock', 'study plan', 'watchlist', 'board', 'glass']
  },
  {
    name: 'show_metrics', label: 'Metric board', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (in-app SVG)',
    description: 'Show a board of KPI / stat tiles (value, delta, sparkline, progress ring, status) from data the model provides — dashboards, scorecards and at-a-glance summaries.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'KPI board: tiles with deltas, sparklines, rings.', docsUrl: 'https://dreamstream.app',
    keywords: ['dashboard', 'kpi', 'kpis', 'metrics', 'scorecard', 'stat board', 'at a glance', 'summary stats', 'overview']
  },
  {
    name: 'generate_quiz', label: 'Quiz / practice', category: 'learning', kind: 'builtin', provider: 'DreamStream (in-app, self-grading)',
    description: 'Generate an interactive, self-grading quiz (single-select, multi-select, true/false, short answer) to help the user learn or test a topic — with per-question explanations and hints.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Interactive quiz card: mixed-format questions, instant grading, score + explanations.', docsUrl: 'https://dreamstream.app',
    keywords: ['quiz', 'quiz me', 'test me', 'practice questions', 'practice problems', 'mcq', 'multiple choice', 'flashcards', 'assess', 'check my understanding', 'study', 'exam', 'review questions']
  },
  {
    name: 'sql_exercise', label: 'SQL playground', category: 'learning', kind: 'builtin', provider: 'DreamStream (sandboxed SQLite / sql.js)',
    description: 'Interactive SQL practice — the user writes and runs real queries against a sandboxed in-memory database, seeing real results and SQLite errors. For learning SQL, joins, aggregations and database basics.',
    auth: 'none', rateLimit: 'Auth + rate-limited; runs in an ephemeral in-memory DB (no filesystem/network).',
    dataShape: 'Runnable SQL editor + schema + task; live result table or error.', docsUrl: 'https://dreamstream.app',
    keywords: ['sql', 'sql exercise', 'practice sql', 'sql query', 'database', 'sqlite', 'joins', 'select query', 'learn sql', 'query practice', 'where clause', 'group by']
  },
  {
    name: 'code_exercise', label: 'Code playground (JS / Python)', category: 'learning', kind: 'builtin', provider: 'DreamStream (sandboxed Web Worker; Python via Pyodide)',
    description: 'Interactive JavaScript or Python practice — the user writes and runs real code in a sandboxed in-browser terminal, seeing real output and real errors/tracebacks. For learning JS or Python, methods, algorithms and general programming.',
    auth: 'none', rateLimit: 'Unlimited (runs locally in a sandboxed worker with a timeout; Python runtime lazy-loads once).',
    dataShape: 'Runnable JS/Python editor + task; live console output or error with stack/traceback.', docsUrl: 'https://dreamstream.app',
    keywords: ['javascript', 'js', 'python', 'py', 'code exercise', 'coding exercise', 'practice coding', 'practice javascript', 'practice python', 'run code', 'code playground', 'try it', 'algorithm practice', 'array methods', 'programming practice', 'leetcode']
  },
  {
    name: 'create_learning_path', label: 'Guided learning path', category: 'learning', kind: 'builtin', provider: 'DreamStream (in-app, progress tracked locally)',
    description: 'Build a guided, multi-module course the user follows inside chat: lessons, practice tasks, quiz/flashcard checkpoints and one-click practice prompts, with progress tracked across sessions. For "teach me X", study plans, curricula and skill roadmaps.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Interactive course card: modules → steps (read/practice/quiz/flashcards/project), per-step completion, progress ring.', docsUrl: 'https://dreamstream.app',
    keywords: ['learn', 'teach me', 'course', 'curriculum', 'study plan', 'roadmap', 'learning path', 'lesson plan', 'syllabus', 'get good at', 'master', 'bootcamp', 'guided learning']
  },
  {
    name: 'plan_trip', label: 'Trip planner', category: 'places', kind: 'builtin', provider: 'Many at once: flight fares, OpenStreetMap, Open-Meteo, Wikipedia and Wikivoyage, web search',
    description: 'Research a trip and show it on one board: flights, trains, buses and rides, stays, food for a diet, sights, past weather, holidays, entry rules, money, news and photos, looked up at the same time, with a source for every fact and a link where nothing was published. Also for one fare or route, and to change the trip already on the board.',
    auth: 'none', rateLimit: 'The sources\' own limits; live fares need IGNAV_API_KEY or TRAVELPAYOUTS_TOKEN',
    license: 'conditional', licenseNote: 'Each fact names its source, with the credit its licence asks for. The sources\' own rows here say what each allows.',
    dataShape: 'Trip board: time slider, prices by month, ways to travel, stays, food, sights, day plan, map, weather, entry rules, budget, sources, gaps.', docsUrl: 'https://dreamstream.app',
    keywords: ['trip', 'travel', 'itinerary', 'vacation', 'holiday', 'plan my trip', 'days in', 'weekend in', 'road trip', 'visit', 'travel plan', 'getaway', 'tour']
  },
  {
    name: 'plan_day', label: 'Day planner', category: 'places', kind: 'builtin', provider: 'OpenStreetMap (Nominatim, OSRM), MET Norway or Open-Meteo, Wikimedia Commons',
    description: 'One day out in one place: where each stop is, its opening hours that day, the way from one to the next, the weather and any public holiday, with what does not fit said before anybody goes.',
    auth: 'none', rateLimit: 'The sources\' own limits; one place look-up a second',
    license: 'conditional', licenseNote: 'Places, hours and ways: OpenStreetMap contributors (ODbL). Forecast: MET Norway or Open-Meteo (CC BY 4.0). Each picture carries its own credit.',
    dataShape: 'The day as a line of time: stops with hours, ways between them, clashes, weather, map, pictures.', docsUrl: 'https://dreamstream.app',
    keywords: ['plan my day', 'day plan', 'day out', 'one day in', 'saturday in', 'sunday in', 'tomorrow in', 'walking route', 'opening hours', 'does this day work', 'what to do on']
  },
  {
    name: 'generate_flashcards', label: 'Flashcards', category: 'learning', kind: 'builtin', provider: 'DreamStream (in-app)',
    description: 'Create an interactive flip-card study deck (term → definition) for memorizing vocabulary, formulas or facts — with shuffle, known/review marking and progress.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Flip-card deck: front/back cards, shuffle, known/review, progress.', docsUrl: 'https://dreamstream.app',
    keywords: ['flashcards', 'flash cards', 'memorize', 'memorise', 'study cards', 'vocab', 'vocabulary', 'drill', 'spaced repetition', 'anki']
  },
  {
    name: 'generate_document', label: 'Document / resource', category: 'learning', kind: 'builtin', provider: 'DreamStream (in-app, downloadable)',
    description: 'Author a downloadable document — study guide, cheat sheet, notes, report, plan, worksheet or reference — that the user can save as Markdown / HTML or print to PDF.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Document card with the rendered resource + .md / .html / PDF download buttons.', docsUrl: 'https://dreamstream.app',
    keywords: ['document', 'make a document', 'write a', 'cheat sheet', 'cheatsheet', 'study guide', 'guide', 'notes', 'handout', 'worksheet', 'report', 'summary document', 'pdf', 'downloadable', 'reference sheet', 'one-pager']
  },
  {
    name: 'generate_bundle', label: 'Resource bundle (.zip)', category: 'learning', kind: 'builtin', provider: 'DreamStream (in-app, downloadable .zip)',
    description: 'Package a SET of generated files (study guide + practice questions + flashcards, a starter project, data + a README) into one card the user can download per-file or all at once as a .zip — custom-built resources they keep.',
    auth: 'none', rateLimit: 'Unlimited (zipped locally in the browser, no API)',
    dataShape: 'Bundle card: list of named files with per-file download + a single download-all .zip.', docsUrl: 'https://dreamstream.app',
    keywords: ['bundle', 'zip', 'zip file', 'package', 'pack', 'kit', 'resources', 'download all', 'study pack', 'starter project', 'set of files', 'multiple files', 'toolkit', 'templates']
  },
  {
    name: 'render_table', label: 'Data table', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (in-app)',
    description: 'Render a sortable, typed data table from rows the model provides — currency, percent, signed-delta, sparkline and badge cells. For watchlists, holdings, fundamentals grids, screeners and comparisons.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Sortable table with typed/colored cells + sparklines.', docsUrl: 'https://dreamstream.app',
    keywords: ['table', 'data table', 'tabular', 'rows', 'columns', 'spreadsheet', 'grid', 'compare side by side', 'holdings', 'screener', 'list of stocks']
  },
  {
    name: 'render_heatmap', label: 'Heatmap', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (in-app)',
    description: 'Render a market/sector heatmap — a grid of tiles colored green→red by their change, optionally sized by market cap. For breadth at a glance: sector maps, movers, watchlist days.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Colored tile grid (treemap-style) by value.', docsUrl: 'https://dreamstream.app',
    keywords: ['heatmap', 'heat map', 'market map', 'sector map', 'treemap', 'breadth', 'gainers and losers', 'sector performance', 'movers map']
  },
  // ----------------------------------------------------------- productivity -----
  {
    name: 'ask_user', label: 'Ask the user', category: 'productivity', kind: 'builtin', provider: 'DreamStream (in-app)',
    description: 'Asks the user interactive clarifying questions (single-select, multi-select, free text) instead of guessing or dumping a wall of text. Answers come back as the next message so the assistant can tailor the result.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Question card: chips for single/multi choice, text inputs, a Send-answers button.', docsUrl: 'https://dreamstream.app',
    keywords: ['clarify', 'ask', 'question', 'which', 'preferences', 'options', 'choose', 'plan', 'trip', 'recommend', 'ambiguous', 'narrow down']
  },
  {
    name: 'create_goal_tracker', label: 'Goal tracker', category: 'productivity', kind: 'builtin', provider: 'DreamStream (in-app, progress saved locally)',
    description: 'An interactive goal tracker — target date, measurable metric, sequenced milestones the user checks off (progress persists), and next actions. The /goal skill.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Goal card: progress ring, milestone timeline, next actions.', docsUrl: 'https://dreamstream.app',
    keywords: ['goal', 'goals', 'resolution', 'habit', 'target', 'i want to', 'track my goal', 'milestones', 'okr', 'objective', 'accountability']
  },
  {
    name: 'render_whats_changed', label: 'What changed', category: 'productivity', kind: 'builtin', provider: 'DreamStream (in-app)',
    description: 'A prioritized "what changed since you last looked" changelog — price moves, fresh news, events — composed from live tool calls the agent just made.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Changelog rows with kind icons, weights and deltas.', docsUrl: 'https://dreamstream.app',
    keywords: ['what changed', 'whats new', "what's new", 'since yesterday', 'catch me up', 'changelog', 'updates since', 'morning brief', 'recap']
  },
  {
    name: 'create_monitor', label: 'Live monitor (loop)', category: 'productivity', kind: 'builtin', provider: 'DreamStream (keeps a refreshable live tool fresh)',
    description: 'A widget that keeps one live-data tool fresh — stocks, weather, news, crypto, sentiment. It reads again when you come back to it after its cadence (30s–1h) or tap Refresh, and never polls. The /loop skill.',
    auth: 'none', rateLimit: 'Inherits the looped tool\'s limits',
    dataShape: 'A live widget under an "Updated 3m ago · Refresh" strip; reads again when you come back after its cadence, or on Refresh (never on a timer).', docsUrl: 'https://dreamstream.app',
    keywords: ['monitor', 'watch', 'keep an eye on', 'track live', 'loop', 'every 5 minutes', 'auto refresh', 'live updates', 'poll']
  },
  {
    name: 'pin_live_board', label: 'Live board (auto dashboard)', category: 'productivity', kind: 'builtin', provider: 'DreamStream (saves a self-refreshing dashboard)',
    description: 'Turns something the user will keep following — a watchlist, an upcoming trip, a commute, a market, a topic — into a saved live dashboard. 2–8 tiles, each one live data call (stocks, crypto, weather, news, places, maps, directions, FX, flight status, macro, the user\'s calendar or inbox); tiles are checked before saving and keep refreshing themselves in Dashboards.',
    auth: 'none', rateLimit: 'Inherits each tile\'s live source',
    dataShape: 'A saved board: name, icon, live tiles (tool + args).', docsUrl: 'https://dreamstream.app',
    keywords: ['track', 'tracking', 'watchlist', 'watch list', 'keep an eye on', 'keep track', 'follow', 'monitor', 'dashboard', 'live board', 'board', 'pin', 'every morning', 'daily', 'commute', 'keep me posted', 'keep me updated', 'alert me']
  },
  {
    name: 'create_widget_stack', label: 'Cards in one', category: 'productivity', kind: 'builtin', provider: 'DreamStream (several live tools together)',
    description: 'Two to four live cards (stock, weather, news…) in one: a line for each with what it says now, and the card itself when a line is opened. Each refreshes through its own source.',
    auth: 'none', rateLimit: 'Inherits the stacked tools\' limits',
    dataShape: 'One line per live card, and the picked card under them.', docsUrl: 'https://dreamstream.app',
    keywords: ['stack', 'smart stack', 'rotate', 'combine widgets', 'all in one widget', 'morning glance', 'rotating dashboard', 'carousel widget']
  },
  {
    name: 'render_pnl_calendar', label: 'Calendar heatmap (P&L)', category: 'dataviz', kind: 'builtin', provider: 'DreamStream (in-app)',
    description: 'A GitHub-style calendar heatmap of any signed daily series — trading P&L, savings, workout minutes — with total, win-rate and best/worst footer.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Week-column heatmap grid + totals footer.', docsUrl: 'https://dreamstream.app',
    keywords: ['pnl calendar', 'p&l calendar', 'daily pnl', 'contribution graph', 'calendar heatmap', 'green days', 'trading journal', 'streak calendar', 'daily tracker']
  },
  // --------------------------------------------------------------- codegen ------
  {
    name: 'fetch_github_pr', label: 'GitHub PR diff', category: 'dev', kind: 'api', provider: 'GitHub',
    description: 'Fetch a real pull-request or commit diff from public GitHub (title, stats, unified diff) so code reviews are grounded in the actual changes.',
    auth: 'optional', authEnv: 'GITHUB_TOKEN', rateLimit: '60 req/hr keyless · 5,000/hr with token',
    dataShape: 'PR meta + unified diff text (capped).', docsUrl: 'https://docs.github.com/rest/pulls',
    keywords: ['pull request', 'pr', 'diff', 'review this pr', 'github pr', 'merge request', 'commit diff', 'code changes']
  },
  {
    name: 'render_code_review', label: 'Code review card', category: 'dev', kind: 'builtin', provider: 'DreamStream (in-app)',
    description: 'A structured code-review verdict card — approve/request-changes, dimension scores, severity-grouped findings with file:line and suggested fixes. The /code-review skill.',
    auth: 'none', rateLimit: 'Unlimited (renders locally, no API)',
    dataShape: 'Verdict badge, score meters, findings with fix snippets.', docsUrl: 'https://dreamstream.app',
    keywords: ['code review', 'review my code', 'review this', 'critique code', 'audit code', 'find bugs', 'security review', 'lint', 'feedback on code']
  },
  {
name: 'run_python', label: 'Run Python (sandbox)', category: 'codegen', kind: 'builtin', provider: 'DreamStream (Pyodide sandbox)',
    description: 'Write and run Python in a sandboxed Pyodide (CPython/WASM) runtime to compute, read and convert data, change pictures, and make files the person keeps: Excel, Word, slides, PDF, charts, CSV, JSON, zip. pandas, numpy, matplotlib, openpyxl, python-docx, python-pptx, reportlab and Pillow load when a script imports them. Reads attached files from /input/; whatever a script saves in /output/ comes back on a files card with a look inside and a download.',
    auth: 'none', rateLimit: 'Runs in a memory-sandboxed WASM runtime (no host files, no network). Scripts of one answer share their variables and files. 30 s per script, about 6 MB of files per answer.',
    dataShape: 'What the script printed, its pictures shown in the answer, and a files card (name, size, preview, download).', docsUrl: 'https://pyodide.org',
    keywords: ['run python', 'python', 'code', 'convert image', 'process file', 'compute', 'script', 'pillow', 'numpy', 'pandas', 'matplotlib', 'excel file', 'xlsx', 'word file', 'docx', 'pptx', 'powerpoint file', 'pdf file', 'make a spreadsheet', 'downloadable file']
  },
  // ------------------------------------------------------------ connectors -----
  // Per-user account connectors (Gmail/Drive/Calendar/Sheets/Maps). These act on the
  // SIGNED-IN user's OWN connected accounts; they report "connect it in Connectors"
  // until the user has authorized the source. See docs/CONNECTORS_FRAMEWORK.md.
  {
    name: 'gmail_search', label: 'Gmail (your inbox)', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Search the signed-in user's own Gmail and return matching messages. Supports Gmail operators (from:, subject:, newer_than:7d, has:attachment).",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Bounded by the user\'s Gmail API quota',
    dataShape: 'Matched messages: subject, sender, date, snippet + links.', docsUrl: 'https://developers.google.com/gmail/api',
    keywords: ['my email', 'my emails', 'my gmail', 'my inbox', 'search my mail', 'email from', 'check my email', 'unread email', 'message from', 'my messages']
  },
  {
    name: 'gmail_inbox', label: 'Gmail inbox (email terminal)', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Open the signed-in user's Gmail as a big interactive inbox widget (searchable list + reading pane + open/reply). Optional query pre-filters with Gmail operators.",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Bounded by the user\'s Gmail API quota',
    dataShape: 'Interactive email list: sender, subject, snippet, date, unread/star flags + a reading pane.', docsUrl: 'https://developers.google.com/gmail/api',
    keywords: ['my email', 'my inbox', 'open my email', 'show my email', 'go through my emails', 'check my mail', 'open gmail', 'my gmail', 'read my email', 'email terminal']
  },
  {
    name: 'gmail_unread', label: 'Gmail unread', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Show the signed-in user's UNREAD Gmail as an interactive widget (unread-only email terminal).",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Bounded by the user\'s Gmail API quota',
    dataShape: 'Interactive list of unread messages: sender, subject, snippet, date + a reading pane.', docsUrl: 'https://developers.google.com/gmail/api',
    keywords: ['unread email', 'unread emails', 'new mail', 'new emails', "what's new in my inbox", 'do i have new mail', 'any new emails', 'unread messages']
  },
  {
    name: 'gmail_compose', label: 'Gmail compose (draft)', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Draft an email and show a compose widget with a one-click 'Open in Gmail' link. Read-only connection — it prepares the draft, it does not send.",
    auth: 'optional', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'No API call — builds a Gmail compose link',
    dataShape: 'Editable compose form (to/cc/subject/body) + Gmail compose + mailto links.', docsUrl: 'https://developers.google.com/gmail/api',
    keywords: ['write an email', 'draft an email', 'compose an email', 'compose a message', 'draft a reply', 'write a message', 'send an email', 'email to']
  },
  {
    name: 'email_draft', label: 'Email draft (review card)', category: 'productivity', kind: 'builtin', provider: 'DreamStream platform (in-app, no account needed)',
    description: 'Draft a well-formatted email (headings, paragraphs, lists, buttons, quotes, two columns) as a card the person reviews: a safe preview, every link with its full address, and Copy / Open in Gmail / Open in mail app. Nothing is sent. Only addresses the person typed are filled in; any other address is a suggestion they tap to add.',
    auth: 'none', rateLimit: 'Up to 3 drafts per chat turn (rendered by DreamStream, no API, no extra model call)',
    dataShape: 'Email draft card: subject, recipients (filled in vs suggested), sandboxed preview, link list, compose links.', docsUrl: 'https://dreamstream.app',
    keywords: ['draft an email', 'write an email', 'compose an email', 'email draft', 'draft email', 'newsletter', 'announcement email', 'follow-up email', 'follow up email', 'thank you email', 'intro email', 'email to', 'html email'],
    rollout: 'platform-docs'
  },
  {
    name: 'deck_create', label: 'Slide deck (.pptx)', category: 'productivity', kind: 'builtin', provider: 'DreamStream platform (in-app, no account needed)',
    description: 'Create a slide deck that tells a story: one point a slide, with figures, charts, tables, timelines, comparisons, quotes and free pictures with their credit, speaker notes, and the source on the slide. The app lays the slides out in one of nine looks. The person can present it full screen, change the words, the look and the order, and download it as PowerPoint or PDF.',
    auth: 'none', rateLimit: 'Up to 2 decks per chat turn (built in the browser, no extra model call; pictures come from Wikimedia Commons and Openverse)',
    dataShape: 'Deck card: the slides, notes, sources, looks, presenting, and downloads as .pptx and .pdf.', docsUrl: 'https://dreamstream.app',
    keywords: ['slide deck', 'slides', 'presentation', 'pitch deck', 'powerpoint', 'pptx', 'deck', 'make slides', 'keynote', 'slideshow'],
    rollout: 'platform-docs'
  },
  // dr-chatlink: Chat and Comic Studio as one. Both FREE; neither spends, publishes or shares a comic.
  {
    name: 'start_comic_idea', label: 'Make this a comic', category: 'media', kind: 'builtin', provider: 'DreamStream Comic Studio (in-app)',
    description: "Turn an idea or this chat into a comic idea card (title, logline, format, look, cast) with Open in Comic Studio. Free: nothing is created, planned or drawn until the person sends it in Comic Studio.",
    auth: 'none', rateLimit: 'No API call (the card is built from the chat turn)',
    dataShape: 'Comic idea card: title, logline, the story in three to six panels, the cast, the way of telling, pages and feel, Open in Comic Studio.', docsUrl: 'https://dreamstream.app',
    keywords: ['make this a comic', 'make it a comic', 'turn this into a comic', 'turn it into a comic', 'turn our chat into a comic', 'comic idea', 'comic about', 'make a comic', 'start a comic', 'write a comic', 'make a webtoon', 'make a manga', 'make a storybook']
  },
  {
    name: 'comic_status', label: 'My comic status', category: 'media', kind: 'builtin', provider: 'DreamStream Comic Studio (your comics)',
    description: "How one of the person's own Comic Studio comics is going: its stage, pages drawn and what it waits on, as a card with Open. Read-only, and only while the chat's DreamStream switch is on.",
    auth: 'none', rateLimit: 'One small read of your own comics per call',
    dataShape: 'Comic status card: cover, five steps, every page in its state, what it waits on, Open, the other comics.', docsUrl: 'https://dreamstream.app',
    keywords: ["how's my comic", 'how is my comic', 'my comic going', 'my comic', 'my comics', 'comic status', 'where is my comic', 'pages drawn', 'is my comic done', 'comic progress']
  },
  {
    name: 'drive_search', label: 'Drive (your files)', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Search the signed-in user's own Google Drive files by name and return matches (name, type, link, modified date).",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Bounded by the user\'s Drive API quota',
    dataShape: 'Matched files: name, type, owner, modified date + links.', docsUrl: 'https://developers.google.com/drive/api',
    keywords: ['my files', 'my drive', 'google drive', 'my documents', 'my doc', 'my spreadsheet', 'my slides', 'find my file', 'my folder']
  },
  {
    name: 'calendar_agenda', label: 'Calendar (your schedule)', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Open the signed-in user's own Google Calendar as an interactive agenda widget (agenda/week/month views, click-to-detail) and answer schedule/availability questions.",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Bounded by the user\'s Calendar API quota',
    dataShape: 'Interactive calendar widget: events with start/end, location, attendees, RSVP status + links.', docsUrl: 'https://developers.google.com/calendar/api',
    keywords: ['my calendar', 'my schedule', 'my agenda', 'my meetings', 'upcoming events', 'next meeting', 'am i free', 'what do i have', 'my appointments', 'this week', 'today', 'tomorrow', 'free time']
  },
  {
    name: 'calendar_find_free_time', label: 'Calendar — find free time', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Finds open slots in the user's own Google Calendar inside working hours (their calendar's time zone, weekends optional, buffers optional) and shows the week with the free slots highlighted — tap one to book it. Powers 'when am I free', 'plan my week', 'fit in three workouts'.",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Bounded by the user\'s Calendar API quota',
    dataShape: 'Free slots (start/end) + the week view with them drawn on it.', docsUrl: 'https://developers.google.com/calendar/api',
    // Narrow on purpose: for anyone with Calendar linked this tool is always offered (connectors.ts
    // CONNECTOR_PRIMARY_TOOL); keywords only reach people WITHOUT a calendar, where a broad match
    // ("plan my week") would just flag an ordinary turn as connected-account content.
    keywords: ['when am i free', 'my free time', 'my availability', 'free on my calendar']
  },
  {
    name: 'calendar_create_event', label: 'Calendar — create event', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Prepare a NEW Google Calendar event (a confirmation card the user approves — never created silently). Use for 'add/schedule/book … on my calendar'.",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Bounded by the user\'s Calendar API quota',
    dataShape: 'A confirmation card (title, time, location, attendees) with a Create button.', docsUrl: 'https://developers.google.com/calendar/api',
    keywords: ['add to my calendar', 'schedule a meeting', 'create an event', 'book a meeting', 'put on my calendar', 'set up a meeting', 'new event', 'schedule', 'remind me to meet', 'block time']
  },
  {
    name: 'calendar_create_events', label: 'Calendar — add multiple events', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Prepare SEVERAL new events at once (a trip itinerary, a multi-day plan, events parsed from an email) as ONE confirmation card with 'Add all'. Nothing is created until the user confirms.",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Bounded by the user\'s Calendar API quota',
    dataShape: 'A confirmation card listing all events with an Add-all button.', docsUrl: 'https://developers.google.com/calendar/api',
    keywords: ['add these to my calendar', 'schedule all', 'add my itinerary', 'block out my week', 'add the trip to my calendar', 'put all of these on my calendar', 'multiple events']
  },
  {
    name: 'calendar_update_event', label: 'Calendar — edit event', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Prepare an EDIT to an existing calendar event (reschedule/rename/move) as a confirmation card the user approves. Needs the eventId from calendar_agenda.",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Bounded by the user\'s Calendar API quota',
    dataShape: 'A confirmation card showing the change with a Save button.', docsUrl: 'https://developers.google.com/calendar/api',
    keywords: ['reschedule', 'move my meeting', 'change the time', 'edit event', 'update my calendar', 'push back the meeting', 'rename the event']
  },
  {
    name: 'calendar_delete_event', label: 'Calendar — delete event', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Prepare to DELETE/cancel an event as a confirmation card the user approves. Needs the eventId from calendar_agenda.",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Bounded by the user\'s Calendar API quota',
    dataShape: 'A confirmation card with a Delete button.', docsUrl: 'https://developers.google.com/calendar/api',
    keywords: ['cancel the meeting', 'delete event', 'remove from my calendar', 'cancel my appointment', 'clear my calendar']
  },
  {
    name: 'calendar_rsvp', label: 'Calendar — RSVP', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Prepare an RSVP (accept/decline/tentative) to an invitation as a confirmation card the user approves. Needs the eventId from calendar_agenda.",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Bounded by the user\'s Calendar API quota',
    dataShape: 'A confirmation card with accept/decline/tentative buttons.', docsUrl: 'https://developers.google.com/calendar/api',
    keywords: ['accept the invite', 'decline the meeting', 'rsvp', 'respond to the invitation', 'maybe attend', 'tentative']
  },
  {
    name: 'sheets_read', label: 'Sheets (read a range)', category: 'productivity', kind: 'builtin', provider: 'Google (your connected account)',
    description: "Read a range of cells from one of the signed-in user's own Google Sheets as structured rows for analysis/summary. Needs the spreadsheetId + an A1 range.",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Bounded by the user\'s Sheets API quota',
    dataShape: 'Rows keyed by the header row (structured records).', docsUrl: 'https://developers.google.com/sheets/api',
    keywords: ['my spreadsheet', 'my google sheet', 'read my sheet', 'sheet range', 'analyze my sheet', 'data in my sheet']
  },
  {
    name: 'maps_lookup', label: 'Google Maps (geocode/places)', category: 'places', kind: 'builtin', provider: 'Google Maps (API key)',
    description: 'Geocode an address (address→coordinates) or text-search places/businesses via the connected Google Maps key.',
    auth: 'required', authEnv: 'GOOGLE_MAPS_API_KEY', rateLimit: 'Bounded by the Maps API key quota/budget',
    dataShape: 'Places/geocode results: name, formatted address, location, rating + map links.', docsUrl: 'https://developers.google.com/maps/documentation',
    keywords: ['geocode', 'google places', 'google maps', 'address to coordinates', 'lat long of', 'place lookup', 'find the address']
  },
  {
    name: 'connected_data_search', label: 'Search my connected data', category: 'productivity', kind: 'builtin', provider: 'Your connected accounts (synced)',
    description: "Unified RAG search across EVERYTHING the user connected and synced (their Gmail, Drive, Calendar, YouTube) in one query. Use when the source isn't specified.",
    auth: 'required', authEnv: 'GOOGLE_OAUTH_CLIENT_ID', rateLimit: 'Local query over synced data',
    dataShape: 'Top matching items across sources: title, source, snippet, date + links.', docsUrl: 'https://dreamstream.app',
    keywords: ['across my accounts', 'my connected data', 'search my stuff', 'what do i have about', 'in my accounts', 'my synced data', 'search everything i connected']
  },
  // ----------------------------------------------------------------- agents -----
  {
    name: 'run_agent_swarm', label: 'Agent swarm', category: 'agents', kind: 'builtin', provider: 'DreamStream orchestrator',
    description: 'Delegate complex, multi-domain tasks to specialized agents that work in parallel and synthesize one answer.',
    auth: 'required', authEnv: 'OPENROUTER_API_KEY', rateLimit: 'Bounded by your model usage limits',
    dataShape: 'Synthesized answer + live agent trace.', docsUrl: 'https://dreamstream.app',
    keywords: ['research everything', 'comprehensive', 'multi-step', 'plan and execute', 'deep dive', 'compare across']
  }
];

// ------------------------------------------------------ connector key registry -----

export interface ConnectorKeyMeta {
  /** Server env var that activates the upgrade. */
  env: string;
  provider: string;
  /** What setting this key unlocks, in plain words. */
  unlocks: string;
  /** Honest cost line — free-tier size and where paid starts. */
  cost: string;
  signupUrl: string;
  /** Which tool names benefit. */
  tools: string[];
}

/**
 * The "set these free keys" onboarding list (June 2026 audit) — every entry has a
 * genuinely free tier and upgrades reliability and/or commercial-use compliance.
 * Informational on the client (env vars live on the server).
 */
export const CONNECTOR_KEYS: ConnectorKeyMeta[] = [
  {
    env: 'ALPACA_API_KEY_ID', provider: 'Alpaca Market Data',
    unlocks: 'Licensed IEX backup for US stock, fund and coin prices (plus ALPACA_API_SECRET_KEY): it answers when Yahoo does not. Yahoo stays first, because IEX volume and ranges are only part of the market.',
    cost: 'Free (Basic plan, ~200 req/min). Paid SIP feed from $99/mo — not needed for display.',
    signupUrl: 'https://alpaca.markets', tools: ['get_stock', 'get_ticker_tape', 'build_portfolio', 'compare_stocks']
  },
  {
    env: 'TAVILY_API_KEY', provider: 'Tavily',
    unlocks: 'Reliable non-scraping web search built for AI agents — the production search backbone.',
    cost: 'Free 1,000 credits/mo; then ~$8 per 1k searches (pay-as-you-go).',
    signupUrl: 'https://www.tavily.com', tools: ['web_search']
  },
  {
    env: 'BRAVE_API_KEY', provider: 'Brave Search API',
    unlocks: 'Independent search index as a second non-scraping search provider.',
    cost: '$5 free credit/mo (≈1,000 searches, attribution required); then $5 per 1k.',
    signupUrl: 'https://brave.com/search/api/', tools: ['web_search']
  },
  {
    env: 'SERPER_API_KEY', provider: 'Serper.dev',
    unlocks: 'Cheapest paid Google-results escape hatch for search overflow.',
    cost: '2,500 free one-time credits; then ~$0.30–1.00 per 1k queries.',
    signupUrl: 'https://serper.dev', tools: ['web_search']
  },
  {
    env: 'EXA_API_KEY', provider: 'Exa',
    unlocks: 'A third non-scraping web search, strong on research questions, with the matching passages of each page.',
    cost: 'Some free credit each month; then pay as you go.',
    signupUrl: 'https://exa.ai', tools: ['web_search']
  },
  {
    env: 'OPENVERSE_CLIENT_ID', provider: 'Openverse',
    unlocks: 'More openly licensed pictures, each with its licence and author (plus OPENVERSE_CLIENT_SECRET). Without it, Wikimedia Commons answers alone.',
    cost: 'Free with a registered app: 100 calls a minute, 10,000 a day.',
    signupUrl: 'https://api.openverse.org/v1/', tools: ['image_search']
  },
  {
    env: 'SEARXNG_URL', provider: 'SearXNG (self-hosted)',
    unlocks: 'Your own metasearch instance — unlimited, private, free (self-host the searxng/searxng container).',
    cost: 'Free software; ~$5/mo of container hosting.',
    signupUrl: 'https://docs.searxng.org', tools: ['web_search']
  },
  {
    env: 'COINGECKO_API_KEY', provider: 'CoinGecko',
    unlocks: 'Stable authenticated crypto data; the Basic plan adds the commercial-display license.',
    cost: 'Demo key free (10k calls/mo, non-commercial); commercial rights from $35/mo (Basic).',
    signupUrl: 'https://www.coingecko.com/en/api/pricing', tools: ['crypto_price']
  },
  {
    env: 'FRED_API_KEY', provider: 'FRED (St. Louis Fed)',
    unlocks: 'Economy tiles, release dates, and a backup for the yield curve, indices, oil and gas prices.',
    cost: 'Free (120 requests a minute). Its notice must be shown; the app shows it.',
    signupUrl: 'https://fred.stlouisfed.org/docs/api/api_key.html', tools: ['show_macro_tiles', 'get_econ_calendar', 'get_yield_curve', 'get_stock']
  },
  {
    env: 'OPENFDA_API_KEY', provider: 'openFDA',
    unlocks: 'More look-ups of medicine labels, and of recalls for food, medicines and devices. They work without it, up to a shared 1,000 a day.',
    cost: 'Free (120,000 requests a day).',
    signupUrl: 'https://open.fda.gov/apis/authentication/', tools: ['check_recalls', 'read_medicine_label']
  },
  {
    env: 'EIA_API_KEY', provider: 'U.S. Energy Information Administration',
    unlocks: 'The price of electricity in the person\'s own state for the car chooser. Without it the card starts at the US average, and they can type their own.',
    cost: 'Free.',
    signupUrl: 'https://www.eia.gov/opendata/register.php', tools: ['compare_cars']
  },
  {
    env: 'HUD_API_TOKEN', provider: 'HUD USER (US housing department)',
    unlocks: 'A typical rent for a US city or county on the rent or buy card, by number of bedrooms. Without it the card starts from the rent they give or a guess it marks.',
    cost: 'Free.',
    signupUrl: 'https://www.huduser.gov/hudapi/public/register', tools: ['rent_or_buy']
  },
  {
    env: 'GOOGLE_FACTCHECK_API_KEY', provider: 'Google Fact Check Tools',
    unlocks: 'Published fact checks on the evidence board, in the fact checkers\u2019 own words. Without it the board says they were not looked up.',
    cost: 'Free. Its terms do not say plainly that a paid product may use it: check them first.',
    signupUrl: 'https://developers.google.com/fact-check/tools/api', tools: ['check_claim']
  },
  {
    env: 'OPENALEX_API_KEY', provider: 'OpenAlex',
    unlocks: 'A second register of papers for the evidence board. Crossref answers without it.',
    cost: 'A free key covers about 1,000 searches a day.',
    signupUrl: 'https://openalex.org/pricing', tools: ['check_claim']
  },
  {
    env: 'SHOPIFY_CATALOG_CLIENT_ID', provider: 'Shopify Global Catalog',
    unlocks: 'Its own limit for shop prices in the product finder. Without it the limit is shared by everyone at one address, and prices may be missing at busy times. Needs SHOPIFY_CATALOG_CLIENT_SECRET too.',
    cost: 'Free (5 questions a second).',
    signupUrl: 'https://dev.shopify.com/dashboard', tools: ['find_products']
  },
  {
    env: 'FINNHUB_API_KEY', provider: 'Finnhub',
    unlocks: 'Earnings dates and estimates. The economic calendar with forecasts too, if the plan includes it.',
    cost: 'Free for personal use (60 calls a minute); check its terms for a commercial plan.',
    signupUrl: 'https://finnhub.io/register', tools: ['get_earnings_calendar', 'get_econ_calendar']
  },
  {
    env: 'JINA_API_KEY', provider: 'Jina Reader',
    unlocks: 'Reads open pages that did not answer us or that only show their text with a script (the keyless tier is heavily rate-limited). Never used for a page that refused or asks for a subscription.',
    cost: 'Free key with a generous monthly token grant; pay-as-you-go after.',
    signupUrl: 'https://jina.ai/reader', tools: ['read_url', 'get_news']
  },
  {
    env: 'IPINFO_TOKEN', provider: 'IPinfo Lite',
    unlocks: 'Turns on IP geolocation in Chat (country/ASN, unlimited, commercial use with attribution).',
    cost: 'Free (attribution required); city-level from $49/mo.',
    signupUrl: 'https://ipinfo.io/lite', tools: ['ip_lookup']
  },
  {
    env: 'OPEN_METEO_API_KEY', provider: 'Open-Meteo (commercial)',
    unlocks: 'Makes Open-Meteo the primary weather source again (adds feels-like, visibility, AQI/pollen). Alternative: self-host via OPEN_METEO_BASE_URL (AGPL, free).',
    cost: 'Free path: MET Norway primary (default). Open-Meteo API Professional from €99/mo, or self-host for free.',
    signupUrl: 'https://open-meteo.com/en/pricing', tools: ['get_weather']
  },
  {
    env: 'LAUNCH_LIBRARY_KEY', provider: 'Launch Library 2',
    unlocks: 'More rocket launch look-ups than the free 15 an hour. The free amount is enough while the lists are kept 15 minutes.',
    cost: 'Offered to its supporters; see its site.',
    signupUrl: 'https://thespacedevs.com/llapi', tools: ['space_launches']
  },
  {
    env: 'TFL_APP_KEY', provider: 'Transport for London',
    unlocks: 'More London departure boards a minute than without a key.',
    cost: 'Free.',
    signupUrl: 'https://api-portal.tfl.gov.uk/', tools: ['transit_departures']
  },
  {
    env: 'THEMEALDB_API_KEY', provider: 'TheMealDB',
    unlocks: 'One more source of recipes, beside the recipe pages of the web. Without it TheMealDB is not asked: its shared test key is for development only.',
    cost: 'A small monthly support payment.',
    signupUrl: 'https://www.themealdb.com/api.php', tools: ['find_recipe']
  },
  {
    env: 'THECOCKTAILDB_API_KEY', provider: 'TheCocktailDB',
    unlocks: 'One more source of drink recipes, beside the recipe pages of the web. Without it TheCocktailDB is not asked: its shared test key is for development only.',
    cost: 'A small monthly support payment.',
    signupUrl: 'https://www.thecocktaildb.com/api.php', tools: ['find_cocktail']
  },
  {
    env: 'FOURSQUARE_API_KEY', provider: 'Foursquare Places',
    unlocks: 'Ratings, photos and price tiers on local place search (OpenStreetMap stays the keyless fallback).',
    cost: 'Free tier; usage-based beyond it.',
    signupUrl: 'https://location.foursquare.com', tools: ['find_places']
  },
  {
    env: 'IGNAV_API_KEY', provider: 'Ignav',
    unlocks: 'Live air fares for exact dates and the lowest fare for each day of a month, in flight search and trip plans. Without it flights are links to fare sites.',
    cost: '1,000 searches free once; then $2.00 per 1,000 (a card and a monthly limit are set on their site).',
    signupUrl: 'https://ignav.com/dashboard', tools: ['search_flights']
  },
  {
    env: 'TRAVELPAYOUTS_TOKEN', provider: 'Travelpayouts (Aviasales data)',
    unlocks: 'Fares travellers have seen in the last days, by month and by date. Shown as seen lately, never as live.',
    cost: 'Free with a partner account.',
    signupUrl: 'https://www.travelpayouts.com/programs/100/tools/api', tools: ['search_flights']
  }
];

// ----------------------------------------------------------------- helpers -----

const BY_NAME = new Map<string, ToolMeta>(TOOL_CATALOG.map((t) => [t.name, t] as [string, ToolMeta]));

export const getToolMeta = (name: string): ToolMeta | undefined => BY_NAME.get(name);

export const toolsByCategory = (category: ToolCategory): ToolMeta[] =>
  TOOL_CATALOG.filter((t) => t.category === category);

/** All tool names in the catalogue. */
export const ALL_TOOL_NAMES: string[] = TOOL_CATALOG.map((t) => t.name);

// Route-built META tools: attached explicitly by the chat route (the swarm with provider
// creds; image gen with the user's BYOK image keys, or the draw button in its place). They are NOT in the
// static tool registry, so routing them would just waste a smart-routing slot — exclude them.
const META_TOOL_NAMES = new Set(['run_agent_swarm', 'generate_image', 'offer_picture']);

/** Tools behind the shared-platform rollout (`rollout: 'platform-docs'`): routed only for an admitted person. */
export const PLATFORM_ROLLOUT_TOOL_NAMES: string[] = TOOL_CATALOG.filter((t) => t.rollout === 'platform-docs').map((t) => t.name);

/**
 * Tool names that are safe to auto-enable / route to for anyone: everything except route-built meta tools and tools
 * behind a rollout (the chat route adds PLATFORM_ROLLOUT_TOOL_NAMES only for a request the rollout admits).
 */
export const ROUTABLE_TOOL_NAMES: string[] = TOOL_CATALOG.filter((t) => !META_TOOL_NAMES.has(t.name) && !t.rollout).map((t) => t.name);

const tokenize = (text: string): string[] => {
  const matches = text.toLowerCase().match(/[a-z0-9&]+/g);
  return matches ? matches.filter((w) => w.length > 1) : [];
};

/**
 * Score how relevant each candidate tool is to the user's message by keyword
 * overlap. Multi-word keywords (phrases) score higher than single tokens. Returns
 * tools sorted by descending score (ties keep catalogue order).
 */
export const scoreTools = (
  text: string,
  candidateNames: string[] = ROUTABLE_TOOL_NAMES
): { name: string; score: number }[] => {
  const lower = ` ${text.toLowerCase()} `;
  const tokens = new Set(tokenize(text));
  const scored = candidateNames
    .map((name) => {
      const meta = BY_NAME.get(name);
      if (!meta) return { name, score: 0 };
      let score = 0;
      for (const kw of meta.keywords) {
        if (kw.includes(' ')) {
          if (lower.includes(` ${kw} `) || lower.includes(`${kw} `) || lower.includes(` ${kw}`)) score += 3;
        } else if (tokens.has(kw)) {
          score += 2;
        }
      }
      return { name, score };
    })
    .filter((s) => s.score > 0);
  return scored.sort((a, b) => b.score - a.score);
};

/**
 * Tools the model should ALWAYS be offered (when enabled), regardless of whether the
 * user's wording matched a keyword. These are the freeform visualization tools plus the
 * universal grounding tools — so the model can DECIDE to chart/tabulate/look-up from
 * intent (the way ChatGPT does), instead of only when the message literally contains
 * "chart"/"table"/etc. web_search leads as the universal internet backstop.
 */
export const CORE_ALWAYS_TOOLS: string[] = [
  'web_search',
  // Always paired with web_search so the model can READ the page behind a result, not
  // just the snippet — the search→read chain that turns shallow answers into sourced ones.
  'read_url',
  'render_chart',
  'render_table',
  'show_metrics',
  'render_ui',
  'run_python',
  'get_news',
  'wiki_lookup'
  // Trimmed (2026-12): create_dashboard, render_heatmap, convert_data, analyze_data and
  // transform_data used to ride on EVERY turn (~8k characters of specs re-sent each tool round).
  // They stay one keyword away ("dashboard", "heatmap", "convert", "analyze", "filter"…), and
  // run_python covers ad-hoc data work.
];

/**
 * Smart selection: from the set of *enabled* tool names, pick the subset to hand the
 * model so it isn't given dozens of specs at once.
 *
 * Order of precedence (each fills remaining slots up to `max`):
 *   1. the swarm meta-tool, if enabled (decision is preserved);
 *   2. keyword-matched tools — so a clearly-invoked domain tool is never crowded out;
 *   3. the always-on core tools (visualization + grounding) — so the model can choose
 *      to visualize/ground even with no keyword hit;
 *   4. web_search backstop, then a web/news/wiki fallback if nothing else applied.
 *
 * Never returns more than `max` tools.
 */
export const selectRelevantTools = (
  text: string,
  enabledNames: string[],
  max = 20
): string[] => {
  if (enabledNames.length <= max) return enabledNames;
  const enabled = new Set(enabledNames);
  const keep = new Set<string>();
  // 1. Always preserve the swarm meta-tool decision.
  if (enabled.has('run_agent_swarm')) keep.add('run_agent_swarm');
  // 2. Keyword-matched tools first, so an explicitly-invoked domain tool always survives.
  const ranked = scoreTools(text, enabledNames.filter((n) => n !== 'run_agent_swarm'));
  for (const { name } of ranked) {
    if (keep.size >= max) break;
    keep.add(name);
  }
  // 3. Always-on core (visualization + grounding) fills the remaining slots.
  for (const core of CORE_ALWAYS_TOOLS) {
    if (keep.size >= max) break;
    if (enabled.has(core)) keep.add(core);
  }
  // 4. Backstops.
  if (keep.size < max && enabled.has('web_search')) keep.add('web_search');
  if (keep.size === 0) {
    for (const fallback of ['web_search', 'get_news', 'wiki_lookup']) {
      if (enabled.has(fallback)) keep.add(fallback);
    }
  }
  return Array.from(keep).slice(0, max);
};
