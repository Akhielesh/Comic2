// Modular tool registry for the agentic chat loop.
//
// Every capability the chat agent can use — DuckDuckGo today, custom MCP servers
// tomorrow — is a `ChatTool` registered here. The chat loop only ever sees this
// uniform interface, so adding a connector never touches the loop or the routes.

import type { ToolSpec } from '../providers/types.js';
import { type ImageResult } from './duckduckgo.js';
import { makeCheckVideoTool } from './checkVideo.js';
import { makeVideoSearchTool } from './videoSearch.js';
import { makeOfficialPageTool } from './officialPage.js';
import { webSearch } from './search.js';
import { isRecency } from './searchRank.js';
import { imageSearch } from './imageSearch.js';
import { readArticle, isFetchableUrl } from './readArticle.js';
import { blocksAsText, cannotReadNote } from './readNotes.js';
import { failureReason, hostOf } from './http.js';
import { canonicalUrl, copyWords } from '../../../../shared/citations.js';
import { isHostBlocked, noteHostRefusal, getCachedPage, setCachedPage } from './readCache.js';
import { PLAN_IDS } from '../../../../shared/weather/plans.js';
import { weatherCard } from './weatherCard.js';
import { MAX_MAP_PLACES, placeMarkers } from './maps.js';
import { getDirections } from './directions.js';
import { fetchNews, newsAsText } from './news.js';
import { getStockQuote, quoteUnavailable } from './stocks.js';
import { stampText } from './stamp.js';
import { ORIGIN_PARAMS, originOf } from './origin.js';
import { placeLine, searchPlaces } from './placeSearch.js';
import { dietsFrom } from '../../lib/travel/diet.js';
import { learningPathTool } from './learningPath.js';
import { makePlanTripTool } from './travel.js';
import { makeLiveBoardTool, LIVE_BOARD_TOOL_NAME } from './liveBoard.js';
import type { ChatTool, ToolExecResult, ToolContext } from './types.js';
// Free-API tool packs (see services/toolCatalog metadata). Each is a list of
// keyless (or key-optional) public-API ChatTools grouped by domain.
import { KNOWLEDGE_TOOLS } from './knowledge.js';
import { FINANCE2_TOOLS } from './finance2.js';
import { GEO_TOOLS } from './geo.js';
import { SPACE_TOOLS } from './space.js';
import { CULTURE_TOOLS } from './culture.js';
import { COOK_TOOL_NAMES, isCookTool, makeCookTool } from './cookAlong.js';
import { DEV_TOOLS } from './dev.js';
import { SCREEN_TOOLS } from './screen.js';
import { SPORTS_TOOLS } from './sports.js';
import { TRANSIT_TOOLS } from './departures.js';
import { FINANCE_TERMINAL_TOOLS } from './financeTerminal.js';
import { NANGO_TOOLS } from './nango.js';
import { CONNECTOR_TOOL_NAMES, buildConnectorTool } from './connectors.js';
import { VIDEO_TOOLS } from './videoRender.js';
import { LIVE_TEMPLATE_TOOLS } from './liveTemplateTool.js';
import { MARKET_WIDGET_TOOLS } from './marketWidgets.js';
import { MACRO_WIDGET_TOOLS } from './macroData.js';
import { MARKET_INTEL_TOOLS } from './marketIntel.js';
import { FILING_TOOLS } from './filings.js';
import { makeRecallTool } from './recalls.js';
import { makeSkyTool } from './skyTonight.js';
import { makeCarTool } from './cars.js';
import { makeGameDealsTool } from './gameDeals.js';
import { makeRentOrBuyTool } from './rentOrBuy.js';
import { makeMedicineTool } from './medicineLeaflet.js';
import { makeEvidenceTool } from './evidence.js';
import { makeFindProductsTool } from './products.js';
import { BOOK_TOOLS, makeSearchBooksTool } from './books.js';
import { TRAVEL_WIDGET_TOOLS } from './travelWidgets.js';
import { FLIGHT_TOOLS } from './flights.js';
import { PRODUCTIVITY_TOOLS } from './productivity.js';
import { codeExerciseTool, flashcardsTool, quizTool, sqlExerciseTool } from './practice.js';
import { REFRESHABLE_TOOLS, type ChatArtifact, type ImageResultsArtifact } from '../../../../apiTypes.js';
import { currentAccountId } from '../../lib/accountContext.js';
import { generativeUiTool, renderReactTool } from './generativeUi.js';
import { convertDataTool } from './convertData.js';
import { analyzeDataTool } from './analyzeData.js';
import { transformDataTool } from './transformData.js';
import { convertImageTool } from './convertImage.js';
import { makeRunPythonTool, runPythonTool } from './runPython.js';
import { PLATFORM_CHAT_TOOL_NAMES, buildPlatformChatTool, isPlatformChatToolName } from './platformTools.js';
import { buildComicStatusTool, startComicIdeaTool } from './comicLink.js';
import { design3DTool, makeDesign3DTool } from './design3d.js';
import { DESIGN3D_TOOL_NAME } from '../../../../shared/design3d/spec.js';
import { parseFlagStage, type FlagStage } from '../../../../shared/comic/capabilities.js';

export type { ChatTool, ToolExecResult, ToolContext } from './types.js';

// build_3d_design has a switch (docs/infrastructure/ENV_MATRIX.md): CHAT_3D_DESIGN is a stage, off | admins | all,
// read per request with the house parser (a bare `on` means admins only). Unset = all. `off` holds here, so no
// path builds the tool; `admins` is decided by the chat route, which knows who is asking.
export const DESIGN3D_ENV = 'CHAT_3D_DESIGN';
export const DESIGN3D_FLAG_DEFAULT: FlagStage = 'all';

export const design3DStage = (env: Readonly<Record<string, string | undefined>> = process.env): FlagStage =>
  parseFlagStage(env?.[DESIGN3D_ENV], DESIGN3D_FLAG_DEFAULT);

// Derive Google-News-style region/language from the user's context: prefer an
// explicit country, else the country segment of the locale (e.g. "en-US" ⇒ US).
const regionLangFromCtx = (ctx?: ToolContext): { region?: string; lang?: string } => {
  const locale = ctx?.locale || '';
  const parts = locale.split('-');
  const lang = parts[0] || undefined;
  const region = ctx?.location?.country || (parts[1] ? parts[1].toUpperCase() : undefined);
  return { region, lang };
};

const webSearchTool: ChatTool = {
  name: 'web_search',
  description:
    'Search the live web for current, factual, or post-training information. Returns ranked results with titles, URLs, dates when known, and snippets. Use it whenever the user asks about recent events, specific facts, products, docs, or anything you are unsure about.',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'The search query: a few plain words, with the name, place or year that matters.' },
      recency: { type: 'string', enum: ['day', 'week', 'month', 'year'], description: 'Only pages this recent. Set it only when older ones would be wrong.' }
    },
    required: ['query']
  },
  execute: async (args, signal) => {
    const query = String(args?.query || '').trim();
    if (!query) return { content: 'No search query was provided.' };
    try {
      const recency = isRecency(args?.recency) ? args.recency : undefined;
      const { results, provider, status, referenceOnly, stale, asOf } = await (recency ? webSearch(query, signal, undefined, { recency }) : webSearch(query, signal));
      if (!results.length) {
        // Be HONEST about WHY there's nothing: a failed/blocked search ('error') is not
        // the same as a genuinely empty one ('empty'). Telling the model the difference
        // stops it from confidently answering from stale memory as if it had checked.
        const unavailable = status === 'error';
        return {
          // Be explicit so the model PIVOTS instead of re-querying web_search (which is
          // what produced the "8 empty searches then a fabricated TBD table" failure).
          content: unavailable
            ? `Live web search is currently UNAVAILABLE for "${query}" — every search provider failed or was blocked. This is an outage on our side, NOT evidence that nothing exists. Do NOT retry web_search this turn. Try the tool that fits the question directly: get_news for events, wiki_lookup for background, read_url for an official page whose address you know. If none fits, tell the user plainly that the web could not be searched right now and offer to look again. You may answer from your own knowledge ONLY with an explicit caveat that it is not from a live source and may be outdated; NEVER fabricate facts, prices, or specs, and never present a guess as verified.`
            : `No results were found for "${query}"${recency ? ` from the last ${recency}` : ''} from any available search provider. ${recency ? 'Search once more without recency. ' : 'Do NOT retry web_search with reworded variations — it will keep returning nothing. '}Instead: use a more specific tool if one fits (wiki_lookup for background/definitions, get_news for recent events), OR answer from your own knowledge while CLEARLY stating it is not from a live search and may be out of date. NEVER fabricate facts, prices, or specs, and never fill a table with "TBD"/placeholder values.`,
          failure: unavailable ? 'provider' : 'empty',
          notice: {
            level: unavailable ? 'error' : 'warn',
            message: unavailable ? `The web could not be searched for "${query}" just now. Try again in a few minutes.` : `Web search returned no results for "${query}".`
          }
        };
      }
      // The same page twice would shift the numbers: [3] must mean the third source the person sees.
      const seen = new Set<string>();
      const pages = results.filter((r) => {
        const page = canonicalUrl(r.url);
        return seen.has(page) ? false : Boolean(seen.add(page));
      });
      const content =
        (stale && asOf ? `No search service answers right now. These results were found earlier, on ${asOf.slice(0, 16).replace('T', ' ')} UTC: say so when you use them.\n\n` : '') +
        (referenceOnly ? 'No web search could run, so these are encyclopedia pages only. They may not hold anything recent: say so if the question is about now.\n\n' : '') +
        pages.map((r, i) => `[${i + 1}] ${r.title}\nURL: ${r.url}${r.date ? `\nDate: ${r.date}` : ''}\n${r.snippet}`).join('\n\n') +
        `\n\n(${pages.length} result${pages.length === 1 ? '' : 's'} via ${provider})`;
      const readAt = new Date().toISOString();
      return {
        content,
        citations: pages.map((r, i) => {
          const snippet = copyWords(r.snippet);
          return { url: r.url, title: r.title, n: i + 1, ...(r.date ? { publishedAt: r.date } : {}), ...(snippet ? { snippet, readAt } : {}) };
        })
      };
    } catch (err) {
      return {
        content: `Web search failed (${failureReason(err, signal)}). Say so; do not answer as if you had searched.`,
        failure: 'provider',
        notice: { level: 'error', message: 'The web could not be searched just now. Try again in a few minutes.' }
      };
    }
  }
};

/** The card for found pictures. `images` still goes out beside it: the Library and older apps read that list. */
export const imageResultsArtifact = (query: string, results: ImageResult[]): ChatArtifact => {
  const data: ImageResultsArtifact = {
    query,
    images: results.map((r) => ({
      url: r.url,
      thumbnail: r.thumbnail,
      title: r.title,
      source: r.pageUrl ? hostOf(r.pageUrl) : undefined,
      pageUrl: r.pageUrl,
      width: r.width,
      height: r.height,
      // Only what the source itself states.
      ...(r.license ? { license: r.license, licenseUrl: r.licenseUrl, author: r.author } : {})
    }))
  };
  return { type: 'image_results', data };
};

const imageSearchTool: ChatTool = {
  name: 'image_search',
  description:
    'Find images on the web. Use ONLY when the user explicitly wants to see images/pictures/photos of something. The pictures are shown to the user as a card with their sources, so do not repeat them as links or markdown images; keep your text brief. Set free_to_use when the pictures are for something the user makes, prints, publishes or sells: only pictures with a stated open licence are returned, with their author.',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'What to find images of.' },
      free_to_use: { type: 'boolean', description: 'Only pictures whose source states a licence that allows use.' }
    },
    required: ['query']
  },
  execute: async (args, signal) => {
    const query = String(args?.query || '').trim();
    if (!query) return { content: 'No image query was provided.' };
    try {
      const freeToUse = args?.free_to_use === true;
      const { results, status, asOf } = await imageSearch(query, signal, 12, { freeToUse });
      if (!results.length) {
        const down = status === 'error';
        return {
          content: down
            ? `The picture search did not answer for "${query}". That does not mean there are no pictures. Say so in one line and offer to look again.`
            : freeToUse
              ? `No pictures with a stated open licence were found for "${query}". Say so, and offer a search of the whole web (free_to_use false), where rights must be checked for each picture.`
              : `No images found for "${query}".`,
          failure: down ? 'provider' : 'empty',
          notice: down
            ? { level: 'error', message: 'The picture search did not answer just now. Try again in a few minutes.' }
            : { level: 'warn', message: `Image search returned no results for "${query}".` }
        };
      }
      const licensed = results.filter((r) => r.license).length;
      const content = `Found ${results.length} images for "${query}"${asOf ? ` (found earlier, on ${asOf.slice(0, 10)}; the search does not answer now)` : ''}:\n${results
        .map((r, i) => `[${i + 1}] ${r.title || 'image'} — ${r.url}${r.license ? ` (${r.license}${r.author ? `, by ${r.author}` : ''})` : ''}`)
        .join('\n')}\n${licensed === results.length ? 'Each picture shows its licence and author on the card; the terms differ, so tell the user to check them before use.' : 'A picture with no licence listed here may be protected: never say it is free to use.'}`;
      return { content, images: results, artifacts: [imageResultsArtifact(query, results)] };
    } catch (err) {
      return {
        content: `Image search failed (${failureReason(err, signal)}).`,
        failure: 'provider',
        notice: { level: 'error', message: 'The picture search did not answer just now. Try again in a few minutes.' }
      };
    }
  }
};

/** Why a place lookup threw: a place nobody knows is an empty answer, anything else is a source that did not answer. */
const placeFailure = (err: unknown): 'empty' | 'provider' =>
  /^(?:Couldn't find|I need a location)/.test((err as Error)?.message || '') ? 'empty' : 'provider';

const weatherTool: ChatTool = {
  name: 'get_weather',
  description:
    'Weather for one place or several: now, the next two days hour by hour, the next week, official warnings where they can be read (US, Norway), rain in the next hour (Nordic countries), what is usual for the week, and the best hours for something outside. Use whenever the user asks about weather, rain, wind, UV, what to wear or when to do something outdoors. Put places to compare in ONE call. Returns a weather card shown to the user: keep your text to a sentence or two that answers their question.',
  parameters: {
    type: 'object',
    properties: {
      location: { type: 'string', description: 'City or place name, e.g. "Tokyo" or "Austin, TX".' },
      also: { type: 'array', items: { type: 'string' }, maxItems: 4, description: 'Other places the user wants to compare with the first one (up to 4). They share one card and one scale.' },
      day: { type: 'string', description: 'The day the user asks about, YYYY-MM-DD, when it is not today. The card opens on it. A day past the forecast shows what is usual then.' },
      plan: { type: 'string', enum: PLAN_IDS, description: 'What they want to do outside, when they say it: walk, run, cycle, outside (eating or sitting outside), washing (drying laundry), photos, stars. The card then shows the hours that suit it and why.' }
    },
    required: ['location']
  },
  execute: async (args, signal) => {
    const location = String(args?.location || '').trim();
    if (!location) return { content: 'No location was provided.', failure: 'input' };
    try {
      const { artifact, content, sources } = await weatherCard(location, { also: args?.also, day: args?.day, plan: args?.plan }, signal);
      // CC BY 4.0 sources — surface the credit as a visible citation.
      return { content, artifacts: [{ type: 'weather', data: artifact }], citations: sources };
    } catch (err) {
      if (signal?.aborted) throw err;
      const failure = placeFailure(err);
      return {
        content:
          failure === 'empty'
            ? `No place called "${location}" was found. Ask which place they mean, or try again with the country. Do not give a forecast from memory.`
            : `${/^The place look-up/.test((err as Error)?.message || '') ? (err as Error).message : `The weather service did not answer (${failureReason(err, signal)})`}. Say so in one line. Do not give a forecast from memory.`,
        failure,
        notice: { level: 'warn', message: failure === 'empty' ? `No place called "${location}" was found.` : 'The weather service did not answer just now. Try again in a moment.' }
      };
    }
  }
};

// Great-circle distance (km) between two lat/lng points — used to decide whether a
// leg is a short hop (straight line) or a flight-scale hop (drawn as a curved arc).
const legKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
};

const mapTool: ChatTool = {
  name: 'show_map',
  description:
    'Show an interactive map. Use whenever the user asks about a location, place, directions/route between places, "where is…", or wants to see somewhere on a map. Pass the place names; they are geocoded and shown as markers (in order) in a side panel. Set route:true to connect them in order — long, flight-scale legs render as curved arcs automatically. Keep your text brief and let the map carry it.',
  parameters: {
    type: 'object',
    properties: {
      places: {
        type: 'array',
        items: { type: 'string' },
        description: 'Place names / addresses to show, in order (e.g. ["Eiffel Tower", "Louvre"]).'
      },
      title: { type: 'string', description: 'Optional title for the map.' },
      route: { type: 'boolean', description: 'Set true to draw a path connecting the places in order.' }
    },
    required: ['places']
  },
  execute: async (args, signal) => {
    const places = Array.isArray(args?.places) ? (args.places as unknown[]).map((p) => String(p)).filter(Boolean) : [];
    if (!places.length) return { content: 'No places were provided for the map.', failure: 'input' };
    try {
      const { markers, missing, unasked, tooMany, reason } = await placeMarkers(places, signal);
      if (!markers.length) {
        return unasked.length
          ? {
              content: `The place look-up did not answer (${reason}), so nothing is known about: ${unasked.join(', ')}. Say so in one line; it does not mean the places do not exist.`,
              failure: 'provider',
              notice: { level: 'warn', message: 'The place search did not answer just now. Try again in a moment.' }
            }
          : { content: `Couldn't locate any of: ${missing.join(', ')}. Try fuller names with the city or country.`, failure: 'empty' };
      }
      const left = [
        missing.length ? ` Not on it, because they could not be found: ${missing.join(', ')}. Say so.` : '',
        unasked.length ? ` Not on it, because the place look-up did not answer for them (this does not mean they do not exist): ${unasked.join(', ')}. Say so.` : '',
        tooMany.length ? ` A map takes ${MAX_MAP_PLACES} places; not on it: ${tooMany.join(', ')}. Say so.` : ''
      ].join('');
      // Connect the stops as per-leg segments so a flight-scale hop (> ~600 km) bows
      // into a dashed curved arc while short legs stay straight — one polished route
      // instead of a single straight line cutting across the globe.
      const segments =
        args?.route && markers.length > 1
          ? markers.slice(1).map((m, i) => {
              const a = markers[i];
              const longHop = legKm(a, m) > 600;
              return { points: [{ lat: a.lat, lng: a.lng }, { lat: m.lat, lng: m.lng }], arc: longHop, dashed: longHop };
            })
          : undefined;
      const content = `Showing a map with ${markers.length} location(s): ${markers.map((m) => m.label).join(', ')}. The interactive map is shown to the user.${left}`;
      return {
        content,
        artifacts: [{ type: 'map', data: { title: typeof args?.title === 'string' ? args.title : undefined, markers, segments } }]
      };
    } catch (err) {
      if (signal?.aborted) throw err;
      return { content: `The map lookup did not answer (${failureReason(err, signal)}). Say so in one line.`, failure: 'provider' };
    }
  }
};

const directionsTool: ChatTool = {
  name: 'get_directions',
  description:
    'Get real DIRECTIONS between two places — driving, walking and cycling routes with live ETAs, distances and route alternatives (OSRM), rendered as an interactive map card with a transport-mode toggle (Google-Maps-style). Use whenever the user asks how to get somewhere, travel time between places, or "directions from X to Y". For transit the card deep-links to Google Maps.',
  parameters: {
    type: 'object',
    properties: {
      from: { type: 'string', description: 'Start place/address, e.g. "Lincoln Memorial" or "123 Main St, Fairfax VA".' },
      to: { type: 'string', description: 'Destination place/address.' },
      mode: { type: 'string', enum: ['drive', 'walk', 'bike'], description: 'Preferred mode to preselect (all are fetched).' }
    },
    required: ['from', 'to']
  },
  execute: async (args, signal) => {
    const from = String(args?.from || '').trim();
    const to = String(args?.to || '').trim();
    if (!from || !to) return { content: 'Both a start ("from") and a destination ("to") are needed for directions.', failure: 'input' };
    try {
      const mode = args?.mode === 'walk' || args?.mode === 'bike' || args?.mode === 'drive' ? args.mode : undefined;
      const data = await getDirections({ from, to, mode }, signal);
      const best = data.modes.find((m) => m.mode === (data.defaultMode ?? m.mode)) ?? data.modes[0];
      const r = best?.routes[0];
      const content = r
        ? `Directions ${data.origin.label} → ${data.destination.label}: ${best.mode} ${r.durationMin} min · ${r.distanceKm} km${r.summary ? ` (${r.summary})` : ''}. An interactive route card with drive/walk/bike toggles is shown — describe the best option briefly, don't repeat every number.`
        : `Directions ${data.origin.label} → ${data.destination.label} are shown on an interactive route card.`;
      return {
        content,
        artifacts: [{ type: 'directions', data }],
        citations: [{ url: 'https://routing.openstreetmap.de/about.html', title: 'FOSSGIS OSRM routing (OpenStreetMap)' }]
      };
    } catch (err) {
      return {
        content: `Directions lookup failed: ${(err as Error)?.message || 'unknown error'}. Say so in one line; do not estimate a route or a time from memory.`,
        failure: placeFailure(err),
        notice: { level: 'error', message: 'The route could not be looked up just now.' }
      };
    }
  }
};

// News is context-aware (region/language default from the user's locale), so it's
// built per-request via a factory rather than held as a static singleton.
const makeNewsTool = (ctx?: ToolContext): ChatTool => ({
  name: 'get_news',
  description:
    'Get the latest news headlines from real news outlets, grouped by story. Use this — NOT web_search — whenever the user asks for news, headlines, "latest", "what\'s happening", or news on a topic/place. Provide a `query` for a topic ("Apple Vision Pro", "Bitcoin") OR a `topic` section for general feeds. Returns a news card with sourced, dated headlines shown to the user; summarize the top items briefly and cite them.',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Topic/keywords to search news for. Omit for general/top headlines.'
      },
      topic: {
        type: 'string',
        enum: ['top', 'world', 'business', 'technology', 'entertainment', 'sports', 'science', 'health', 'politics'],
        description: 'A general news section when there is no specific query.'
      }
    }
  },
  execute: async (args, signal) => {
    const query = typeof args?.query === 'string' ? args.query.trim() : '';
    const topic = typeof args?.topic === 'string' ? args.topic.trim() : '';
    const { region, lang } = regionLangFromCtx(ctx);
    try {
      const data = await fetchNews({ query, topic, region, lang }, signal, 12, { web: true });
      if (!data.items.length) {
        return {
          content: `No news found for "${query || topic || 'top headlines'}".`,
          failure: 'empty',
          notice: { level: 'warn', message: `No news results for "${query || topic || 'top headlines'}".` }
        };
      }
      const label = query || (topic ? `${topic} news` : 'top headlines');
      const content = newsAsText(data, `${label}${region ? ` (${region})` : ''}`);
      return {
        content,
        // The link is a news redirect: the outlet is named here, or a source would read "news.google.com".
        citations: data.items.map((n) => {
          const snippet = copyWords(n.snippet);
          const site = n.sourceDomain ?? n.source;
          return {
            url: n.url,
            title: n.title,
            ...(site ? { site } : {}),
            ...(n.publishedAt ? { publishedAt: n.publishedAt } : {}),
            ...(snippet ? { snippet, readAt: new Date().toISOString() } : {})
          };
        }),
        artifacts: [{ type: 'news_results', data }]
      };
    } catch (err) {
      return {
        content: `News lookup failed: ${(err as Error)?.message || 'unknown error'}. Say so in one line and offer to try again; do not give headlines from memory.`,
        failure: 'provider',
        notice: { level: 'error', message: 'Live news is unavailable right now.' }
      };
    }
  }
});

const stockTool: ChatTool = {
  name: 'get_stock',
  description:
    'Get a live market quote for almost ANY asset — stocks, ETFs, indices, commodities (gold, oil, silver, copper, natural gas…), FX pairs and crypto. Pass a ticker OR a plain name ("gold", "crude oil", "the S&P 500", "EURUSD", "bitcoin"). Returns a RICH interactive card — live price, an intraday→multi-year range timeline, 52-week range, key stats, related peers and recent headlines. Use it for ANY "price of X / how is X doing / X trend" question, across asset classes (the same card explains metals, oil, indices and FX, not just stocks). The card carries the numbers, so add a short insightful read (range position, momentum, what is driving it), not a restatement. For comparisons or baskets, call this ONCE PER ASSET in the SAME turn — the cards then lay out side by side in a grid.',
  parameters: {
    type: 'object',
    properties: {
      symbol: { type: 'string', description: 'Ticker or asset name, e.g. "AAPL", "^GSPC", "gold", "crude oil", "EURUSD", "BTC-USD".' }
    },
    required: ['symbol']
  },
  execute: async (args, signal) => {
    const symbol = String(args?.symbol || '').trim();
    if (!symbol) return { content: 'No ticker symbol was provided.' };
    try {
      const q = await getStockQuote(symbol, signal);
      const pct = (n?: number) => (typeof n === 'number' ? `${n >= 0 ? '+' : ''}${n.toFixed(2)}%` : '—');
      const big = (n?: number) =>
        typeof n !== 'number' ? undefined : n >= 1e12 ? `${(n / 1e12).toFixed(2)}T` : n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : String(n);
      const s = q.stats;
      // 52-week position as a 0–100% band, so the model can comment on where it sits.
      const pos52 =
        s && typeof s.week52Low === 'number' && typeof s.week52High === 'number' && s.week52High > s.week52Low
          ? Math.round(((q.price - s.week52Low) / (s.week52High - s.week52Low)) * 100)
          : undefined;
      const facts = [
        `${q.name || q.symbol} (${q.symbol}${q.exchange ? `, ${q.exchange}` : ''}): ${q.price.toLocaleString('en-US', Math.abs(q.price) >= 1 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 })}${q.currency ? ` ${q.currency}` : ''}, ${q.change === undefined ? 'change since the last close not known: do not state one' : `${q.change >= 0 ? '+' : ''}${q.change.toFixed(2)} (${pct(q.changePercent)}) since the last close`}.`,
        stampText(q.stamp),
        s?.week52Low != null && s?.week52High != null ? `52-week range ${s.week52Low.toFixed(2)}–${s.week52High.toFixed(2)}${pos52 != null ? ` (now ~${pos52}% of range)` : ''}.` : '',
        s?.marketCap != null ? `Market cap ${big(s.marketCap)}.` : '',
        s?.peRatio != null ? `P/E ${s.peRatio.toFixed(1)}.` : '',
        s?.dividendYield != null ? `Dividend yield ${s.dividendYield.toFixed(2)}%.` : '',
        q.volume != null ? `Volume ${big(q.volume)}.` : '',
        q.against?.length ? `The same day: ${q.against.map((a) => `${a.name} ${pct(a.changePercent)}`).join(', ')}.` : '',
        q.results?.next ? `Next results ${q.results.next.to ? `between ${q.results.next.date} and ${q.results.next.to}` : `on ${q.results.next.date}`}${q.results.next.estimated ? ' (expected, not confirmed)' : ''}.` : '',
        q.related?.length ? `Related: ${q.related.map((p) => `${p.symbol} ${pct(p.changePercent)}`).join(', ')}.` : '',
        q.headlines?.length ? `Recent headlines: ${q.headlines.slice(0, 3).map((h) => `"${h.title}"`).join('; ')}.` : ''
      ].filter(Boolean);
      const content = `${facts.join(' ')}\nA rich interactive quote card is shown to the user. Add a brief, insightful read (52-week position, momentum, valuation, notable news/peers) — do not just restate these numbers.`;
      return { content, artifacts: [{ type: 'stock_quote', data: q }] };
    } catch (err) {
      if (signal?.aborted) throw err;
      return quoteUnavailable(symbol, err);
    }
  }
};

// Local/places search is context-aware ("near me" + distances use the user's
// location), so it's built per-request via a factory.
const makePlacesTool = (ctx?: ToolContext): ChatTool => ({
  name: 'find_places',
  description:
    'Find real nearby places / points of interest (restaurants, cafes, bars, hotels, pharmacies, ATMs, shops, attractions, etc.) with distance, address, hours, website and a map. Use this — NOT show_map or web_search — whenever the user wants to find/discover places, "near me", "restaurants in X", "coffee near Y", "where can I…". Provide what to find as `query`; pass `near` only when the user names a place to search around (omit it for "near me"). Returns a rich local results card shown to the user; keep prose brief and reference the top options.',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'What to find, e.g. "restaurants", "italian food", "coffee", "hotels".' },
      near: { type: 'string', description: 'Optional place to search around (e.g. "Eiffel Tower", "downtown Austin"). Omit for the user\'s current location.' },
      diet: {
        type: 'array',
        items: { type: 'string', enum: ['vegetarian', 'vegan', 'eggless', 'pescatarian', 'halal', 'kosher', 'jain', 'gluten-free', 'dairy-free', 'nut-free'] },
        description: 'Food rules they mentioned, in this chat or in what you remember of them. Every place then says whether it can keep them and how that is known.'
      },
      dietNote: { type: 'string', description: 'Their own words about food when it matters, e.g. "severe nut allergy".' }
    },
    required: ['query']
  },
  execute: async (args, signal) => {
    const query = String(args?.query || '').trim();
    const near = typeof args?.near === 'string' ? args.near.trim() : '';
    const userLocation =
      ctx?.location && typeof ctx.location.lat === 'number' && typeof ctx.location.lng === 'number'
        ? { lat: ctx.location.lat, lng: ctx.location.lng }
        : undefined;
    if (!query) return { content: 'No place type was provided to search for.' };
    const dietNote = typeof args?.dietNote === 'string' ? args.dietNote.slice(0, 200) : undefined;
    // What their own words add to these is read where the places are searched.
    const diet = dietsFrom([...(Array.isArray(args?.diet) ? args.diet : [args?.diet]), query].filter((d) => typeof d === 'string').join(', '));
    try {
      // Which service answers, and what is said when the first choice could not: placeSearch.ts.
      const { data, notice } = await searchPlaces({ query, near: near || undefined, userLocation, ...(diet.length ? { diet } : {}), ...(dietNote ? { dietNote } : {}) }, signal);
      if (!data.results.length) {
        return { content: `No ${data.query} found near ${data.near}.`, failure: 'empty', notice };
      }
      const content = `Found ${data.results.length} ${data.query} near ${data.near}:\n${data.results.slice(0, 8).map(placeLine).join('\n')}\nA rich local results card with a map is shown to the user. Say only what is stated above: a place marked "not stated, ask first" must not be called suitable.`;
      return { content, artifacts: [{ type: 'places_results', data }], notice };
    } catch (err) {
      if (signal?.aborted) throw err;
      const failure = placeFailure(err);
      const why = (err as Error)?.message || 'unknown error';
      return failure === 'empty'
        ? {
            content: `No search was made. ${why}. Say so and ask which place they mean, or for its town or country. Do not show places around them instead, and do not name places from memory.`,
            failure,
            notice: { level: 'warn', message: near ? `No place called "${near.slice(0, 80)}" was found.` : 'Name a place to search around, or share your location.' }
          }
        : {
            content: `Places lookup failed: ${why}. Do not name places from memory as if you had looked them up.`,
            failure,
            notice: { level: 'error', message: 'Places could not be looked up just now.', fix: 'Try again in a moment.' }
          };
    }
  }
});

// Render an interactive chart from model-provided data. Pure (no network) — it
// validates + normalizes the structure into a `chart` artifact the client draws.
const chartTool: ChatTool = {
  name: 'render_chart',
  description:
    'Draw an interactive chart from data YOU provide: trends over time, category comparisons, parts of a whole, distributions, results. Give one or more named series of {x, y} points. The person gets a chart card with a legend and the value under the pointer; keep prose brief and let the chart carry the detail.',
  parameters: {
    type: 'object',
    properties: {
      variant: {
        type: 'string',
        enum: ['line', 'area', 'bar', 'grouped-bar', 'stacked-bar', 'pie', 'donut', 'scatter'],
        description: 'bar/grouped-bar for category comparisons, line/area for trends over time, pie/donut for parts of a whole, scatter for correlation.'
      },
      title: { type: 'string' },
      subtitle: { type: 'string' },
      unit: { type: 'string', description: 'Optional unit suffix for values, e.g. "%", "ms", "$".' },
      xLabel: { type: 'string' },
      yLabel: { type: 'string' },
      palette: { type: 'string', enum: ['brand', 'ocean', 'sunset', 'violet', 'bull', 'bear', 'mono'], description: 'Optional color theme.' },
      yFromZero: { type: 'boolean', description: 'Line and area only: start the scale at zero, when the size matters more than the change. Bars always do.' },
      series: {
        type: 'array',
        description: 'One or more data series. For pie/donut, provide exactly one series whose points are the slices.',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Series name (shown in the legend).' },
            color: { type: 'string', description: 'Optional hex color override, e.g. "#3B82F6".' },
            points: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  x: { type: 'string', description: 'Category label, or a number/date written as a string. Dates as YYYY-MM-DD, months as YYYY-MM.' },
                  y: { type: 'number', description: 'The value. Leave it out where there is none, never a guess or a zero.' }
                },
                required: ['x']
              }
            }
          },
          required: ['points']
        }
      },
      ...ORIGIN_PARAMS
    },
    required: ['variant', 'series']
  },
  execute: async (args) => {
    const variant = String(args?.variant || 'bar');
    const rawSeries = Array.isArray(args?.series) ? (args!.series as unknown[]) : [];
    // Every place along the bottom, also one without a figure: the chart leaves it open instead of closing the gap.
    const places = new Map<string, string | number>();
    let gaps = false;
    const series = rawSeries
      .map((s) => {
        const so = s as Record<string, unknown>;
        const points = Array.isArray(so?.points)
          ? (so.points as unknown[])
              .map((p) => {
                const po = p as Record<string, unknown>;
                const y = po?.y === null || po?.y === '' ? NaN : Number(po?.y);
                return { x: typeof po?.x === 'number' ? po.x : String(po?.x ?? ''), y };
              })
              .filter((p) => p.x !== '')
          : [];
        for (const p of points) {
          if (!places.has(String(p.x))) places.set(String(p.x), p.x);
          if (!Number.isFinite(p.y)) gaps = true;
        }
        // A missing value is left out, never drawn as a zero nobody measured.
        return { name: typeof so?.name === 'string' ? so.name : undefined, color: typeof so?.color === 'string' ? so.color : undefined, points: points.filter((p) => Number.isFinite(p.y)) };
      })
      .filter((s) => s.points.length > 0);
    if (!series.length) return { content: 'No usable chart data was provided (need at least one series with points).' };
    const str = (k: string) => (typeof args?.[k] === 'string' ? (args[k] as string) : undefined);
    const data = { variant, title: str('title'), subtitle: str('subtitle'), unit: str('unit'), xLabel: str('xLabel'), yLabel: str('yLabel'), palette: str('palette'), yFromZero: args?.yFromZero === true ? true : undefined, labels: gaps ? [...places.values()] : undefined, source: originOf(args), series };
    return { content: `Rendered a ${variant} chart${data.title ? ` ("${data.title}")` : ''} with ${series.length} series. A chart card is shown to the user.`, artifacts: [{ type: 'chart', data }] };
  }
};

// Render a board of KPI tiles from model-provided metrics.

// Compose a customizable glass dashboard of live widgets (clock, countdown, stats,
// charts, checklist, progress, globe with flight arcs, notes, links). Pure + local —
// the model supplies all data; the client renders, animates and lets the user
// drag-rearrange. The go-to tool for "build me a dashboard / tracker / overview".
const dashboardTool: ChatTool = {
  name: 'create_dashboard',
  description:
    'Create a customizable, drag-to-rearrange DASHBOARD of live widgets for the user — study plans, trip/flight overviews, market watch, project status, fitness, exam prep. Widgets: "clock" (live time, multiple time zones), "countdown" (to an ISO date), "stat" (value + delta + spark), "chart" (points), "progress" (value/max ring), "list" (checklist items), "globe" (lat/lon points + arcs between labeled points — perfect for flight paths), "note", "links". Give every widget a unique id and a short title; use size "md"/"lg" for wide widgets (charts, globes). Use it PROACTIVELY when the user asks to track, plan or monitor anything multi-part.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      subtitle: { type: 'string' },
      widgets: {
        type: 'array',
        description: 'The dashboard widgets (3-10 is the sweet spot).',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            kind: { type: 'string', enum: ['clock', 'countdown', 'stat', 'chart', 'progress', 'list', 'globe', 'note', 'links'] },
            title: { type: 'string' },
            size: { type: 'string', enum: ['sm', 'md', 'lg'] },
            timeZones: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, tz: { type: 'string', description: 'IANA zone, e.g. "Asia/Tokyo".' } }, required: ['label', 'tz'] } },
            target: { type: 'string', description: 'ISO datetime for countdown.' },
            value: { type: 'string' }, unit: { type: 'string' },
            delta: { type: 'number' }, deltaPercent: { type: 'number' },
            spark: { type: 'array', items: { type: 'number' } },
            points: { type: 'array', items: { type: 'object', properties: { x: { type: 'string' }, y: { type: 'number' } }, required: ['x', 'y'] } },
            chartVariant: { type: 'string', enum: ['line', 'area', 'bar'] },
            progress: { type: 'object', properties: { value: { type: 'number' }, max: { type: 'number' }, label: { type: 'string' } }, required: ['value', 'max'] },
            items: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, done: { type: 'boolean' }, meta: { type: 'string' } }, required: ['text'] } },
            globePoints: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' } }, required: ['label', 'lat', 'lon'] } },
            globeArcs: { type: 'array', items: { type: 'array', items: { type: 'string' } }, description: 'Pairs of globePoint labels to connect, e.g. [["JFK","HND"]].' },
            text: { type: 'string' },
            links: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, url: { type: 'string' } }, required: ['label', 'url'] } }
          },
          required: ['id', 'kind']
        }
      },
      ...ORIGIN_PARAMS
    },
    required: ['title', 'widgets']
  },
  execute: async (args) => {
    const KINDS = new Set(['clock', 'countdown', 'stat', 'chart', 'progress', 'list', 'globe', 'note', 'links']);
    const raw = Array.isArray(args?.widgets) ? (args!.widgets as Record<string, unknown>[]) : [];
    const seen = new Set<string>();
    const widgets = raw
      .filter((w) => w && KINDS.has(String(w.kind)))
      .slice(0, 12)
      .map((w, i) => {
        let id = typeof w.id === 'string' && w.id.trim() ? w.id.trim().slice(0, 40) : `w${i}`;
        while (seen.has(id)) id = `${id}_`;
        seen.add(id);
        return { ...(w as Record<string, unknown>), id, kind: String(w.kind) };
      });
    if (!widgets.length) return { content: 'No usable widgets were provided (each needs an id and a valid kind).' };
    const data = {
      title: typeof args?.title === 'string' && args.title.trim() ? args.title.trim().slice(0, 120) : 'Dashboard',
      subtitle: typeof args?.subtitle === 'string' ? args.subtitle.slice(0, 240) : undefined,
      widgets,
      source: originOf(args)
    };
    return {
      content: `Built the "${data.title}" dashboard with ${widgets.length} widgets (${widgets.map((w) => w.kind).join(', ')}). It is shown to the user, live and drag-to-rearrange — keep your prose to one short line.`,
      artifacts: [{ type: 'dashboard', data }]
    };
  }
};

const metricsTool: ChatTool = {
  name: 'show_metrics',
  description:
    'Show a board of key figures from data YOU provide: totals, rates, scores, changes. Each tile has a label and a value, and may have a change, a small trend line, a progress ring and a status. Use it for summaries, before and after, and scorecards.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      columns: { type: 'number', description: 'Grid columns 1–4 (optional).' },
      tiles: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            value: { type: 'string', description: 'The headline value (a number or a preformatted string like "$72").' },
            unit: { type: 'string' },
            delta: { type: 'number', description: 'Absolute change vs. a baseline (drives the trend pill; say which way is good with goodWhen).' },
            deltaPercent: { type: 'number' },
            spark: { type: 'array', items: { type: 'number' }, description: 'Recent values for an inline sparkline.' },
            progress: { type: 'object', properties: { value: { type: 'number' }, max: { type: 'number' } }, description: 'Renders a progress ring.' },
            goodWhen: { type: 'string', enum: ['up', 'down', 'neutral'], description: 'Which way is good news for this tile: "up" for revenue or scores, "down" for errors, cost or latency. Leave it out when neither is.' },
            status: { type: 'string', enum: ['good', 'warn', 'bad', 'neutral'] }
          },
          required: ['label', 'value']
        }
      },
      comparedWith: { type: 'string', description: 'What a delta is measured against: "the 30 days before".' },
      ...ORIGIN_PARAMS
    },
    required: ['tiles']
  },
  execute: async (args) => {
    const rawTiles = Array.isArray(args?.tiles) ? (args!.tiles as unknown[]) : [];
    const tiles = rawTiles
      .map((t) => {
        const to = t as Record<string, unknown>;
        if (typeof to?.label !== 'string' || (typeof to?.value !== 'string' && typeof to?.value !== 'number')) return null;
        const num = (k: string) => (typeof to?.[k] === 'number' ? (to[k] as number) : undefined);
        const prog = to?.progress as Record<string, unknown> | undefined;
        return {
          label: to.label as string,
          value: to.value as string | number,
          unit: typeof to?.unit === 'string' ? to.unit : undefined,
          delta: num('delta'),
          deltaPercent: num('deltaPercent'),
          spark: Array.isArray(to?.spark) ? (to.spark as unknown[]).map(Number).filter(Number.isFinite) : undefined,
          progress: prog && typeof prog.value === 'number' && typeof prog.max === 'number' ? { value: prog.value, max: prog.max } : undefined,
          goodWhen: ['up', 'down', 'neutral'].includes(String(to?.goodWhen)) ? (to.goodWhen as 'up' | 'down' | 'neutral') : undefined,
          status: ['good', 'warn', 'bad', 'neutral'].includes(String(to?.status)) ? (to.status as 'good' | 'warn' | 'bad' | 'neutral') : undefined
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null);
    if (!tiles.length) return { content: 'No usable metric tiles were provided (each needs a label and value).' };
    const columns = typeof args?.columns === 'number' ? Math.max(1, Math.min(4, Math.round(args.columns))) : undefined;
    const comparedWith = typeof args?.comparedWith === 'string' && args.comparedWith.trim() ? args.comparedWith.trim().slice(0, 80) : undefined;
    const data = { title: typeof args?.title === 'string' ? args.title : undefined, columns, tiles, comparedWith, source: originOf(args) };
    return { content: `Rendered a metric board with ${tiles.length} tiles. A KPI board is shown to the user.`, artifacts: [{ type: 'metric_board', data }] };
  }
};

// Author a downloadable document (study guide, cheat sheet, notes, report, plan) the
// user can keep as a real resource. Pure + local — the client renders it with
// .md / .html / PDF download buttons.
const documentTool: ChatTool = {
  name: 'generate_document',
  description:
    'Create a downloadable document the user can keep — a study guide, cheat sheet, notes, report, plan, summary, worksheet, or reference. Use this whenever the user asks you to "make/write/create a document / guide / cheat sheet / notes / report / handout" or would benefit from a saved resource rather than an ephemeral chat reply. Provide a clear `title` and the full document body as Markdown in `content` (headings, lists, tables, code blocks all supported). The user gets an inline card with Download .md / .html / PDF buttons. Keep your chat prose brief — put the substance in the document.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      subtitle: { type: 'string' },
      filename: { type: 'string', description: 'Optional base filename (no extension).' },
      content: { type: 'string', description: 'The full document body as Markdown.' }
    },
    required: ['title', 'content']
  },
  execute: async (args) => {
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
    const title = str(args?.title) || 'Document';
    const content = str(args?.content);
    if (!content) return { content: 'No document content was provided.' };
    const data = { title, subtitle: str(args?.subtitle), filename: str(args?.filename), content };
    return {
      content: `Created the document "${title}". A downloadable document card (.md / .html / PDF) is shown to the user.`,
      artifacts: [{ type: 'document', data }]
    };
  }
};

// Package several generated files into one downloadable bundle (.zip). Pure + local —
// the client renders per-file download buttons plus a "download all as .zip" action.
const bundleTool: ChatTool = {
  name: 'generate_bundle',
  description:
    'Package a SET of files into one downloadable bundle the user can keep — they get per-file downloads plus a single "download all (.zip)" button. Use this when the user wants a KIT / PACK / BUNDLE of resources rather than a single document: e.g. a study pack (guide + practice questions + flashcards as files), a starter project (multiple code/config files), or data + notes (a CSV plus a README). Provide a `title` and a `files` array — each file has a `name` WITH extension (e.g. "study-guide.md", "data.csv", "starter.py") and its full text `content`. Keep chat prose brief; put the substance in the files.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      description: { type: 'string' },
      files: {
        type: 'array',
        description: 'The files to bundle (2–12). Each has a name with extension and text content.',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Filename with extension, e.g. "notes.md".' },
            content: { type: 'string' },
            label: { type: 'string', description: 'Optional short description of the file.' }
          },
          required: ['name', 'content']
        }
      }
    },
    required: ['title', 'files']
  },
  execute: async (args) => {
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
    const MAX_FILES = 12;
    const MAX_FILE_CHARS = 60_000;
    const files = (Array.isArray(args?.files) ? (args!.files as unknown[]) : [])
      .flatMap((f) => {
        const fo = f as Record<string, unknown>;
        const name = str(fo?.name);
        const content = typeof fo?.content === 'string' ? fo.content : undefined;
        if (!name || content === undefined) return [];
        // Sanitize the path: no directory traversal / leading slashes in zip entry names.
        const safe = name.replace(/^[/\\]+/, '').replace(/\.\.[/\\]/g, '').slice(0, 120);
        return [{ name: safe || 'file.txt', content: content.slice(0, MAX_FILE_CHARS), label: str(fo?.label), ...(content.length > MAX_FILE_CHARS ? { cut: true } : {}) }];
      })
      .slice(0, MAX_FILES);
    if (!files.length) return { content: 'No usable files were provided for the bundle (each needs a name and content).' };
    const data = { title: str(args?.title) || 'Resource bundle', description: str(args?.description), files };
    return {
      content: `Built a resource bundle "${data.title}" with ${files.length} file(s). A downloadable card (per-file + .zip) is shown to the user.`,
      artifacts: [{ type: 'resource_bundle', data }]
    };
  }
};

// Drop a fully playable mini-game into the chat. Pure + local — it just emits a
// `game` artifact; the client renders the real, interactive game (levels, the last tries,
// the other games and the whole screen are in the card).
const playGameTool: ChatTool = {
  name: 'play_game',
  description:
    'Drop a fully playable mini-game into the chat for the user to play right now. Use whenever the user wants to play a game, take a break, or asks for one by name. Supported games: "snake" (classic grid snake), "breakout" (brick breaker / paddle), "2048" (slide-and-merge puzzle), "memory" (find the pairs / concentration). Pick the one the user names; default to "snake" if they just say "a game". Optional `difficulty` ("easy"|"normal"|"hard") tunes Snake/Breakout speed and the Memory board size. The game card carries everything (controls, score, levels, the last tries, the other games, whole screen) — keep your reply to one short line.',
  parameters: {
    type: 'object',
    properties: {
      game: { type: 'string', enum: ['snake', 'breakout', '2048', 'memory'], description: 'Which game to launch.' },
      difficulty: { type: 'string', enum: ['easy', 'normal', 'hard'], description: 'Speed (Snake/Breakout) or board size (Memory). Optional, default normal.' }
    },
    required: ['game']
  },
  execute: async (args) => {
    const games = new Set(['snake', 'breakout', '2048', 'memory']);
    const game = games.has(String(args?.game)) ? String(args.game) : 'snake';
    const difficulty = ['easy', 'normal', 'hard'].includes(String(args?.difficulty)) ? String(args.difficulty) : undefined;
    const label = game === 'breakout' ? 'Brick breaker' : game === '2048' ? '2048' : game === 'memory' ? 'Find the pairs' : 'Snake';
    return {
      content: `Launched ${label} — a fully playable game card is shown to the user (keyboard and touch, levels, and the whole screen). You do not see the score: do not guess it. Invite them to play; one short line is enough.`,
      artifacts: [{ type: 'game', data: { game, ...(difficulty ? { difficulty } : {}) } }]
    };
  }
};

// Turn one refresh-whitelisted tool call into a LIVE MONITOR: the widget re-runs
// the call client-side (via /api/chat/tool-refresh) on Refresh, or when the person
// comes back to it once the snapshot is older than intervalSec (never on a timer, so
// the backend can sleep), with no model round-trip. This is the /loop skill's engine.
// Defined here (not in a tool pack) because it resolves other tools at execute time.
const MIN_MONITOR_SEC = 30;
const MAX_MONITOR_SEC = 3600;
export const clampMonitorInterval = (v: unknown): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 300;
  return Math.max(MIN_MONITOR_SEC, Math.min(MAX_MONITOR_SEC, n));
};

const monitorTool: ChatTool = {
  name: 'create_monitor',
  description:
    'Create a LIVE MONITOR — a widget that keeps one live-data tool fresh with no model round-trip: it reads again when the person opens or comes back to it once the data is older than intervalSec, and whenever they tap Refresh (it never polls on a timer, so the backend can sleep). Use when the user wants to watch/track/monitor something continuously ("keep an eye on NVDA", "watch the weather", "refresh BTC every minute"). `tool` must be one of the refreshable live-data tools: ' +
    REFRESHABLE_TOOLS.join(', ') +
    '. Pass the exact args that tool expects (e.g. get_stock → {"symbol":"NVDA"}, get_weather → {"location":"Tokyo"}, get_news → {"query":"AI chips"}, crypto_price → {"coin":"bitcoin"}). intervalSec is clamped to 30–3600 (default 300).',
  parameters: {
    type: 'object',
    properties: {
      tool: { type: 'string', enum: [...REFRESHABLE_TOOLS], description: 'The refreshable live-data tool to keep fresh.' },
      args: { type: 'object', description: 'Arguments for that tool, exactly as it expects them.' },
      intervalSec: { type: 'number', description: 'How old the data may get before a return reads it again, in seconds (30–3600, default 300).' },
      label: { type: 'string', description: 'Short monitor label, e.g. "NVDA".' }
    },
    required: ['tool']
  },
  execute: async (args, signal) => {
    const tool = String(args?.tool || '').trim();
    if (!(REFRESHABLE_TOOLS as readonly string[]).includes(tool)) {
      return {
        content: `"${tool}" is not a refreshable live-data tool. Pick one of: ${REFRESHABLE_TOOLS.join(', ')} and pass its args.`,
        failure: 'input'
      };
    }
    const toolArgs =
      args?.args && typeof args.args === 'object' && !Array.isArray(args.args) ? (args.args as Record<string, unknown>) : {};
    const intervalSec = clampMonitorInterval(args?.intervalSec);
    const impl = resolveTools([tool])[0];
    if (!impl) return { content: `Tool "${tool}" is unavailable right now.`, failure: 'not_configured' };
    // Take the initial snapshot so the monitor renders with real data immediately.
    const out = await impl.execute(toolArgs, signal).catch((err): ToolExecResult => {
      if (signal?.aborted) throw err;
      return { content: failureReason(err, signal), failure: 'provider' };
    });
    const inner = out.artifacts?.[0];
    // A source that is only busy now is worth watching all the same: the card starts empty and says so. Nothing found,
    // or wrong arguments, would stay empty for good.
    const waiting = !inner && out.failure === 'provider';
    if (!inner && !waiting) {
      return {
        content: `Could not start the monitor: ${tool} returned no widget (${out.content.slice(0, 200)}). Fix the args and try again.`,
        failure: out.failure ?? 'input',
        ...(out.routes ? { routes: out.routes } : {}),
        notice: { level: 'warn' as const, message: 'There was nothing to watch for those details. Check the name and try again.' }
      };
    }
    const label = typeof args?.label === 'string' && args.label.trim() ? args.label.trim().slice(0, 80) : undefined;
    const data = {
      label,
      tool,
      args: toolArgs,
      intervalSec,
      ...(inner ? { artifact: { ...inner, origin: { tool, args: toolArgs } }, asOf: new Date().toISOString() } : {})
    };
    const mins = intervalSec % 60 === 0 ? `${intervalSec / 60} min` : `${intervalSec}s`;
    if (waiting) {
      return {
        content: `A live card for ${tool}(${JSON.stringify(toolArgs)}) is shown, with NO reading yet: the source did not answer just now. It fills in when the person taps Refresh or comes back to it. Say exactly that in one short line, and give no value.`,
        artifacts: [{ type: 'live_monitor', data }]
      };
    }
    return {
      content: `Live monitor started: ${tool}(${JSON.stringify(toolArgs)}), fresh for ${mins}. The widget reads again when the user comes back to it after ${mins}, or taps Refresh; it does not poll while they watch. Tell the user that in one short line.`,
      artifacts: [{ type: 'live_monitor', data }]
    };
  }
};

// Apple-style SMART STACK: execute up to four refreshable live-data calls and
// embed their snapshots in one rotating widget. Like create_monitor, this lives
// in the registry because it resolves other tools at execute time.
const stackTool: ChatTool = {
  name: 'create_widget_stack',
  description:
    'Put 2–4 live cards in ONE widget: a line for each with what it says now, and the card itself when the user opens the line. E.g. a stock + the weather + headlines. Use when the user wants several things "in one widget" or a morning glance. Each item is one refreshable live-data tool call (' +
    REFRESHABLE_TOOLS.join(', ') +
    ') with its exact args. Each card refreshes through its own source.',
  parameters: {
    type: 'object',
    properties: {
      label: { type: 'string', description: 'Short stack label, e.g. "Morning glance".' },
      items: {
        type: 'array',
        description: '2–4 live cards.',
        items: {
          type: 'object',
          properties: {
            tool: { type: 'string', enum: [...REFRESHABLE_TOOLS] },
            args: { type: 'object', description: 'Arguments for that tool, exactly as it expects them.' },
            label: { type: 'string', description: 'What this line is about, in one to three words: "Lisbon", "Apple", "Tech news".' }
          },
          required: ['tool']
        }
      }
    },
    required: ['items']
  },
  execute: async (args, signal) => {
    const raw = Array.isArray(args?.items) ? (args.items as Record<string, unknown>[]) : [];
    const specs = raw
      .map((it) => ({
        tool: String(it?.tool ?? '').trim(),
        args: it?.args && typeof it.args === 'object' && !Array.isArray(it.args) ? (it.args as Record<string, unknown>) : {},
        label: typeof it?.label === 'string' ? it.label.trim().slice(0, 40) : ''
      }))
      .filter((it) => (REFRESHABLE_TOOLS as readonly string[]).includes(it.tool))
      .slice(0, 4);
    if (specs.length < 2) {
      return { content: `A widget stack needs 2–4 items, each using a refreshable tool (${REFRESHABLE_TOOLS.join(', ')}).`, failure: 'input' };
    }
    const settled = await Promise.allSettled(
      specs.map(async (spec) => {
        const impl = resolveTools([spec.tool])[0];
        if (!impl) throw new Error(`${spec.tool} unavailable`);
        const out = await impl.execute(spec.args, signal);
        const inner = out.artifacts?.[0];
        if (!inner) throw new Error(`${spec.tool} produced no widget`);
        return { ...inner, origin: { tool: spec.tool, args: spec.args } };
      })
    );
    const items = settled.filter((r) => r.status === 'fulfilled').map((r) => (r as PromiseFulfilledResult<ChatArtifact>).value);
    if (items.length < 2) {
      return {
        content: 'Could not assemble the stack — fewer than two of the requested live calls produced a widget. Check the per-tool args and try again.',
        failure: 'empty',
        notice: { level: 'warn' as const, message: 'Too few of those cards had anything to show, so they were not put together.' }
      };
    }
    const labels = specs.filter((_, i) => settled[i].status === 'fulfilled').map((s) => s.label);
    const data = {
      label: typeof args?.label === 'string' && args.label.trim() ? args.label.trim().slice(0, 80) : undefined,
      items,
      ...(labels.some(Boolean) ? { labels } : {}),
      readAt: new Date().toISOString()
    };
    return {
      content: `Put ${items.length} live cards in one widget (${items.map((i) => i.type).join(', ')}): a line for each, opened with a press. One short line from you is enough.`,
      artifacts: [{ type: 'widget_stack', data }],
      ...(items.length < specs.length
        ? { notice: { level: 'info' as const, message: `${specs.length - items.length === 1 ? 'One card had' : `${specs.length - items.length} cards had`} nothing to show and ${specs.length - items.length === 1 ? 'was' : 'were'} left out.` } }
        : {})
    };
  }
};

// Flatten the free-API tool packs into a name→tool map. These are all context-free
// (they take explicit args), so they live alongside the original built-ins.
const FREE_API_TOOLS: ChatTool[] = [
  ...KNOWLEDGE_TOOLS,
  ...FINANCE2_TOOLS,
  ...FINANCE_TERMINAL_TOOLS,
  // Live finance widgets (ticker tape, sentiment, yield curve, portfolio, FX card).
  ...MARKET_WIDGET_TOOLS,
  // Macro & calendar widgets (tiles, econ/earnings calendars, debt clock, CB watch).
  ...MACRO_WIDGET_TOOLS,
  // Keyless market intelligence (predictions, funding, stablecoins, COT).
  ...MARKET_INTEL_TOOLS,
  // What a US-listed company reported to the SEC: figures over time and its filings.
  ...FILING_TOOLS,
  // Travel widgets (boarding pass, world clocks, packing list, trip countdown).
  ...TRAVEL_WIDGET_TOOLS,
  ...FLIGHT_TOOLS,
  // Productivity widgets (/goal, /code-review, what-changed) + GitHub PR fetcher.
  ...PRODUCTIVITY_TOOLS,
  ...GEO_TOOLS,
  ...SPACE_TOOLS,
  ...CULTURE_TOOLS,
  // Films and series; football fixtures and results; station departures. Where no source allows it, the official page is read.
  ...SCREEN_TOOLS,
  // Books to find and the person's reading shelf.
  ...BOOK_TOOLS,
  ...SPORTS_TOOLS,
  ...TRANSIT_TOOLS,
  ...DEV_TOOLS,
  // External API connectors via a self-hosted Nango (800+ providers). Always registered so the
  // tool names resolve; each call returns a clear "not configured" notice until NANGO_SECRET_KEY is set.
  ...NANGO_TOOLS,
  // HTML→MP4 rendering via a self-hosted HyperFrames worker (not configured → clear notice).
  ...VIDEO_TOOLS,
  // Data-driven live HTML artifacts (html_template_v1) — pure + local.
  ...LIVE_TEMPLATE_TOOLS
];

/** All context-free built-in tools, keyed by the name the model/clients reference. */
/** A cached page is kept as the model reads it: "# Title", "By …", "Source: …", then its text. */
const cachedPageParts = (content: string): { title?: string; url?: string; text: string } => {
  const head = /^(?:# (.+)\n(?:By .+\n)?)?Source: (\S+)\n\n/.exec(content);
  return { title: head?.[1], url: head?.[2], text: head ? content.slice(head[0].length) : content };
};

// Read a web page / article and return its full readable text. Closes the gap where
// web_search only returns short snippets: with this the model can actually READ the
// most relevant result(s) before answering (the search→read chain), and read any URL
// the user pastes. SSRF-guarded inside readArticle (public http/https only).
const readUrlTool: ChatTool = {
  name: 'read_url',
  description:
    "Fetch a web page or article and return its full readable text (title, headings, paragraphs). Use this AFTER web_search / get_news to actually READ the most relevant 1–3 result URLs before answering — search only returns short snippets, so open the page whenever the answer needs detail, quotes, exact numbers, or specifics. Also use it whenever the user gives you a URL to read, summarize, or quote.",
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'The full public http(s) URL of the page/article to read.' }
    },
    required: ['url']
  },
  execute: async (args, signal) => {
    const url = String(args?.url || '').trim();
    if (!url) return { content: 'No URL was provided.' };
    if (!isFetchableUrl(url)) {
      return {
        content: `That URL can't be fetched (only public http/https web pages are supported): ${url}`,
        notice: { level: 'warn', message: 'URL not fetchable' }
      };
    }
    const host = hostOf(url);
    // Fast-fail a host that already hard-blocked us this session, instead of re-paying the
    // ~9s fetch timeout (this is what turned "Couldn't read etihad.com ×5" into ~45s wasted).
    if (isHostBlocked(host)) {
      return {
        // The site is not asked again so soon; the same story elsewhere still is.
        content: await cannotReadNote(url, { url, host, blocks: [], ok: false, access: 'refused' }, signal),
        failure: 'empty',
        notice: { level: 'warn', message: `Couldn't read ${host}` }
      };
    }
    // Reuse a page read very recently (the agent often re-reads the same URL across rounds).
    const cached = getCachedPage(url);
    if (cached) {
      const page = cachedPageParts(cached);
      return { content: cached, citations: [{ url: page.url || url, title: page.title || host || url, text: page.text, readAt: new Date().toISOString() }] };
    }
    try {
      // The Jina fallback (a shared, budgeted quota) only for a signed-in caller of this turn.
      const data = await readArticle(url, signal, { allowJina: Boolean(currentAccountId()) });
      if (!data.ok || !data.blocks.length) {
        // Only a refusal that is the whole site's stops other pages there from being tried.
        if (data.siteWide && !signal?.aborted) noteHostRefusal(data.resolvedHost || host, data.resolvedUrl || url);
        return {
          content: await cannotReadNote(url, data, signal),
          failure: data.access === 'unreachable' ? 'provider' : 'empty',
          notice: { level: 'warn', message: `Couldn't read ${data.resolvedHost || data.host || url}` }
        };
      }
      const sourceUrl = data.resolvedUrl || url;
      const body = blocksAsText(data.blocks).slice(0, 8000);
      const header = data.title ? `# ${data.title}${data.byline ? `\nBy ${data.byline}` : ''}\n` : '';
      const content = `${header}Source: ${sourceUrl}\n\n${body}`;
      setCachedPage(url, content);
      return {
        content,
        citations: [{ url: sourceUrl, title: data.title || data.host || sourceUrl, text: body, readAt: new Date().toISOString() }]
      };
    } catch (err) {
      return {
        content: `Failed to read ${url} (${failureReason(err, signal)}). Do NOT fabricate its contents.`,
        failure: 'provider',
        notice: { level: 'error', message: `Couldn't read ${host || url}` }
      };
    }
  }
};

const STATIC_TOOLS: Record<string, ChatTool> = {
  web_search: webSearchTool,
  read_url: readUrlTool,
  image_search: imageSearchTool,
  video_search: makeVideoSearchTool(),
  check_video: makeCheckVideoTool(),
  get_weather: weatherTool,
  show_map: mapTool,
  get_directions: directionsTool,
  get_stock: stockTool,
  render_chart: chartTool,
  show_metrics: metricsTool,
  create_dashboard: dashboardTool,
  render_ui: generativeUiTool,
  render_react: renderReactTool,
  // An interactive 3D model made of named parts. This entry is the allowlist's; resolveTools builds one per request.
  [DESIGN3D_TOOL_NAME]: design3DTool,
  convert_data: convertDataTool,
  analyze_data: analyzeDataTool,
  transform_data: transformDataTool,
  convert_image: convertImageTool,
  run_python: runPythonTool,
  generate_quiz: quizTool,
  generate_flashcards: flashcardsTool,
  generate_document: documentTool,
  generate_bundle: bundleTool,
  sql_exercise: sqlExerciseTool,
  code_exercise: codeExerciseTool,
  create_learning_path: learningPathTool,
  create_monitor: monitorTool,
  create_widget_stack: stackTool,
  play_game: playGameTool,
  // dr-chatlink: "Make this a comic" (a free idea card; nothing is created until the person sends it in Comic Studio).
  start_comic_idea: startComicIdeaTool,
  ...Object.fromEntries(FREE_API_TOOLS.map((t) => [t.name, t]))
};

/** Names of tools that are built per-request with situational context. */
const CONTEXTUAL_TOOL_NAMES = ['get_news', 'find_places', 'check_recalls', 'read_medicine_label', 'check_claim', 'search_books', 'find_products', 'compare_cars', 'rent_or_buy', 'find_game_deals', 'sky_tonight', 'comic_status', 'plan_trip', 'official_page', LIVE_BOARD_TOOL_NAME, ...COOK_TOOL_NAMES] as const;

// Meta-tools built outside resolveTools (they need provider creds / user keys), but still part
// of the client allowlist. `run_agent_swarm`, `generate_image` and `offer_picture` are wired in by the routes.
const META_TOOL_NAMES = ['run_agent_swarm', 'generate_image', 'offer_picture'] as const;

// Shared-platform tools (email_draft, deck_create) are built per request like get_news, but only for a request whose
// server-only `platformDocsFor(req)` answer is enabled (ctx.platformDocs; PLATFORM_DOCS kill switch + rollout stage
// + role). Without it they are left out: a recipe or agent listing them simply does not get them.
export { PLATFORM_CHAT_TOOL_NAMES } from './platformTools.js';

/** The set of tool names a client is allowed to enable (allowlist). */
export const KNOWN_TOOL_NAMES = [
  ...Object.keys(STATIC_TOOLS),
  ...CONTEXTUAL_TOOL_NAMES,
  // Per-user connector tools (Gmail/Drive/Calendar/Sheets/Maps + unified search),
  // built per-request with the signed-in user's context.
  ...CONNECTOR_TOOL_NAMES,
  ...META_TOOL_NAMES,
  // Platform drafts: allowlisted names; resolveTools builds them only for an enabled request (see above).
  ...PLATFORM_CHAT_TOOL_NAMES
];

/** Resolve an allowlisted set of tool names to their implementations. */
export const resolveTools = (names: string[] | undefined, ctx?: ToolContext): ChatTool[] => {
  if (!Array.isArray(names)) return [];
  const seen = new Set<string>();
  const tools: ChatTool[] = [];
  for (const name of names) {
    if (seen.has(name)) continue;
    seen.add(name);
    if (name === 'get_news') {
      tools.push(makeNewsTool(ctx));
      continue;
    }
    if (name === 'find_places') {
      tools.push(makePlacesTool(ctx));
      continue;
    }
    if (name === 'video_search' || name === 'check_video') {
      // Whether a video is shown depends on the country the person is in.
      tools.push(name === 'video_search' ? makeVideoSearchTool(ctx) : makeCheckVideoTool(ctx));
      continue;
    }
    if (isCookTool(name)) {
      tools.push(makeCookTool(name, ctx));
      continue;
    }
    if (name === 'check_recalls') {
      // The registers of the country the person is in, unless they name another.
      tools.push(makeRecallTool(ctx));
      continue;
    }
    if (name === 'read_medicine_label') {
      // The emergency number is the one of the country the person is in.
      tools.push(makeMedicineTool(ctx));
      continue;
    }
    if (name === 'search_books') {
      // A free text goes to the person's library by itself only in the country its source gives it away in.
      tools.push(makeSearchBooksTool(ctx));
      continue;
    }
    if (name === 'check_claim') {
      // Its two calls share what the first one found, through this request's context.
      tools.push(makeEvidenceTool(ctx));
      continue;
    }
    if (name === 'find_products') {
      // Shops, prices and money of the country the person is in, unless they name another.
      tools.push(makeFindProductsTool(ctx));
      continue;
    }
    if (name === 'compare_cars') {
      // The person's state sets the price of electricity; outside the US it says what is missing.
      tools.push(makeCarTool(ctx));
      continue;
    }
    if (name === 'rent_or_buy') {
      // The person's own words are what the figures are checked against; where they are picks the official tables.
      tools.push(makeRentOrBuyTool(ctx));
      continue;
    }
    if (name === 'find_game_deals') {
      // The prices are US prices; someone elsewhere is told so.
      tools.push(makeGameDealsTool(ctx));
      continue;
    }
    if (name === 'sky_tonight') {
      // The sky over the place the person is in, unless they name another.
      tools.push(makeSkyTool(ctx));
      continue;
    }
    if (name === 'comic_status') {
      // dr-chatlink: the person's own comics, read only while this chat's DreamStream switch is on (ctx.dreamstream).
      tools.push(buildComicStatusTool(ctx));
      continue;
    }
    if (name === LIVE_BOARD_TOOL_NAME) {
      // Preflights its tiles with the same context (location, timezone) the board will refresh with. Left out when
      // the page that asked does not save boards.
      if (ctx?.savesBoards) tools.push(makeLiveBoardTool(ctx, resolveTools));
      continue;
    }
    if (name === 'plan_trip') {
      tools.push(makePlanTripTool(ctx));
      continue;
    }
    if (name === 'official_page') {
      tools.push(makeOfficialPageTool(ctx));
      continue;
    }
    if (name === 'run_python') {
      // Built per-request so the current turn's attachments (on ctx) reach the sandbox.
      tools.push(makeRunPythonTool(ctx));
      continue;
    }
    if (name === DESIGN3D_TOOL_NAME) {
      // Built per-request: the design this chat already shows (on ctx) is the one it changes, and the calls of one
      // answer share one session that no other request sees. Left out while CHAT_3D_DESIGN is off.
      if (design3DStage() !== 'off') tools.push(makeDesign3DTool(ctx));
      continue;
    }
    if (isPlatformChatToolName(name)) {
      // Built per-request from the server-only platform answer on ctx; absent when the request is not enabled.
      const platformTool = buildPlatformChatTool(name, ctx);
      if (platformTool) tools.push(platformTool);
      continue;
    }
    // Per-user connector tools (built with ctx.userId so they only ever touch the
    // signed-in user's own connections).
    const connectorTool = buildConnectorTool(name, ctx);
    if (connectorTool) {
      tools.push(connectorTool);
      continue;
    }
    const tool = STATIC_TOOLS[name];
    if (tool) tools.push(tool);
  }
  return tools;
};

/** Convert a ChatTool to the OpenAI-compatible spec sent to the provider. */
export const toToolSpec = (tool: ChatTool): ToolSpec => ({
  type: 'function',
  function: { name: tool.name, description: tool.description, parameters: tool.parameters }
});
