# Data Connectors Registry

> **Two different "connector" systems — don't conflate them.** This doc covers
> **data-source connectors**: operator-keyed external APIs (weather/finance/news/maps)
> wired as chat *tools*, keyed from env, no per-user credentials. The separate
> **account connectors** framework (users connecting *their own* Gmail/Drive/Maps
> accounts via OAuth/API-key, with encrypted per-user tokens) is documented in
> [`CONNECTORS_FRAMEWORK.md`](./CONNECTORS_FRAMEWORK.md). The two share no tables/code.

**AI agents: this is the authoritative map of which API serves which topic, its
access/license terms, and how fully its data is rendered. When the user asks
"do we cover topic X?" answer FROM THIS DOC + `toolCatalog.ts`; when a topic is
missing, follow "Adding a connector" below and update this doc in the same PR.**

Machine-readable source of truth: `toolCatalog.ts` (`TOOL_CATALOG` — per-tool
provider/auth/license/rateLimit; `CONNECTOR_KEYS` — key onboarding). This doc adds
the topic→source mapping, utilization status, and operating rules.

`docs/audits/2026-06-platform-data-audit.md` went through the 102 tools of June 2026 one by one, with what is logged and
measured. The tools of today are the ones in `toolCatalog.ts`.

## Topic → source map

| Topic / field | Primary source | Fallback(s) | Access (env) | Commercial license | Rendering |
|---|---|---|---|---|---|
| Web search (`web_search`, deep research) | Self-hosted SearXNG when set. Otherwise it depends on the question: news, prices and research ask Tavily, Brave or Exa first (whichever has most of its month left); a settled subject asks DuckDuckGo and Wikipedia first and spends no quota | the rest of the list, one after another, when an answer is missing, slow or thin: Serper → DuckDuckGo → Bing → public SearXNG → Wikipedia. Results of two sources are merged (one page once, official and recent pages up, dates kept). "Nothing found" and "could not ask" are different results | `SEARXNG_URL`, `TAVILY_API_KEY`, `BRAVE_API_KEY`, `EXA_API_KEY`, `SERPER_API_KEY` | **owner decision open** for the keyless pages: DuckDuckGo and Bing are read as result pages with a browser's name, without an agreement (best-effort). Google Custom Search was removed: it closes on 2027-01-01 | text + citations |
| Pictures (`image_search`) | DuckDuckGo images; with `free_to_use`, Wikimedia Commons | Wikimedia Commons, then Openverse, when the first is thin or does not answer | `OPENVERSE_CLIENT_ID` + `OPENVERSE_CLIENT_SECRET` (free app; without one Openverse allows a handful of calls a day, so it is not asked) | Commons and Openverse files keep their licence, its terms and the author on the card and in "Copy credit"; Openverse is asked for licences that allow commercial use. A web picture carries no licence and none is claimed. `deck_create` uses the same search with `free_to_use` for the slides that ask for a picture (at most 8 a deck, 7 seconds in all; no "no derivatives" licence, because a slide cuts to its frame) and prints the credit on the slide | **rich card** ✓ |
| Weather/AQI | MET Norway (free, CC BY 4.0; whole hours and days in the place's own time zone, `metnoDays.ts`; sunrise and sunset worked out on the server, `lib/geo/sun.ts`) | Open-Meteo **only** with `OPEN_METEO_API_KEY` or `OPEN_METEO_BASE_URL`, and then it is asked first (air quality, pollen): its free hosts forbid commercial use and are never asked. When nothing answers, the reply names the national weather service's page | `MET_USER_AGENT` | attribution ✓ (on the card) | **rich card** ✓ |
| Beside the forecast (`get_weather`, `render_trip_countdown`) | Official warnings, `tools/weatherMore.ts`: US National Weather Service (`api.weather.gov`) in the United States, MET Norway MetAlerts in Norway, asked only for the country the service answers for, kept 5 minutes. Rain in the next hour: MET Norway Nowcast (radar, Nordic countries), kept 3 minutes. What is usual in that week: the past-weather records of the trip planner (Meteostat station, NASA POWER where no station is near), kept 30 days | Anywhere else nobody is asked and the card links the official page. A part that is late or away is left out and the card says it could not be asked: never "no warnings" | `MET_USER_AGENT` | NWS: US public domain. MET Norway: CC BY 4.0. NASA POWER: public domain; Meteostat: attribution ✓ (each named and linked on the card) | in the weather and countdown cards ✓ |
| Clocks and clock changes (`world_time`, `render_world_clocks`) | The zone rules of the JavaScript runtime (IANA, through `Intl`), worked out in `shared/clocks/zones.ts`: who is awake, shared hours, best starts, the next change | none needed: no request leaves the server or the browser. Waking hours 8 to 22 and working hours 9 to 17 are an assumption the card writes down | none | n/a | **rich card** ✓ |
| Flight fares | Ignav (`lib/travel/ignav.ts`: live fares for exact dates, price for the whole party; `ignav` budget 20/min, 32/day; answers kept for minutes) | Travelpayouts (`lib/travel/travelpayouts.ts`: fares travellers have seen in the last days, always labelled as seen, never as live) → a link that opens the exact route and dates on a fare site. A price is never taken from web search. Amadeus was removed: it closed its self-service API | `IGNAV_API_KEY`, `TRAVELPAYOUTS_TOKEN` (both optional) | Ignav: commercial use allowed by its docs, read its terms before launch · Travelpayouts: partner programme | **rich card** ✓ (`search_flights` → `flight_results`) |
| Flight status (`get_flight_status`) | aviationstack (keyed; paid plans only, the key must work over HTTPS and is never sent over plain HTTP; `aviationstack` budget 5/min, 30/day) | — none: without live data the card shows the flight number, the reason (no data source, busy, no answer, no record) and a web link, never times, gates or delays | `AVIATIONSTACK_API_KEY` | paid plan | **rich card** ✓ (`flight_status`) |
| US equities, funds | Yahoo Finance (unofficial, consolidated tape: volume, 52 weeks, fundamentals, 5 years; `yahoo.ts`) | Alpaca IEX (keyed, licensed, one exchange only, so its volume and ranges are thin; must never go before Yahoo) → the last price read in the past 24 h, shown with its own time → an answer with links to the quote page and the exchange page, never a remembered number. Stooq was removed: its terms allow personal use only | `ALPACA_API_KEY_ID/_SECRET_KEY` (backup only) | conditional | **rich card** ✓ (every price carries a `DataStamp`: source, time, live / delayed by N minutes / last close) |
| Indices, commodities | Yahoo Finance (unofficial) | FRED daily closes for the series it may show (keyed; `priceRanges.ts`), then the last price read, then links | `FRED_API_KEY` (backup only) | unofficial | **rich card** ✓ |
| Currency pairs in market cards | Yahoo Finance (unofficial) | central bank daily rates (`fx.ts`), shown as a daily rate | — | unofficial, backup commercial-ok ✓ | **rich card** ✓ |
| Crypto | CoinGecko (+ demo/pro key; misconfigured keys auto-fall back keyless; majors skip /search; 60 s result cache; `coins.ts`) | Yahoo Finance (unofficial) → Alpaca (keyed). Exchange-direct feeds prohibit commercial display | `COINGECKO_API_KEY`, `COINGECKO_API_PLAN` | $35/mo Basic for commercial + attribution | **rich card** ✓ |
| Currency rates (`exchange_rate`, `convert_currency`, and every total that mixes currencies) | Frankfurter v2 (central bank reference rates; `frankfurter` budget) | Frankfurter v1 → exchange-api daily files (fawazahmed0/exchange-api, CC0: jsDelivr, then its pages.dev copy; `exchange-api` budget), asked only for the currencies Frankfurter leaves out → the last rates read, with their date. Each rate carries its own date and source; a currency nobody publishes is named, never guessed | — | commercial-ok ✓ (CC0) | text · **rich card** ✓ (`currency_converter`) |
| US national debt (`get_national_debt`) | US Treasury FiscalData, "Debt to the Penny" (`macroData.ts`; `us-treasury` budget; the last thirteen months in one call). The counter goes on from the last published day at the average pace of twelve months and says that it is an estimate; without a year of figures it stands still | none: says so and offers a web search | — | public domain ✓ | **rich card** ✓ (`debt_clock`) |
| US yield curve (`get_yield_curve`) | US Treasury daily par yields (XML; `us-treasury` budget; gets 4 s) | FRED constant-maturity series (keyed), then the last curve read with its date; missing maturities are named | `FRED_API_KEY` (backup only) | public domain ✓ | **rich card** ✓ |
| Economy figures (`show_macro_tiles`) | FRED (`fred` budget; titles and units come from the server's own list, inflation as change over a year) | none: without the key the answer links the official pages, never remembered figures. Series whose notes claim a copyright or ask for permission are not drawn | `FRED_API_KEY` | attribution ✓ (its notice is on the card and under Terms of Service) | **rich card** ✓ |
| Economic releases (`get_econ_calendar`) | Finnhub (`finnhub` budget; a plan without the calendar answers 403 and is not asked again for a day) | FRED release dates (no forecasts) | `FINNHUB_API_KEY`, `FRED_API_KEY` | conditional | **rich card** ✓ |
| Earnings dates (`get_earnings_calendar`) | Finnhub | none: links to the companies' own pages | `FINNHUB_API_KEY` | conditional | **rich card** ✓ |
| Central bank rates (`render_central_banks`) | BIS policy rate statistics (`policyRates.ts`; CSV, `bis` budget; a few days behind, so each rate shows its day) | the bank's own page is linked for meetings | — | attribution ✓ (BIS named; the figures themselves may not be sold) | **rich card** ✓ |
| Company figures and filings (`get_company_filings`) | SEC EDGAR (`filings.ts`: company list, submissions, companyfacts; `sec-edgar` budget; generic User-Agent with a support contact, as the SEC asks; one figures file read at a time, trimmed before it is cached 12 h) | filings alone when the figures do not come; web search route for companies that do not file | — | public domain ✓ | **rich card** ✓ (`company_filings`) |
| Perpetual funding (`get_funding_rates`) | Binance USD-M | OKX (Binance refuses some regions with 403/451 and then rests for a day); the card names the exchange that answered and its real payment interval | — | unofficial for display | table |
| Stablecoins (`get_stablecoins`) | DefiLlama | — | — | **owner decision open:** its free terms cover personal, non-commercial use only | table |
| Fear and greed (`get_market_sentiment`) | alternative.me's crypto index (`marketWidgets.ts`; set once a day, shown with its day, never as live) | none: when it does not answer the reply says so and offers a try again. The index for shares is CNN's: it turns programs away and has no terms for showing it, so it is **linked and never read**; the VIX (`get_stock`) is offered instead | — | alternative.me: commercial use with its name right next to the figure ✓ · CNN: needs its permission (owner decision open) | **rich card** ✓ (`market_sentiment`) |
| Prediction markets (`get_predictions`) | Polymarket's public Gamma API (`marketIntel.ts`; search by topic, else the busiest open markets) | none: says so and offers a try again. Where the two answers are names, both are written with their chances | — | **owner decision open:** open to programs, but nothing we found says whether a commercial product may show it | table |
| Positions in futures (`get_cot_positioning`) | CFTC Commitments of Traders, legacy futures-only (Socrata, weekly: Tuesday's positions, out on Friday). The main contract is found by the CFTC's own contract code with its title checked, else the most traded contract that has every word; a market the report does not have is named, and a figure it leaves out stays empty | none | — | US government data, public domain ✓ | table |
| News | Google News RSS (unofficial; `google-news` budget; gets 5.5 s; article links decoded to publisher URLs server-side, a link that could not be decoded is tried again later) | GDELT DOC 2.0 (`gdelt.ts`; `gdelt` budget 11/min, 1,500/day; one queue for the whole server with 5 s between requests, one retry, answers checked before use; credited "GDELT Project" with its link) → web search, recent results only → the last good list, shown with its own time ("as of 14:05"). One row per story: reports of the same event are grouped (`storyMatch.ts`) and the row says how many outlets carry it. The card and the citations name the source that answered | — | Google News unofficial, never sole source · GDELT: any use with credit and a link ✓ | **rich card** ✓ + reading room |
| Article reader (extraction) | Direct fetch + heuristic reader (`fetchPublicUrl`: every redirect hop re-checked, resolved IP pinned; 9 s deadline over headers and body; 1 MB download cap, all of it parsed — a `<main>`/`<article>` still open at the cap is read from its opening tag; text decoded in the page's declared charset; linear-time scanner) | Jina Reader proxy — **signed-in callers only** (`readArticle(…, { allowJina })`; no account context = no Jina; keyless best-effort; key lifts limits; response capped at 1 MB). Asked only when the page did not answer at all (too slow, no connection, a server error) or loaded with no text in it; 18 s for both together. A refusal, a sign-in, a paywall or a missing page is an answer and is never passed on, nor is an address that could hold a key. Then the same story at 2 to 5 open publishers (`openCoverage.ts`: the news list and web search, each page read and checked before it is offered, with what is different about it). The reader says in one line why a page is closed and links the original. A site is left alone for 2 minutes only after it refused two different pages. Deep research and trips read pages with `research/readable.ts`, which stops at the same wall: text a page sends along but keeps for subscribers is never used. No `robots.txt` is read yet (owner decision) | `JINA_API_KEY` (optional) | per-publisher; honest open-original fallback | **reading room** ✓ (own type and paper, find, listen, quotes with their source, saved stories in the Library) |
| Places/POI | Foursquare (keyed; budgeted 8/min, 16/day, 480 a month) | OpenStreetMap Overpass (`lib/travel/overpass.ts`: the servers in `OVERPASS_URL`, then overpass.private.coffee; coordinates rounded to about 100 m; no other public server without the owner's word; name/brand/cuisine/diet-aware search; a kind is read from whole words, and a name that nothing carries is said to be missing, never replaced by other places) | `FOURSQUARE_API_KEY` | conditional: shown with "Powered by Foursquare" and not kept (a saved chat or tile has names and links, see "What is only lent") | **rich card** ✓ |
| Video search | YouTube Data API (keyed; budgeted 10/min, 80/day — a search costs 100 of the key's 10,000 daily units), then one `videos.list` for all of its results (1 unit, `youtube-lookup` budget): length, date, chapters from the description, and whether each still plays. By length and age when asked. Answers kept 15 minutes. What is said in a video is not read: YouTube gives captions only to a video's owner | DuckDuckGo video scrape (keyless; checked by oEmbed, first 4) | `YOUTUBE_API_KEY` | YouTube API ToS | **rich card** ✓ |
| One video by its link (`check_video`: is it up, private or removed, and may it play here) | YouTube Data API `videos.list` (keyed; `youtube-lookup` budget 30/min, 1,000/day — 1 unit each, kept apart from searches) | YouTube oEmbed (keyless, same budget: up or not and the title, no length or date) | `YOUTUBE_API_KEY` (optional) | YouTube API ToS | **rich card** ✓ player when it may be embedded |
| Official pages filled in (`official_page`: a GitHub codespace or a new repository; next steps also open a market page or a map search) | links built here for a closed list of sites (`shared/officialLinks.ts`); no request is made | — | — | the person's own tap on the official site | **card** ✓ `next_routes` |
| Geocoding/maps | OSM Nominatim through one look-up for every tool (`geocode.ts`) and the trip planner (`ai/trip/place.ts`), both behind one door (`lib/geo/osmSearch.ts`): one queue for the whole server at a request a second (`lib/hostPace.ts`), answers kept, `nominatim` budget | a list of cities on this server (`data/cities.ts`, from GeoNames), used at once for "City, Country" and for any well-known city while the map service is away. "No such place" and "nobody could be asked" are different answers | — | OSM ODbL, GeoNames CC BY 4.0: both credited ✓ | **map** ✓ |
| Directions/routing | FOSSGIS OSRM (drive/bike/foot, alternatives). The trip planner uses it too (`lib/travel/osrm.ts`): times between places, and the real road line of each hop, simplified to 40 points at most. `plan_day` reads the ways between the stops of a day the same way | — (transit deep-links to Google Maps) | — (`OSRM_BASE_URL` for a server of our own) | fair-use demo server ✓ (one request a second, budgeted 40/min) | **rich card** ✓ animated routes |
| Rides and taxis on a trip (`ai/trip/jobs/ground.ts`) | fares only when a page publishes one (a fare rule or a price); the time and distance come from the road. Links with both places filled in (`ai/trip/links.ts` `rideLinks`): Uber everywhere it runs, Lyft in the US and Canada, Yandex Go in the countries it serves. Apps that need a partner code for such links (Ola, Grab, Bolt, Careem, DiDi) are not linked | "No published taxi fare was found", in words | — | plain links ✓, no request is made | trip board |
| Trains, buses and ferries on a trip (`ai/trip/jobs/ground.ts`) | with a key: Google Routes (`lib/travel/googleRoutes.ts`: line, operator, times and a fare when Google knows every part; `google-routes` budget 40/min, 160/day). Ferries: Ferryhopper's public MCP server (`lib/travel/ferryhopper.ts`: sailings of one day, prices in euro ports only; `ferryhopper` budget 20/min, 500/day) | without the key: pages and the travel guide, with their address; a timetable for a day out of reach is read for the same weekday and says so | `GOOGLE_MAPS_API_KEY` (optional); Ferryhopper needs none | Google: credited "Google Maps", kept 10 minutes in memory, never drawn on another company's map (**what a saved trip may keep is an owner decision**) · Ferryhopper: linked to its own booking page, terms to be read before launch | trip board |
| Places to stay on a trip (`ai/trip/jobs/stays.ts`) | with a key: LiteAPI (`lib/travel/liteapi.ts`: rooms free on the dates, only the public selling price, guest scores and words; taxes marked as included are not added again, others are named as paid at the hotel; children go with their ages when they are known; a sandbox key counts as no key), or Google Hotels through SerpApi (`lib/travel/serpapi.ts`; `serpapi` budget 240/month). Neither is set today | without a key: pages read for the place, then OpenStreetMap and the travel guide; no live price is claimed | `LITEAPI_API_KEY`, `SERPAPI_API_KEY` (both optional); `LITEAPI_PRICE_INDEX` turns on a price by month that costs money per call | **Owner decision before either key is set**: LiteAPI needs its agreement; SerpApi reads Google's pages and gives no licence of its own | trip board |
| Travel guides for a trip (`lib/travel/wikivoyage.ts`: sights, getting in and around, paying) | Wikivoyage (English), pages kept a day | its own list of places to sleep fills a stop where no page or hotel service named three; each one says that no guest was read, and a price older than three years is left out | — | CC BY-SA 4.0, credited beside each fact ✓ | trip board |
| What to know before a trip (`lib/travel/advisories.ts`, `ai/trip/jobs/entry.ts`: entry rules, safety, health) | GOV.UK foreign travel advice (whole pages; the entry rules are written for British passport holders, which is said) and the advisories of the US State Department (one list with a level from 1 to 4; a list that is far too short counts as an outage, never as "no warning"). For health the page of the US Centers for Disease Control for that country is read too. Kept for hours | the RSS list of the State Department; then the pages are linked and the board says what could not be read | — | GOV.UK: Open Government Licence · US: public domain; each named and linked ✓ | trip board |
| Past weather for a trip (`lib/travel/nasaPower.ts`: how warm, how wet, by month) | Meteostat's daily files of the nearest station (which one: `data/weatherStations.ts`), kept 30 days | NASA POWER where no station is near | — | Meteostat: attribution ✓ · NASA POWER: public domain; each named and linked ✓ | trip board, countdown, weather card |
| Public holidays on a trip (`lib/travel/holidays.ts`) | a list on this server, made from date-holidays (`scripts/holidays.mjs`) | with `NAGER_DATE_SPONSORED=1` Nager.Date is asked first | `NAGER_DATE_SPONSORED` | date-holidays: CC BY-SA 4.0, credited ✓ · Nager.Date: commercial use needs a sponsorship | trip board, calendar |
| IP geolocation (`ip_lookup`) | IPinfo Lite (keyed, HTTPS) | — none: without `IPINFO_TOKEN` the tool says "IP lookup needs a configured data source" (the keyless ip-api.com fallback was plain HTTP and non-commercial; removed, with its `ip-api` budget) | `IPINFO_TOKEN` | attribution ✓ | text |
| Knowledge/papers | Wikipedia (`wiki_lookup` through the shared `server/src/ai/tools/wikipedia.ts`: search, REST summary, langlinks; `wikipedia` budget), arXiv (`https://export.arxiv.org`; paper links over HTTPS) | — | — | open ✓ | **rich cards** ✓ (document; HN → news card + split reader) |
| Books: works, editions, passages (`search_books`, and the books `show_reading_shelf` offers; `books.ts`, matching and ways to get a book in `shared/books/`) | Open Library (search, search inside scanned books, works, editions; `openlibrary` budget 60/min, 3,000/day, and three a second at most for the whole server in `lib/hostPace.ts`; a book kept a day in memory). Only the words that were asked, or a book's number, are sent. Covers come from `covers.openlibrary.org` straight to the browser, by their number, as they come into view. A volume of a series or another book with a longer name is never offered as the one that was asked for (`shared/books/match.ts`) | none on purpose: an answer that did not come is said ("could not be checked just now"), never "none". The person's shelf (`reading` in the personal data) is never sent to the server. Not used: Google Books and Goodreads (terms), the New York Times (non-commercial), Hardcover (needs a token; owner decision) | — (no key) | catalogue data open, light use with a named client; credited with a link ✓. **If use grows** its monthly files are the asked-for way, not more calls | **rich card** ✓ (`book_finder`, `reading_shelf`) |
| Books: free recordings (`search_books`, one book at a time) | LibriVox (`librivox.org/api/feed/audiobooks`; `librivox` budget 20/min, 800/day; asked only for a book old enough to have one or that the catalogue lists there; kept a day). The sound plays from the Internet Archive in the browser, only once play is pressed | its page is linked when the catalogue lists a recording and LibriVox does not answer | — | public domain in the USA, which is said; the volunteers are credited ✓. A recording in another language than the one asked for is named as such and does not take the first place | in the book card: parts, place, speed |
| Books: ways to get one | links built here, no request: Standard Ebooks and Project Gutenberg texts open in the app's reader and are kept only by the rules in `shared/library/licence.ts`; borrowing at Open Library; WorldCat for a library near you; Bookshop.org to buy | — | — | plain links, no partner code, and no price or stock is claimed. Gutenberg texts are public domain in the USA, which is said on every such link; elsewhere the person is told to check their own country's rules, and a text is kept in the library by itself only for somebody in the USA. The language of a free text is named, or said to be unknown, before it opens | links in the book card |
| Geo/civic (countries, holidays, time, postal) | Wikidata for `country_info` (keyless, CC0; by English Wikipedia title (`wbgetentities`) or ISO code (a `haswbstatement` search); answers cached a day, 4 s per call; `wikidata` budget 30/min, 1,000/day; flag image from flagcdn.com; an unusable answer says "The country facts source is offline right now", never "not found"), Zippopotam for postal codes, clocks and sun times worked out on the server from the place | — (REST Countries retired its keyless API; its v5 needs a paid key) | — | CC0 / open ✓ | **rich cards** ✓ (metric board / data table / live clocks) |
| Public holidays (`public_holidays`, trip planning; `server/src/lib/travel/holidays.ts`) | a list that is part of the server (`data/holidays.ts`, written by `scripts/holidays.mjs` from date-holidays), so no request is made. Days that follow the moon are marked, and a country with days missing says so | Nager.Date v4 (`nager` budget), asked first only with `NAGER_DATE_SPONSORED=1`: its terms want a sponsorship for commercial use. A year or a country that neither has gets a link to look it up, never dates from memory | `NAGER_DATE_SPONSORED` (optional) | date-holidays CC BY-SA 4.0 with credit ✓ | **rich card** ✓ (data table) |
| Space/science | Where the ISS at? (one reading, shown with its time), USGS (the ten strongest worldwide, or those within 300 km of a place and 1,000 km of the middle of a country) | — | — | open ✓ · NASA's daily picture: the photographer is named when it is not NASA's own | **rich cards** ✓ (maps / data tables; APOD = image) |
| Rocket launches (`space_launches`) | Launch Library 2 by The Space Devs (`launches.ts`; two lists for everyone, each kept 15 minutes; `launch-library` budget 4/min, 200/day). How exactly a time is known travels with it (a plan for a quarter, half or whole year is told as that stretch, from its first day), and a launch whose time has passed is never the next one | the last list read, up to 12 h old and with its time → the makers' own launch pages | `LAUNCH_LIBRARY_KEY` (optional: 15 reads an hour without it) | free for a product that adds something of its own; credited ✓ | **rich card** ✓ (`launch_schedule`) |
| The night sky (`sky_tonight`; `ai/tools/{skyTonight,skySources}.ts`, sums and words in `shared/sky/`) | Where the Sun, the Moon and the planets stand, twilight, phases, eclipses, close pairs, the rings of Saturn and the moons of Jupiter are worked out here with astronomy-engine (MIT), on the server for the night that is asked for and in the browser (a worker, loaded with the card) for every other one, so stepping through nights asks nobody. Stars: 367 places, magnitudes and names from the Hipparcos catalogue as plain figures in `shared/sky/stars.ts`, with our own choice of stars and lines; no star catalogue file is copied (the common open one is share-alike). Meteor showers: peak, rate and radiant of the large ones as the International Meteor Organization publishes them (`showers.ts`). Positions are held to published almanac figures in `shared/sky/night.test.ts` | cloud: MET Norway, the row Weather above (`metno` budget, a place kept 30 min, nine days ahead at most). Without it the sky, the hours and the dates still stand, and the card says that the forecast could not be read, never "clear" | none | astronomy-engine MIT ✓ · cloud CC BY 4.0, credited on the card ✓ | **rich card** ✓ (`sky_tonight`) |
| Northern and southern lights (part of `sky_tonight`) | NOAA Space Weather Prediction Center (`noaa-swpc` budget 20/min, 500/day): the storm scale Kp for three days (kept 30 min for everyone) and, only for a place close enough to a pole, the model of where the lights are now (kept 15 min). How strong a storm a place needs is read from its magnetic latitude, from a grid of the IGRF field that is part of the app (`magnetic.ts`), and is a rule of thumb | none: without it the card says how strong a storm it takes here and that the forecast could not be read | none | US government data ✓, credited with a link | on the same card |
| Crossings of the space station (part of `sky_tonight`) | CelesTrak, one orbit record for the whole server (`celestrak` budget 2/min, 6/day; kept 8 h, and used for up to three days when it does not answer). Crossings are worked out here with satellite.js (MIT), four days ahead at most, and only those in sunlight over a dark place | none: without it crossings are "not known", never "none". A place's position is never sent | `SKY_STATION=off` leaves the station out | **unclear for a paid product**: CelesTrak asks for one download per update and states no terms for commercial use. Ask before a paid launch, or switch it off; credited with a link | on the same card |
| Football fixtures, results, tables (`sports_matches`) | openfootball (`sports.ts`; eight European leagues, public domain; `github-files` budget; each league kept 6 h). Results arrive late: the card says up to which day it has them | for newer results, other leagues and other sports, the league's own page is found and read (`officialAnswer.ts`) and named. Not used: TheSportsDB and OpenLigaDB (commercial use not cleared), Jolpica F1 (forbidden) | — | public domain ✓ | **rich card** ✓ (`sports_board`) |
| Departures (`transit_departures`) | Transport for London (`tfl`), transport.opendata.ch over opentransportdata.swiss (`opendata-ch`), Entur in Norway (`entur`), in `departures.ts`; each board kept 30 s | anywhere else the operator's own page is found and read, and named. Not used: Transitous (forbids it), MBTA and BART (terms not cleared) | `TFL_APP_KEY` (optional) | TfL open data, opentransportdata.swiss, NLOD: all with credit ✓ | **rich card** ✓ (`departure_board`) |
| Series and films (`tv_show`, `film_lookup`; `screen.ts`) | TVmaze for series (next and last episode, every episode with its rating, cast; one call, `tvmaze` budget); Wikidata and Wikipedia for films. Who made a series and critics' scores (P444 with who, how many reviews and when) are Wikidata's, for a series only from the item with the same IMDb number. The trailer is a `video_search`, made only when somebody presses for it. Both sources put something first for any words, so a title that does not fit is offered as "did you mean", without a card | cinema times: the cinemas' own pages, found and read. TMDB and OMDb are not used. Which services stream a title in a country: no open source, so the card says what it knows and offers to look | — | TVmaze and Wikipedia CC BY-SA 4.0 with credit ✓ · Wikidata CC0 | **rich card** ✓ (`screen_title`) |
| Products to buy (`find_products`; `products.ts`, `ai/products/{catalog,pages,research,names}.ts`, ranking in `shared/products/`) | Offers, photos and shop ratings: Shopify Global Catalog (UCP over MCP at `catalog.shopify.com`; `shopify-catalog` budget 60/min, 3,000/day). Which models to look at, specs and short quotes: web search and the pages it finds (testers' lists, the maker's page), read with the article reader. Recalls: `findRecalls`, the row below | each part stands alone. Shops silent: the comparison stays and says there are no prices. No page read: the offers stay and each spec says "no page says". Nothing guessed by the catalogue (`metadata`) is read, and no price history exists. Two offers are one product only when brand, model and what sets a version apart agree (`names.ts`); a page's figure is taken only from the part of the page about that model, and a price in another currency is named as such and never compared (`shared/products/money.ts`). A price, a stock line and a photo are kept ten minutes in memory and never saved: a saved chat or board tile holds the product ids and asks again when it is opened. The need in the person's own words and their budget are not sent to the board planner | `SHOPIFY_CATALOG_CLIENT_ID`, `SHOPIFY_CATALOG_CLIENT_SECRET` (optional: own limit instead of a shared one). Needs the public file `/ucp-agent.json` to be live | Shopify Catalog terms: shop named and linked on every offer, prices at most 10 minutes old, photos from their own servers ✓ · quotes are short, exact and linked | **rich card** ✓ (`product_finder`) |
| Recalls (`check_recalls`, also `findRecalls` for the product finder; `recalls.ts`, `recallSources.ts`, matching in `shared/recalls/`) | The register that fits the thing: US household goods from the Consumer Product Safety Commission (`cpsc` budget 30/min, 1,500/day; a brand kept 12 h), US vehicles from NHTSA (`nhtsa` 80/min, 2,000/day, shared with the car chooser; 6 h), US food, medicines and devices from the FDA through openFDA (`openfda` 60/min, 900/day; 6 h), US meat, poultry and eggs from the USDA (`fsis` 4/min, 24/day; one list, a day), EU goods and vehicles from Safety Gate (`safety-gate` 40/min, 600/day; its weekly files, recent weeks only, each kept 30 days), UK food from the Food Standards Agency (`uk-fsa` 10/min, 120/day; one list, 6 h) | none on purpose: a register that does not answer is named and never reads as "no recalls", and one that answered in part is "not a full check". Words that fit two kinds (a cream, a formula) ask the registers of both. NHTSA lists some cars under several names (cabs, hybrids): up to eight are read for one car, and fewer than all reads as in part. A model or a lot typed on the card is compared on the page and is not sent; a VIN is taken out before anything is kept or sent. Not covered, with a link to the official page instead: Canada, UK goods, EU food and medicines, cosmetics and pet food in the US, a VIN | `OPENFDA_API_KEY` (optional: 1,000 look-ups a day for the whole server without it) | US government data free to use, no logo and no endorsement ✓ · openFDA CC0, for look-ups only: never an alert, and its status field is not shown ✓ · Safety Gate reuse with credit and a link, its photos are not copied ✓ · UK FSA Open Government Licence v3 with credit ✓ | **rich card** ✓ (`recall_watch`; the list of things a person owns is their own data: it can hold a medicine, so it stays on the device and is not in a board summary) |
| Medicine labels (`read_medicine_label`; `medicineLeaflet.ts`, `ai/medicines/{sources,label}.ts`, reading and matching in `shared/medicines/`) | US labels from the FDA through openFDA: which medicines carry a name (a count), then a few labels over the counter and a few on prescription, and the shortage list when it is asked for (`openfda` 60/min, 900/day, shared with recalls; names and labels kept a day, shortages 6 h). A name nobody there knows goes to the National Library of Medicine for names spelled like it (`rxnorm` 15/min, 300/day; kept a day). DailyMed is linked to, not called | none on purpose: a label that does not answer is named, never read as one that says nothing. Every sentence is copied from a label; nothing scores an interaction or says that two medicines go together, and no paid interaction list is used. US labels only, and the card says so. The strength, form and mix of medicines that were asked for decide which label is shown; when no label has them the card says so and shows none as if it did (`shared/medicines/asked.ts`). A highest amount for a day is always shown with who it is for. The emergency, poison and crisis lines are a table in the app (`shared/medicines/emergency.ts`), by the person's country, with the general number where no line is listed | `OPENFDA_API_KEY` (optional: 1,000 look-ups a day for the whole server without it) | openFDA CC0, credited; the FDA asks that it is not used to decide on medical care, and the card says so ✓ · National Library of Medicine names free to use with credit and no endorsement ✓ | **rich card** ✓ (`medicine_leaflet`; what somebody takes is their own data: not in logs, not in a board summary, never sent to the planner, and a chat about it gets a neutral title) |
| Cars: fuel use and running cost (`compare_cars`; `ai/tools/{cars,carSources}.ts`, sums, words and names in `shared/cars/`) | FuelEconomy.gov web services (EPA and US Department of Energy; `fueleconomy` budget 60/min, 2,000/day; three calls a car, kept 7 days) for official mpg or kWh by version, and its US average fuel prices (kept 12 h). With a key and a US state: the average price of electricity for homes there from the Energy Information Administration (`eia` 10/min, 200/day; kept a day). A year's cost is worked out on the page from the person's own miles, share in town and prices | without the EIA key the US average that FuelEconomy.gov gives is used, and the card says which place a price is for; no price at all is typed by the person | `EIA_API_KEY` (optional) | US government data, credited with a link ✓; read the FuelEconomy.gov and EPA data terms again before a paid launch · EIA data free to use with credit ✓ | **rich card** ✓ (`car_chooser`; what a person sets or types is their own data, `driving`, and is never sent) |
| Cars: crash tests, recalls and owner reports (same tool) | NHTSA (`nhtsa` budget 80/min, 2,000/day, shared with the recall check): star ratings and the photo of the tested car, recalls by make, model and year (`findRecalls`' own reader), and owner reports by model year, grouped by part (each kept a day). A rating from another cab or body than the one asked for says which it is; a count that covers only some of a car's names is "at least". A VIN is cut to its first 11 characters in the page or the tool, sent once to NHTSA's decoder in a request body (`nhtsa-vin` 10/min, 300/day), and never kept, logged or put in a link | none on purpose: what does not answer is named and never reads as none. How many cars were sold is published by nobody here, and the card says so beside every comparison of years | none | US government data ✓, credit NHTSA beside the photos; owner reports are shown as quotes nobody has checked. **No source for**: car prices, insurance, what a car sells for later, and safety data outside the US | **rich card** ✓ (`car_chooser`) |
| Rent or buy, what a month pays for, one loan (`rent_or_buy`; `ai/tools/{rentOrBuy,homeTables}.ts`, sums and words in `shared/homes/`) | The sums run in the page and on the server from the same code. Past home prices by US state: the FHFA House Price Index as published files (`fhfa` budget 4/min, 40/day; kept a week). With a key and a US city: rents by bedrooms from HUD USER fair market rents (`hud-user` 20/min, 300/day; a state kept a week). Figures the person said are checked against their own words, in the app's languages; every other one is a starting guess, and each says which it is, also a past average that is used for the years ahead | each part stands alone: a table that does not answer is named, rests 20 minutes before it is asked again, and its last copy is used for up to 120 days with its own date. Nothing at all still gives the full sums from what the person types. Outside the US there is no table and no tax, and the card says so; with no loan rate given it names no year there, only the rate up to which buying costs less | `HUD_API_TOKEN` (optional, free) | FHFA index public domain, credited, its name is a trademark so no endorsement ✓ · HUD fair market rents free to use with credit ✓ · **no loan rates**: FRED's terms bar storing its series and using them with AI, and the reuse of the Freddie Mac weekly survey is not settled, so the card only links to it and the person types their rate | **rich card** ✓ (`rent_or_buy`; what somebody earns, has saved and pays is their own data: kept in their browser, not in logs, never sent to the planner) |
| PC game prices (`find_game_deals`; `ai/tools/{gameDeals,gamePrices}.ts`, verdict, order and list in `shared/games/`) | CheapShark (`cheapshark` budget 45/min, 2,500/day; prices kept 15 min, store names a day): the price in each US store, the lowest ever with its date, and the ratings from Steam and Metacritic it carries. A title stands only for the same title, an edition of it (and then the card says which), or a numbered game under its longer name; add-ons, soundtracks and other games of the series are offered by name and never priced in its place. A list is checked when its owner opens it, up to 25 games in one request, by CheapShark's own numbers only: targets and titles stay in the browser | none: when it does not answer the card says so and keeps the last prices with their time. Without the store names no price is called the lowest, for a closed store keeps its last price in the list. **No price history is open to us**, so two points are drawn (now and the lowest ever) and never a line. IsThereAnyDeal has one, but takes no new apps until 2027 | none | free to use when every link goes through CheapShark's redirect and it is credited, which the card does ✓; US stores and US dollars, said on the card; the pictures are the small ones the stores supply | **rich card** ✓ (`game_deals`; the list is the person's own data) |
| Evidence for and against a claim (`check_claim`; `ai/tools/evidence.ts`, `ai/evidence/{gather,passages,kinds,sources,guards}.ts`, how strong it is in `shared/evidence/strength.ts`) | Two web searches, one of them asking for what speaks against the claim, and up to eight of the pages they find, read with the article reader. Papers and what publishers later said about them (withdrawn, doubted, corrected) from Crossref (`crossref` budget 40/min, 3,000/day, one request a second; kept in memory only), and from OpenAlex when a key is set (`openalex` 30/min, 900/day). Every quote is cut from the page by the server in whole sentences and must stand on it word for word; a sentence that the next one takes back goes with it or is not quoted (`shared/evidence/quotes.ts`). The assistant only says which side a quote is on. Pages that carry one story count once, one paper on several sites counts once, and all offices of one government are one voice (`shared/evidence/bodies.ts`); an official page on its own conduct is never rated strong. A paper's number is taken from its address or from what the page states for itself, never from a paper it cites. One claim asked again within six hours is answered from memory | each part stands alone: a search or register that did not answer is named on the card. No paper is called "not withdrawn" when that could not be looked up, and the ones without a number to look up are marked. Every name in a claim is asked of Wikipedia before anything is searched, whatever the assistant says about it: with no article of their own a person counts as private, with a name that several people share the assistant asks which one is meant, and nothing is searched in either case | `OPENALEX_API_KEY` (optional), `CROSSREF_MAILTO` (optional: a product address, never a person's) | Crossref metadata is open, with no credit asked; a summary stays its publisher's, so only a short quote is shown, with its link ✓ · OpenAlex CC0 ✓ | **rich card** ✓ (`evidence_board`) |
| Published fact checks (part of `check_claim`; `factChecks` in `ai/evidence/sources.ts`) | Google Fact Check Tools (`google-factcheck` budget 20/min, 500/day), only with a key | without a key none is looked up; the card says so and links to Google Fact Check Explorer | `GOOGLE_FACTCHECK_API_KEY` (optional; whether the terms fit a paid product is the owner's call) | the rating is shown in the checker's own words with its name and link, never counted, never coloured. No lasting copy: nothing is cached on the server, and a saved chat or board tile leaves them out (`shared/evidence/keep.ts`) ✓ | on the same card |
| Recipes and drinks (`find_recipe`, `find_cocktail`, `cook_along`; `ai/tools/{cookAlong,recipePage,recipeWords}.ts`, sums and matching in `shared/cook/`) | The recipe data that sites put in their own pages for programs (schema.org `Recipe` in JSON-LD): web search finds the pages, up to six are read at once with the public-address rules (8 s each, metered per site as `page:<host>`, kept 1 h). Ingredients, amounts, times and servings are facts and go on the card with the site named and linked. A site's method is never copied to the card: the card links to it, and the model writes the steps again in its own words. A site that refuses is not asked again for a while and is named | With a supporter's key TheMealDB and TheCocktailDB are asked too (`themealdb`, `thecocktaildb` budgets 30/min, 1,000/day; kept 6 h). Without a key they are not asked: their public test key is for development only. A page without recipe data gives a link, never a made-up recipe. A recipe written in the chat says so on the card. What a person has at home goes out only as the words of one search. Foods a person said they cannot have are not sent: recipes that name one are left out here, and the number left out is said | `THEMEALDB_API_KEY`, `THECOCKTAILDB_API_KEY` (both optional) | facts from pages with credit and a link ✓ · the two collections need a supporter plan for a public app | **rich card** ✓ (`cook_along`) |
| Kitchen figures on the recipe card (no request) | Weight of a cup or a spoon by ingredient: USDA National Nutrient Database, SR 28 (`shared/cook/weights.ts`, written into the app; averages, and an ingredient without one stays in cups). Safe inside temperatures: the FoodSafety.gov chart (`shared/cook/safeTemps.ts`), shown with its link beside the step that cooks it, with a warning when a recipe names a lower one, and for food whose meat is in the list of ingredients but in no step | Swaps are common kitchen practice written by us (`shared/cook/swaps.ts`). They say what changes, and never that a dish is safe for an allergy | — | US government data, public domain ✓ (source named, no logo, no endorsement) | part of `cook_along` |
| Dish photos (`cook_along`) | the same licensed image search as `image_search`, one photo a recipe (5 s) | the card stands without one | — | licence and author on the photo ✓ | part of `cook_along` |
| Words, entertainment | Free Dictionary, Datamuse, Jikan, PokéAPI, Open Trivia DB and three sources for one-liners (addresses in "Services under the common limit") | each says when its source did not answer, which is not "not found" | — | open/fair-use | **rich cards** ✓ (document / metric board; one-liner + trivia tools stay text by design) |
| Dev (GitHub, npm, PyPI, QR, first names) | the public interfaces of GitHub, npm and PyPI; Agify, Genderize and Nationalize for a first name; a QR code is a picture from `api.qrserver.com`, which gets the text of the code | — | `GITHUB_TOKEN` (optional) | open ✓ | **rich cards** ✓ (data table / metric boards; QR = image, predict_name text by design) |
| 800+ SaaS (OAuth) | Nango (self-hosted) | — | `NANGO_SECRET_KEY` | per-provider | text |
| Anything via MCP | 12 curated + user-added servers (Streamable HTTP addresses only; a server whose terms rule out commercial use is not listed) | — | per-server | per-server | text |
| Comic research (Comic Studio) | Wikipedia search (`en.wikipedia.org` REST `search/page`: 4 articles, title + one-line description, linked) and Wikimedia Commons file search (6 JPEG/PNG/WebP pictures with licence and credit), both on every search: the composer's research sheet and the Director's `research_comic` tool (explicit asks only) | a partial answer when one of the two fails (`incomplete`) | — (keyless; the `wikipedia` budget, shared with Chat; cached 5 min per query) | article text is not copied (links only); pictures only CC0, public domain, CC BY or CC BY-SA, the BY ones only with a named credit; only CC0 and public-domain pictures can be attached for drawing, and pictures wait behind "Show pictures" unless the comic is PG-13 | research sheet + "Research sources" card ([`features/comic-research.md`](features/comic-research.md)) |
| Approximate location (Chat) | Cloudflare's own request data (`request.cf`): the API Worker sets `X-DS-Geo` (city and region ≤ 80 characters, 2-letter country, coordinates rounded to 2 decimals, ≤ 512 bytes) on the main host's `/api/chat` routes and `/api/recipes/run` only, and deletes any incoming `X-DS-Geo` on every request (`api-proxy/src/geoHeader.ts`); one encode/decode pair cleans the place on both sides (`shared/edgeGeo.ts`), and the backend reads it with `geoFromEdgeHeader` and the chat route's client-context caps | none: a location the browser shares wins; without either, Chat has no location (the comics host and the other recipe routes never get the header) | — (no key, no extra call; no member IP is sent anywhere to find their location) | n/a (no third party) | system-prompt context + weather, maps and places tool context; the automatic news region is the country only, but the assistant resolves "my area" and "local news" from the city, so a news or web search it writes can carry the city |

Topics with **no source yet** (candidates verified in the June 2026 audit): real
estate (RentCast paid / FRED+Census free), jobs (Adzuna/USAJobs/BLS), elections
(OpenFEC; 538 is dead), shipping (EasyPost), flights
live (OpenSky needs written consent), live scores (no source found that allows a commercial app).

## Guardrails & account tracking (operating rules)

- Every upstream call is metered by `server/src/lib/providerUsage.ts`: per-minute +
  per-day budgets under each free tier (override: `PROVIDER_BUDGETS` JSON env).
  Budget hit ⇒ graceful skip to next provider / honest notice — never burn quota.
  The provider is decided by the URL's **host only** (YouTube: the googleapis host plus its
  `/youtube/` path) — user text in a query string never moves a call into another budget.
  `assertProviderBudget` **reserves** the call before it is sent (calls in flight count, so
  concurrent requests cannot overshoot); `noteProviderCall` records only the outcome, and
  `releaseProviderReservation` gives a slot back when the caller sends nothing after all. A call the
  person stopped (`noteProviderCancelled`) is not an error.
- **Plans that count by the month** (`MONTHLY_BUDGETS`: Tavily, Brave, Exa, Foursquare, CoinGecko, SerpApi) are
  kept inside the calendar month. The month so far is read once at start-up from `provider_usage_daily`
  (`services/providerUsageTotals.ts`); on course, a busy day may take up to three times its share of what is left.
  Until it is read, only the plain daily share is allowed.
- **A failure keeps its reason** (`failureKind` / `failureReason` in `http.ts`: short, no address, no key). A GET is tried
  once more, inside the same time limit, after a 502, 503, 504 or a dropped connection, and after a 429 only when the
  service says how long to wait. A service that failed three times in a row is left alone (`lib/providerRest.ts`: 2 minutes,
  then 5, 15, 30, 60; an hour for a refused key; as long as it asks for with `Retry-After`), so a dead source costs no
  time. Several sources for one question go through `askSources` (`ai/tools/sources.ts`): the next is asked when one fails,
  is thin, or is silent for 3.5 s, and each miss comes back with its reason.
- **Health in the admin dashboard** is what each source last answered the tools (`readToolHealth`), not a test call.
  Keyed providers called with a custom `fetch` used to bypass this (Foursquare, YouTube —
  fixed 2026-11-05): route every keyed call through `fetchJson`/`fetchText`/`fetchTextCapped`.
- User/model-supplied pages (reader mode, link unfurl, deep-research reads) are metered in
  their own per-host bucket (`page:<host>`, the 60/min · 3000/day fallback) — never as the
  provider a URL happens to name — with at most 500 hosts tracked and one `web-page` row per
  account and day in the usage log. They are not shown as providers in the dashboard.
- **Open:** budgets are shared by everyone. A per-anonymous-caller share cap (signed-out
  visitors may spend at most a slice of a keyed provider's day) needs a caller identity the
  helper does not have yet — see `docs/infrastructure/SECURITY_FINDINGS.md` (abuse-ops-6).
- Administrators see platform usage in Settings → Tools and through `GET /api/usage/providers`. Signed-in members can read their own current-month activity through `GET /api/usage/account-providers`.
- **Account-wise cloud log**: per-(account, provider, day) call/error/blocked deltas
  flush every ~60 s to Supabase `provider_usage_log` (append-only; daily totals in
  the `provider_usage_daily` view; RLS server-only). Account attribution comes from
  `lib/accountContext.ts` (AsyncLocalStorage set by `attachAccountContext`).
  Per-request HTTP metrics (latency, status, userId, requestId) are logged by
  `requestLogger` as JSON lines.
- **What is only lent is never saved.** Some services let an app show their data and not keep it. A chat, a board tile and
  the copy in the account therefore go through `savedCard` / `savedTurns` (`shared/products/keep.ts`; also for the cards
  inside a stack, `widget_stack`, and inside a card that is kept up to date, `live_monitor`), when they are written
  and again when an older one is read:
  - Places from Foursquare (and from Google, should a card ever carry them): the name, the page (its address holds the
    place's id), our words about the diet and the search itself are kept. Where it is, the rating, hours, photo, phone, kind
    and website are not (`shared/places/keep.ts`). The steps of an answer keep "Found 8 restaurants near Lisbon" without the
    list after it (`find_places`, `maps_lookup`), and what an unfinished answer had found there is left out, so Continue looks
    again once the page was closed. Places from OpenStreetMap stay whole.
  - Shop prices, titles and photos; published fact checks; the times and fares of a map service on a trip.
  - A chat from before a rule: the copy on the device loses the rest when the chats are next listed, the copy in the account
    when the chat is next saved. What is read from the account is stripped before it is stored or joined (`chatSync.ts`).
  - The words of an answer are never changed. The chat that is open keeps everything in memory, so a next question can still
    be about it.
  - The saved card has a press, "Look them up again". A board reads such a tile once when it is opened. Nothing asks on a
    timer.
  - A new source with such terms: add its rule to `savedCard`, and a form of its card that stands without the facts.
- Caching: search 5 min for questions about now and 6 h for the rest, pictures 30 min, weather 10 min, quotes 60 s, a news list 10 min per search and region, an article 10 min, open publishers for a closed story 20 min (`lib/cache.ts` TtlCache). When nothing answers, `getStale` may give the last good answer, always with its time (search: 6 h or 3 days; pictures: a day).
- **HTTPS only.** The shared tool fetch helpers (`server/src/ai/tools/http.ts`: `fetchJson`, `fetchText`,
  `fetchTextCapped`) reach `https://` addresses only — the first address, every redirect hop (followed by
  the helper, at most `MAX_REDIRECTS`, each re-checked) and the egress relay. Anything else is refused
  before a request is made or metered (`assertHttpsUrl`). A redirect hop to another origin carries only
  `Accept`, `Accept-Language` and `User-Agent`: `Authorization`, provider API keys, the relay's
  `x-egress-key` and any other header stay with the origin they were written for, for the rest of that
  request (`headersForAnotherOrigin`). Plain http is allowed only to a loopback test server while the
  test runner runs (`http.https.test.ts`). Three keyless lookups that answered over plain
  HTTP only were removed: Numbers API (`number_fact`; its certificate does not match), Hipolabs
  (`find_university`; HTTPS resets the connection) and Open Notify (`people_in_space`, and the
  position-only `iss_location` fallback; HTTPS does not answer). `iss_location` reads Where the ISS at?
  alone. A replacement belongs in the checklist below (license first) with an HTTPS endpoint.

### Services with a limit of their own

What each service is used for, its licence and what the app shows of it stand in the topic map above. These are the calls
the whole server allows itself, below what each service allows. `tests/config/dataConnectors.test.ts` compares this
table with the code.

| Name in the code | Address | A minute | A day | A month | Key | For |
|---|---|---|---|---|---|---|
| `searxng` | the address in `SEARXNG_URL` | 60 | 5,000 |  | `SEARXNG_URL` | web search on a server of our own |
| `tavily` | `api.tavily.com` | 20 | 30 | 950 | `TAVILY_API_KEY` | web search |
| `brave` | `api.search.brave.com` | 20 | 30 | 950 | `BRAVE_API_KEY` | web search |
| `exa` | `api.exa.ai` | 20 | 18 | 560 | `EXA_API_KEY` | web search |
| `serper` | `google.serper.dev` | 10 | 50 |  | `SERPER_API_KEY` | web search |
| `openverse` | `api.openverse.org` | 30 | 1,000 |  | `OPENVERSE_CLIENT_ID` and `_SECRET` | pictures with an open licence |
| `duckduckgo` | `duckduckgo.com`, `api.duckduckgo.com`, `html.duckduckgo.com`, `lite.duckduckgo.com` | 20 | 1,500 |  | none | web, picture and video search |
| `bing-scrape` | `www.bing.com` | 10 | 500 |  | none | web search |
| `wikipedia` | `en.wikipedia.org`, `commons.wikimedia.org` | 60 | 5,000 |  | none | articles, licensed pictures |
| `wikivoyage` | `en.wikivoyage.org` | 60 | 3,000 |  | none | travel guides |
| `wikidata` | `www.wikidata.org` | 30 | 1,000 |  | none | country facts, plugs, emergency numbers, films |
| `metno` | `api.met.no` | 60 | 8,000 |  | `MET_USER_AGENT` | weather, warnings in Norway, rain in the next hour |
| `nws` | `api.weather.gov` | 30 | 3,000 |  | none | warnings in the United States |
| `open-meteo` | `api.open-meteo.com`, `air-quality-api.open-meteo.com`, `customer-geocoding-api.open-meteo.com` | 20 | 300 |  | `OPEN_METEO_API_KEY` or `OPEN_METEO_BASE_URL`; without one it is not asked | weather, air quality |
| `nasa-power` | `power.larc.nasa.gov` | 25 | 1,000 |  | none | past weather by day |
| `meteostat` | `data.meteostat.net` | 90 | 1,500 |  | none | past weather of a station |
| `govuk` | `www.gov.uk` | 60 | 3,000 |  | none | travel advice |
| `us-state` | `cadataapi.state.gov`, `travel.state.gov` | 10 | 200 |  | none | travel advice |
| `nager` | `nagerholidays.com` | 20 | 500 |  | asked only with `NAGER_DATE_SPONSORED=1` | public holidays |
| `nominatim` | `nominatim.openstreetmap.org` | 50 | 2,000 |  | none | where a place is |
| `coingecko` | `api.coingecko.com`, `pro-api.coingecko.com` | 10 | 300 | 9,500 | `COINGECKO_API_KEY` (optional) | crypto prices |
| `frankfurter` | `api.frankfurter.dev` | 60 | 4,000 |  | none | currency rates |
| `exchange-api` | `cdn.jsdelivr.net`, `latest.currency-api.pages.dev` | 30 | 1,500 |  | none | currencies the first leaves out |
| `yahoo` | `query1.finance.yahoo.com`, `query2.finance.yahoo.com`, `fc.yahoo.com` | 60 | 5,000 |  | none | share and index prices |
| `alpaca` | `data.alpaca.markets` | 150 | 20,000 |  | `ALPACA_API_KEY_ID` and `_SECRET_KEY` | share prices, as a backup |
| `fred` | `api.stlouisfed.org` | 100 | 5,000 |  | `FRED_API_KEY` | economic figures |
| `us-treasury` | `api.fiscaldata.treasury.gov`, `home.treasury.gov` | 30 | 2,000 |  | none | US debt and yields |
| `finnhub` | `finnhub.io` | 50 | 4,000 |  | `FINNHUB_API_KEY` | earnings and release dates |
| `sec-edgar` | `www.sec.gov`, `data.sec.gov` | 60 | 4,000 |  | none | company filings |
| `bis` | `stats.bis.org` | 10 | 200 |  | none | central bank rates |
| `cpsc` | `www.saferproducts.gov` | 30 | 1,500 |  | none | US recalls of products |
| `nhtsa` | `api.nhtsa.gov` | 80 | 2,000 |  | none | US recalls and reports of cars |
| `nhtsa-vin` | `vpic.nhtsa.dot.gov` | 10 | 300 |  | none | one car by its VIN |
| `fueleconomy` | `www.fueleconomy.gov` | 60 | 2,000 |  | none | fuel use and prices, US |
| `eia` | `api.eia.gov` | 10 | 200 |  | `EIA_API_KEY` (optional) | price of electricity by US state |
| `openfda` | `api.fda.gov` | 60 | 900 |  | `OPENFDA_API_KEY` (optional) | US recalls, medicine labels |
| `rxnorm` | `rxnav.nlm.nih.gov` | 15 | 300 |  | none | spelling of a medicine |
| `fsis` | `www.fsis.usda.gov` | 4 | 24 |  | none | US recalls of meat |
| `safety-gate` | `ec.europa.eu` | 40 | 600 |  | none | EU product alerts |
| `uk-fsa` | `data.food.gov.uk` | 10 | 120 |  | none | UK food alerts |
| `shopify-catalog` | `catalog.shopify.com`, `api.shopify.com` | 60 | 3,000 |  | `SHOPIFY_CATALOG_CLIENT_ID` and `_SECRET` (optional) | shop offers |
| `cheapshark` | `www.cheapshark.com` | 45 | 2,500 |  | none | game prices |
| `fhfa` | `www.fhfa.gov` | 4 | 40 |  | none | US house price index |
| `hud-user` | `www.huduser.gov` | 20 | 300 |  | `HUD_API_TOKEN` (optional) | typical US rents |
| `ipinfo` | `api.ipinfo.io`, `ipinfo.io` | 60 | 5,000 |  | `IPINFO_TOKEN` | an address on the internet |
| `aviationstack` | `api.aviationstack.com` | 5 | 30 |  | `AVIATIONSTACK_API_KEY` | live state of a flight |
| `ignav` | `ignav.com` | 20 | 32 |  | `IGNAV_API_KEY` | flight fares |
| `travelpayouts` | `api.travelpayouts.com` | 60 | 5,000 |  | `TRAVELPAYOUTS_TOKEN` | fares seen lately |
| `jina-reader` | `r.jina.ai` | 15 | 400 |  | `JINA_API_KEY` (optional) | an article the site itself did not send |
| `google-news` | `news.google.com` | 60 | 5,000 |  | none | news lists |
| `gdelt` | `api.gdeltproject.org` | 11 | 1,500 |  | none | news lists, as a backup |
| `overpass` | `overpass.private.coffee` | 20 | 800 |  | `OVERPASS_URL` (optional) | places |
| `osrm` | `routing.openstreetmap.de` | 40 | 1,500 |  | `OSRM_BASE_URL` (optional) | ways by road |
| `google-routes` | `routes.googleapis.com` | 40 | 160 |  | `GOOGLE_MAPS_API_KEY` | trains and buses on a trip |
| `ferryhopper` | `mcp.ferryhopper.com` | 20 | 500 |  | none | ferries |
| `foursquare` | `places-api.foursquare.com` | 8 | 16 | 480 | `FOURSQUARE_API_KEY` | places |
| `liteapi` | `api.liteapi.travel` | 60 | 600 |  | `LITEAPI_API_KEY` | rooms on a trip |
| `serpapi` | `serpapi.com` | 5 | 8 | 240 | `SERPAPI_API_KEY` | rooms on a trip |
| `launch-library` | `ll.thespacedevs.com` | 4 | 200 |  | `LAUNCH_LIBRARY_KEY` (optional) | rocket launches |
| `noaa-swpc` | `services.swpc.noaa.gov` | 20 | 500 |  | none | storms and northern lights |
| `celestrak` | `celestrak.org` | 2 | 6 |  | none; `SKY_STATION=off` leaves it out | orbit of the space station |
| `tvmaze` | `api.tvmaze.com` | 60 | 4,000 |  | none | television |
| `openlibrary` | `openlibrary.org` | 60 | 3,000 |  | none | books |
| `librivox` | `librivox.org` | 20 | 800 |  | none | free recordings of books |
| `github-files` | `raw.githubusercontent.com` | 30 | 1,500 |  | none | football fixtures |
| `tfl` | `api.tfl.gov.uk` | 40 | 5,000 |  | `TFL_APP_KEY` (optional) | departures in London |
| `opendata-ch` | `transport.opendata.ch` | 30 | 1,000 |  | none | departures in Switzerland |
| `entur` | `api.entur.io` | 60 | 5,000 |  | none | departures in Norway |
| `crossref` | `api.crossref.org` | 40 | 3,000 |  | `CROSSREF_MAILTO` (optional) | studies |
| `openalex` | `api.openalex.org` | 30 | 900 |  | `OPENALEX_API_KEY` | studies |
| `google-factcheck` | `factchecktools.googleapis.com` | 20 | 500 |  | `GOOGLE_FACTCHECK_API_KEY` | published fact checks |
| `themealdb` | `www.themealdb.com` | 30 | 1,000 |  | `THEMEALDB_API_KEY` | recipes |
| `thecocktaildb` | `www.thecocktaildb.com` | 30 | 1,000 |  | `THECOCKTAILDB_API_KEY` | drinks |
| `youtube` | `www.googleapis.com/youtube/v3/search` | 10 | 80 |  | `YOUTUBE_API_KEY` | video search |
| `youtube-lookup` | `www.googleapis.com/youtube/v3/videos`, `www.youtube.com/oembed` | 30 | 1,000 |  | `YOUTUBE_API_KEY` (optional) | one video by its link |

### Services under the common limit

60 calls a minute and 3,000 a day for each address. None of them needs a key. The limits are the ones `toolCatalog.ts`
names. Where the last column says nothing about terms, none have been recorded: check them before the source gets a larger
part in the app.

| Address | For | What is known of its limits and terms |
|---|---|---|
| `api.dictionaryapi.dev` | `define_word` (Free Dictionary) | fair use |
| `api.datamuse.com` | `word_assoc` (Datamuse) | 100,000 a day |
| `api.jikan.moe` | `anime_info` (Jikan, which reads MyAnimeList) | 3 a second, 60 a minute |
| `pokeapi.co` | `pokemon_info` | fair use, asks to be cached |
| `opentdb.com` | `trivia_questions` | one every five seconds |
| `icanhazdadjoke.com`, `api.adviceslip.com`, `uselessfacts.jsph.pl` | `random_joke`, `random_advice`, `useless_fact` | fair use |
| `hn.algolia.com` | `hacker_news` | about 10,000 an hour |
| `export.arxiv.org` | `search_papers` | links only, over HTTPS |
| `api.github.com` | `github_repo`, `fetch_github_pr` | 10 searches a minute, 60 reads an hour; more with `GITHUB_TOKEN` |
| `registry.npmjs.org`, `api.npmjs.org`, `pypi.org` | `npm_package`, `pypi_package` | fair use |
| `api.agify.io`, `api.genderize.io`, `api.nationalize.io` | `predict_name` (the first name that was asked, nothing else) | 100 names a day each |
| `api.zippopotam.us` | postal codes | |
| `api.wheretheiss.at`, `earthquake.usgs.gov`, `api.nasa.gov` | space station, earthquakes, NASA's daily picture | see the topic map; more pictures with `NASA_API_KEY` |
| `gamma-api.polymarket.com`, `publicreporting.cftc.gov`, `fapi.binance.com`, `www.okx.com`, `stablecoins.llama.fi`, `api.alternative.me` | predictions, futures, funding, stablecoins, fear and greed | see the topic map |
| `searx.be`, `searx.tiekoetter.com`, `search.bus-hit.me`, `priv.au` | web search on volunteers' servers, two at a time and only when the others gave nothing | they come and go |
| `accounts.google.com`, `oauth2.googleapis.com`, `gmail.googleapis.com`, `sheets.googleapis.com`, `maps.googleapis.com`, `www.googleapis.com` | accounts people connect ([`CONNECTORS_FRAMEWORK.md`](./CONNECTORS_FRAMEWORK.md)) | Google's user data policy (below) |

Pages a person or a search names are read under the same limit, by site.

### Loaded by the browser itself

These services see the person's own internet address, as with any page of theirs. No name and no account is sent.

| Address | For | When |
|---|---|---|
| `tile.openstreetmap.org` | the background of a map (`services/basemap.ts`; another provider with `VITE_MAP_TILES_URL`) | a map is on the screen |
| `api.rainviewer.com`, `tilecache.rainviewer.com` | rain over a map, with RainViewer's name on it | the rain layer is on |
| `flagcdn.com` | the flag on a country card | the card is on the screen |
| `assets.parqet.com`, `financialmodelingprep.com` | the logo beside a share or a coin; letters stand in when there is none | the card is on the screen |
| `covers.openlibrary.org` | covers of books, by their number | they come into view |
| the Internet Archive | a recording of a book | play is pressed |
| YouTube, Vimeo | a video in its own player, and its still picture | the card is on the screen; the player when play is pressed |
| the site a picture is from | pictures in news, shop offers, recipes, places and search results | they come into view |
| `huggingface.co` | the model for writing down speech on the device | once, when it is first used |

### Other services the server talks to

None of these is a data source for chat: the providers of models and pictures (`docs/infrastructure/INFRA_MAP.md` §5),
Supabase, Stripe, our own Workers for mail, live video and market data, Cloudflare Turnstile (`challenges.cloudflare.com`) and
analytics (`api.cloudflare.com`), Postmark for product updates when it is set up (`api.postmarkapp.com`), a public list of
leaked passwords at sign-up (`api.pwnedpasswords.com`, five characters of a hash) and the comparison of picture models that
an administrator can ask for (`datasets-server.huggingface.co`).

## Connected-account privacy and model routing (Google Limited Use)

Applies to the **account connectors** (Gmail, Drive, Calendar, Sheets, Maps, the unified
`connected_data_search`, `nango_call_api`, which proxies any API the user connected through
Nango, and the operator's self-hosted Nango MCP, whose tools arrive as `mcp_nango_*` when
`STUDIO_NANGO_MCP_URL` is set). Content from those accounts must never reach a model endpoint that
may log or train on it: on OpenRouter by a per-request control (below), on a direct provider by its
terms, and only once the owner confirmed them for the platform key (`providerPolicies.ts`,
`CONNECTOR_PROVIDERS_CONFIRMED`). Code: `server/src/ai/privacy/` (predicate, scope, OpenRouter
policy, provider table, reply provenance). Tool arguments that leave a connector turn by other
routes (image APIs, third-party MCPs, web search) are listed under "Known gaps".

**How connector content can enter a model call** (`turnUsesConnectorData`, `connectorData.ts`):

| Source | Where | Detected by |
|---|---|---|
| `tools` | a connector tool is offered (chat force-includes the primary tool of each linked account; recipes and swarm agents list their own; the operator's Nango MCP adds `mcp_nango_*`) | tool name (exact list + `gmail_` / `drive_` / `calendar_` / `sheets_` / `connected_data_` / `mcp_nango_` prefixes) |
| `context` | the connector RAG block (`connectors/retrieval.ts`, injected by `ai/chat.ts` when `connectorContext` is on) | a signed-in user with any connection (or a failed lookup) |
| `history` | earlier messages already carry connector output | connector tool calls/results in the messages, the RAG block heading, a provenance marker (`connectorData: true`, or `toolEvents` naming a connector tool), or **the server's own provenance store** (`replyProvenance.ts`): a reply it recorded as connected content, recognised when the client sends it back as plain text |
| `inherited` | an enclosing turn already decided | the privacy scope (`scope.ts`) or the decision `prepareChat` binds to the request's `clientContext` |
| memory | long-term memory distilled from a connected conversation, injected on a later turn | marked when written and kept off withheld turns (below); on a paid turn, flagged client memory still in the prompt counts as `history`, and marked server rows make that call deny data collection |

**What a connector turn does** (paid OpenRouter turn where any source applies):
- Every OpenRouter call of the turn sends `provider: { data_collection: 'deny' }` (OpenRouter:
  "use only providers which do not collect user data"; merged into any existing `provider`
  fields). This covers the first call, every tool-loop round, the provider retry and fallback
  model, the JSON repair round, streaming, the auto-memory summary, the swarm's planner, agents
  and synthesis, deep research and delegation, and recipes. It travels as an AsyncLocalStorage
  scope (`runWithConnectorPrivacy`), so engine code needs no new parameter.
- No free model takes it: free members leave the chain; a nested engine that picked a free
  worker is moved to the paid net its caller already reserved for (logged as
  `connector_privacy_free_model_skipped`). A free-only request is refused instead, never moved to
  a paid model. "Free" is a `:free` id **or** a model the live catalog prices at $0
  (`costClass: 'free_verified'`, the pickers' own rule); the chat routes register that catalog
  lookup with the provider. If the catalog cannot be read within 1.5 s, the `:free` rule alone
  applies and the request still denies data collection (a $0 model without the suffix is then
  covered only by `deny`).
- Swarm: the planner and agents use the paid net instead of a free worker. With Free only on and
  a **paid model pinned**, the turn is a flagged paid turn, so the planner and agents run on that
  same pinned model (never refused, never moved to another paid model). The hold adds the planner
  plus up to four agents at the worker model's catalog price (`connectorSwarmHoldUsd`), on `/swarm`
  and on a chat turn that offers the `run_agent_swarm` meta-tool.
  Delegation helpers (`delegate.ts`) and the deep-research planner (`deepResearch.ts`) follow the
  same rule inside a connector turn: the caller's non-free paid net (else `TEXT_FALLBACK`), or the
  pinned paid model under Free only; outside one they keep their free worker.
- The reply carries `connectorData: true`, and is recorded in the provenance store, **only when
  connected content actually entered it**: a model call of the turn really sent the connector
  context block or a connector tool's call or output (the provider reports it to the turn's egress
  probe), the engine added the connector context block to the prompt (`connectorContextUsed` on
  the `runChat` result), a connector tool ran, or the history already carried connector content. Deny is still
  decided up front for every turn that may carry it. The probe is registered on every turn, flagged
  or not, and hears nested connector runs: an unflagged turn whose swarm or recipe ran a connector
  agent is marked too.
- The SSE `meta` event of `/stream`, `/swarm` and `/api/recipes/run` carries `connectorPrivacy`
  (the turn may carry connected content), so the client can mark a reply the user stops before
  `final` (below).
- Title, memory and follow-up helpers send the flag for a user with any connection. Every helper
  (enhance, title, memory, auto-memory, memory import, follow-ups) calls the resolved provider's own
  model (`helperModelFor`: the fast defaults on OpenRouter and NVIDIA, a direct provider's default
  chat model from `ai/gateway.ts`); a direct provider used to receive the OpenRouter slug and fail
  silently. `POST /api/chat/memory` runs on the `source` the client sends: the source the turn ran
  on (`reqSource`, the one the auto-title gets; in Auto, the source Auto picked, locked or not), sent
  only when there is one, under the same gates. The
  auto-memory summary of a conversation that carries, or may carry, connected content denies data
  collection whatever the turn was (a connected user's free turn is not flagged; its summary is).
- Recipes (`routes/recipes.ts`): `/run` runs the whole recipe inside `prepareChat`'s decision
  (also when the request carries no `clientContext` for `runRecipe` to read it from) and marks its
  reply by the chat route's rule (`connectorContentEntered`: `connectorData: true` in the `final`
  event, plus the provenance store). A swarm recipe's hold adds its paid planner and agents
  (`connectorSwarmHoldUsd`). `/distill` sends the transcript to the model, so a transcript that
  carries connector output (a connector tool's output, the RAG block heading) makes the reflection a
  connector call; a free reflection of one (`prepareChat`'s free-turn decision: Free only without a
  pinned paid model, a pinned free model) is refused with the same 409 before anything is reserved.
  A transcript as the user saw it is plain text with no markers, so a free reflection is also
  refused for a signed-in user who has (or may have) connections or whose replies the provenance
  store marked (`conversationMayCarryConnectorData`).
- If no endpoint that meets the policy can serve the model, the user is told so plainly
  (`CONNECTED_DATA_NO_PRIVATE_ENDPOINT`), never retried on a free model. A capacity failure of the
  shared key (spend cap, out of credits) says so without the generic "switch to a free model"
  advice, which such a conversation cannot follow. Both sentences say that nothing was sent (nothing
  more, when an earlier step of the answer had reached a model: `ai/chatTurnReport.ts`) and carry
  `CONNECTED_CONTENT` (`shared/chatStream.ts`), so every kind of answer shows them whole on the card,
  with only the steps that can help (`services/chatErrors.ts` `failureCopy`).

**Free models never receive connector content:**
- A free turn (Free only, a pinned free model, or the free chain used while the shared key is
  capped) gets **no connector tool** and **no connector context block**. When the user has
  connections, the model is told why (so it explains instead of guessing), and a message that
  asked for connected data gets a notice.
- A free turn's swarm (the `run_agent_swarm` meta-tool, or `/swarm` on a pinned free model) gives
  its agents **no connector tool** (`RunSwarmParams.withholdConnectorTools`, also read from the
  request's bound decision), because its answer goes back to the free model. The run never becomes
  a connector run, so it is never moved to a paid model for privacy either.
- A free turn whose history already carries connector content is **refused** with HTTP 409
  `CONNECTED_DATA_NEEDS_STANDARD_MODEL` before anything is reserved or sent: what happened, why,
  and the two ways forward (switch to a standard model, or start a new chat without connected
  content). "Turn off Free only" is said only to someone in Free only; a pinned free model gets
  "pick a standard model instead of the free one". It is never silently moved to a paid model.
  Today's client sends history as plain text, so the provenance store is what recognises such a
  history (see "Reply provenance" below).
- **Memory:** facts distilled from a conversation that carries, or may carry, connected content
  (any provider; a user with any connection) are stored with `product = 'chat_studio_connected'`
  (`CONNECTED_MEMORY_PRODUCT`), and `POST /api/chat/memory` answers `connectorData: true` for
  them. Every withheld turn (a free turn, the usage re-plan, the capped-key free chain, an
  unconfirmed direct provider) gets **no memory distilled from connected content**, whatever the
  user's connections (a user who removed every connection keeps the marked rows): the server memory
  lookup skips the marked rows (`buildUserMemoryBlock(…, { excludeConnected })`: full-text and
  recency queries filter `product`; the vector search asks for twice the rows and drops the marked
  ones), so the rest of their memory still personalises the turn. The memory the client composes
  into `systemPrompt` (the "Background facts about the user" block, parity-tested against the
  client) is stripped for a user with connections, and whenever the request says that memory is
  flagged (`ChatRequest.memoryConnected`); the persona stays.
- On a **paid** OpenRouter turn, flagged client memory still in the prompt makes the turn carry
  `history` (deny, no free model), and a server memory block that includes a marked row makes that
  call deny data collection (`buildUserMemoryBlock` reports it; `ai/chat.ts` sets
  `dataCollection: 'deny'`). Such a reply may restate that memory, so it is marked and recorded
  like a connector reply (`connectedMemoryUsed` on the `runChat` result), and its auto-memory
  summary is stored marked. `POST /api/chat/memory` treats a flagged `existing` memory
  (`memoryConnected: true`) as connected content: the merge denies data collection and its result
  is stored marked, so flagged memory is never laundered into unmarked rows.
- Memory distilled from connected content is stored **without an embedding** until the owner lists
  `gemini` in `CONNECTOR_PROVIDERS_CONFIRMED`: embeddings go to the Gemini API with the platform
  key `ASSISTANT_GEMINI_API_KEY` (falling back to `GEMINI_API_KEY`). Full-text and recency
  retrieval still find those rows.
- The memory **query** is gated the same way. The vector search embeds the turn's last user message
  (up to 8,000 characters) through that Gemini key, and that message can carry connected content (a
  follow-up chip built from a connected reply, a pasted connected item). `runChatParams` sets
  `userMemoryNoQueryEmbedding` (→ `buildUserMemoryBlock(…, { noQueryEmbedding })`) in two cases:
  - `prepareChat`'s `memoryNoQueryEmbedding`: the conversation may carry connected content (the
    helpers' `conversationMayCarryConnectorData` test: marked history, a user with any connection, a
    failed lookup, or a recorded connected reply) and `gemini` is not in
    `CONNECTOR_PROVIDERS_CONFIRMED`. It is answered from what the turn already looked up (the memoized
    connection rows, the provenance-store lookup when the turn made one), so the gate adds no lookup
    of its own on the usual path;
  - every withheld turn (`connectorPrivacy.withheld`: free, an unconfirmed direct provider, or the
    usage-budget free re-plan `freeModelsOnlyPlan`, which withholds the turn after `prepareChat`
    ran) of a user with, or maybe with, connections, whatever is confirmed.

  Such a turn makes no `embedContent` request: retrieval uses full-text search, then recency. A user
  with no connection and no marked or recorded history keeps the vector search.
- **Memory import** (Settings → Memory → Import from another AI; `services/memoryImport.ts`) sends at most 24,000 characters. From JSON it sends only the user's own words: the user's turns of a ChatGPT or Claude export (or any turn marked as the user's), memory and instruction fields with the `text` / `content` / `value` inside them, and the text after "Prompted " / "Searched for " in a Google Takeout activity title (never the answer in `safeHtmlItem`); a `text` / `content` / `value` key anywhere else is never taken, because exports keep the assistant's answers there too. JSON in which none of these is found sends nothing: no request, and the modal says "We couldn't find your own words in that file, so nothing was sent." A .jsonl file (JSON Lines: at least two lines, every one a JSON object or array) is read the same way, line by line, so its assistant lines are never sent and a file with none of the user's own words sends nothing. A cut-off export (text that opens like JSON, `{"`, `["` or `[{"`, but parses neither whole nor line by line) sends nothing, with the same notice, because its raw text holds the assistant's replies too. Text that isn't JSON at all (plain text, markdown, a checklist like "[x] …") is sent as written.
- The free-model fallbacks never take a conversation that carries, or may carry, connector
  content (marked history, or a user with connections and an earlier assistant reply): the capped
  shared key keeps the paid chain and its capacity failure is reported; the usage-budget re-plan
  is refused with an added sentence saying why. The first message of a new chat can still fall
  back to a free model, with connector tools and context withheld.

**Reply provenance** (`replyProvenance.ts`, table `chat_connector_replies`,
`server/sql/chat_connector_replies.sql`): for every marked reply the backend stores a SHA-256 of
its normalised text per user (never the text), keeps the newest 2,000 per user for up to a year,
and service role only. A later OpenRouter turn of a signed-in user with earlier replies looks
their hashes up once (time-boxed to 1.5 s, run alongside model resolution); a match makes the
history `history`. A failed write or lookup falls back to an in-process cache and is logged as
`connector_reply_marks_unavailable` (at most once a minute); it never blocks a chat. Until the SQL
is applied the cache only covers the awake container, so apply it before deploying.

**Chat client** (`components/chat/connectorPrivacy.ts`; the code strings and tool list duplicate
the server's and `connectorPrivacy.parity.test.ts` reads both):
- *Echo.* An assistant turn whose reply carried `connectorData: true`, or whose tool events name a
  connector tool (the families above), is sent back with `connectorData: true` on its
  `ChatRequestMessage` (chat, swarm, recipes, title, memory, follow-ups). The server then
  recognises the history exactly, without the provenance lookup. The flag is stored on the turn and
  on each regenerated version, so flipping versions sends the shown version's mark.
- *Memory flag.* When `POST /api/chat/memory` answers `connectorData: true`, the local memory is
  flagged (`chatStorage` `markChatMemoryConnected`). The flag is sticky until the memory is cleared
  and follows the memory to other devices in the account snapshot (merged as either side). A
  flagged memory is never composed into a turn that may run on a free model: an OpenRouter (or
  Auto) turn with Free only on, and any OpenRouter turn naming a free model (`:free` or $0 in the
  catalog). A direct-provider turn (OpenAI, Anthropic, Gemini, …) never runs on a free model, so
  its flagged memory is kept; the server strips it where that provider's platform key is not
  confirmed. Every chat, swarm and recipe request, and the `/memory` merge, sends
  `memoryConnected: true` while the flag is set, so the server applies the rules above even when it
  re-plans the turn. The persona is kept.
- *Stopped replies.* A reply the user stops (or that is cut off) keeps its partial answer as
  history, so it keeps the mark too: when the stream's `meta` said `connectorPrivacy: true`, or its
  live trace (`agent_activity` steps, `swarm_trace` agents) names a connector tool
  (`stoppedTurnMarker`). Over-marking a connected user's stopped reply is safe.
- *Calm notice.* The 409 `CONNECTED_DATA_NEEDS_STANDARD_MODEL` (chat, swarm, recipes, or the
  provider backstop's refusal arriving mid-stream as copy alone) and a 402 whose copy carries the
  connected-content budget sentence become an info notice turn: the server's copy, `role="status"`,
  the info tone (`TONE_SURFACE.info`, `TONE_TEXT.info`), and two actions with 44 px targets on touch screens. They are never an error
  turn, never history sent back, and get no follow-ups or feedback.
  - Free-model refusal: **Use a standard model** works from the model the resend would actually use
    (`standardModelAction`, resolved as a send resolves it). When Auto picked a free model, the
    message is sent again on Auto's best standard pick and Free only stays as it is (Free only with
    a named paid model is a paid turn). When the user chose the free model (pinned on the chat, or
    locked in Settings), or the turn ran on a direct provider, the model picker opens. When no model
    is named and Free only is on, Free only is turned off and the message sent again. When the model
    is already standard (the user just picked one), the message is sent again. **New chat** is the
    other action.
  - Usage refusal: **New chat** and **API keys**, the two ways forward its copy names. A standard
    model is not offered there, because the usage is what ran out.

**Turns without connector content are unchanged** (users with no connections, no marked
history): the OpenRouter body is byte-identical to before (verified by hashing the request
bodies of a plain paid and a plain free-only turn against the previous code).

**Other providers** (`providerPolicies.ts`):

| Provider | Coverage |
|---|---|
| OpenRouter | per-request `data_collection: 'deny'` + no free models (above) |
| OpenAI, Anthropic | their published API terms: API data is not used for training by default |
| Gemini (direct key) | **owner to confirm** the platform keys are on a paid (billing-enabled) project: `GEMINI_API_KEY` (chat) and `ASSISTANT_GEMINI_API_KEY` (memory embeddings; it falls back to `GEMINI_API_KEY` and may be a different project). Unpaid Gemini API use may be used to improve Google products and read by human reviewers |
| NVIDIA, DeepSeek, Z.ai, MiniMax, Tencent, xAI | **not verified**: owner to confirm before connector content is used with them |

**Fail closed until the owner confirms.** A turn on a direct provider marked "owner to confirm",
through the **platform** key (not the user's own), is treated like a free turn until the owner
lists the provider in `CONNECTOR_PROVIDERS_CONFIRMED` (comma-separated, e.g. `gemini,nvidia`;
`docs/infrastructure/ENV_MATRIX.md`): no connector tools (the JSON tool protocol included), the connector context
block off, no marked server memory, the flagged or connected client memory block stripped, the
model told why, and a 409 `CONNECTED_DATA_NEEDS_STANDARD_MODEL` (with copy naming the provider)
when the history already carries connected content. Its title, follow-up and memory helpers skip a
conversation that may carry connected content ($0, nothing sent), and so does its auto-memory. A
user's own key (BYOK, header or account key) is their own account and is not gated.

**Decisions (lead, accepted 2026-11-04):**
- *Server provenance store, fail-open.* Replies connected content entered are recognised by the server's own store
  (`replyProvenance.ts`) as well as by the client's echo; a store or database failure falls back to the in-process cache
  and is logged, and never blocks a chat (the cost: replies from before a restart can be missed while the store is down).
- *Catalog lookup registration.* "Free" includes a model the live catalog prices at $0; `routes/chat.ts` registers that
  lookup with the provider instead of a dynamic import. A process that never loads the chat routes uses the `:free`
  rule alone.
- *Egress probe.* A reply is marked only when connector content actually entered it (the provider reports what a
  denied body carried), while deny is still decided up front.
- *Memory marking rule.* Memory distilled from a conversation that carries, or may carry, connected content is marked
  for any provider (a connected user's memory included), and a connected user's free turn retrieves memory without the
  marked rows.
- *Free only with a pinned paid model is a flagged paid turn:* connector tools stay, data collection is denied, no paid
  retry. Its swarm, delegation and deep-research workers run on that pinned model, and `/api/recipes/distill` runs it
  rather than refusing.
- *402 notice: New chat + API keys* (accepted 2026-11-05; replaces wave note 3's pair for the usage refusal only). The
  usage is what ran out, so a standard model cannot run either; the notice offers **New chat** and **API keys**, the two
  ways forward the server's budget sentence names. The Free only refusal keeps "Use a standard model" and "New chat".

**Known gaps** (also in `docs/infrastructure/SECURITY_FINDINGS.md`, C1):
- *History provenance (C1a, partly fixed).* Replies are recognised by the server's provenance store
  from the day it is deployed. Not covered: replies from conversations before the deploy, a reply
  the client changed before sending it back, and the window when the store is unavailable (the
  in-process cache then covers only the awake container). The client echo closes this for every
  reply it received with the mark, and for stored turns whose tool events name a connector tool
  (older chats included). Still open: a reply from before the deploy that drew only on the
  connector context block (no tool event), while the store cannot answer. Degraded free fallbacks
  stay conservative (a user with connections and an earlier assistant reply never gets one).
- *Memory (C1d, partly fixed).* Server memory written before this change is unmarked, so a free
  turn retrieves it like any other unmarked row: a connected user's free turns get it (retrieval
  skips only the marked rows), and so do the free turns of a user who removed every connection.
  The client flags memory only from the day it ships, so a local memory distilled earlier is
  unflagged. Flagged memory (marked rows, flagged client memory) is handled whatever the user's
  connections: excluded or stripped on every withheld turn, the free re-plans included, and denied
  on paid turns.
- *Other egress on a connector turn* (`providerPolicies.ts` `CONNECTOR_TURN_OTHER_EGRESS`). On a
  flagged turn the model writes tool arguments that leave the deny scope, and could quote connected
  content into them: `generate_image` calls the Gemini, Ideogram, Pixazo (Flux), OpenAI and xAI
  image APIs directly (Ideogram and Pixazo terms are not verified); the always-on reference MCPs
  (Context7, DeepWiki; off when external MCP is disabled); web search and the other keyless tools.
  None of them is routed by this policy. With a person's own OpenRouter key `generate_image` draws Nano
  Banana through `ai/providers/openrouter.ts` `generateImage`, which carries the turn's deny; GPT Image
  needs OpenRouter's Images API, so it is refused on a flagged turn.
- User-configured MCP servers are the user's own services, not connectors this app holds OAuth
  grants for; their tools are not treated as connector content. The operator's Nango MCP is.
- `OPENROUTER_FREE_TEXT_MODEL` (config, a `:free` endpoint by default) is not read by any server
  path today.
- The public privacy policy's Limited Use statement ("never to free models") must ship **after**
  the provenance SQL is applied and the client changes above are deployed (C1a, C1d).

## Rendering coverage (honest status)

Rich artifact cards exist for: weather, markets, crypto, news, places, finance
widgets (ticker tape, sentiment, yield curve, portfolio, calendars), travel
widgets, learning, dataviz, dashboards (see `ARTIFACT_RENDERERS` in
`components/chat/artifacts/ChatArtifacts.tsx`).

**June 2026: the long-tail packs (knowledge, geo, space, food, words,
entertainment, dev) now emit EXISTING rich artifact types server-side** — no
new renderers were added. 23 tools upgraded: wiki_lookup / search_papers /
define_word / anime_info
→ `document`; hacker_news → `news_results` (reading room); country_info /
sun_times / pokemon_info / npm_package / pypi_package → `metric_board`;
public_holidays / zip_lookup / github_repo → `data_table`
(find_university and people_in_space were later removed: HTTP-only sources); world_time → `world_clocks`;
iss_location / earthquakes → richer `map` markers (telemetry, depth/time, cap
10). Pure mapping helpers are exported + unit-tested in the packs' `*.test.ts`
files.

Deliberately still text (each carries a one-line code comment saying why):
useless_fact, random_joke, random_advice, word_assoc (one-sentence payloads;
number_fact was later removed: HTTP-only source), trivia_questions (feeds the interactive quiz flow), predict_name
(statistical guesses — a KPI board would overstate them), qr_code / nasa_apod
(already render via the images channel), ip_lookup, exchange_rate, web_search,
Nango and MCP results.

## Adding a connector (checklist for agents)

1. **License first**: confirm the free tier permits commercial display (TOS, not
   the pricing page headline). "Free tier" ≠ "free for commercial use."
2. Implement in `server/src/ai/tools/` using `http.ts` fetchers (auto-metered) or
   call `assertProviderBudget` (it reserves the call) then `noteProviderCall` (the outcome) in
   a custom fetcher — never a bare `fetch`, which skips the budget; add a host pattern to
   `HOST_TO_PROVIDER` (it is matched against the hostname only: `(^|\.)example\.com$`; a
   path-specific provider on a shared host, like YouTube on `googleapis.com`, is a special
   case in `providerForUrl`) + a budget in `DEFAULT_BUDGETS` (`lib/providerUsage.ts`). A URL
   that comes from a user or the model goes through `fetchTextCapped({ publicOnly: true })`.
3. Register in `registry.ts`; add catalog entry in `toolCatalog.ts` with honest
   `license`/`licenseNote`/`rateLimit`; add env var to `.env.example` and, if
   keyed, to `CONNECTOR_KEYS`.
4. Prefer a rich artifact (see `CLAUDE.md` pipeline + gallery rule) over text.
5. Update the topic table above. Tests: budget mapping + any pure parsers.
6. **A tool that returns a user's connected-account content** (a new account connector, a new
   Nango-style proxy): add its name to `CONNECTOR_DATA_TOOL_NAMES` in
   `server/src/ai/privacy/connectorData.ts` (the parity test there fails otherwise for account
   connector tools), so connector turns deny data collection and free models never receive it.
   An operator MCP that proxies users' connections goes in `CONNECTOR_MCP_TOOL_PREFIXES`
   (`mcp_<serverId>_`).
7. **Say how it failed.** A tool with nothing to show returns `failure` (`empty`, `provider`, `not_connected`,
   `not_configured`, `input`; `server/src/ai/tools/types.ts`) and never the raw error. The chat then tells the model
   the next real way, and an account that is not linked gets a Connect button (`server/src/ai/capability/nextRoutes.ts`).
8. **Make it findable, and keep it short.** `keywords` in `toolCatalog.ts` put the tool on the table for a message. When
   people ask for it without a word of its own, it gets a matcher in `server/src/ai/capability/intents.ts`, and its
   Spanish, French, German, Portuguese and Hindi words in `otherLanguages.ts`; `askedTools` gives both to the menu and to
   `open_toolbox`, which fetches anything else by need or name in the same turn. Every word of a tool's description and
   fields is sent again on every call of a turn that has it: `menuSize.test.ts` holds the everyday menu to a size. A tool that gives the app a new kind of ability also gets a
   row in `server/src/ai/capability/abilities.ts`: it feeds the short map in the prompt and the check that catches an
   answer saying "I can't" about something the app does.
