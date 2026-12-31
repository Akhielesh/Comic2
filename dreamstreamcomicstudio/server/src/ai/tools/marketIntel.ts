// Market-intelligence tools — the "no signup, just build it" live sources from
// docs/features/data-connectors.md §4 (E/F/G). All keyless, all read-only, all
// REFRESHABLE. Each renders through the existing typed data_table artifact, so
// they plug into refresh, /loop monitors, smart stacks and custom dashboards
// with zero new client code.
//
//  - get_predictions      Polymarket Gamma API (prediction-market odds)
//  - get_funding_rates    Binance USD-M perp funding, OKX where Binance refuses this server's region
//  - get_stablecoins      DefiLlama (supplies + peg deviations)
//  - get_cot_positioning  CFTC Socrata (weekly Commitments of Traders)

import type { ChatTool } from './types.js';
import type { DataTableArtifact, DataTableRowCell } from '../../../../apiTypes.js';
import { TtlCache } from '../../lib/cache.js';
import { fetchJson, HttpStatusError } from './http.js';

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};

// ------------------------------------------------------------------ Polymarket ---

interface PolyMarket {
  question?: string;
  slug?: string;
  outcomes?: string;
  outcomePrices?: string;
  volume24hr?: number;
  liquidityNum?: number;
  endDate?: string;
}

const parseJsonArray = (s?: string): string[] => {
  try {
    const v = JSON.parse(s ?? '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

export const predictionsTool: ChatTool = {
  name: 'get_predictions',
  description:
    'Get LIVE prediction-market odds from Polymarket — the highest-volume open markets (or a searched topic) with the market-implied probability, 24h volume and close date. Use when the user asks "what are the odds of X", about election/event probabilities, or what prediction markets think. Probabilities are market prices, not forecasts — say so.',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Optional topic filter, e.g. "election", "fed", "bitcoin". Omit for the top markets by volume.' },
      limit: { type: 'number', description: 'How many markets (default 8, max 12).' }
    }
  },
  execute: async (args, signal) => {
    const query = typeof args?.query === 'string' ? args.query.trim().toLowerCase() : '';
    const limit = Math.max(1, Math.min(12, num(args?.limit) ?? 8));
    try {
      // A topic goes through the site's own search: the hundred busiest markets rarely hold the one that was asked for.
      const markets = query
        ? (
            await fetchJson<{ events?: { markets?: (PolyMarket & { closed?: boolean; active?: boolean })[] }[] }>(
              `https://gamma-api.polymarket.com/public-search?q=${encodeURIComponent(query)}&events_status=active&limit_per_type=20`,
              { signal }
            )
          ).events?.flatMap((e) => (e.markets ?? []).filter((m) => !m.closed && m.active !== false))
        : await fetchJson<PolyMarket[]>('https://gamma-api.polymarket.com/markets?closed=false&order=volume24hr&ascending=false&limit=100', { signal });
      const rows = (markets ?? [])
        .map((m) => {
          const outcomes = parseJsonArray(m.outcomes);
          const prices = parseJsonArray(m.outcomePrices).map(Number);
          const yesIdx = Math.max(0, outcomes.findIndex((o) => /^yes$/i.test(o)));
          const yes = prices[yesIdx];
          // "Lakers vs. Celtics" has two names and no Yes: a bare figure would not say whose it is.
          const named = outcomes.length === 2 && !/^yes$/i.test(outcomes[yesIdx]) && prices.every(Number.isFinite) ? outcomes.map((o, i) => `${o} ${(prices[i] * 100).toFixed(0)}%`).join(', ') : undefined;
          return { m, volume: num(m.volume24hr) ?? 0, yes: Number.isFinite(yes) ? yes : undefined, binary: outcomes.length === 2, outcome: outcomes[yesIdx], named };
        })
        .filter((r) => r.binary && r.yes !== undefined && !!r.m.question)
        .sort((a, b) => b.volume - a.volume)
        .slice(0, limit);
      if (!rows.length) {
        return {
          content: query
            ? `No open Polymarket market is about "${query}". No card was shown. Say so, or try one broader term. Do NOT invent odds.`
            : 'Polymarket returned no open markets right now. No card was shown. Do NOT invent odds.',
          failure: 'empty' as const,
          notice: { level: 'warn' as const, message: query ? `No open prediction market about ${query}.` : 'No prediction markets to show right now.' }
        };
      }
      const data: DataTableArtifact = {
        title: query ? `Prediction markets: ${query}` : 'Prediction markets',
        subtitle: 'Polymarket · market-implied probabilities',
        columns: [
          { label: 'Market', kind: 'text' },
          { label: rows.some((r) => r.named) ? 'Chance' : 'Yes', kind: 'percent', align: 'right' },
          { label: '24h volume', kind: 'currency', align: 'right' },
          { label: 'Closes', kind: 'text', align: 'right' }
        ],
        rows: rows.map((r): DataTableRowCell[] => [
          { value: r.m.question!.slice(0, 90), ...(r.named ? { sub: r.named } : {}), href: r.m.slug ? `https://polymarket.com/market/${r.m.slug}` : undefined },
          Number((r.yes! * 100).toFixed(1)),
          Math.round(r.volume),
          r.m.endDate ? r.m.endDate.slice(0, 10) : null
        ]),
        caption: `Polymarket · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · prices are odds, not forecasts`,
        palette: 'violet'
      };
      const top = rows[0];
      return {
        content:
          `Live Polymarket odds (${rows.length} markets${query ? ` matching "${query}"` : ''}). Top by volume: "${top.m.question}" — ${top.named ?? `${(top.yes! * 100).toFixed(0)}% for ${top.outcome}`}. ` +
          (rows.some((r) => r.named) ? 'Where a question has two names in place of Yes and No, the figure is the first name\'s; both are written under the question. ' : '') +
          'A sortable table is shown; remind the user these are market prices, not forecasts.',
        artifacts: [{ type: 'data_table', data }],
        citations: [{ url: 'https://polymarket.com', title: 'Polymarket' }]
      };
    } catch (err) {
      return {
        content: 'Polymarket did not answer right now. No card was shown. Say so in one line and do NOT invent odds.',
        failure: 'provider' as const,
        notice: { level: 'warn' as const, message: 'Prediction markets are not available right now.', fix: 'Try again in a few minutes.' }
      };
    }
  }
};

// -------------------------------------------------------------- funding rates ---

const DEFAULT_PERPS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT'];

interface PremiumIndex {
  symbol?: string;
  markPrice?: string;
  lastFundingRate?: string;
  nextFundingTime?: number;
}

interface FundingRow {
  symbol: string;
  ratePct: number;
  /** Hours between two payments. Contracts differ: 8, 4, 2 or 1. */
  hours: number;
  aprPct: number;
  mark?: number;
  next: string;
}
interface FundingRead {
  rows: FundingRow[];
  source: string;
  page: { url: string; title: string };
}

const HOUR = 3_600_000;
const fmtNext = (ms?: number): string => (ms ? new Date(ms).toISOString().slice(11, 16) + ' UTC' : '');
const fundingRow = (symbol: string, rate: number, hours: number, next: number | undefined, mark?: number): FundingRow => ({
  symbol: symbol.replace(/USDT$/, ''),
  ratePct: rate * 100,
  hours,
  aprPct: rate * (24 / hours) * 365 * 100,
  mark,
  next: fmtNext(next)
});

/** Binance lists only the contracts that do not pay every 8 hours. Changes rarely. */
const intervals = new TtlCache<Map<string, number>>(12 * HOUR, 1);
const binanceIntervals = (): Promise<Map<string, number>> =>
  intervals.getOrSet('all', async () => {
    const list = await fetchJson<{ symbol?: string; fundingIntervalHours?: number }[]>('https://fapi.binance.com/fapi/v1/fundingInfo', { timeoutMs: 6_000 });
    return new Map((list ?? []).flatMap((i) => (i.symbol && i.fundingIntervalHours ? [[i.symbol, i.fundingIntervalHours] as const] : [])));
  });

/** One call for every contract, with the mark price. */
const binanceFunding = async (symbols: string[], signal?: AbortSignal): Promise<FundingRead> => {
  const [all, every] = await Promise.all([fetchJson<PremiumIndex[]>('https://fapi.binance.com/fapi/v1/premiumIndex', { signal, timeoutMs: 6_000 }), binanceIntervals()]);
  const bySymbol = new Map((all ?? []).map((p) => [p.symbol, p]));
  return {
    rows: symbols.flatMap((s) => {
      const p = bySymbol.get(s);
      const rate = num(p?.lastFundingRate);
      return p && rate !== undefined ? [fundingRow(s, rate, every.get(s) ?? 8, p.nextFundingTime, num(p.markPrice))] : [];
    }),
    source: 'Binance USD-M',
    page: { url: 'https://www.binance.com/en/futures/funding-history', title: 'Binance funding rates' }
  };
};

/** One call per contract. Throws when OKX answered none of them: no answer is not the same as no such contract. */
const okxFunding = async (symbols: string[], signal?: AbortSignal): Promise<FundingRead> => {
  const settled = await Promise.allSettled(
    symbols.map(async (s): Promise<FundingRow[]> => {
      const inst = `${s.replace(/USDT$/, '')}-USDT-SWAP`;
      const res = await fetchJson<{ data?: { fundingRate?: string; fundingTime?: string; nextFundingTime?: string }[] }>(
        `https://www.okx.com/api/v5/public/funding-rate?instId=${encodeURIComponent(inst)}`,
        { signal, timeoutMs: 6_000 }
      );
      const row = res.data?.[0];
      const rate = num(row?.fundingRate);
      if (rate === undefined) return [];
      const [one, two] = [num(row?.fundingTime), num(row?.nextFundingTime)];
      // The time between two payments is the interval, whichever contract it is.
      const apart = one !== undefined && two !== undefined ? Math.round(Math.abs(two - one) / HOUR) : 0;
      return [fundingRow(s, rate, apart >= 1 && apart <= 24 ? apart : 8, one ?? two)];
    })
  );
  if (settled.every((r) => r.status === 'rejected')) throw (settled[0] as PromiseRejectedResult).reason;
  return {
    rows: settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
    source: 'OKX',
    page: { url: 'https://www.okx.com/trade-market/funding/swap', title: 'OKX funding rates' }
  };
};

/** Binance answers 451 (or 403) by region, and this server's region does not change between two questions. */
const binanceRefuses = new TtlCache<true>(24 * HOUR, 1);
const readFunding = async (symbols: string[], signal?: AbortSignal): Promise<FundingRead> => {
  if (!binanceRefuses.get('region')) {
    try {
      const read = await binanceFunding(symbols, signal);
      if (read.rows.length) return read;
    } catch (err) {
      if (signal?.aborted) throw err;
      if (err instanceof HttpStatusError && [403, 451].includes(err.status)) binanceRefuses.set('region', true);
    }
  }
  return okxFunding(symbols, signal);
};
/** Test helper. */
export const __resetMarketIntel = (): void => {
  binanceRefuses.clear();
  intervals.clear();
};

export const fundingRatesTool: ChatTool = {
  name: 'get_funding_rates',
  description:
    'Get LIVE crypto perpetual FUNDING RATES (Binance USD-M or OKX): the rate per payment, how often it is paid, and the yearly equivalent per contract. Positive funding = longs pay shorts (crowded long); deeply negative = crowded short. Use for crypto positioning/sentiment questions ("is the market overheated?", "funding on BTC"). Pass symbols like ["BTCUSDT"] or omit for the majors.',
  parameters: {
    type: 'object',
    properties: {
      symbols: { type: 'array', items: { type: 'string' }, description: 'Perp symbols, e.g. ["BTCUSDT","ETHUSDT"]. Omit for the majors.' }
    }
  },
  execute: async (args, signal) => {
    const wanted = (Array.isArray(args?.symbols) ? (args.symbols as unknown[]) : [])
      .map((s) => String(s).trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
      .filter(Boolean)
      .map((s) => (s.endsWith('USDT') ? s : `${s}USDT`));
    const symbols = wanted.length ? [...new Set(wanted)].slice(0, 10) : DEFAULT_PERPS;
    try {
      const { rows, source, page } = await readFunding(symbols, signal);
      if (!rows.length) {
        return {
          content: `${source} has no funding rate for ${symbols.join(', ')}. No card was shown. Say so and ask for the coin's symbol. Do NOT invent a rate.`,
          failure: 'empty' as const,
          notice: { level: 'warn' as const, message: `No funding rate for ${symbols.join(', ')}.`, fix: 'Check the symbols.' }
        };
      }
      const absent = symbols.map((s) => s.replace(/USDT$/, '')).filter((s) => !rows.some((r) => r.symbol === s));
      const data: DataTableArtifact = {
        title: 'Perp funding rates',
        subtitle: `${source}. Positive: longs pay shorts`,
        columns: [
          { label: 'Contract', kind: 'text' },
          { label: 'Rate', kind: 'deltaPercent', align: 'right' },
          { label: 'Paid every', kind: 'text', align: 'right' },
          { label: 'Per year', kind: 'deltaPercent', align: 'right' },
          ...(rows.some((r) => r.mark !== undefined) ? [{ label: 'Mark', kind: 'currency' as const, align: 'right' as const }] : []),
          { label: 'Next payment', kind: 'text', align: 'right' }
        ],
        rows: rows.map((r): DataTableRowCell[] => [
          r.symbol,
          Number(r.ratePct.toFixed(4)),
          `${r.hours} h`,
          Number(r.aprPct.toFixed(1)),
          ...(rows.some((x) => x.mark !== undefined) ? [r.mark ?? null] : []),
          r.next || null
        ]),
        caption: `${source}, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. Per year is the rate if every payment were like this one.`,
        palette: 'ocean'
      };
      // Contracts pay at different intervals, so only the yearly figure compares them.
      const hottest = [...rows].sort((a, b) => Math.abs(b.aprPct) - Math.abs(a.aprPct))[0];
      return {
        content: `Live perp funding from ${source} (${rows.length} contracts). Most stretched: ${hottest.symbol} at ${hottest.ratePct.toFixed(4)}% every ${hottest.hours} hours (${hottest.aprPct.toFixed(1)}% a year at that pace). ${absent.length ? `No rate for ${absent.join(', ')}: say so. ` : ''}Read the POSITIONING (who pays whom), don't restate the table.`,
        artifacts: [{ type: 'data_table', data }],
        citations: [page]
      };
    } catch (err) {
      if (signal?.aborted) throw err;
      console.warn(`[funding] ${(err as Error)?.message || 'failed'}`);
      return {
        content: 'Neither Binance nor OKX answered with funding rates right now. No card was shown. Say so in one line and do NOT invent rates.',
        failure: 'provider' as const,
        notice: { level: 'warn' as const, message: 'Funding rates are not available right now.', fix: 'Try again in a few minutes.' }
      };
    }
  }
};

// ---------------------------------------------------------------- stablecoins ---

interface PeggedAsset {
  name?: string;
  symbol?: string;
  price?: number | string;
  pegType?: string;
  pegMechanism?: string;
  circulating?: { peggedUSD?: number };
}

/** A stablecoin further than this from one dollar is marked. */
const OFF_PEG_PERCENT = 0.3;

export const stablecoinsTool: ChatTool = {
  name: 'get_stablecoins',
  description:
    'Get the LIVE stablecoin board (DefiLlama) — circulating supply, price and how far each of the largest USD stablecoins is from one dollar, with those off their peg marked. Use for "is USDT/USDC on peg", stablecoin supply trends, or crypto risk checks.',
  parameters: {
    type: 'object',
    properties: {
      limit: { type: 'number', description: 'How many coins (default 8, max 12).' }
    }
  },
  execute: async (args, signal) => {
    const limit = Math.max(3, Math.min(12, num(args?.limit) ?? 8));
    try {
      const data = await fetchJson<{ peggedAssets?: PeggedAsset[] }>('https://stablecoins.llama.fi/stablecoins?includePrices=true', { signal });
      const coins = (data.peggedAssets ?? [])
        .filter((a) => a.pegType === 'peggedUSD')
        .map((a) => ({
          name: a.name ?? a.symbol ?? '?',
          symbol: a.symbol ?? '',
          mcap: a.circulating?.peggedUSD ?? 0,
          price: num(a.price),
          mechanism: a.pegMechanism ?? '—'
        }))
        .sort((a, b) => b.mcap - a.mcap)
        .slice(0, limit);
      if (!coins.length) throw new Error('no pegged assets returned');
      const table: DataTableArtifact = {
        title: 'Stablecoins',
        subtitle: 'DefiLlama · USD-pegged, by circulating supply',
        columns: [
          { label: 'Coin', kind: 'text' },
          { label: 'Supply', kind: 'currency', align: 'right' },
          { label: 'Price', kind: 'number', align: 'right' },
          { label: 'Away from $1', kind: 'deltaPercent', align: 'right' },
          { label: 'Mechanism', kind: 'badge', align: 'right' }
        ],
        rows: coins.map((c): DataTableRowCell[] => {
          const off = c.price !== undefined ? Number(((c.price - 1) * 100).toFixed(2)) : null;
          return [
            { value: c.name, sub: c.symbol },
            c.mcap,
            c.price !== undefined ? Number(c.price.toFixed(4)) : null,
            off,
            { value: Math.abs(off ?? 0) > OFF_PEG_PERCENT ? 'Off its peg' : c.mechanism }
          ];
        }),
        caption: `DefiLlama · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · more than ${OFF_PEG_PERCENT}% away from one dollar counts as off its peg`,
        palette: 'mono'
      };
      const depegged = coins.filter((c) => c.price !== undefined && Math.abs((c.price - 1) * 100) > OFF_PEG_PERCENT);
      const total = coins.reduce((s, c) => s + c.mcap, 0);
      return {
        content:
          `Live stablecoin board: top ${coins.length} = $${(total / 1e9).toFixed(1)}B circulating. ` +
          (depegged.length ? `Off their peg: ${depegged.map((d) => `${d.symbol} ${((d.price! - 1) * 100).toFixed(2)}%`).join(', ')}.` : `All of them are within ${OFF_PEG_PERCENT}% of one dollar.`) +
          ' Comment on supply shifts or peg stress, not the raw list.',
        artifacts: [{ type: 'data_table', data: table }],
        citations: [{ url: 'https://defillama.com/stablecoins', title: 'DefiLlama stablecoins' }]
      };
    } catch (err) {
      return {
        content: 'DefiLlama did not answer right now. No card was shown. Say so in one line and do NOT give supplies or prices from memory.',
        failure: 'provider' as const,
        notice: { level: 'warn' as const, message: 'Stablecoin figures are not available right now.', fix: 'Try again in a few minutes.' }
      };
    }
  }
};

// ----------------------------------------------------------- COT positioning ---

// CFTC "Legacy — Futures Only" weekly report via the public Socrata API (keyless).
const COT_URL =
  'https://publicreporting.cftc.gov/resource/6dca-aqww.json?' +
  '$select=cftc_contract_market_code,market_and_exchange_names,report_date_as_yyyy_mm_dd,noncomm_positions_long_all,noncomm_positions_short_all,' +
  'change_in_noncomm_long_all,change_in_noncomm_short_all,open_interest_all&$order=report_date_as_yyyy_mm_dd%20DESC&$limit=1500';

const DEFAULT_COT_MARKETS = ['GOLD', 'SILVER', 'CRUDE OIL', 'S&P 500', 'NASDAQ', 'EURO', 'YEN', '10-YEAR', 'BITCOIN'];

/**
 * The main contract people mean by a plain name, by the CFTC's own code: the code stays when the name changes ("WTI-PHYSICAL"
 * holds no "crude oil"), and a name alone also fits the small and the foreign contracts beside the main one.
 */
const COT_CODES: readonly (readonly [code: string, asked: string, title: RegExp])[] = [
  ['088691', 'gold', /gold/i], ['084691', 'silver', /silver/i], ['085692', 'copper', /copper/i], ['076651', 'platinum', /platinum/i], ['075651', 'palladium', /palladium/i],
  ['067651', 'crude oil|crude|oil|wti|wti crude|wti crude oil|us oil', /wti|crude/i], ['023651', 'natural gas|nat gas|gas|henry hub', /nat/i], ['111659', 'gasoline|rbob', /gasoline|rbob/i], ['022651', 'heating oil|diesel', /heating|ulsd|diesel/i],
  ['13874A', 's&p 500|s&p|sp500|spx|e mini s&p 500|us stocks|stocks', /s&p/i], ['209742', 'nasdaq|nasdaq 100', /nasdaq/i], ['239742', 'russell|russell 2000', /russell/i], ['124603', 'dow|dow jones|djia', /djia|dow/i], ['1170E1', 'vix|volatility', /vix/i],
  ['099741', 'euro|euro fx|eur|eurusd|eur usd', /^euro fx/i], ['097741', 'yen|japanese yen|jpy|usdjpy|usd jpy', /yen/i], ['096742', 'pound|british pound|sterling|gbp|gbpusd|gbp usd', /pound/i], ['092741', 'swiss franc|franc|chf', /franc/i],
  ['090741', 'canadian dollar|cad', /canadian/i], ['232741', 'australian dollar|aussie|aud', /australian/i], ['112741', 'new zealand dollar|kiwi|nzd', /zealand|^nz/i], ['095741', 'mexican peso|peso|mxn', /peso/i], ['098662', 'dollar index|us dollar|dollar|dxy|usd', /usd|dollar index/i],
  ['043602', '10 year|10 year treasury|10 year note|10y|treasuries|treasury|us 10 year', /10/], ['042601', '2 year|2 year treasury|2 year note|2y', /2/], ['044601', '5 year|5 year treasury|5 year note|5y', /5/], ['020601', '30 year|30 year treasury|bond|bonds|30y|long bond', /bond/i],
  ['133741', 'bitcoin|btc', /bitcoin/i], ['146021', 'ether|ethereum|eth', /ether/i],
  ['002602', 'corn', /corn/i], ['001602', 'wheat', /wheat/i], ['005602', 'soybeans|soybean|soy', /soybean/i], ['083731', 'coffee', /coffee/i], ['080732', 'sugar', /sugar/i], ['073732', 'cocoa', /cocoa/i], ['033661', 'cotton', /cotton/i], ['057642', 'live cattle|cattle', /cattle/i], ['054642', 'lean hogs|hogs', /hogs/i]
];
const cotWords = (s: string): string => s.toLowerCase().replace(/[^a-z0-9&]+/g, ' ').replace(/\b(\d+) yr\b/g, '$1 year').replace(/\b(?:futures?|contracts?|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
const COT_BY_NAME = new Map(COT_CODES.flatMap((c) => c[1].split('|').map((n) => [n, c] as const)));

/** The row of the contract these words mean: the main one by its code, else the most traded of those that hold every word. */
const cotRow = (week: readonly CotRow[], asked: string): CotRow | undefined => {
  const words = cotWords(asked);
  if (!words) return undefined;
  const known = COT_BY_NAME.get(words);
  // The title is checked too: a code that ever means something else must not put its figures under this name.
  const main = known && week.find((r) => r.cftc_contract_market_code?.trim() === known[0] && known[2].test(r.market_and_exchange_names ?? ''));
  if (main) return main;
  const each = words.split(' ');
  return week
    .filter((r) => {
      const name = ` ${cotWords(r.market_and_exchange_names ?? '')} `;
      return each.every((w) => name.includes(` ${w} `));
    })
    .sort((a, b) => (num(b.open_interest_all) ?? 0) - (num(a.open_interest_all) ?? 0))[0];
};

interface CotRow {
  cftc_contract_market_code?: string;
  market_and_exchange_names?: string;
  report_date_as_yyyy_mm_dd?: string;
  noncomm_positions_long_all?: string;
  noncomm_positions_short_all?: string;
  change_in_noncomm_long_all?: string;
  change_in_noncomm_short_all?: string;
  open_interest_all?: string;
}

export const cotPositioningTool: ChatTool = {
  name: 'get_cot_positioning',
  description:
    "Get the LIVE weekly COT (Commitments of Traders) speculative positioning from the CFTC — non-commercial net longs and the week's change for major futures (gold, oil, S&P, FX, rates, bitcoin). Use for 'how are speculators positioned in X', crowded-trade checks, or macro positioning context. Data is weekly (Tuesday positions, Friday release).",
  parameters: {
    type: 'object',
    properties: {
      markets: { type: 'array', items: { type: 'string' }, description: 'Market name filters, e.g. ["gold","crude","s&p"]. Omit for the standard macro set.' }
    }
  },
  execute: async (args, signal) => {
    const wanted = (Array.isArray(args?.markets) ? (args.markets as unknown[]) : [])
      .map((s) => String(s).trim())
      .filter(Boolean);
    const filters = wanted.length ? wanted.slice(0, 10) : DEFAULT_COT_MARKETS;
    try {
      const rows = await fetchJson<CotRow[]>(COT_URL, { signal, timeoutMs: 15_000 });
      const latestDate = rows?.[0]?.report_date_as_yyyy_mm_dd;
      if (!latestDate) throw new Error('no report rows returned');
      const week = rows.filter((r) => r.report_date_as_yyyy_mm_dd === latestDate);
      const found = filters.map((f) => cotRow(week, f));
      const absent = filters.filter((_, i) => !found[i]);
      const picked = found
        .filter((r): r is CotRow => !!r)
        .filter((r, i, arr) => arr.findIndex((x) => x.market_and_exchange_names === r.market_and_exchange_names) === i);
      if (!picked.length) {
        return {
          content: `The latest COT report (${latestDate.slice(0, 10)}) had no markets matching ${filters.join(', ')}. Try broader names ("gold", "crude", "euro").`,
          failure: 'empty' as const,
          notice: { level: 'warn' as const, message: 'No market in the report matches that name.' }
        };
      }
      const table: DataTableArtifact = {
        title: 'COT — speculative positioning',
        subtitle: `Non-commercial futures · week of ${latestDate.slice(0, 10)}`,
        columns: [
          { label: 'Market', kind: 'text' },
          { label: 'Net spec', kind: 'delta', align: 'right' },
          { label: 'Δ week', kind: 'delta', align: 'right' },
          { label: 'Long', kind: 'number', align: 'right' },
          { label: 'Short', kind: 'number', align: 'right' },
          { label: 'OI', kind: 'number', align: 'right' }
        ],
        rows: picked.map((r): DataTableRowCell[] => {
          const long = num(r.noncomm_positions_long_all) ?? null;
          const short = num(r.noncomm_positions_short_all) ?? null;
          const dLong = num(r.change_in_noncomm_long_all);
          const dShort = num(r.change_in_noncomm_short_all);
          const [name, exchange] = (r.market_and_exchange_names ?? '').split(' - ').map((s) => s.trim());
          // A figure the report leaves out stays empty: a nought would read as "no positions".
          return [
            { value: name.slice(0, 40), ...(exchange ? { sub: exchange } : {}) },
            long !== null && short !== null ? long - short : null,
            dLong !== undefined && dShort !== undefined ? dLong - dShort : null,
            long, short, num(r.open_interest_all) ?? null
          ];
        }),
        caption: 'CFTC Legacy futures-only · Tuesday positions, released Fridays',
        palette: 'mono'
      };
      return {
        content:
          `COT positioning, week of ${latestDate.slice(0, 10)} (${picked.length} markets). ` +
          (absent.length ? `The report has no market for ${absent.join(', ')}: say so, and give no figure for it. ` : '') +
          `The contracts are ${picked.map((r) => (r.market_and_exchange_names ?? '').trim()).join('; ')}. ` +
          'Read the EXTREMES and week-over-week swings (crowded longs/shorts), not every row. Note the data is as of Tuesday.',
        artifacts: [{ type: 'data_table', data: table }],
        citations: [{ url: 'https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm', title: 'CFTC Commitments of Traders' }],
        ...(absent.length ? { notice: { level: 'info' as const, message: `The report has no market called ${absent.join(', ')}.` } } : {})
      };
    } catch (err) {
      return {
        content: 'The CFTC did not answer right now. No card was shown. Say so in one line and do NOT recite remembered positioning.',
        failure: 'provider' as const,
        notice: { level: 'warn' as const, message: 'The positioning report is not available right now.', fix: 'Try again in a few minutes.' }
      };
    }
  }
};

export const MARKET_INTEL_TOOLS: ChatTool[] = [predictionsTool, fundingRatesTool, stablecoinsTool, cotPositioningTool];
