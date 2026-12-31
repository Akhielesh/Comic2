# Environment Variable Matrix

**Status:** Authoritative env-var → consumer map. **Last verified:** 2026-12-31 (every name the server, the website and its build read; hosting section 2026-10-19; Stream Studio security and observability rows 2026-10-29, ADR 0006 Phase 0).
**Companion:** `INFRA_MAP.md`, `COST_RUNBOOK.md`. Central definition: `server/src/config.ts`.
**Maintain this:** add a row when code starts reading a new env var; mark cost impact.

Legend — **Req?**: ✅ required (in the stated condition) · ⭕ optional (feature degrades/
off) · 🔐 secret. **Cost**: 💸 can drive spend · — negligible.

`tests/config/envNames.test.ts` collects the names from the code. It fails when a setting has no row here or no line in
`.env.example`, and when a row or a line names something that nothing reads any more.

## Where the backend's env lives (since 2026-10-19)

The backend runs as the `Backend` Cloudflare Container inside the `dreamstream-api` Worker
(`api-proxy/`). At each container start the Worker builds the process env from:

| Source | Holds | How to change |
|---|---|---|
| `api-proxy/wrangler.jsonc` → `vars` | Non-secret config (URLs, flags, rate limits, public keys) | Edit + push to `Dreamstrream-v1` |
| D1 `dreamstream-backend-env`, table `backend_env(name, value)` | Secrets copied from Railway (20 rows on 2026-10-19: provider keys, `SUPABASE_SERVICE_ROLE_KEY`, HMAC secrets, OAuth client, `TURNSTILE_SECRET_KEY`, …) | Cloudflare dashboard → D1 → console (`INSERT … ON CONFLICT(name) DO UPDATE`); applies at the next cold start |
| Worker secrets on `dreamstream-api` | Optional; **override** D1 and vars of the same name | Dashboard → Workers → dreamstream-api → Settings → Variables and Secrets, or `wrangler secret put` |

Everything string-valued on the Worker is forwarded except the proxy's own `BACKEND_TARGET` /
`BACKEND_ORIGIN` (`api-proxy/src/backendEnv.ts`). `PORT=8080` and `NODE_ENV=production` come
from `Dockerfile.cloudflare`. Railway-injected `RAILWAY_*` vars were deliberately **not** copied
(except `RAILWAY_API_TOKEN`, which the system dashboard uses). `EMAIL_PUBLIC_BASE_URL` and
`GOOGLE_OAUTH_REDIRECT_URL` moved from the Railway domain to `https://dreamstreamstudio.ai`
(the OAuth redirect must also be allow-listed on the Google Cloud OAuth client).

---

## Core platform / hosting

| Var | Consumer | Req? | Cost | Notes |
|---|---|---|---|---|
| `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` | frontend + backend JWT validation | ✅ | — | Anon client; JWT-only on backend |
| `NODE_ENV` | server | ✅ in production | — | `production` comes from the image. It turns strict checks on and developer detail off |
| `PORT` | `config.ts` | ⭕ | — | Where the server listens. Default 7071; the image sets 8080 |
| `VITE_PORT` | `vite.config.ts` | ⭕ | — | Port of the local development site. Default 7000 |
| `CORS_ORIGIN` | `config.ts` | ✅ | — | Sites that may call the API, with commas between. Our own hosts are always allowed |
| `APP_PUBLIC_URL` | `config.ts` (links in mail, the way back after a sign-in) | ⭕ | — | Default `https://dreamstreamstudio.ai` |
| `PUBLIC_SITE_ORIGIN` | `config.ts` (share links and previews of comics) | ⭕ | — | Default `https://dreamstreamstudio.ai` |
| `STRICT_ENV_VALIDATION` | `config.ts` | ⭕ | — | On in production: the server does not start while a required setting is missing |
| `TRUST_PROXY` | `config.ts` | ⭕ | — | How many proxies stand in front, so a limit counts the right address. Default: one in production, none locally |
| `MAX_BODY_SIZE` | `config.ts` | ⭕ | — | Largest request body. Default `10mb` |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX_REQUESTS` / `RATE_LIMIT_TEXT_MAX_REQUESTS` / `RATE_LIMIT_IMAGE_MAX_REQUESTS` / `RATE_LIMIT_VISION_MAX_REQUESTS` / `RATE_LIMIT_SYSTEM_MAX_REQUESTS` | `config.ts` → `middleware/rateLimit.ts` | ⭕ | 💸 | Requests one caller may make in a window, by kind. Defaults: one minute; 120, 120, 40, 120 and 240 |
| `IDEMPOTENCY_TTL_MS` | `config.ts` | ⭕ | — | How long a repeated request is recognised as the same one. Default 15 minutes |
| `SHUTDOWN_DRAIN_MS` | `server/src/index.ts` | ⭕ | — | How long a stopping server may finish its work. Default 25 seconds |
| `APP_VERSION` | `routes/system.ts` | ⭕ | — | The version the server reports. Unset: the one in `package.json` |
| `GIT_SHA` / `BUILD_TIMESTAMP` | `buildInfo.ts` | ⭕ | — | Which build runs. Set by the image; `RAILWAY_*`, `VERCEL_*` and `CF_PAGES_*` below stand in for them elsewhere |
| `RAILWAY_GIT_COMMIT_SHA` / `RAILWAY_DEPLOYMENT_TIMESTAMP` / `VERCEL_GIT_COMMIT_SHA` / `CF_PAGES_COMMIT_SHA` / `CF_PAGES_COMMIT_TIMESTAMP` | `buildInfo.ts` | ⭕ | — | Set by those hosts themselves. Nobody types them |
| `SUPABASE_URL` | `comic/publication/publication.ts` | ⭕ | — | Used for addresses of published pictures only when `VITE_SUPABASE_URL` is unset. The live Worker has a variable of the same name (below) |
| `SUPABASE_SERVICE_ROLE_KEY` | `services/supabase.ts` (admin client) | ✅ 🔐 | — | The workhorse client (~43 sites). Also seals stored secrets while `SECURE_STORE_KEY` is unset: **set that first, then replace this one** (live-security-runbook.md §1) |
| `SECURE_STORE_KEY` | `lib/secureStore.ts` | ⭕ 🔐 | — | 32+ random characters. Seals `user_api_keys`, `connection_credentials`, `user_settings`, `user_space_docs` and the sign-in flows. Unset or shorter: the service role key does it, as before. Never remove or change it without the steps in live-security-runbook.md §1; keep a copy outside D1 |
| `SECURE_STORE_PREVIOUS_KEY` | `lib/secureStore.ts`, `services/resealStoredSecrets.ts` | ⭕ 🔐 | — | Only during a key change: the key used before. While it is set, each start moves the stored rows to `SECURE_STORE_KEY` and logs `stored_secrets_resealed`. Used exactly as stored. Remove it only after the last step in live-security-runbook.md §1 (`settled: true`) |
| `VITE_API_BASE_URL` | frontend | ✅ | — | Unset in production → same-origin `/api` (the `dreamstream-api` Worker → backend container) |
| `VITE_AUTH_REDIRECT_URL` | frontend auth | ✅ | — | |
| `VITE_MAP_TILES_URL` / `VITE_MAP_TILES_ATTRIBUTION` | frontend (`services/basemap.ts`) | ⭕ | 💸 depends on the provider | Where map pictures come from, and the credit that provider asks for. Unset: OpenStreetMap's public tiles, which are meant for modest traffic |
| `VITE_SUPABASE_BUCKET` | frontend (`components/comicstudio/signedAssets.ts`) | ⭕ | — | Name of the public bucket. Default `comic-assets`; keep it equal to `STORAGE_BUCKET` |
| `VITE_COMIC_AGENT_ENABLED` | frontend (`components/ComicEditor.tsx`) | ⭕ | — | `true` opens the classic comic editor in its stream view. Default: the step view |
| `VITE_APP_GIT_SHA` | frontend (`services/geminiService.ts`) | ⭕ | — | Lets the site compare its build with the server's. Unset: reported as unknown |
| `LICENCE_MODULES_OUT` / `QA_BUILD` | build only (`vite.config.ts`) | ⭕ | — | Set by CI: where to write the list of packages in the bundle, and whether to build the test pages |
| `VITE_DS_SKIN_EVERYWHERE` | build only (`vite.config.ts` `dsSkinEverywherePlugin`; docs/design/atlas-skin.md "Wave 9 (bridge)") | ⭕ | — | Cloudflare Pages **build** var, the kill switch for the Atlas design language on every host. Unset (the default) or any value but exactly `off` keeps the `data-ds-skin="atlas"` attribute that `index.html` (and every page entry that carries it, such as `live.html`) ships on `<html>`. `off` strips the skin attribute (the Atlas token block) from every HTML entry at build time; the comics host still boots the skin at runtime (`services/dsSkin.ts`). It is not a full rollback: dark on every page from first paint (`public/theme-boot.js` plus the root `initTheme()` in `index.tsx`) and the bridge D4 token moves stay, so a saved dark theme still opens the legacy pages in dark. Reverting the theme change needs a code revert of the `<script src="/theme-boot.js">` tag in `index.html` and of that `initTheme()` call. Only the exact value `off` strips the attribute; `OFF`, `false`, `0` keep the skin, and the build logs a warning for them. Setting `off` takes a rebuild |
| `VITE_DS_COLOUR` | build only (`vite.config.ts` `dsColourPlugin`; docs/design/design-system.md § Colour layer) | ⭕ | — | Cloudflare Pages **build** var, the one switch for the colour layer "Ink, Paper & Colour" (R02). Unset (the default) or any value but exactly `off` ships the colour. `off` marks the `<html>` of every HTML entry (index.html, live.html, the QA harness) with `data-ds-colour="off"` at build time, and one block in `index.css` then points every colour-layer token added in R02 back to neutral (hue tints transparent, hue text muted, solids the strong well, chart ramps the ink steps, no washes, no studio accent); the hues 1-5, the spark and the ink chart steps stay as before. No component changes. Only the exact value `off` turns it off; `OFF`, `false`, `0` keep the colour and the build logs a warning. Turning it off, or on again, takes a rebuild and a redeploy |
| `STORAGE_BUCKET` | `imageStorage.ts` | ⭕ | — | Defaults `comic-assets` |
| `COMIC_PRIVATE_BUCKET` | `config.ts` | ⭕ | — | Bucket for reference photos and drafts. Default `comic-private` |
| `IMAGE_INCLUDE_DATA_URL_LEGACY` | `config.ts` | ⭕ | — | `true` also sends a picture's bytes inside the answer, for old clients. Default `false` |
| `FEEDBACK_IMAGE_STORAGE_LIMIT_BYTES` | `services/feedbackReports.ts` | ⭕ | storage | Room for screenshots in feedback reports. Default 1 GB; 0 takes text only |
| `LIBRARY_LIMIT_MB` | `library/limits.ts` | ⭕ | storage | Room per person in Chat's library, in megabytes. Defaults 500 (`shared/library/limits.ts` says why); one person's can be set in `chat_library_usage.limit_bytes` |
| `LIBRARY_FILE_LIMIT_MB` | `library/limits.ts` | ⭕ | storage | Largest file the library keeps, in megabytes. Defaults 50, which is also the `chat-library` bucket's own ceiling |
| `DATA_EGRESS_URL` / `DATA_EGRESS_SECRET` | `lib/egressProxy.ts` | ⭕ 🔐 | — | Finance host failover via the data-egress Worker. Every relay call carries `DATA_EGRESS_SECRET` as `x-egress-key`; the Worker's `EGRESS_SHARED_SECRET` holds the same value and, once set, refuses calls without it (compared by SHA-256 digest). Set the backend value first, then the Worker secret. Optional: the same value as `DATA_EGRESS_SECRET` in the GitHub `production-deploy` Environment lets the deploy check probe through the relay |
| `REDIS_URL` | `ventures:worker` / `connectors:worker` only | ⭕ | 💸 | **Keep UNSET on the always-on backend** (blocks App-Sleeping) |

## LLM / AI providers

| Var | Consumer | Req? | Cost | Notes |
|---|---|---|---|---|
| `DREAMSTREAMSTUDIO_ALL` → `OPENROUTER_API_KEY` | `ai/gateway.ts` | ⭕ 🔐 | 💸 | Effective default gateway; per-call USD |
| `DREAMSTREAMSTUDIO_MODELTEST` | `comic/library/adminSpend.ts` (library runner + Model Lab via `comic/keys.ts adminSpendKeys`), bench, `jobs/preferModelTestKey.ts` | ⭕ 🔐 | 💸 | All admin image spend runs on it; unset → Admin › Library and Model Lab refuse (fail closed). Owner sets an OpenRouter limit of $35/month (limit_reset monthly) through December, then $15 (D4). Kept out of the user-serving pool. A running build is pinned to the key setting (COMIC_ADMIN_SPEND_KEY), not to this value: after rotating DREAMSTREAMSTUDIO_MODELTEST, cancel any running build and start a new one (its preflight checks the new key) |
| `OPENROUTER_API_KEYS` / `NVIDIA_API_KEYS` | `ai/reliability/keyPool.ts` | ⭕ 🔐 | 💸 | Key-pool + circuit breaker |
| `NVIDIA_API_KEY`, `NVIDIA_TEXT_MODEL` | NVIDIA NIM | ⭕ 🔐 | 💸 | The model is used when a request names none |
| `OPENAI_API_KEY` | OpenAI | ⭕ 🔐 | 💸 | BYOK |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_VERSION` | Anthropic | ⭕ 🔐 | 💸 | BYOK |
| `GEMINI_API_KEY`, `ASSISTANT_GEMINI_API_KEY` | Gemini | ⭕ 🔐 | 💸 | Platform-served |
| `DEEPSEEK_API_KEY`, `ZAI_API_KEY`, `MINIMAX_API_KEY`, `TENCENT_API_KEY`, `XAI_API_KEY` | respective providers | ⭕ 🔐 | 💸 | BYOK |
| `HUNYUAN_API_KEY` | `config.ts` | ⭕ 🔐 | 💸 | Another name for `TENCENT_API_KEY`, read when that one is unset |
| `OPENROUTER_BASE_URL` / `OPENAI_BASE_URL` / `ANTHROPIC_BASE_URL` / `GEMINI_BASE_URL` / `GEMINI_OPENAI_BASE_URL` / `DEEPSEEK_BASE_URL` / `ZAI_BASE_URL` / `MINIMAX_BASE_URL` / `TENCENT_BASE_URL` / `XAI_BASE_URL` / `NVIDIA_BASE_URL` | `config.ts`, `shared/providers.ts` | ⭕ | — | Address of each provider. The defaults are the providers' own; change one only to go through a gateway |
| `OPENROUTER_REQUEST_TIMEOUT_MS` / `OPENAI_REQUEST_TIMEOUT_MS` / `ANTHROPIC_REQUEST_TIMEOUT_MS` / `GEMINI_REQUEST_TIMEOUT_MS` / `DEEPSEEK_REQUEST_TIMEOUT_MS` / `ZAI_REQUEST_TIMEOUT_MS` / `MINIMAX_REQUEST_TIMEOUT_MS` / `TENCENT_REQUEST_TIMEOUT_MS` / `XAI_REQUEST_TIMEOUT_MS` / `NVIDIA_REQUEST_TIMEOUT_MS` | `config.ts` | ⭕ | — | How long one request to a provider may take. Default one minute |
| `OPENROUTER_APP_URL` / `OPENROUTER_APP_TITLE` | `config.ts` | ⭕ | — | How the app names itself to OpenRouter |
| `OPENROUTER_TEXT_MODEL` / `GEMINI_TEXT_MODEL` | `config.ts` | ⭕ | 💸 | Model for short text work when a request names none |
| `OPENROUTER_FREE_TEXT_MODEL` | `config.ts` | ⭕ | — | Kept in the settings, used by no path today |
| `REASONING_EFFORT` | `config.ts` | ⭕ | 💸 | How long a model that can think may think: `off`, `low`, `medium` (default) or `high` |
| `REASONING_BUDGET_LOW` / `REASONING_BUDGET_MEDIUM` / `REASONING_BUDGET_HIGH` | `ai/reasoning.ts` | ⭕ | 💸 | The most tokens for that thinking. Defaults 1,024, 2,048 and 4,096 |
| `TEXT_REQUEST_TIMEOUT_MS` / `ASSISTANT_REQUEST_TIMEOUT_MS` / `IMAGE_REQUEST_TIMEOUT_MS` | `config.ts` | ⭕ | — | Time limits of text, assistant and picture requests. Defaults 50, 30 and 60 seconds |
| `CHAT_MAX_OUTPUT_TOKENS` / `CHAT_STREAM_MAX_TOTAL_MS` | `config.ts` | ⭕ | 💸 | Longest chat answer (8,192 tokens) and the longest one model call may write (5 minutes) |
| `JSON_TOOL_PROTOCOL_ENABLED` | `config.ts` | ⭕ | — | Lets models without tool calls of their own use the chat's tools. Default on |
| `SHARED_KEY_COOLDOWN_MS` | `ai/providerCircuit.ts` | ⭕ | — | How long the shared key rests after it ran out. Default 30 minutes |
| `MODEL_CATALOG_TTL_MS` | `services/modelCatalog.ts` | ⭕ | — | How long the list of models is kept. Default one hour, at least a minute |
| `METERING_ENABLED` | `config.ts` | ⭕ | 💸 | On by default. `false` removes the usage limits altogether: for an emergency only |
| `PLATFORM_ALLOWANCE_DEFAULT_USD` | `services/platformAllowance.ts` | ⭕ | 💸 | Usage budget of a person who has none of their own, in US dollars, once and not per month. Default 10; 0 or less means there is no such default |
| `GEMINI_PRICING_SOURCE_URL` / `PIXAZO_PRICING_SOURCE_URL` / `PRICING_MAJOR_DELTA_THRESHOLD` | `jobs/dailyPricingSync.ts` (a job run by hand) | ⭕ | — | Pages the price check reads, and the change (35%) from which a person has to look at it |
| `GOOGLE_API_KEY` | `comic/golden/run.ts` (a test tool) | ⭕ 🔐 | 💸 | Read when `GEMINI_API_KEY` is unset |
| `OPENROUTER_SMART_TEXT_MODEL` | routing | ⭕ | — | Pins the model for harder questions. Empty: the best one in the live list |
| `AI_PROVIDER` | `config.ts` | ⭕ | — | Default `gemini`; set `openrouter` for the gateway cost model |
| `PROVIDER_BUDGETS` | `lib/providerUsage.ts` | ⭕ | — | JSON override of per-provider caps: `perMin`, `perDay`, and `perMonth` for plans that count by the month |
| `CHAT_FIRST_TOKEN_MS` | server (`ai/chatChain.ts`) | ⭕ | — | How long a chat model may take to start before the next one is asked. Unset: 8 s to 45 s by kind of turn (`docs/chat/streaming-and-billing.md`). For tuning; not needed in production |
| `CHAT_TURN_SOFT_MS` / `CHAT_TURN_HARD_MS` | server (`ai/turnClock.ts`) | ⭕ | — | How long one chat turn may look things up (150 s), and when an answer that has not started is given up (240 s). For tuning; not needed in production |
| `CHAT_SECOND_LOOK` | server (`ai/capability/secondLook.ts`) | ⭕ | — | What happens to an answer that says the app can't do something it can. Unset or `on`: asked once more with the right tool, inside the usage held for the turn. `card`: only the card with the way to do it. `off`: the answer is left alone. A refusal is never asked again, whatever this says. Not needed in production |

## Image generation

| Var | Consumer | Req? | Cost | Notes |
|---|---|---|---|---|
| `PIXAZO_API_KEY` | Flux/Pixazo | ⭕ 🔐 | 💸 | |
| `PIXAZO_SUBSCRIPTION_KEY` / `FLUX_API_KEY` | `middleware/keys.ts` | ⭕ 🔐 | 💸 | Older names of the same key, read when it is unset |
| `PIXAZO_ENDPOINT` / `FLUX_MODEL_ID` / `FLUX_REQUEST_TIMEOUT_MS` / `FLUX_FETCH_IMAGE_TIMEOUT_MS` | `config.ts` | ⭕ | — | Address, model and time limits (2 minutes to draw, 30 seconds to fetch the picture) |
| `IDEOGRAM_API_KEY` | Ideogram | ⭕ 🔐 | 💸 | |
| `IDEOGRAM_ENDPOINT` / `IDEOGRAM_MODEL_ID` / `IDEOGRAM_MODEL_VERSION` / `IDEOGRAM_REQUEST_TIMEOUT_MS` / `IDEOGRAM_FETCH_IMAGE_TIMEOUT_MS` | `config.ts` | ⭕ | — | Address, model and time limits, as above |
| `GEMINI_IMAGE_MODEL` / `OPENROUTER_IMAGE_MODEL` | `comic/defaultModel.ts` | ⭕ | 💸 | Picture model by provider. Empty: the app's everyday model |
| `OPENAI_IMAGE_MODEL` / `XAI_IMAGE_MODEL` | `ai/tools/imageGen.ts` | ⭕ | 💸 BYOK | Picture model in chat with a person's own OpenAI or xAI key |
| `NVIDIA_IMAGE_MODEL` | `config.ts` | ⭕ | — | Picture model at NVIDIA |

## Data connectors (all optional; degrade honestly)

| Var | Provider | Req? | Cost | Notes |
|---|---|---|---|---|
| `TAVILY_API_KEY` / `BRAVE_API_KEY` / `EXA_API_KEY` / `SERPER_API_KEY` | web search | ⭕ 🔐 | 💸 free tiers | The one with most of its month left is asked first; works with none |
| `OPENVERSE_CLIENT_ID` / `OPENVERSE_CLIENT_SECRET` | openly licensed pictures (`image_search`) | ⭕ 🔐 | — | Free registered app; without it Wikimedia Commons answers alone |
| `SEARXNG_URL` | self-hosted search | ⭕ | — | Unset (the Railway SearXNG service is dormant); public fallback exists |
| `ALPACA_API_KEY_ID` / `ALPACA_API_SECRET_KEY` | equities (IEX) | ⭕ 🔐 | — | Must not preempt Yahoo |
| `COINGECKO_API_KEY` / `COINGECKO_API_PLAN` | crypto | ⭕ 🔐 | 💸 **$35/mo if Basic** | Keep free/demo unless commercial |
| `FRED_API_KEY` / `FINNHUB_API_KEY` | macro/finance | ⭕ 🔐 | — | Without them the economy tiles and the earnings and release calendars link official pages instead of showing figures; FRED also backs up the yield curve, indices and commodities |
| `OPEN_METEO_API_KEY` / `OPEN_METEO_BASE_URL` / `MET_USER_AGENT` | weather | ⭕ | — | |
| `FOURSQUARE_API_KEY` | places | ⭕ 🔐 | — | 480 look-ups a month, shared out by the day |
| `FOURSQUARE_PREMIUM` | `ai/tools/foursquare.ts` | ⭕ | 💸 | `on` also asks for hours, ratings, prices and photos, which Foursquare charges for. Unset: names, places and contact details only |
| `FOURSQUARE_API_VERSION` | `config.ts` | ⭕ | — | The date of the interface the code speaks |
| `AVIATIONSTACK_API_KEY` | live state of a flight (`ai/tools/travelWidgets.ts`) | ⭕ 🔐 | 💸 paid plan | Without it a flight card shows the number and a link, never times or gates |
| `IGNAV_API_KEY` / `TRAVELPAYOUTS_TOKEN` | flight fares | ⭕ 🔐 | 💸 Ignav after 1,000 free searches | Without them the answer links the exact route on a fare site |
| `LITEAPI_API_KEY` / `SERPAPI_API_KEY` | rooms and guest scores on the trip board | ⭕ 🔐 | 💸 SerpApi past 250 searches a month | Unset, and an owner decision (`docs/DATA_CONNECTORS.md`). A sandbox key of LiteAPI counts as no key |
| `LITEAPI_PRICE_INDEX` | room prices by month on the trip board | ⭕ | 💸 per call | `on` asks for them. Leave it unset |
| `OVERPASS_URL` | places from OpenStreetMap | ⭕ | — | One public server answers without it; several with commas are asked in order. It is told roughly where somebody is looking |
| `OSRM_BASE_URL` | directions | ⭕ | — | |
| `IPINFO_TOKEN` | IP geo | ⭕ 🔐 | — | |
| `NAGER_DATE_SPONSORED` | public holidays | ⭕ | 💸 sponsorship | Set to 1 only with an active sponsorship; without it the list in the app answers |
| `LAUNCH_LIBRARY_KEY` | rocket launches | ⭕ 🔐 | 💸 supporter plan | Works without it: 15 reads an hour for the whole server, each list kept 15 minutes |
| `SKY_STATION` | crossings of the space station on the night sky card | ⭕ | — | `off` leaves them out, and CelesTrak is not asked. Anything else, or nothing, keeps them |
| `OPENFDA_API_KEY` | food, medicine and device recalls, medicine labels | ⭕ 🔐 | — | Works without it, at 1,000 look-ups a day for the whole server |
| `EIA_API_KEY` | electricity price by US state on the car chooser | ⭕ 🔐 | — | Works without it, on the US average from FuelEconomy.gov |
| `HUD_API_TOKEN` | rents by US area on the rent or buy card | ⭕ 🔐 | — | Works without it: the rent is the person's own, or a guess that says so |
| `GOOGLE_FACTCHECK_API_KEY` | published fact checks on the evidence board | ⭕ 🔐 | — | Without it none is looked up and the card says so. Check that the terms fit before setting it |
| `OPENALEX_API_KEY` | summaries of papers on the evidence board | ⭕ 🔐 | — | Works without it, on Crossref alone |
| `CROSSREF_MAILTO` | papers and withdrawals on the evidence board | ⭕ | — | A product address for Crossref's faster pool. Never a person's address |
| `TFL_APP_KEY` | London departures | ⭕ 🔐 | — | Works without it, at about 50 reads a minute |
| `THEMEALDB_API_KEY` / `THECOCKTAILDB_API_KEY` | recipes, drinks | ⭕ 🔐 | 💸 supporter plan | Optional. Recipes come from recipe pages without them; with one, that collection is asked too. The public test key (`1`) is for development only and is ignored |
| `SHOPIFY_CATALOG_CLIENT_ID` / `SHOPIFY_CATALOG_CLIENT_SECRET` | shop prices in the product finder | ⭕ 🔐 | — | Works without them on a limit shared by everyone at one address: prices may be missing at busy times, and the card says so. `public/ucp-agent.json` must be live on our site |
| `JINA_API_KEY` | article reader | ⭕ 🔐 | — | |
| `NASA_API_KEY` / `GITHUB_TOKEN` / `YOUTUBE_API_KEY` | NASA's daily picture, GitHub look-ups, video search | ⭕ 🔐 | — | All work without a key, with fewer look-ups. Without the YouTube key, videos come from a web search |
| `GOOGLE_MAPS_API_KEY` | trains and buses on a trip (`lib/travel/googleRoutes.ts`), the Google Maps connector | ⭕ 🔐 | 💸 past the free calls | Without it the trip planner reads pages and links the operator |

## Billing / security / connectors

| Var | Consumer | Req? | Cost | Notes |
|---|---|---|---|---|
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | billing | ✅ when `BILLING_ENABLED=true` 🔐 | — | |
| `BILLING_ENABLED` | `config.ts` | ⭕ | — | Whether anybody can pay. **Production: `false`** |
| `STRIPE_PRICE_ID` / `STRIPE_PRICE_ID_CREATOR` / `STRIPE_PRICE_ID_CREATOR_ANNUAL` / `STRIPE_PRICE_ID_STUDIO` / `STRIPE_PRICE_ID_STUDIO_ANNUAL` / `STRIPE_PRICE_ID_CREDIT_PACK_10` / `STRIPE_PRICE_ID_CREDIT_PACK_25` / `STRIPE_PRICE_ID_CREDIT_PACK_100` | `services/stripePriceConfig.ts` | ⭕ | — | Fall back to the prices in the database |
| `CLIENT_URL` / `STRIPE_BILLING_PORTAL_RETURN_URL` | `services/stripe.ts` | ⭕ | — | Where a person lands after paying, and after the billing page. Defaults: the local site, and its billing settings |
| `STRIPE_WEBHOOK_MAX_AGE_SECONDS` | `services/stripe.ts` | ⭕ | — | Older payment messages are not acted on. Default one day |
| `BILLING_PLATFORM_MARKUP` | `services/pricingCatalog.ts` | ⭕ | 💸 | Factor between what a model costs and what is charged. Default 1.30 |
| `BILLING_RECON_WINDOW_HOURS` / `BILLING_SWEEP_MAX_AGE_HOURS` | `jobs/dailyBillingReconciliation.ts` (a job run by hand) | ⭕ | — | How far back that check looks |
| `TURNSTILE_SECRET_KEY` / `VITE_TURNSTILE_SITE_KEY` | bot protection | ⭕ 🔐 | — | No-op until both set. The same Turnstile widget's secret also goes into Supabase → Attack Protection (ADR 0006 owner action #3) |
| `INTEREST_EMAILS` | `routes/newsletter.ts` | ⭕ | — | **Off unless exactly `on`; leave unset.** Governs only the register-interest and product-updates emails (`access-requested`, `newsletter-confirm`, `newsletter-welcome`). Never governs admin invites, auth emails or member notifications. Not in `wrangler.jsonc` on purpose ([register interest](../features/register-interest.md)) |
| `PWNED_PASSWORDS_CHECK` | `routes/authEmail.ts` (sign-up) | ⭕ | — | k-anonymity Pwned Passwords check at sign-up (first 5 SHA-1 hex characters only, padded; 2.5 s timeout, fails open). On unless `off` (ADR 0006 WS-4) |
| `ADMIN_EMAILS` | `services/rbac.ts` | ✅ 🔐 | — | **Security-critical**: the first administrators |
| `MCP_OUTBOUND_TOKEN` | `/api/connect` | ⭕ 🔐 | — | One token, or the old and new tokens joined by a pipe during a rotation (either accepted); compared by digest |
| `CONNECTORS_WEBHOOK_TOKEN` / `CONNECTORS_SYNC_COLOR` / `CONNECTORS_APP_RETURN_URL` | connectors | ⭕ 🔐 | — | The webhook token is compared by digest (`server/src/lib/tokenMatch.ts`); unset keeps `/api/connectors/webhooks` off (503) |
| `NANGO_SECRET_KEY` / `NANGO_HOST` / `NANGO_DEFAULT_CONNECTION_ID` | `ai/tools/nango.ts` | ⭕ 🔐 | 💸 | A Nango server of our own for apps people connect. Without the key its tools are not offered |
| `CONNECTORS_ENABLED` | `config.ts` | ⭕ | — | `false` hides connected accounts altogether. Default on |
| `CONNECTORS_OAUTH_STATE_TTL_MS` | `config.ts` | ⭕ | — | How long a started sign-in with an account stays valid. Default 10 minutes |
| `CONNECTORS_QUEUE_PREFIX` / `CONNECTORS_WORKER_CONCURRENCY` / `CONNECTORS_SYNC_PAGE_SIZE` / `CONNECTORS_SYNC_DEBUG` | `config.ts`, the separate `connectors:worker` | ⭕ | — | Name, width, page size and log detail of the background sync |
| `STUDIO_SHADCN_MCP_URL` / `STUDIO_MAGIC_MCP_URL` / `STUDIO_MAGICUI_MCP_URL` / `STUDIO_OPENDESIGN_MCP_URL` / `STUDIO_NANGO_MCP_URL` | `ai/studio/designSystem.ts` | ⭕ | 💸 their host | Tool servers of our own for chat (`deploy/studio-tools/`). Unset: not offered. A `<name>_HEADERS` value beside one holds its sign-in headers as JSON |
| `STUDIO_VIDEO_RENDER_URL` | `ai/tools/videoRender.ts` | ⭕ | 💸 its host | Address of a service that renders video. Unset: not offered |
| `STUDIO_DISABLE_EXTERNAL_MCP` | `ai/studio/designSystem.ts` | ⭕ | — | `1` turns off the two documentation services that are always offered (Context7, DeepWiki) |
| `GITHUB_AUTO_FIX_REPO` / `GITHUB_AUTO_FIX_TOKEN` | `verification/githubIssueFiler.ts` | ⭕ 🔐 | — | Lets the checks page file an issue for a finding. Unset: it does not |
| `CONNECTOR_PROVIDERS_CONFIRMED` | `ai/privacy/providerPolicies.ts` (`routes/chat.ts`, `services/userMemory.ts`) | ⭕ | — | Comma-separated direct providers (e.g. `gemini,nvidia`) whose **platform** key the owner confirmed for connected-account content (a paid, no-training tier). Unset = none: those providers get no connector tools, connector context or memory distilled from connected content on the platform key, and that memory is stored without a Gemini embedding until `gemini` is listed (nor is the memory query of a conversation that may carry connected content embedded). OpenAI and Anthropic need no entry; BYOK keys are never gated. See `docs/DATA_CONNECTORS.md` |
| `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` / `GOOGLE_OAUTH_REDIRECT_URL` | Google connectors | ⭕ 🔐 | — | |
| `APPLE_TEAM_ID` / `APPLE_KEY_ID` / `APPLE_SERVICES_ID` / `APPLE_BUNDLE_ID` | Sign in with Apple (`server/src/services/appleIdentity.ts`; [sign-in-with-apple.md](../features/sign-in-with-apple.md)) | ⭕ | — | Not secret: D1 `backend_env` rows or `vars`. With the Team ID, Key ID and `APPLE_PRIVATE_KEY`, the Services ID turns on the web button and the bundle ID the iOS app's exchange (`GET /api/auth/apple/status` → `enabled` / `native`); unset keeps Apple hidden. Needs `server/sql/apple_login.sql` applied |
| `APPLE_PRIVATE_KEY` | Sign in with Apple (the client secret JWT, ES256) | ⭕ 🔐 | — | The `.p8` key's text. **Secret:** a D1 `backend_env` row or a Worker secret on `dreamstream-api`, never `api-proxy/wrangler.jsonc`. Line breaks may be stored as `\n`. A key that is not Apple's P-256 kind keeps Apple hidden |
| `APPLE_LOGIN_REDIRECT_URL` | Sign in with Apple (the web Return URL) | ⭕ | — | Default `<APP_PUBLIC_URL>/api/auth/apple/callback`; must match the Services ID's Return URL exactly and be `https://` (otherwise the web button stays hidden) |

## Shared platform (wave 1: Word, PowerPoint, email drafts)

Both switches are on only when exactly `on`, and then only for the people the rollout stage admits
(`PLATFORM_DOCS_STAGE` in `shared/platform/flags.ts`: `'admins'` in wave 1). See `docs/platform/README.md`.

| Var | Consumer | Req? | Cost | Notes |
|---|---|---|---|---|
| `PLATFORM_DOCS` | `server/src/ai/tools/platformDocs.ts` (`platformDocsFor(req)`: the chat tools `email_draft` and `deck_create`) | ⭕ | — | Backend env: a `vars` entry in `api-proxy/wrangler.jsonc` or a D1 `backend_env` row. Default unset = off. `off` rolls back the chat tools |
| `VITE_PLATFORM_DOCS` | frontend (`services/platformFlags.ts`: the Word button on chat documents, the comic pitch deck, the draft cards, their rows in Settings → Tools) | ⭕ | — | Cloudflare Pages **build** var. Default unset = off, for admins too. Rolling back means unsetting it and rebuilding. Pairs with `PLATFORM_DOCS` |

## Chat: 3D designs (`build_3d_design`)

One rollout **stage**, read once per chat request with the Comic Studio parser below (`parseFlagStage`): `off` |
`admins` | `all`, case and spaces ignored; `everyone` = `all`; a bare `on` / `true` / `1` / `yes` means **admins
only**; `false` / `0` / `no` = `off`; unset or anything else = the code default, `all`. "Admins" is the same check the usage budget makes
(bootstrap `ADMIN_EMAILS` + `user_roles`), which fails closed. The client reads no env: the switch decides only
whether the server offers the tool, so with it off no new `design_3d` card is made.

| Var | Consumer | Req? | Cost | Notes |
|---|---|---|---|---|
| `CHAT_3D_DESIGN` | `server/src/ai/tools/registry.ts` (`design3DStage`, `resolveTools`) and `server/src/routes/chat.ts` (`prepareChat`): the chat tool `build_3d_design` and its `design_3d` card (`shared/design3d`) | ⭕ | — | Staged: `off` \| `admins` \| `all`. Code default `all`. **Production: `all`** (a `vars` entry in `api-proxy/wrangler.jsonc`): on for everyone, the owner's decision of 2026-12-30 (`docs/research-lab/README.md`, decision D14). Free: the tool places and checks the parts in-app and makes no model call of its own, so free turns keep it; a design turn sends the tool's guide and the current design with the message and leads with the strong chat model. **Kill switch:** `off` = the tool is never offered or built on any path (chat, agents) and a design sent with a message (`ChatRequest.design3d`) is ignored; cards made earlier are not touched. `admins` = only admin accounts are offered it. Way back = this `vars` line + deploy |

## Comic Studio: live agent, dialogue, Pro editor v2 (agent-editor plan §5)

Each flag is a rollout **stage**, read once per request by `server/src/comic/access.ts` (`studioCapsFor` →
`liveCapsFromEnv`, `shared/comic/capabilities.ts`) into the studio caps (`caps.liveAgent.{queue,steer,conflicts}`,
`caps.dialogueFast`, `caps.proEditorV2`). The client reads the caps only, never env. Values: `off` | `admins` | `all`
(case and spaces ignored; `everyone` = `all`; a bare switch `on` / `true` / `1` / `yes` means **admins only**, so
everyone always needs an explicit `all`; `false` / `0` / `no` = `off`; unset or anything else = the default below).
"Admins" is the studio's admin check (bootstrap `ADMIN_EMAILS` + `user_roles`), which fails closed. All of these are
free software: none adds a model or image call of its own (except `COMIC_STEER`'s capped safety screen per steered note, see its row), and nothing here bypasses the spend gate. Backend env: a
`vars` entry in `api-proxy/wrangler.jsonc` or a D1 `backend_env` row. Rolling back = set `off`. A `vars` entry wins over a D1 row of the same name (`api-proxy/src/backendEnv.ts`); a Worker secret of the same name as a `vars` entry cannot coexist with it, so a stage that lives in `vars` is changed in `wrangler.jsonc` and redeployed.

| Var | Turns on | Default | Cost | Safe to go to `all` when |
|---|---|---|---|---|
| `COMIC_LIVE_QUEUE` | `caps.liveAgent.queue`: the visible "Up next" message queue while the director works (A1, built in S1; client only; queued notes drain as one combined message, D1; saved per tab in `sessionStorage`, never auto-sent after a reload). With it on the message box never locks while the Director works: Queue sits beside Stop, phones get the compact Up next stack (one 44 px row folded, swipe to remove, Undo), and a device that is offline keeps notes waiting until it is back (`docs/features/live-agent.md` §4) | `admins` in code; **production: `all`** (a `vars` entry in `api-proxy/wrangler.jsonc` since ag-queue, release 8: every creator, after the admin stage). Recorded 2026-12-18: before ag-queue it was unset, so the code default `admins` applied | — | A1 tests pass, plus one week of admin use with no lost notes. Taken to `all` by the studio-reach release plan (REACH-CONTEXT, 2026-12-18); the admin week's notes were not measured here (no production logs were read). Way back: set `admins` (or `off`) on that line and redeploy the API Worker |
| `COMIC_STEER` | `caps.liveAgent.steer`: gates `POST /api/comic/projects/:id/steer` (A2, built in S1), which adds a note to the running director turn, and with it the queued note's **Add to this** (A1's client calls it when the cap is on; the button reads "Add to this" exactly when pressing it steers). Off: the route answers **501 `NOT_AVAILABLE` whatever the body** (checked before anything else), and "Send now" = Stop the director, then send (D2). On: refusals are 400 `BAD_REQUEST`, 409 `LIMIT` (> 6000 characters), 409 `NOT_RUNNING`, 409 `BUSY` (3 notes waiting or being screened), 429 `COOLDOWN`, 422 `CONTENT_POLICY`, and each keeps the note (`docs/features/live-agent.md` §3). A note never cancels a paid step that is running (§4) | `off` in code; **production: `all`** (a `vars` entry in `api-proxy/wrangler.jsonc`; `admins` from R00 (P5-D3) to ag-queue, `all` since ag-queue, release 8) | About half a cent per note (estimate): the capped safety screen per note (the one a chat message gets), at most 3 at once per session, plus a few hundred tokens inside the same turn, which count toward that turn's own spend. Nothing in Up next shows a price | The steer screen passes the safety tests; no stranded steers in the logs (`comic_steer_unread` stays rare). Taken to `all` by the studio-reach release plan (REACH-CONTEXT, 2026-12-18): the safety tests pass; the logs were not read here. Way back: set `admins` (or `off`) on that line and redeploy the API Worker |
| `COMIC_CONFLICT_GUARD` | `caps.liveAgent.conflicts`: the conflict guard (A3, built in S1; D3). The creator's mid-turn edits win, the Director asks with one conflict card (Keep mine / Use the Director’s, with a one-line diff), and "Use the Director’s" answers it (`resolve_conflict`, refused `NOT_AVAILABLE` while off). It also adds the DECIDED line, the ask-once prompt rule and the four contradiction questions. Off, the director behaves exactly as before. The director's line, balloon and style writers call the guard from wave 2 (B-TOOL) | `admins` in code; **production: `all`** (a `vars` entry in `api-proxy/wrangler.jsonc` since ag-queue, release 8). Recorded 2026-12-18: before ag-queue it was unset, so the code default `admins` applied | — | Conflict cards seen and answered without false positives on two-balloon pages. Taken to `all` by the studio-reach release plan (REACH-CONTEXT, 2026-12-18); the admin week's cards were not measured here. Way back: set `admins` (or `off`) on that line and redeploy the API Worker |
| `COMIC_DIALOGUE_FAST` | `caps.dialogueFast`: clear dialogue edits ("make it a whisper") answered with no model call (B3 fast path; D4). The engine is built (`dialogueFastPath`, B-RESOLVE in S1). Built (S2b B-TOOL): `server/src/comic/intents.ts` `dialogueFastIntent`; the stream route (`server/src/routes/comic.ts`) calls it right after the free intent router (B-TOOL wave note 1, wired at the S2b integration), so turning the flag on takes effect; it stays `off` until the corpus check below | `off` | — (saves a model call) | The phrase corpus passes and the Undo-after-fast-edit rate is low |
| `COMIC_PRO_EDITOR_V2` | `caps.proEditorV2`: docked inspector, numeric fields, Layers, rotation, named styles (C-*) | `admins` (code default). **Production (recorded 2026-11-13, R00 SF-3):** no `COMIC_*` row in D1 `backend_env` and no `COMIC_PRO_EDITOR_V2` in `api-proxy/wrangler.jsonc`, so the code default `admins` applies unless a Worker secret of that name overrides it (Worker secrets cannot be listed from here; unverified). Not "off" | — | Layout smoke at 320, 360, 768, 1024 and 1280 px; reader/export parity with rotation |
| `COMIC_SIMPLE` | `caps.simple`: the Director's voices (KID-1, `docs/features/simple-creation.md`): the young and simple voices, the comic's own voice choice (the ⋯ menu's "How I talk", "talk simpler"), the account preference, the voice's lengths, More and the recap by voice. Off: every turn speaks balanced, the menu group is gone and the recap shows as before; the chip caps and "no chips under a question" stay. `caps.youngCreator` (an under-13 account) is not behind it: it is set only when the account-age lookup answered PG | `all` (code default; unlike the rows above). **Production: `all`** (a `vars` entry in `api-proxy/wrangler.jsonc`, owner decision #22: it stays as the kill switch) | — (no model or image call of its own; the VOICE block adds at most 450 characters to the Director's prompt, and "talk simpler" saves a model call) | Already `all`. Kill switch: set `off` in `wrangler.jsonc` and redeploy the API Worker |
| `COMIC_STYLE_SAMPLES` | `caps.styleSamples`: Your drawings lead (STY-1, `docs/features/style-from-drawings.md`): a comic's own drawings can lead its look, and then every page, sheet, cover and edit carries up to 3 of them on every model. With it on: the composer's "Use my drawings", the Director's `set_style {drawings:true}`, the drawings card, the Your drawings tile, Drawing/Photo on reference tiles, the model picker's "Keeps n of your drawings in view", and the guard that refuses a preset or picked look over the drawings without `switchFrom:'samples'`. Off: today byte for byte (`style_lead` / `style_sample` refused by the sanitizer; the compile and quote ignore `style.lead`). The upload of a drawing to Style measures the hand only at `all` (at `admins`, the next change to the drawings does) | `all` (code default, `STYLE_SAMPLES_FLAG_DEFAULT`). **Production: `all`** (a `vars` entry in `api-proxy/wrangler.jsonc`, owner decision #22: on as each STY package merges, kept as the kill switch) | 💸 only while a comic's drawings lead: the drawings sent beyond the style reference the comic would send today (at most 3 drawings a page, sheet or cover), quoted on the plan's existing "extra references" line (a model's own per-reference price, else `REF_ALLOWANCE_USD` $0.004 each, plus the markup) and settled to actuals. Measuring the hand is $0 (numbers only, no model call, never on a timer) | Already `all`. Kill switch: set `off` in `wrangler.jsonc` and redeploy the API Worker; a comic left led compiles as before it was led |
| `COMIC_STYLE_PAUSE` | `caps.stylePause`: Same hand's page-1 pause (STY-3, `docs/features/style-from-drawings.md` § Same hand; owner decision 7). When a samples-led run draws page 1 first and it measurably misses the drawings in **Exactly**, the pages not started never start (their hold is released, nothing more is spent) and the Style check card waits for Redraw closer, Keep going (same approval) or Change the look. Off: the miss is a note in the chat and the run goes on. Inspired, a fail-open timeout (the fit alone decides, and its miss is only a note) and every other comic never pause, whatever it says | `all` (code default, `STYLE_PAUSE_FLAG_DEFAULT`). **Production: `all`** (a `vars` entry in `api-proxy/wrangler.jsonc`) | — (a pause spends nothing; it saves the pages it holds back. The page check's extra drawing is the NB-4 QC extra, `HANDMADE_QC_EXTRA_USD`, on every samples-led page whatever this says) | Already `all`. Kill switch: set `off` in `wrangler.jsonc` and redeploy the API Worker; a miss becomes a note |
| `COMIC_COMPOSED_PAGES` | `caps.composedPages` (`shared/comic/capabilities.ts` `composedPagesCapsFromEnv`, read per person with the caps; `composition/family.ts` `composedPagesOn`): composed pages (LAY-1, LAY-2, `docs/features/page-compositions.md`). Where it allows the person, new comics start with a layout family, compositions can be picked, and a composed page is drawn into borderless cells (`composition/cells.ts` `cellsMode`: overlay lettering, not handmade, a model with a guide slot left), cut exactly and marked ok / loose / off; a drawn page made editable can be re-cropped into another composition. Off: no composition can be picked, drawing is today's byte for byte, and no composed-page control shows. "Make panels editable" is free for everyone whatever this says | Staged, parsed by `parseFlagStage`: `off`, `admins` (code default, `COMPOSED_PAGES_FLAG_DEFAULT`, LAY-1's admin-only gate) or `all`. **Production: `admins`** (a `vars` entry in `api-proxy/wrangler.jsonc`); `all` after the owner's layout eval (`server/scripts/layoutEval.ts`) | One extra reference image per composed page (the cells guide) at the model's `perRefUsd`, on the quote's "extra references" line inside the one Approve (about $0.001-0.003 a page). Measuring the drawing, re-crops and "Make panels editable" are free | Admins first. Kill switch: set `off` in `wrangler.jsonc` and redeploy the API Worker; pages already drawn keep their frames, new drawings use the row path |
| `COMIC_PLAN_STREAM` | `server/src/comic/planFlags.ts` `planFlagOn('stream')`, read when a plan starts: Watch the plan (`docs/features/comic-studio-v4.md` § Watch the plan) reads the writer's reply as it streams, so each page shows the moment it is written. The request asks for the same words; a stream that is cut or refused is asked once more the ordinary way. Off: pages still show part by part, when each of the writer's replies is in | Staged, parsed by `parseFlagStage`: `off` (code default), `admins` or `all`. **Production: `admins`** (a `vars` entry in `api-proxy/wrangler.jsonc`) | None of its own (a cut stream costs one more writer pass, inside the quoted maximum) | Admins first; `all` after a week with no more plan retries than before. Kill switch: `off` + deploy |
| `COMIC_STORY_SHAPES` | `server/src/comic/planFlags.ts` `planFlagOn('shapes')`, read when a plan starts: story shapes (`shared/comic/storyShape.ts`, `docs/features/comic-studio-v4.md` § Story shapes): the writer is told how this kind of story is paced, and a page count nobody stated may land near its target. Off: every comic is asked for exactly as before | Staged, parsed by `parseFlagStage`: `off` (code default), `admins` or `all`. **Production: `admins`** (a `vars` entry in `api-proxy/wrangler.jsonc`) | None of its own (the same calls; a plan may have a page or two more or fewer, and the price follows the real count) | `all` after the owner reads one plan of each shape. Kill switch: `off` + deploy |
| `COMIC_BOOK_LENGTH` | `server/src/comic/planFlags.ts` `planFlagOn('length')`, read when a turn's tools are made and when a plan starts: another length for a comic that has pages (`shared/comic/reshape.ts`, `docs/features/comic-studio-v4.md` § Reshape the book): the writer is asked for the new pages only and drawn pages are locked. Off: `reshape_book` changes the format only, and a whole plan at another length over drawn pages is refused as before | Staged, parsed by `parseFlagStage`: `off` (code default), `admins` or `all`. **Production: `admins`** (a `vars` entry in `api-proxy/wrangler.jsonc`) | The writer's calls for the new or rewritten pages (about a cent a page, within the same per-turn limit as `revise_pages`) | `all` after the owner makes one partly drawn comic longer and one shorter. Kill switch: `off` + deploy |
| `COMIC_COMPOSED_LAYOUTS` | `caps.composedLayouts` (`shared/comic/capabilities.ts` `composedLayoutsCapsFromEnv`, read per person with the caps; `composition/family.ts` `composedLayoutsOn`): page layouts for everyone (`docs/features/page-compositions.md` § 1). Where it allows the person, new comics start with a page family, the Director lays each page out for its moment, and the Layout sheet, Shuffle, the book strip and Design these pages show, over the layouts plain rows already draw. Drawing into cells, layouts by hand and page designs stay with `COMIC_COMPOSED_PAGES`, which brings these with it. Off: no layout can be picked and new comics are planned as before; books keep the layouts they have | Staged, parsed by `parseFlagStage`: `off`, `admins` or `all` (code default, `COMPOSED_LAYOUTS_FLAG_DEFAULT`). **Production: `all`** (a `vars` entry in `api-proxy/wrangler.jsonc`) | — (choosing a layout is a free edit. A page laid out here is marked `plain`: it is drawn from its row sentence as before, no guide picture is sent and none is quoted) | On for everyone. Kill switch: set `off` in `wrangler.jsonc` and redeploy the API Worker |
| `COMIC_DEFAULT_IMAGE_MODEL` | Not a cap: the image model new comics and new images start on (`server/src/comic/defaultModel.ts`, read once when the server starts; the client gets it with the price sheet). Accepts `nano-banana-3` or `nano-banana-2.1`. Any other value (a typo, a dearer model, one that was shut down) is ignored with a `comic_default_image_model_ignored` warning, and the built-in default stays. A comic that has been drawn keeps its own model whatever this says. The classic Studio's own default stays in code (`services/modelPolicy.ts`) | `nano-banana-3` (code default, `BUILT_IN_DEFAULT_IMAGE_MODEL`). **Production: unset**, and kept out of `api-proxy/wrangler.jsonc` on purpose, because a `vars` entry would beat the D1 row | Same list price for both models | Already on. To go back without a deploy: a D1 `backend_env` row `COMIC_DEFAULT_IMAGE_MODEL` = `nano-banana-2.1`, then restart the container. Remove the row to return |
| `COMIC_DRAW_GUIDES` | `caps.drawGuides` (`shared/comic/capabilities.ts` `drawGuidesCapsFromEnv`, read per person with the caps; `drawGuidesOn`): guide pictures (VIS-3, VIS-4, `docs/features/direct.md` § Point and say, § Show it with a drawing). Where it allows the person, a pin offers Draw it: a sketch pad whose doodle is rasterized on the device and uploaded through the refs route (`to=page:<id>&pin=<pinId>`, the content screen applies) and goes with that pin's fix as a SKETCH GUIDE; a posed person's figure goes to the drawing as a POSE GUIDE image (rendered at prepare time, never stored), and the People tab offers Sketch a pose and Pose from a picture (`to=page:<id>&pose=<panelId>&cast=<castId>`; a photo of a real person is refused). Off: the route refuses a page's doodle and pose drawings, Draw it, Sketch a pose and Pose from a picture never show, and no guide picture is sent; pins, their typed or spoken words and the numbered spots keep working for everyone, and so do the pose figure and its free words | Staged, parsed by `parseFlagStage`: `off`, `admins` (code default, `DRAW_GUIDES_FLAG_DEFAULT`) or `all`. **Production: `admins`** (a `vars` entry in `api-proxy/wrangler.jsonc`); `all` after the owner's directEval (`server/scripts/directEval.ts`: `--spend`, the owner's own `DIRECT_EVAL_OPENROUTER_KEY` or `DIRECT_EVAL_GEMINI_KEY`, never in CI or by an agent; pose match at least 70%, stray guide lines on 2% of pages or fewer; owner decision 22) | Each doodle or pose guide is one more reference image on the job it rides (about $0.005), inside that job's quote; at most 2 a job, dropped first when the model runs out of slots (the Change card says so). The upload's content screen is platform-paid, as for any upload | Admins first. Kill switch: set `off` in `wrangler.jsonc` and redeploy the API Worker; doodles already on a page stay until their pin is drawn or removed, and are no longer sent |
| `COMIC_COACH` | `caps.firstComic` (`shared/comic/capabilities.ts` `coachAllowedFromEnv`, `firstComicOf`; set in `server/src/comic/access.ts` `studioCapsFor`): the first-comic coach (fn-coach, `docs/features/first-comic-coach.md`). Where the stage admits the person and they have no comic but the one asking (one `projects` read of their own ids, `limit(2)`, cached 60 s per person and forgotten when a comic is created; no service key or a failed read never sets it), the caps carry `firstComic: true`: the studio shows the trail line under the header, the one-time tips and the guide's coach switches, the Director's VOICE block carries the first-comic lines that fit (suggest 4 pages before any is planned, the free looks while suggest_presets is offered, a sentence per step; none on a handmade book) and `suggest_presets` shows only looks with sample art. Off: none of it, and the count is never read | Staged, parsed by `parseFlagStage`: `off`, `admins` or `all` (code default, `COACH_FLAG_DEFAULT`). **Production: unset (`all`)** | — (no model or image call of its own; the three lines replace two of VOICE's sample replies, so the prompt does not grow past VOICE's 450 characters) | On for everyone from merge. Kill switch: set `off` in `wrangler.jsonc` `vars` and redeploy the API Worker; seen tips and Skip stay in each account's settings |
| *(not an env var)* `SETTLED_CARDS` | `shared/comic/settle.ts`: a **code constant** (`'off' \| 'admins' \| 'all'`). Settled chat cards (PROGRAM3 SETTLE-0/UI): once the chat moves past a card it collapses to one line with no controls (D3). The client reads `studio.caps.admin` through `settledCardsOn`; `capabilities.ts` is untouched. The gate stamps and plan counts are written for everyone (data only). It also gates ConversationPane's settle index (SETTLE-UI): settled rows, Assign only on the latest message, and the 4 px stacking. MO-2 (fresh-only entrance), PF-7a (memoised rows), the queue fix and GateCard's stamp copy are not behind it | `all` since R00 (was `admins` in S2 and S2b) | — (fewer /api calls and accidental spends) | Done in R00 (the owner asked for old questions to close for everyone). `'off'` is the kill switch (a commit and a redeploy) |

`dialogue_edit` (a reserved core director tool), the `GROUP_HINTS` fix and the `read_pages` line ids need no flag: they
only make the existing director more accurate.

## Comic Studio: Pro Edit (master plan §2.10)

Read once per request by `server/src/comic/access.ts` (`studioCapsFor` → `proCapsFromEnv`,
`shared/comic/capabilities.ts`) into `caps.proMotion`, `caps.proStickers` and `caps.readerMotion`; the client reads the
caps only (`proMotionOn`, `proStickersOn`, `readerMotionOn`), never env. `COMIC_READER_MOTION` is also read by the
publication snapshot and its fingerprint (`server/src/comic/publication/snapshot.ts` `readerMotionPublished`): page
motion goes into a published snapshot, and counts as a change since publishing, only while it is `all`; turning it on
shows comics with motion as changed until they are republished. Rolling back to `off` leaves motion in snapshots already
published (readers gate playback). Lead decision D2 (S2b integration): this gate stays as built, and
`COMIC_READER_MOTION` stays `off` until PE-READER-MOTION (S4). `COMIC_PRO_MOTION` and `COMIC_PRO_STICKERS`
take the stages above (`off` | `admins` | `all`, same synonyms; a bare `on` means admins only).
`COMIC_READER_MOTION` is `off` | `all` only (`readerMotionStage`, lead decision S1).
- A bare `on`, `true` or `1`, and `all` / `everyone` (any case, spaces ignored), turn it on for **everyone**.
- `admins` stays `off`, because the public reader serves signed-out readers whose admin status cannot be checked.
- Any other value is `off`.

Every one of these defaults to `off`, so leaving them unset changes nothing. All Pro Edit work is free software: no
flag here adds a model or image call. The client reads the three caps through `studioApi.asCaps` (S1), and no Pro UI
reads them yet. The workspace itself stays behind `COMIC_PRO_EDITOR_V2` (above).
`PRO_EDIT_OPS_PATCHABLE` is a code constant in `shared/comic/ops.ts`, not env: it lets clients send the `motion` /
`page_motion` ops and is flipped only after the PE-SERVER sanitizer is deployed. Backend env: a `vars` entry in
`api-proxy/wrangler.jsonc` or a D1 `backend_env` row. Rolling back = set `off`.

| Var | Turns on | Default | Cost | Safe to go to `all` when |
|---|---|---|---|---|
| `COMIC_PRO_MOTION` | `caps.proMotion`: the Easy Animate row, the Animate timeline, motion edits in the editor and "Export this page as video" | `off` (then `admins` after S3) | — | Frame-determinism and flash (≤ 3 Hz) tests pass; the phone playback budget is met |
| `COMIC_PRO_STICKERS` | `caps.proStickers`: the Stickers tab in Assets | `off` | — | D6 approved, the licence gate (PE-LICENCE) merged, the credits block live |
| `COMIC_READER_MOTION` | `caps.readerMotion`: readers play the creator's motion (guided view; loops only on screen). `off` \| `all` only: `on` / `true` / `1` / `all` / `everyone` = everyone, `admins` = off (signed-out readers cannot be checked), anything else = off | `off` | — | Reduced-motion and Calm motion checks pass on the public reader |
| *(not an env var)* `PRO_EDIT_OPS_PATCHABLE` | `shared/comic/ops.ts`: a **code constant**, `false`. While false, the `motion` / `page_motion` ops (`PRO_EDIT_OPS`) are not in `CLIENT_PATCHABLE_OPS`, so no client can write motion, and the server sanitizer refuses them | `false` | — | Flipped only by the S2 integration, and only after the PE-SERVER sanitizer is in production and the dangling-motion prune is settled (`docs/features/pro-edit.md` §7). PE-0 itself must be in production one deploy before that |

## Comic Studio: truer pages and the page check v2 (Program 5 R01)

Server only. `server/src/comic/p5Flags.ts` (`P5_FLAG_ENV`) reads each one once per job run (`jobs.ts`, the runner's
`p5FlagsFor`) or once per page check (`letterPage`), never mid-job. Stages `off` | `admins` | `all` (case and spaces
ignored; `everyone` = `all`; a bare `on` / `true` / `1` / `yes` means **admins only**; unset or anything else = `off`).
"Admins" is the request's caps (`caps.admin`), which fail closed; share-link readers have no caps and keep today's
behaviour. Unset keeps the default page prompts, paired render schedule, and page-check report. No flag here adds a
model or image call. Backend env: a `vars`
entry in `api-proxy/wrangler.jsonc` or a D1 `backend_env` row; a `vars` entry wins over D1. The admin week is on from
this release: `COMIC_STORY_FIXES` and `COMIC_QC_V2` are `admins` in `api-proxy/wrangler.jsonc` (as `COMIC_STEER` was until ag-queue), so
an admin's new drawings get the fixes at once and nobody else's change. Rolling back = set the var to `off` (or remove
the line) and deploy the API Worker (minutes). `COMIC_RUN_CHAINS` is not set anywhere.

| Var | Turns on | Default | Cost | Safe to go to `all` when |
|---|---|---|---|---|
| `COMIC_STORY_FIXES` | P5-TRUTH prompt fixes: mood words stay out of identity anchors, CAST lines, sheets and the cover (no fixed smile); colour names carry their hex codes (saffron, vermilion, peacock blue, …); sheets show the book palette as accents that never recolour; the page header fits the style's medium; crowd lines stay crowd lines. English (plus "jai") only: other languages keep today's prompts. See `docs/features/pro-pages.md` §12 | unset = `off`; **production: `admins`** (`api-proxy/wrangler.jsonc`) | — | One admin week with the Ramayana golden suite green and no new page-check complaints |
| `COMIC_RUN_CHAINS` | Full scene chains instead of the default pairs. Each page waits for the previous page in its scene to finish its safety check. Different scenes still draw side by side. `all` and `everyone` are capped at `admins` in `p5Flags.ts` | unset (`off`) | No additional image calls. With simulated 25 s draws and 5 s checks, ten pages in one scene take 120 s with pairs or 300 s with full chains | The owner accepts the longer wait and a colour check shows chained pages retain their look |
| `COMIC_QC_V2` | P5-QC page check v2: heads keep their own scale and never collapse, acting and gaze per character, left/right sides from the frame words, drawn names read as inscriptions; an edit keeps its parent's trusted marks. Stores `qc.inscriptions`. See `docs/features/comic-studio-v4.md` | unset = `off`; **production: `admins`** (`api-proxy/wrangler.jsonc`) | 💸 about 100–250 more output tokens a page in the same call (≈ +$0.0004–0.001 a page, ≈ +1 ¢ a 10-page comic). Before `all`, lift `QC_USD_PER_PAGE` (`jobs.ts`) and the plan quote's check part by about $0.001 a page | One admin week; the quote follows the new per-page check cost |
| *(not an env var)* `CARD_LINT_STAGE` | `shared/comic/world/lookLint.ts`: a **code constant**, `'admins'`. The free "Card check" note on a cast card when its look contradicts itself (a warning only: nothing changed, blocked or spent) | `admins` | — | One admin week with no false warnings. Off = set `'off'` and redeploy |

## Comic Studio: text models, safety and the other switches

All optional. A model chain is up to three model names with commas between; the first one that works is used, and each has
a default in `server/src/comic/textModels.ts`.

| Var | Consumer | Req? | Cost | Notes |
|---|---|---|---|---|
| `COMIC_DIRECTOR_MODEL` / `COMIC_WRITER_MODEL` / `COMIC_VISION_MODEL` / `COMIC_SAFETY_MODEL` / `COMIC_TRANSLATOR_MODEL` / `COMIC_LINGUIST_MODEL` | `comic/textModels.ts` | ⭕ | 💸 | Models for the Director, the script, the page check, the safety check, translations and their review. The translator follows the writer when it has no chain of its own |
| `COMIC_TTS_MODEL` | `comic/tableRead/voice.ts` | ⭕ | 💸 | Voice model of a Table read. Unset or malformed: the default in the price book |
| `COMIC_TABLE_READ` | `shared/comic/capabilities.ts` | ⭕ | — | Staged: `off`, `admins` or `all`. Unset = `all`. Nothing is recorded without Approve either way |
| `COMIC_HISTORY` | `shared/comic/capabilities.ts` | ⭕ | — | `1` or `true` turns Comic History on. Unset = off |
| `COMIC_FAST_INTENTS` | `config.ts`, `routes/comic.ts` | ⭕ | — | `true`: a clear request such as "swap pages 2 and 3" is done without a model call. Default off |
| `COMIC_IDENTITY_NOTICES` | `comic/qcNotice.ts` | ⭕ | — | `1`: the page check also says when a character does not look like themselves. Default off |
| `COMIC_AUTO_PANELIZE` | `comic/panelize/server.ts` | ⭕ | — | `1`: a new page is split into panels by itself. Default off |
| `COMIC_LAYOUT_GUIDE` | `comic/panelize/wireframe.ts` | ⭕ | — | A drawing request carries a small map of the panels. Default off |
| `COMIC_CONSISTENCY_ANCHORS` | `shared/comic/anchors.ts` | ⭕ | 💸 | More reference pictures for places, props and style: `all`, or some of `places,props,styleKey,sheetV2`. Default none |
| `COMIC_LAB_AB_BUDGET_USD` | `comic/models/lab.ts` | ⭕ | 💸 | Budget for the Model Lab's comparison drawings, held to a fixed ceiling. Unset: they cannot run |
| `COMIC_SAFETY_ENABLED` / `COMIC_SAFETY_CLASSIFIER` | `config.ts` | ⭕ | 💸 | The PG-13 checks, and their model step (`off` leaves the word rules only). Both on by default |
| `COMIC_TEXT_CONCURRENCY` / `COMIC_IMAGE_CONCURRENCY` | `config.ts` | ⭕ | 💸 | Text and picture calls at the same time for the whole server. Defaults 12 and 6 |
| `COMIC_OG_FONT_DIR` | `comic/publication/ogImage.ts` | ⭕ | — | Another folder to look for the fonts of share pictures |
| `COMIC_REPORT_SALT` / `SHARE_VIEW_SALT` | `routes/comicSafety.ts`, `api-proxy/src/shareViewSalt.ts` | ⭕ 🔐 | — | 32 or more random characters. The first separates two reports of one comic; the second counts views of a shared comic without keeping an address, and stands in for the first. Without the second no views are counted |

## Comic Studio: library and admin image spend (Program 3 ST-A, ST-4)

Server only. `server/src/comic/library/adminSpend.ts` reads its two per call, at a Build / Regenerate click or a Model
Lab run (nothing is checked on page load or on a timer); `COMIC_LIBRARY_PRESET_BOARD` is a staged flag read per person
with the studio caps (`shared/comic/capabilities.ts`, STY-5). Admin
image spend is the Library builds and the Model Lab. The rules are in `docs/features/comic-library.md`.

| Var | Consumer | Req? | Cost | Notes |
|---|---|---|---|---|
| `COMIC_ADMIN_SPEND_KEY` | `comic/library/adminSpend.ts` | ⭕ | 💸 | Unset/any other value = `modeltest`; `platform` (any case, trimmed) = escape hatch onto DREAMSTREAMSTUDIO_ALL (OpenRouter only). A run is pinned to this setting, not to the key's value: a run started on one setting refuses to step after a flip. |
| `COMIC_LIBRARY_MONTHLY_CAP_USD` | `comic/library/adminSpend.ts`, enforced by `comic/library/runner.ts` (startRun) | ⭕ | 💸 | Default 20; refuses a build when this UTC month's library_runs.spent_usd + its budget would pass it; 0 stops all builds. |
| `COMIC_LIBRARY_PRESET_BOARD` | `caps.presetBoard` (`shared/comic/capabilities.ts` `presetBoardCapsFromEnv`, read per person with the caps; applied by `comic/actions/library.ts` runUsePreset, `docs/features/style-from-drawings.md` § A preset look's sample picture) | ⭕ | — | Staged, parsed by `parseFlagStage`: `off` (code default, `PRESET_BOARD_FLAG_DEFAULT`), `admins` or `all`; a bare `true` means `admins`. When it allows the person, "Use this look" on one of the six preset looks with sample art also adds that look's published preview to this comic's Style as one inspiration sample (a STYLE SOURCE, provenance `preset`, in the comic's own ref lane), with the preset's words still leading; never the board, and skipped when the person's own drawings are in Style. Off: the preset's words only, as before. Free (a copy of a picture the app already holds; no model call). **Production: `admins`** (a `vars` entry in `api-proxy/wrangler.jsonc`, owner decision #22). Kill switch: set `off` in `wrangler.jsonc` and redeploy the API Worker; a preview already added stays a plain inspiration picture the person can remove |

## Admin cost centre (optional live Cloudflare usage)

| Var | Consumer | Req? | Cost | Notes |
|---|---|---|---|---|
| `CF_ANALYTICS_API_TOKEN` | `services/costCentre.ts`, `streamCosts.ts`, `securitySignals.ts` → `GET /api/admin/costs` | ⭕ 🔐 | — | **Read-only** token with *Account › Account Analytics › Read*. Queries the GraphQL Analytics API (Workers invocations per script, R2 storage; Durable Object requests, duration, rows written and storage; TURN) and Analytics Engine SQL (`stream_usage`: usage points, activity marks, the live Worker's signals; `csp_reports`: CSP violation counts). Never logged or returned to the client. Unset ⇒ Admin → Costs shows a setup card; all Supabase-based figures still work. Also a GitHub repository secret for `stream-cost-watch.yml` |
| `CLOUDFLARE_ACCOUNT_ID` | `services/costCentre.ts` | ⭕ | — | The account tag for the analytics query; both vars must be set (as `dreamstream-api` Worker secrets or D1 `backend_env` rows) |
| `STREAM_DO_NAMESPACES` | `services/streamCosts.ts` (Admin → Costs → Stream Studio) | ⭕ | — | Non-secret. `MonitorRoom=<id>,EventRoom=<id>,UserLine=<id>,CallRoom=<id>` (32-hex Durable Object namespace ids) — splits measured DO requests / rows / GB-s by room and gives exact per-nursery-day KPIs. Unset ⇒ DO figures are account-wide (labelled so). The same token above also reads the `stream_usage` Analytics Engine dataset. Also a GitHub Actions *variable* for `stream-cost-watch.yml` |
| `STREAM_PHASE0_SHIPPED` | `services/streamCosts.ts` | ⭕ | — | `1` once ADR 0006 Phase 0 ships (Wave 2 deployed): applies the per-nursery-day budget alerts — ≤ 1,800 rows (`write_diet`) and ≤ 2,600 DO invocations as Cloudflare counts them ≈ 1,000 billed requests (`request_diet`), both on the 7-day median. Also a GitHub Actions *variable* for `stream-cost-watch.yml` |
| `CSP_REPORTS_DATASET` | `services/securitySignals.ts` (Admin → Costs → Security) | ⭕ | — | Non-secret. The Analytics Engine dataset the Pages binding `CSP_REPORTS` writes to; default `csp_reports`. Set only if the binding uses another name (a plain identifier; anything else falls back to the default) |
| `CLOUDFLARE_API_TOKEN` / `RAILWAY_API_TOKEN` | `services/systemDashboard.ts` | ⭕ 🔐 | — | Only whether they are set is shown, as "connected", on the admin page. No request is made with them |

## Live / email workers (set on the workers, mirrored on backend)

| Var | Consumer | Req? | Cost | Notes |
|---|---|---|---|---|
| `EMAIL_WORKER_URL` / `EMAIL_HMAC_SECRET` / `EMAIL_PUBLIC_BASE_URL` | backend → email-worker | ⭕ 🔐 | — | |
| `EMAIL_MAX_PER_DAY` / `EMAIL_MAX_PER_MONTH` | `config.ts` | ⭕ | 💸 | Mails the server sends at most. Defaults 200 and 2,500, under the plan's 3,000 a month |
| `EMAIL_REQUEST_TIMEOUT_MS` / `NEWSLETTER_CONFIRM_TTL_HOURS` | `config.ts` | ⭕ | — | Time limit of one send (15 seconds), and how long a confirmation link works (168 hours; 0 = for ever) |
| `EMAIL_ACKNOWLEDGEMENTS` / `EMAIL_OPEN_SIGNALS` | `routes/email.ts`, `services/mailer.ts` | ⭕ | — | An optional "I have read this" link (on by default) and the count of first opens (off by default) |
| `PRODUCT_UPDATE_TRANSPORT` / `POSTMARK_BROADCAST_SERVER_TOKEN` / `POSTMARK_BROADCAST_STREAM` / `POSTMARK_BROADCAST_FROM` | `services/postmarkBroadcast.ts` | ⭕ 🔐 | 💸 | Product updates through Postmark: only with `postmark` and all three values |
| `COMPANY_NAME` / `COMPANY_ADDRESS` / `SUPPORT_EMAIL` / `LOGO_URL` | `services/postmarkBroadcast.ts`, `email-worker` | ⭕ | — | What stands at the foot and head of a mail |
| `SECURITY_HOOK_SECRET` (email Worker) | `email-worker` `POST /security` | ⭕ 🔐 | — | New-sign-in alerts from the Supabase access-token hook (`x-ds-signature`, ±5 min). The same value is the Supabase Vault secret `SECURITY_HOOK_SECRET` and the live Worker secret of that name; `old\|new` while rotating. Unset ⇒ `/security` answers 503 and no alert is sent (sign-ins are unaffected). Runbook §1 |
| `SECURE_ACCOUNT_PAGE` (email Worker var) | `email-worker` sign-in alert template | ⭕ | — | `on` ⇒ the alert carries the one-time "Not you? Secure my account" button (`/live#/secure/<token>`); anything else ⇒ it points to Settings → Security. Set in `email-worker/wrangler.jsonc` when the `#/secure` page ships (ADR 0006 WS-5) |
| `AUTH_LINK_ORIGINS` | `services/authEmailLinks.ts` (backend auth emails) | ⭕ | — | Comma-separated **exact** origins auth-email links may point at besides `APP_PUBLIC_URL` (e.g. `http://localhost:3000,http://localhost:7000` for local dev). Default empty. Never wildcards — see `docs/email/SETUP.md`. The admin Email Console preview and Postmark product updates also accept them as link origins (`services/emailLinkOrigins.ts`); for mail sent through the email Worker, the same origins go in its `EMAIL_LINK_ORIGINS` |
| `EMAIL_LINK_ORIGINS` (email Worker var) | `email-worker` `POST /send` (`shared/email/links.ts`) | ⭕ | — | Comma-separated **exact** origins links in `/send` mail may open besides the Worker's `APP_URL`, its receipt origin (`EMAIL_RECEIPT_ORIGIN`, else `APP_URL`) and the product hosts (suite, comics, stream). Any other link param is left out of the message. Default blank; a local backend whose `AUTH_LINK_ORIGINS` names `http://localhost:…` needs the same origins here for its sign-in links. Set in `email-worker/wrangler.jsonc` (`wrangler deploy` replaces dashboard vars) |
| *(not an env var)* `STREAM_HOST_ON` | `shared/streamHost.ts` — Pages middleware, both apps, backend, email Worker | — | — | **Code constant on purpose** (one switch shipped in one push to every consumer). Moves Stream Studio to `https://stream.dreamstreamstudio.ai`; Stream Studio links in auth emails, the sign-in handoff (`POST /api/auth/handoff`) and the apex `/live*` 301 follow it. See `INFRA_MAP.md` §2a. |
| `VITE_LIVE_WORKER_URL` | frontend (Stream Studio) | ⭕ | — | |
| `SECURITY_HOOK_SECRET` | `services/liveKick.ts` (backend → live Worker) | ⭕ 🔐 | — | The same secret the database (Vault) and the email Worker share; `old\|new` while rotating (the newest signs). "Not you? Secure my account" signs its server-side kick with it (`POST /live-api/x/user/<uid>/kick`) — the account's own tokens are dead by then. Unset: the account is still secured, and the page says open monitors may stay connected. D1 `backend_env` row or a `dreamstream-api` secret, never `wrangler.jsonc` |
| `LIVE_API_ORIGIN` | `services/liveKick.ts` | ⭕ | — | Where the live Worker's `/live-api` is served. Default `https://dreamstreamstudio.ai`; only `https://` (or localhost for dev) is accepted |
| `VENTURES_ENABLED` / `VENTURES_KILL` / `VENTURES_PILOT_INLINE` / `VENTURES_INTAKE_TIMEOUT_MS` / `VENTURES_MAX_CONCURRENT_TICKS` / `VENTURES_WORKER_CONCURRENCY` / `VENTURES_TICK_INTERVAL_MS` / `VENTURES_QUEUE_PREFIX` / `VENTURES_DEFAULT_USD_PER_DAY` / `VENTURES_DEFAULT_USD_TOTAL` | autopilot | ⭕ | 💸 (Redis, only for `ventures:worker`) | `false` in `wrangler.jsonc` (admins still get in); `VENTURES_PILOT_INLINE=false`. Build stage retired (ADR 0005). `VENTURES_INTAKE_TIMEOUT_MS` (default 120000) bounds the intake model call. The ticks, the queue and the default budgets (5 a day, 50 in all) matter only to `ventures:worker` |

### Retired: remove wherever still set

Code Studio's went with ADR 0005 on 2026-10-22, the others with the sources that used them.

| Var | Where it may still live | Notes |
|---|---|---|
| `GOOGLE_CSE_KEY` / `GOOGLE_CSE_CX` | backend env | No longer read: that search service closes on 2027-01-01 |
| `AMADEUS_CLIENT_ID` / `AMADEUS_CLIENT_SECRET` | backend env | No longer read: the service for flight fares closed |
| `PLATFORM_MONTHLY_ALLOWANCE_USD` | backend env | No longer read. `PLATFORM_ALLOWANCE_DEFAULT_USD` and the budgets of the persons replaced it |
| `STUDIO_WORKER_URL` | was a var in `api-proxy/wrangler.jsonc` (removed) | Backend → `dreamstream-studio` Worker |
| `STUDIO_HMAC_SECRET` | `dreamstream-studio` Worker secret + D1 `backend_env` row | Delete both |
| `STUDIO_MAX_CONCURRENT_PER_USER` / `STUDIO_DAILY_BUILD_MINUTES` / `STUDIO_REQUEST_TIMEOUT_MS` / `STUDIO_COST_PER_AWAKE_SEC` | backend env, if ever set | No longer read |
| `VENTURES_BUILD_COST_ESTIMATE_USD` | backend env, if ever set | No longer read (no build stage) |
| `VITE_STUDIO_LIVE_ENABLED` / `VITE_LEGACY_STUDIO_ENABLED` | Cloudflare Pages env, if set | No longer read |

The `STUDIO_*_MCP_URL`, `STUDIO_VIDEO_RENDER_URL` and `NANGO_*` vars are **not** retired: they wire
the chat agent-tool sidecars (`deploy/studio-tools/`) and keep their names.

## Proxy / live-worker settings (Worker-only, never reach the backend)

| Var | Worker | Req? | Cost | Notes |
|---|---|---|---|---|
| `BACKEND_TARGET` | dreamstream-api | ⭕ | — | `container` (default) or `origin` (proxy to `BACKEND_ORIGIN`) |
| `BACKEND_ORIGIN` | dreamstream-api | ⭕ | — | Dormant Railway origin, used only when `BACKEND_TARGET=origin` |
| `PUBLIC_COMIC_RL` (binding) | dreamstream-api | ⭕ | — | Workers Rate Limiting (`ratelimits` in `api-proxy/wrangler.jsonc`, 120 per 60 s per key) for the public comic edge routes, keyed per address: the payload (`payload:<ip>`), oEmbed (`oembed:<ip>`) and, from S2b (DS-R2), GET\|HEAD `/api/comic/public/discover[/shelves]` (`discover:<ip>`). Discover also keeps a 200 in the Cache API (`caches.default`) for 30 s. No new env var or binding. Every check fails open |
| `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` | dreamstream-live | ✅ | — | Member checks for creating events + every baby-monitor socket (RPCs run as the caller's JWT) |
| `TURN_KEY_ID` / `TURN_KEY_API_TOKEN` | dreamstream-live | ⭕ 🔐 | 💸 (Cloudflare TURN: $0.05/GB on what Cloudflare sends to the relaying device, after 1 TB/mo free shared by the account) | **Set in production since 2026-10-22.** Relay for baby-monitor video, family/direct calls and Stream Studio guests on strict networks (carrier / symmetric NAT, blocked UDP); STUN-only without them, and those connections fail (with a clear reason). Guardrails (`live-worker/src/ice.ts`, costs doc §7 C6): a credential per room + person + payer (never shared), members ≤ 4 h, guests ≤ 2 h and never past their pass, refreshed by clients before expiry (`iceMs` → `{t:'ice'}` / `{t:'call_ice'}`), revoked when a guest or member is removed, a studio guest is kicked or a direct call ends; each tagged with Cloudflare's `customIdentifier` (`n-`/`a-`/`e-` + HMAC of the nursery / caller account / event) so TURN analytics attribute every byte. Relayed video is capped (calls 700/450 kbps, studio 700/600 kbps/1 Mbps, monitor 650 kbps). Check: a monitor hello / `call_joined` lists `turn.cloudflare.com` plus an `iceMs`; `wrangler tail` shows one `turn_mint` line per credential (tag, scope, ttl — no ids); a `?relay=1` call connects. **Owner:** set a Cloudflare account budget alert at **$10/month** (Billing → budget alerts) as the backstop |
| `TURN_TAG_SALT` | dreamstream-live | ⭕ 🔐 | — | Optional secret that keys the TURN `customIdentifier` HMAC. Unset: the TURN API token keys it (still non-reversible). Set it before Phase A's per-identifier analytics so tags stay stable if the API token is rotated (a new salt or token changes every tag) |
| `STREAM_USAGE` (binding) | dreamstream-live | ⭕ | — (10M points/mo included) | Workers Analytics Engine dataset `stream_usage` (`wrangler.jsonc` `analytics_engine_datasets`): ≤ 1 usage point per room per hour (`src/usageMeter.ts`), plus the privacy-safe signal counts (`src/signals.ts`: a name, a surface word and a count; ≤ 1 point per minute per isolate per signal; ADR 0006 WS-8). Optional in code — absent ⇒ no points, the rooms' monthly `use:YYYY-MM` rows still count. Read by Admin → Costs (Stream Studio and Security) and the daily `stream-cost-watch` job |
| `CSP_REPORTS` (binding, **Pages**) | Pages Functions `functions/csp-report.ts` | ⭕ | — | Analytics Engine dataset (default name `csp_reports`) for CSP violation counts — by app, directive and blocked origin, never a URL. Added by the owner in the Pages project's Bindings (owner checklist §6c). Absent ⇒ counts only in bounded log lines |
| `ALLOWED_ORIGINS` | dreamstream-live | ✅ | — | CORS allow-list (includes `https://stream.dreamstreamstudio.ai`, Stream Studio's own host); from ADR 0006 WS-7 also the WebSocket `Origin` allowlist (an upgrade with no `Origin` — a native app — is allowed) |
| `DEVICE_TOKEN_JWK` | dreamstream-live | ⭕ 🔐 | — | P-256 private JWK from `scripts/ops/genDeviceTokenKey.mjs` (`{"keys":[new, old]}` while rotating): device grants (30 days) and 10-minute device access tokens with `DS-Proof` (watches, native apps; `src/auth/deviceToken.ts`). Unset ⇒ device enrolment answers 501 |
| `ACT_TOKEN_KEY` | dreamstream-live | ⭕ 🔐 | — | 32+ characters: single-use "I'm on it" tokens in web pushes (`src/auth/actToken.ts`, 30 min). Unset ⇒ pushes offer no action. One key, no overlap: rotating breaks the last 30 minutes' actions |
| `SECURITY_HOOK_SECRET` (live Worker) | dreamstream-live | ⭕ 🔐 | — | Same value as the email Worker's: verifies `/x/user/:uid/notify` (the new-device push mirror, ADR 0006 WS-7/WS-10) |
| `OPS_KEY` | dreamstream-live | ⭕ 🔐 | — | 16+ characters: `POST /api/ops/apns-probe` (`x-ops-key`). Unset ⇒ the route refuses everything |
| `APNS_KEY_P8` / `APNS_KEY_ID` / `APNS_TEAM_ID` / `APNS_BUNDLE` / `FCM_SA_JSON` | dreamstream-live | ⭕ 🔐 | — (APNs and FCM are free) | Native push (`src/push/*`, Phase 1). Unset ⇒ native kinds make no request (the router is dormant) |
| `PUSH_IOS_VIA` / `PUSH_CRITICAL_ALERTS` / `PUSH_LA_SEALED` / `PUSH_VOIP` | dreamstream-live (vars) | ⭕ | — | Non-secret switches (`src/push/router.ts`): `PUSH_IOS_VIA=fcm` if the APNs HTTP/2 probe fails; the others `1` only once Critical Alerts are granted, sealed Live Activity state is proven, and VoIP push ships (Phase 1.1) |
| `RL_WS` / `RL_GUEST` / `RL_GUEST_NID` / `RL_EVENT` (bindings) | dreamstream-live | ⭕ | — | Workers Rate Limiting (`ratelimits` in `wrangler.jsonc`, ADR 0006 WS-7): 60 upgrades/60 s per address, 10 share-link joins/60 s per address, 30 per nursery, 10 events/60 s per account. Every check fails open. Runbook §3 |

**Supabase-side configuration (not env vars, but set by the owner — `server/sql/live_security_v2.sql`):**
Vault secret `SECURITY_HOOK_SECRET`; `public.live_private_config` row `security_hook_url` =
`https://dreamstream-email.akhieleshsrirangam.workers.dev/security`; the *Customize Access Token
(JWT) Claims* hook → `public.live_access_token_hook`. Owner checklist §4.

---

## Private Comic artwork backup

| Binding or configuration | Location | Purpose |
|---|---|---|
| `BACKUP_TOKEN` | Private artwork Worker secret | Authenticates a read of the approved source buckets. The Edge Function stores its SHA-256 digest. |
| `SOURCE_ANON_KEY` | Public project key in the artwork Worker configuration | Supplies the project JWT required by the Supabase Edge gateway. |
| `BACKUP` and `TASKS` | Artwork Worker R2 and Queue bindings | Store versioned image bytes and schedule bounded copy batches. R2 capacity, operations, queues and source egress may incur charges. |
| `SUPABASE_SERVICE_ROLE_KEY` | Built-in Edge Function secret in Supabase | Signs ten-minute artwork reads for the authenticated backup Worker. |

See the [artwork recovery procedure](../production/comic-artwork-backups.md).
