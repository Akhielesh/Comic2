# Data Connectors & Source Research Guide

> **Who this is for:** you, while researching/signing up for data providers.
> **What it maps to:** every item names the exact env var and code seam the app
> already has (or that the widget-platform work wires), so when you finish your
> research the integration is "set the env var → widget goes live". Nothing in
> this doc requires code changes on your side.

---

## 1. How a connector plugs into this app (read this once)

Every external data source enters through ONE pattern:

```
server/src/ai/tools/<domain>.ts     ← the fetcher (a ChatTool)
        │  reads envKey('SOME_API_KEY')  — undefined ⇒ degraded mode
        │  on failure/absence: returns an honest `notice` { message, fix }
        ▼
toolCatalog.ts                      ← auth: 'none' | 'optional' | 'required'
        │                              + authEnv: 'SOME_API_KEY' (shows in Tools dashboard)
        ▼
apiTypes.ts REFRESHABLE_TOOLS       ← read-only snapshot tools join this list
        ▼                              → refresh button, /loop monitors, dashboards
client widget                       ← renders model data today, live data when keyed
```

Key properties you can rely on while researching:

- **Keys are environment variables on Railway** (server-side only — never shipped
  to the browser). Set them in the deployment env; no redeploy of code needed
  beyond restart.
- **Everything degrades honestly.** An unset key produces a capability notice in
  chat ("Set FINNHUB_API_KEY to lift…"), not a fake answer.
- **Read-only snapshot tools are loop-able.** Anything on `REFRESHABLE_TOOLS`
  automatically works with widget refresh, `/loop` monitors, and custom
  dashboards. So one good data source powers four surfaces at once.

### How to evaluate any provider (checklist for your research)

1. **Auth model** — key in query/header? OAuth? (OAuth = much more work; avoid
   unless necessary, e.g. Reddit.)
2. **Rate limit on the FREE tier** — per minute and per month. A pinned tile
   reads again on Refresh or when someone comes back to it after 5 minutes (it
   never polls), so the quota is spent per visit, but a small monthly quota still
   goes fast. Check the free tier works over HTTPS at all: aviationstack's
   does not, so only its paid HTTPS plans work (budgeted 5/min, 30/day by default).
3. **Server-side friendly** — we call from Node (Railway), so CORS doesn't
   matter, but IP-based limits do (shared egress IPs can be pre-exhausted —
   exactly what happened with keyless GitHub in testing).
4. **License/TOS** — are you allowed to *display* the data in your product?
   (Most market-data free tiers: personal/display ok, redistribution not.)
5. **History depth** — widgets want sparklines: does the API give 30+ points?
6. **Latency & freshness** — delayed 15-min quotes are fine for cards; say so in
   the UI footer.

---

## 2. Already live & keyless — NOTHING for you to do

| Domain | Provider | Powers |
|---|---|---|
| Stocks/indices/commodities/FX quotes | Yahoo Finance → Alpaca, CoinGecko, central bank rates or FRED | `get_stock`, `get_ticker_tape`, `build_portfolio`, finance terminal |
| Crypto | CoinGecko public tier → Yahoo Finance | `crypto_price` |
| Fiat FX + 30-day series | Frankfurter (central banks) → exchange-api (CC0) | `exchange_rate`, `convert_currency` |
| Company figures and filings | SEC EDGAR | `get_company_filings` |
| Products to buy | Shopify Global Catalog for offers; testers' and makers' pages for specs and quotes; the recall lists | `find_products`; `SHOPIFY_CATALOG_CLIENT_ID` and `_SECRET` are optional |
| Central bank policy rates | BIS statistics | `render_central_banks` |
| Weather | MET Norway (CC BY 4.0) | `get_weather`, trip enrichments. Air quality and pollen need an Open-Meteo plan or a server of your own |
| News | Google News RSS → GDELT Project → web search | `get_news`, headlines everywhere |
| Stock sentiment | CNN Fear & Greed: linked only (it refuses programs); the VIX through `get_stock` | `get_market_sentiment` |
| Crypto sentiment | alternative.me | `get_market_sentiment` |
| US yield curve | Treasury daily par-yield XML | `get_yield_curve` |
| US national debt | Treasury FiscalData (Debt to the Penny) | `get_national_debt` (debt clock) |
| Places/POI | OpenStreetMap/Nominatim | `find_places`, `show_map`, trip geocoding, `plan_day` (with opening hours) |
| Emergency numbers | The checked list in `shared/medicines/emergency.ts`, then Wikidata (CC0) | `render_cheatsheet` and the entry notes of a trip, both through `shared/medicines/callNumbers.ts`; with neither, the words "your local emergency number" and an official page |
| Plugs, mains voltage | Wikidata (CC0) | `render_cheatsheet`; what a country has no entry for is left out |
| Rocket launches | Launch Library 2 (The Space Devs), 15 reads an hour without a key | `space_launches` |
| The night sky | worked out in the app (astronomy-engine); cloud from MET Norway, storms from NOAA, the space station's orbit from CelesTrak | `sky_tonight`; a source that does not answer is named, and the map, the hours and the eclipses stand without any of them |
| Football fixtures, results and tables | openfootball (public domain; results can be days behind, and the card says up to when) | `sports_matches` |
| Series and films | TVmaze (CC BY-SA 4.0); Wikidata and Wikipedia | `tv_show`, `film_lookup` |
| Departures | Transport for London, opentransportdata.swiss, Entur (Norway) | `transit_departures`; anywhere else it reads the operator's own page |
| Recipes | the recipe data in public recipe pages, found by web search | `find_recipe`, `cook_along`, `find_cocktail`; cup weights from the USDA and safe temperatures from FoodSafety.gov are part of the app |
| Books, editions, a remembered line | Open Library | `search_books`, `show_reading_shelf`; free recordings from LibriVox; links to Project Gutenberg, Standard Ebooks, WorldCat and Bookshop.org |
| Safety recalls | CPSC, NHTSA, FDA (openFDA) and USDA in the US, Safety Gate in the EU, the Food Standards Agency in the UK | `check_recalls`; a list that does not answer is named, never "no recalls" |
| Medicine labels | FDA labels and shortage list (openFDA), spellings from the National Library of Medicine; DailyMed as a link | `read_medicine_label`; sentences copied from US labels, for the strength and form that were asked, never a judgement; `OPENFDA_API_KEY` is optional |
| Cars: fuel use, crash tests, recalls, owner reports | FuelEconomy.gov (EPA and US Department of Energy), NHTSA | `compare_cars`; US figures only, no car prices; a VIN is cut to the part that names the model, used once and not kept; a rating or a count for only some of a car's names says so |
| Rent or buy, home loans | past home prices by US state from the Federal Housing Finance Agency; rents by area from HUD USER with a key | `rent_or_buy`; the sums run on the page; no loan rate is looked up, the person types theirs; `HUD_API_TOKEN` is optional |
| PC game prices | CheapShark (US stores, US dollars) | `find_game_deals`; the price now and the lowest ever with its date, no price history; another edition is named as one, and another game never stands in; every link goes through CheapShark |
| Evidence for and against a claim | pages found by web search, Crossref for papers and withdrawals, OpenAlex and Google Fact Check Tools with a key | `check_claim`; quotes are whole sentences from the page, one story and one government count once, papers that could not be checked are marked, and what did not answer is named |
| Public holidays | a list that is part of the server (from date-holidays, CC BY-SA 4.0) | `public_holidays`, trip planning |
| Quakes, ISS | USGS, Where the ISS at? | space tools |

**Caveat to watch:** Yahoo and Google News are *unofficial* public endpoints. They work
today and have for years, but they can change without notice. If finance becomes
a paying feature, budget for a real market-data vendor (see §4-A).

---

## 3. Free keys to grab now (≈10 min each) — seams already wired

Set these in the Railway environment; each one upgrades an existing feature the
moment it exists. **No research needed, just sign-up.**

| Env var | Where to get it | What it unlocks | Free tier |
|---|---|---|---|
| `GITHUB_TOKEN` | github.com → Settings → Developer settings → fine-grained PAT (public repos, read-only) | `/code-review` PR fetches: 60/hr → 5,000/hr | free |
| `FRED_API_KEY` | fred.stlouisfed.org/docs/api/api_key.html | **Macro tiles go live** (CPI, unemployment, GDP, Fed funds… real series + sparklines) | free, generous |
| `FINNHUB_API_KEY` | finnhub.io/register | **Earnings calendar goes live**; economic calendar *if your tier includes it* (verify — see §4-B) | 60 calls/min |
| `AVIATIONSTACK_API_KEY` | aviationstack.com (a paid plan: the key must work over HTTPS) | **Flight status goes live** (real-time status, delays, gates) | per plan; the free plan is HTTP-only and counts as no key (keys are never sent over plain HTTP) |
| `FOURSQUARE_API_KEY` | developer.foursquare.com | Place ratings/photos/price on `find_places` | free tier |
| `TAVILY_API_KEY` *or* `BRAVE_API_KEY` | tavily.com / brave.com/search/api | Reliable web search (research + deep-research quality jumps) | both have free tiers |
| `NASA_API_KEY` | api.nasa.gov | APOD limits 30/hr → 1,000/hr | free |
| `LAUNCH_LIBRARY_KEY` | thespacedevs.com | Rocket launches: more than 15 reads an hour for the whole server | paid supporter plan |
| `OPENFDA_API_KEY` | open.fda.gov/apis/authentication | Food, medicine and device recalls, and medicine labels: 1,000 → 120,000 look-ups a day | free |
| `EIA_API_KEY` | eia.gov/opendata | Car chooser: the price of electricity for homes in the person's own US state, instead of the US average | free |
| `HUD_API_TOKEN` | huduser.gov/hudapi/public/register | Rent or buy: a typical rent for a US city by bedrooms, instead of a guess to change | free |
| `GOOGLE_FACTCHECK_API_KEY` | console.cloud.google.com (Fact Check Tools API) | Evidence board: what fact checkers have published on a claim | free |
| `OPENALEX_API_KEY` | openalex.org | Evidence board: summaries of papers that Crossref has none for | free daily allowance |
| `SHOPIFY_CATALOG_CLIENT_ID` + `SHOPIFY_CATALOG_CLIENT_SECRET` | dev.shopify.com/dashboard (a Catalog client) | Product finder: shop prices on a limit of our own instead of the shared one | free |
| `TFL_APP_KEY` | api-portal.tfl.gov.uk | London departures: 50 → 500 reads a minute | free |
| `THEMEALDB_API_KEY` / `THECOCKTAILDB_API_KEY` | themealdb.com, thecocktaildb.com | One more source beside recipe pages. Without a key the collection is not asked: its public test key is for development only | paid supporter plan |

---

## 4. THE RESEARCH LIST — decisions only you can make

These are the source gaps blocking the *rest* of the widget catalog. For each:
candidates, the trade-off, and the question you need to answer. Ordered by
value-per-effort.

### A. Real market-data vendor (the "get serious about finance" decision)
*Unblocks:* market breadth, reliable intraday, options/IV, pre/post quotes,
volatility surface, price ladder.
- **Candidates:** Polygon.io (from $29/mo, excellent API), Finnhub paid,
  Twelve Data, Alpha Vantage (free 25 req/day — too small except prototyping),
  Tiingo, EODHD.
- **Trade-off:** Yahoo-keyless is free but unofficial; a vendor gives you a
  contract, websockets, and breadth/options endpoints.
- **Your questions:** monthly budget? US-only or global? do you want
  websocket streaming (true "live" tickers) or is 60s polling enough?

### B. Economic calendar (the highest-value missing dataset)
*Unblocks:* econ calendar timeline beats/misses, "what's releasing today",
macro-tile release countdowns.
- **Candidates:** Finnhub `/calendar/economic` (**verify whether your free tier
  includes it — it moved between tiers historically**), Trading Economics
  (gold standard, $$), FMP (financialmodelingprep.com, has a free-tier econ
  calendar), EconDB, Marketaux.
- **Your questions:** which provider's free tier actually returns
  actual/forecast/previous + importance ranking? Test with curl before
  committing. The widget seam accepts exactly those fields.

### C. Earnings extras: implied move
*Unblocks:* the "±6% implied move" chip on earnings cards (the calendar itself
is covered by Finnhub in §3). The chip is no longer drawn: a remembered figure is not data.
- **Candidates:** options chains from Tradier (free sandbox), CBOE delayed,
  Polygon options ($). Implied move = ATM straddle price ÷ spot.
- **Your question:** is the chip worth an options-data dependency?

### D. Central-bank implied path
*Unblocks:* the market-implied rate path on the Central Bank Watch card (the card
shows the official rate and its history from the BIS; no implied path).
- **Candidates:** CME FedWatch (no public API — scrape/licensed), Polygon Fed
  futures.
- **Honest take:** lowest priority: the official rate and each bank's own calendar are there.

### E. Positioning & sentiment extras
- **COT positioning: ✅ BUILT** — `get_cot_positioning` reads the CFTC Socrata
  API (keyless, weekly). Nothing for you to do.
- **Put/call ratio:** CBOE publishes free delayed stats pages/CSVs.
- **AAII sentiment:** weekly, members-only — usually scraped; TOS-check it.
- **WSB/social velocity:** Reddit API (free OAuth app, 100 q/min) or
  apewisdom.io (free unofficial JSON). **Your question:** is social data worth
  an OAuth app + TOS exposure?

### F. Crypto depth
- **Stablecoins (DefiLlama): ✅ BUILT** — `get_stablecoins` (supplies + peg
  deviations, depeg flags). Keyless. **Its free terms cover non-commercial use only:
  decide whether to buy a plan or drop it.**
- **Funding rates: ✅ BUILT** — `get_funding_rates` (Binance USD-M public, OKX where Binance refuses).
  Keyless.
- **BTC ETF flows:** Farside Investors (scrape-only) or SoSoValue. TOS-check.
- **Coinglass** ($) if you want aggregated funding/liquidations in one call.

### G. Prediction markets
- **Polymarket: ✅ BUILT** — `get_predictions` (Gamma API, keyless): top
  markets or a topic search, implied probabilities + volume.
- **Kalshi:** free API with an account (US-regulated) — still open if you want
  US-regulated markets too.

### H. Flights & travel (beyond the basic status now wired)
- **Live aircraft positions** (the moving-plane map): OpenSky Network (free,
  registered = better limits) or adsb.lol (free) — positions only, no schedule;
  pairs with aviationstack schedule data.
- **More flight lookups:** AeroDataBox via RapidAPI (~$10/mo for thousands of
  calls) or FlightAware AeroAPI (per-call pricing, the most reliable).
  **Your question:** how many flight lookups/month do you realistically need?
- **Hotels/reservations inbox:** there is **no public API** for reservations —
  the path is parsing confirmation emails. You already have the Gmail MCP
  connected; the decision is privacy/UX, not sourcing. When you green-light it,
  I build the parser → reservation cards pipeline.
- **Transit/rail:** per-region GTFS feeds (free) or Transitland (free key).
  Pick the cities you care about first.
- **Webcams (the WorldMonitor toy):** Windy Webcams API, free key.

### I. World-intelligence layers (the WorldMonitor map vibe)
- GDELT (free, global news events), ACLED (free key for researchers, conflict
  events), IODA (internet outages, free), NASA FIRMS (fires, free key),
  marine/AIS traffic (paid — aisstream.io has a free websocket tier).
- **Your question:** which 2–3 layers actually matter for your product? Each is
  its own integration.

---

## 5. Env-var wiring reference (current + being added this session)

| Env var | Status | Tool(s) |
|---|---|---|
| `GITHUB_TOKEN` | seam live | `fetch_github_pr` |
| `FOURSQUARE_API_KEY` | seam live | `find_places` |
| `SEARXNG_URL` / `TAVILY_API_KEY` / `BRAVE_API_KEY` | seam live | `web_search` |
| `NASA_API_KEY` | seam live | `nasa_apod` |
| `FRED_API_KEY` | **added this session** | `show_macro_tiles` |
| `FINNHUB_API_KEY` | **added this session** | `get_earnings_calendar`, `get_econ_calendar` |
| `AVIATIONSTACK_API_KEY` | **added this session** | `get_flight_status` |

## 6. Infrastructure decisions (not data, but blocking deeper features)

1. **`REDIS_URL`** (already in your env checklist): required before `/loop`
   monitors can run **server-side** (today they run only while the tab is open).
   Server-side monitors + notifications = the "agent watches markets while
   you sleep" feature. Decision: Railway Redis add-on vs Upstash.
2. **Notification channel** for fired monitors/alerts: email (your worker
   exists), web push, or in-app only. Pick one to start.
3. **Widget state sync:** check-offs (packing, goals) and layouts persist in
   localStorage per device. Syncing them needs a small Supabase table — say the
   word and I'll add the schema + sync layer.

---

## TL;DR — your shopping list, in order

1. Grab the §3 free keys (GITHUB, FRED, FINNHUB, FOURSQUARE, TAVILY; AVIATIONSTACK
   only on a paid HTTPS plan) — ~1 hour total, several widgets go live instantly.
2. Decide §4-A: pay for a market-data vendor or stay on keyless Yahoo.
3. Test §4-B econ-calendar candidates with curl; pick whichever free tier
   actually returns actual/forecast/previous.
4. Answer the flights question (§4-H): lookups/month → pick provider tier.
5. ~~Tell me which "no-signup, just build it" items to schedule~~ — **done:**
   CFTC COT, DefiLlama stablecoins, Polymarket and funding rates are all built
   and live (keyless). Still open from this bucket: Gmail reservation parsing
   (your privacy call) and Windy webcams.
6. Decide Redis + notifications (§6) when you want server-side monitors.
