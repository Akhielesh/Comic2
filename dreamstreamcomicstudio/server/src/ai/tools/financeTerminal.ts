// Finance Terminal tools — the dataviz/finance power-pack the markets agent uses to
// assemble a full terminal in chat:
//   • render_table          — a typed, sortable data table from model-provided rows
//   • render_heatmap         — a green→red market/sector heatmap
//   • build_finance_terminal — fetches LIVE quotes and assembles a composite terminal
//                              (focus quote + KPI ribbon + watchlist + heatmap + news)
//
// render_table / render_heatmap are pure (no network): they validate + normalize the
// structure into an artifact the client draws. build_finance_terminal is the only one
// that hits the network, and it degrades gracefully per-symbol.

import type { ChatTool, ToolExecResult } from './types.js';
import { getLightQuotes, getMapQuotes, getStockQuote, marketSymbol, staleLine, type LightQuote, type MapQuote } from './stocks.js';
import { stampText, stampTogether, stampWhen } from './stamp.js';
import { ORIGIN_PARAMS, originOf } from './origin.js';
import type {
  ChartArtifact,
  DataTableArtifact,
  DataTableColumn,
  DataTableRowCell,
  HeatmapArtifact,
  HeatmapCell,
  FinanceTerminalArtifact,
  MetricBoardArtifact
} from '../../../../apiTypes.js';

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const numOr = (v: unknown): number | undefined => {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const compact = (n?: number): string => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
};
const pct = (n?: number): string => (typeof n === 'number' ? `${n >= 0 ? '+' : ''}${n.toFixed(2)}%` : '—');

// ----------------------------------------------------------------- render_table -----

const COLUMN_KINDS = ['text', 'number', 'currency', 'percent', 'delta', 'deltaPercent', 'spark', 'badge'];

const normalizeColumns = (raw: unknown[]): DataTableColumn[] =>
  raw
    .map((c): DataTableColumn | null => {
      const o = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
      const label = str(o.label);
      if (!label) return null;
      const kind = COLUMN_KINDS.includes(String(o.kind)) ? (o.kind as DataTableColumn['kind']) : 'text';
      const align = ['left', 'right', 'center'].includes(String(o.align)) ? (o.align as DataTableColumn['align']) : undefined;
      return { label, kind, align, currency: str(o.currency), sortable: typeof o.sortable === 'boolean' ? o.sortable : undefined };
    })
    .filter((c): c is DataTableColumn => c !== null)
    .slice(0, 12);

const normalizeCell = (raw: unknown): DataTableRowCell => {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' || typeof raw === 'string') return raw;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const o = raw as Record<string, unknown>;
    const spark = arr(o.spark).map(Number).filter((n) => Number.isFinite(n));
    return {
      value: typeof o.value === 'number' || typeof o.value === 'string' ? (o.value as string | number) : o.value == null ? null : String(o.value),
      spark: spark.length ? spark : undefined,
      color: str(o.color),
      sub: str(o.sub),
      href: str(o.href),
      currency: str(o.currency)
    };
  }
  return String(raw);
};

const tableTool: ChatTool = {
  name: 'render_table',
  description:
    'Draw a sortable table from data a tool returned this turn or the person gave: comparisons, schedules, screeners, lists. Rows are arrays of cells aligned to the columns, and each column says how its cells render (delta: signed, green or red; spark: a small line from numbers; badge: a chip). It fetches nothing: NEVER type a stock or crypto price, a % or a market cap from memory. Those come from get_stock, crypto_price or build_finance_terminal first (that one already draws a watchlist). A clean table of made-up numbers is worse than no table. Keep prose brief.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      subtitle: { type: 'string' },
      caption: { type: 'string', description: 'A note under the table: what a column means or leaves out. The source goes in source, not here.' },
      ...ORIGIN_PARAMS,
      palette: { type: 'string', enum: ['brand', 'ocean', 'sunset', 'violet', 'bull', 'bear', 'mono'] },
      columns: {
        type: 'array',
        description: 'Column definitions in display order.',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            kind: { type: 'string', enum: COLUMN_KINDS, description: 'How cells render. Default "text".' },
            align: { type: 'string', enum: ['left', 'right', 'center'] },
            currency: { type: 'string', description: 'ISO currency for "currency" cells, e.g. "USD".' },
            sortable: { type: 'boolean' }
          },
          required: ['label']
        }
      },
      rows: {
        type: 'array',
        description: 'Each row is an ARRAY of cells aligned to columns. A cell is a value (string/number) or an object {value, spark:[numbers], color:"#hex", sub:"second line", href:"url"}.',
        items: {
          type: 'array',
          // A cell is a primitive value OR a rich object. An explicit union keeps the
          // schema valid for strict function-calling models (an empty `items: {}` schema
          // makes some providers reject the whole call).
          items: {
            anyOf: [
              { type: 'string' },
              { type: 'number' },
              { type: 'boolean' },
              { type: 'null' },
              {
                type: 'object',
                properties: {
                  value: { type: ['string', 'number', 'boolean', 'null'] },
                  spark: { type: 'array', items: { type: 'number' } },
                  color: { type: 'string' },
                  sub: { type: 'string' },
                  href: { type: 'string' }
                }
              }
            ]
          }
        }
      },
      sort: {
        type: 'object',
        properties: { column: { type: 'number', description: '0-based column index to sort by.' }, dir: { type: 'string', enum: ['asc', 'desc'] } }
      }
    },
    required: ['columns', 'rows']
  },
  execute: async (args): Promise<ToolExecResult> => {
    const columns = normalizeColumns(arr(args.columns));
    if (!columns.length) return { content: 'No usable columns were provided for the table (each needs a label).' };
    const rows = arr(args.rows)
      .map((r) => arr(r).map(normalizeCell))
      .filter((r) => r.length > 0)
      .slice(0, 200);
    if (!rows.length) return { content: 'No usable rows were provided for the table.' };
    const sortRaw = args.sort && typeof args.sort === 'object' ? (args.sort as Record<string, unknown>) : undefined;
    const sort =
      sortRaw && typeof sortRaw.column === 'number' && sortRaw.column >= 0 && sortRaw.column < columns.length
        ? { column: Math.round(sortRaw.column), dir: sortRaw.dir === 'asc' ? ('asc' as const) : ('desc' as const) }
        : undefined;
    const data: DataTableArtifact = {
      title: str(args.title),
      subtitle: str(args.subtitle),
      caption: str(args.caption),
      palette: str(args.palette),
      columns,
      rows,
      sort,
      source: originOf(args)
    };
    return {
      content: `Rendered a ${rows.length}-row table${data.title ? ` ("${data.title}")` : ''} with ${columns.length} columns. A sortable table is shown to the user.`,
      artifacts: [{ type: 'data_table', data }]
    };
  }
};

// --------------------------------------------------------------- render_heatmap -----

const normalizeHeatCells = (raw: unknown[]): HeatmapCell[] =>
  raw
    .map((c): HeatmapCell | null => {
      const o = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
      const label = str(o.label);
      if (!label) return null;
      return { label, value: numOr(o.value), sub: str(o.sub), weight: numOr(o.weight), href: str(o.href) };
    })
    .filter((c): c is HeatmapCell => c !== null)
    .slice(0, 64);

/** Four of the largest US companies in each sector. Only the names live here: what they are worth and how they moved is read. */
const US_MAP: [group: string, symbols: string[]][] = [
  ['Technology', ['NVDA', 'AAPL', 'MSFT', 'AVGO']],
  ['Communication', ['GOOGL', 'META', 'NFLX', 'TMUS']],
  ['Shops and cars', ['AMZN', 'TSLA', 'HD', 'MCD']],
  ['Finance', ['BRK-B', 'JPM', 'V', 'MA']],
  ['Health care', ['LLY', 'JNJ', 'UNH', 'ABBV']],
  ['Household goods', ['WMT', 'COST', 'PG', 'KO']],
  ['Industry', ['GE', 'CAT', 'RTX', 'BA']],
  ['Energy', ['XOM', 'CVX', 'COP', 'SLB']],
  ['Utilities', ['NEE', 'SO', 'DUK', 'CEG']],
  ['Materials', ['LIN', 'SHW', 'FCX', 'NEM']],
  ['Property', ['PLD', 'AMT', 'WELL', 'EQIX']]
];

/** A map from live quotes: one call for all of them. The size of a tile is the company's market value, or all are equal. */
const liveMap = async (groups: { name?: string; symbols: string[] }[], args: Record<string, unknown>, signal?: AbortSignal): Promise<ToolExecResult> => {
  const { quotes, missing } = await getMapQuotes(groups.flatMap((g) => g.symbols), signal);
  const found = new Map(quotes.map((q) => [q.symbol, q]));
  const measured = quotes.length > 1 && quotes.every((q) => q.marketCap && q.currency === quotes[0].currency);
  const cell = (q: MapQuote): HeatmapCell => ({
    label: q.symbol,
    value: q.changePercent,
    ...(q.name && q.name !== q.symbol ? { name: q.name } : {}),
    sub: q.price.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 }),
    ...(measured ? { weight: q.marketCap } : {}),
    href: `https://finance.yahoo.com/quote/${encodeURIComponent(q.symbol)}`
  });
  const seen = new Set<string>();
  const filled = groups.flatMap((g) => {
    const cells = [...new Set(g.symbols.map(marketSymbol))].flatMap((s) => {
      const q = found.get(s);
      if (!q || seen.has(s)) return [];
      seen.add(s);
      return [cell(q)];
    });
    return cells.length ? [{ ...(g.name ? { name: g.name } : {}), cells }] : [];
  });
  if (!filled.length) {
    return {
      content: `No source has prices for ${missing.slice(0, 12).join(', ')} right now. No card was shown. Say that in one line and do NOT give prices from memory.`,
      failure: 'provider',
      notice: { level: 'warn', message: 'No live prices right now.', fix: 'Try again in a minute.' }
    };
  }
  const stamp = stampTogether(quotes.map((q) => q.stamp));
  const named = filled.some((g) => g.name);
  const data: HeatmapArtifact = {
    title: str(args.title),
    subtitle: str(args.subtitle),
    unit: '%',
    ...(named ? { groups: filled } : { cells: filled.flatMap((g) => g.cells) }),
    ...(measured ? { sizedBy: 'market value' } : {}),
    ...(stamp ? { stamp } : {}),
    ...(missing.length ? { missing } : {})
  };
  const moved = quotes.filter((q): q is MapQuote & { changePercent: number } => q.changePercent !== undefined).sort((a, b) => b.changePercent - a.changePercent);
  return {
    content: [
      `Market map of ${quotes.length} names: ${moved.filter((q) => q.changePercent > 0).length} up, ${moved.filter((q) => q.changePercent < 0).length} down today.`,
      moved.length ? `Most: ${moved.slice(0, 3).map((q) => `${q.symbol} ${pct(q.changePercent)}`).join(', ')}. Least: ${moved.slice(-3).reverse().map((q) => `${q.symbol} ${pct(q.changePercent)}`).join(', ')}.` : '',
      missing.length ? `No price for ${missing.join(', ')}: say so and do NOT give one from memory.` : '',
      stampText(stamp),
      'The map is shown to the user: say in a line what stands out, do not list the tiles.'
    ].filter(Boolean).join(' '),
    artifacts: [{ type: 'market_heatmap', data }]
  };
};
const symbolList = (raw: unknown): string[] => arr(raw).map((s) => String(s).trim()).filter((s) => /^[\w^.=-]{1,15}$/.test(s));

const heatmapTool: ChatTool = {
  name: 'render_heatmap',
  description:
    'Render a market HEATMAP — a grid of tiles colored green→red by their value (a change %, by default) — from data you have ALREADY fetched. Use it to show breadth at a glance: a sector map, an index\'s movers, a watchlist\'s day. Provide either flat `cells` or `groups` (e.g. one group per sector), each cell = {label, value (the % that colors it), sub (price/cap), weight (optional, sizes the tile by e.g. market cap)}. CRITICAL: figures you pass yourself must come from a tool; NEVER invent them. For shares, funds, indices or coins do not pass figures at all: pass `symbols` (or `groups` with `symbols`) and the server reads the price, the change and the market value of up to 48 names itself. For "how is the market doing" or "a map of the market" pass `market: "us"` alone. Keep prose brief.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      subtitle: { type: 'string' },
      market: { type: 'string', enum: ['us'], description: '"us": the largest US companies of all eleven sectors, read live. Nothing else is needed.' },
      symbols: { type: 'array', items: { type: 'string' }, description: 'Tickers to read live and draw, up to 48. Use this instead of cells for anything with a ticker.' },
      unit: { type: 'string', description: 'Value unit shown on tiles (default "%").' },
      caption: { type: 'string' },
      cells: {
        type: 'array',
        description: 'Flat tiles (use this OR groups).',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            value: { type: 'number', description: 'Drives the color (a change %).' },
            sub: { type: 'string' },
            weight: { type: 'number', description: 'Relative tile size, e.g. market cap.' }
          },
          required: ['label']
        }
      },
      groups: {
        type: 'array',
        description: 'Grouped tiles, e.g. one group per sector.',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            symbols: { type: 'array', items: { type: 'string' }, description: 'Tickers of the group, read live. Use this or cells.' },
            cells: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'number' }, sub: { type: 'string' }, weight: { type: 'number' } }, required: ['label'] } }
          }
        }
      }
    }
  },
  execute: async (args, signal): Promise<ToolExecResult> => {
    const byName = arr(args.groups).flatMap((g) => {
      const o = (g && typeof g === 'object' ? g : {}) as Record<string, unknown>;
      const symbols = symbolList(o.symbols);
      return symbols.length ? [{ name: str(o.name), symbols }] : [];
    });
    const listed = symbolList(args.symbols);
    const wanted = byName.length ? byName : listed.length ? [{ symbols: listed }] : args.market === 'us' ? US_MAP.map(([name, symbols]) => ({ name, symbols })) : [];
    if (wanted.length) {
      let room = 48;
      return liveMap(wanted.map((g) => { const symbols = g.symbols.slice(0, room); room -= symbols.length; return { ...g, symbols }; }).filter((g) => g.symbols.length), args, signal);
    }
    const rawGroups = arr(args.groups)
      .map((g): { name?: string; cells: HeatmapCell[] } | null => {
        const o = (g && typeof g === 'object' ? g : {}) as Record<string, unknown>;
        const cells = normalizeHeatCells(arr(o.cells));
        return cells.length ? { name: str(o.name), cells } : null;
      })
      .filter((g): g is { name?: string; cells: HeatmapCell[] } => g !== null)
      .slice(0, 16);
    const flatCells = normalizeHeatCells(arr(args.cells));
    if (!rawGroups.length && !flatCells.length) return { content: 'No usable tiles were provided for the heatmap (each needs a label).' };
    const data: HeatmapArtifact = {
      title: str(args.title),
      subtitle: str(args.subtitle),
      unit: str(args.unit),
      caption: str(args.caption),
      groups: rawGroups.length ? rawGroups : undefined,
      cells: rawGroups.length ? undefined : flatCells
    };
    const n = rawGroups.length ? rawGroups.reduce((a, g) => a + g.cells.length, 0) : flatCells.length;
    return { content: `Rendered a heatmap with ${n} tiles. A market map is shown to the user.`, artifacts: [{ type: 'market_heatmap', data }] };
  }
};

// ----------------------------------------------------- build_finance_terminal -----

const YIELD_SYMBOL = /^\^(TNX|TYX|FVX|IRX)$/;

const lightRow = (q: LightQuote): DataTableRowCell[] => [
  { value: q.symbol },
  { value: q.name || q.symbol },
  { value: q.price, currency: q.currency },
  q.changePercent ?? null,
  { spark: q.spark }
];

const buildTerminalTool: ChatTool = {
  name: 'build_finance_terminal',
  description:
    'Assemble a LIVE finance terminal panel in one call: a focus quote, an index/KPI ribbon, a watchlist table, a sector/market heatmap and a news rail — all from REAL, freshly-fetched quotes (this is the source of truth for any market figures; never type prices yourself). Use whenever the user wants a market dashboard, overview, "terminal", watchlist, or to track several tickers at once. Pass `focus` (one ticker for the featured chart), `symbols` (the watchlist), and optionally `indices` (e.g. ["^GSPC","^IXIC","^DJI"]). ONLY use the tickers the user actually named or that are clearly implied — do NOT pad the list with default/example stocks (Apple, Tesla, Microsoft, …) the user didn\'t ask about. If the user wants a dashboard but named no tickers, ask which ones first. The composite carries the numbers — add a short, insightful read of breadth, leaders/laggards and what\'s notable.',
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Panel title, e.g. "Tech watchlist" or "Markets today".' },
      subtitle: { type: 'string' },
      focus: { type: 'string', description: 'Ticker for the featured rich quote/chart, e.g. "AAPL", "BTC-USD", "^GSPC".' },
      symbols: { type: 'array', items: { type: 'string' }, description: 'Watchlist tickers for the table + heatmap.' },
      indices: { type: 'array', items: { type: 'string' }, description: 'Index/benchmark tickers for the KPI ribbon, e.g. ["^GSPC","^IXIC","^DJI","^VIX"].' }
    }
  },
  execute: async (args, signal): Promise<ToolExecResult> => {
    const focusSym = str(args.focus);
    const symbols = arr(args.symbols).map((s) => String(s).trim()).filter(Boolean).slice(0, 16);
    const indices = arr(args.indices).map((s) => String(s).trim()).filter(Boolean).slice(0, 6);
    if (!focusSym && !symbols.length && !indices.length) {
      return { content: 'Provide a focus ticker and/or a list of symbols to build a terminal.' };
    }

    // Focus quote (with everything around it), then the watchlist and the indices as one list, so a symbol in both is
    // read once.
    const [focus, light, map] = await Promise.all([
      focusSym
        ? getStockQuote(focusSym, signal).catch((err: unknown) => {
            if (signal?.aborted) throw err;
            return undefined;
          })
        : Promise.resolve(undefined),
      getLightQuotes([...symbols, ...indices], signal),
      // Only for the size of a tile: the market values come in one call for all of them, or the tiles are equal.
      symbols.length > 1 ? getMapQuotes(symbols, signal).catch(() => undefined) : undefined
    ]);
    const caps = new Map<string, number>((map?.quotes ?? []).flatMap((q) => (q.marketCap ? [[q.symbol, q.marketCap] as const] : [])));
    const priced = new Map(light.quotes.map((q) => [q.symbol, q]));
    const pick = (list: string[]): LightQuote[] => [...new Set(list.map(marketSymbol))].flatMap((sym) => priced.get(sym) ?? []);
    const watch = pick(symbols);
    const idx = pick(indices);
    // Say what has no price, so nobody fills the gap from memory.
    const failed = [...(focusSym && !focus ? [focusSym] : []), ...light.missing];

    if (!focus && !watch.length && !idx.length) {
      return {
        content: `No source has prices for ${failed.join(', ')} right now. No card was shown. Say that in one line and do NOT invent prices or give them from memory.`,
        failure: 'provider',
        notice: { level: 'warn', message: 'No live prices right now.', fix: 'Try again in a minute.' }
      };
    }
    const stamp = stampTogether([focus?.stamp, ...watch.map((q) => q.stamp), ...idx.map((q) => q.stamp)]);

    // KPI ribbon from indices.
    const metrics: MetricBoardArtifact | undefined = idx.length
      ? {
          columns: Math.min(4, idx.length) as 1 | 2 | 3 | 4,
          tiles: idx.map((q) => ({
            label: q.name || q.symbol,
            value: q.price >= 1000 ? Math.round(q.price).toLocaleString('en-US') : q.price.toFixed(2),
            // The Treasury yield symbols are percentages, not prices.
            unit: YIELD_SYMBOL.test(q.symbol) ? '%' : undefined,
            deltaPercent: q.changePercent,
            delta: q.change,
            // A rise in an index is up, not good: the pill says which way, the tile takes no side.
            spark: q.spark
          }))
        }
      : undefined;

    // Watchlist table.
    const table: DataTableArtifact | undefined = watch.length
      ? {
          title: 'Watchlist',
          palette: 'ocean',
          sort: { column: 3, dir: 'desc' },
          columns: [
            { label: 'Symbol', kind: 'badge' },
            { label: 'Name', kind: 'text' },
            { label: 'Price', kind: 'currency' },
            { label: 'Chg %', kind: 'deltaPercent' },
            { label: 'Trend', kind: 'spark' }
          ],
          rows: watch.map(lightRow)
        }
      : undefined;

    // Heatmap from the watchlist's day.
    const moved = watch.filter((q): q is LightQuote & { changePercent: number } => q.changePercent !== undefined);
    const measured = moved.length > 1 && moved.every((q) => caps.has(q.symbol) && q.currency === moved[0].currency);
    const heatmap: HeatmapArtifact | undefined = moved.length
      ? {
          title: 'Movers',
          unit: '%',
          ...(measured ? { sizedBy: 'market value' } : {}),
          cells: moved.map((q) => ({ label: q.symbol, value: q.changePercent, sub: q.price.toFixed(2), ...(q.name && q.name !== q.symbol ? { name: q.name } : {}), ...(measured ? { weight: caps.get(q.symbol) } : {}) }))
        }
      : undefined;

    const news = focus?.headlines?.slice(0, 6).map((h) => ({ title: h.title, url: h.url, source: h.source, publishedAt: h.publishedAt }));

    // Relative-performance overlay: rebase each watchlist member's recent sparkline to
    // % change from a common start, so the terminal shows who's leading on ONE chart
    // (not just today's % in the table/heatmap) — a true side-by-side trend compare.
    const sparked = watch.filter((q) => q.spark && q.spark.length > 1);
    let perfChart: ChartArtifact | undefined;
    if (sparked.length >= 2) {
      const n = Math.min(...sparked.map((q) => q.spark!.length));
      if (n >= 2) {
        const series = sparked.map((q) => {
          const tail = q.spark!.slice(-n);
          const base = tail[0] || tail.find((v) => v) || 1;
          return { name: q.symbol, points: tail.map((c, i) => ({ x: i, y: base ? (c / base - 1) * 100 : 0 })) };
        });
        perfChart = { variant: 'line', title: 'Relative performance', subtitle: `% change, last ${n} closes`, series, unit: '%', palette: 'brand' };
      }
    }

    const data: FinanceTerminalArtifact = {
      title: str(args.title) || (focus ? `${focus.name || focus.symbol} and the market` : 'Markets'),
      subtitle: str(args.subtitle),
      asOf: stamp ? [stamp.source, stampWhen(stamp.at)].filter(Boolean).join(', ') : undefined,
      stamp,
      missing: failed.length ? failed : undefined,
      palette: 'mono',
      focus,
      metrics,
      table,
      ...(idx.length ? { indices: idx } : {}),
      ...(watch.length ? { watch } : {}),
      heatmap,
      charts: perfChart ? [perfChart] : undefined,
      news
    };

    // Compact text summary for the model to reason over (it should add the READ).
    const lines: string[] = [];
    if (focus) lines.push(`Focus ${focus.symbol}: ${focus.price.toFixed(2)} ${pct(focus.changePercent)}.`);
    if (idx.length) lines.push(`Indices — ${idx.map((q) => `${q.name || q.symbol} ${pct(q.changePercent)}`).join(', ')}.`);
    if (moved.length) {
      const sorted = [...moved].sort((a, b) => b.changePercent - a.changePercent);
      const top = sorted[0];
      const bottom = sorted[sorted.length - 1];
      const up = moved.filter((q) => q.changePercent > 0).length;
      const down = moved.filter((q) => q.changePercent < 0).length;
      lines.push(`Watchlist (${watch.length}): ${up} up / ${down} down. Leader ${top.symbol} ${pct(top.changePercent)}, laggard ${bottom.symbol} ${pct(bottom.changePercent)}.`);
    }
    if (failed.length) lines.push(`NOTE: no source has a price for ${failed.join(', ')}: they are not on the panel. Say so; do NOT fill in prices for them from memory.`);
    lines.push(stampText(stamp), staleLine([...(focus ? [focus] : []), ...watch, ...idx]));
    lines.push('A live finance terminal panel is shown to the user. Add a brief, insightful read of breadth, leaders/laggards and anything notable — do not just restate these numbers, and never add figures that are not in the panel above.');

    return {
      content: lines.filter(Boolean).join(' '),
      artifacts: [{ type: 'finance_terminal', data }],
      citations: focus?.headlines?.slice(0, 3).map((h) => ({ url: h.url, title: h.title })),
      ...(failed.length ? { notice: { level: 'warn' as const, message: `No price for ${failed.join(', ')} right now. The rest is shown.` } } : {})
    };
  }
};

export const FINANCE_TERMINAL_TOOLS: ChatTool[] = [tableTool, heatmapTool, buildTerminalTool];
