// Is now a good time to buy this game? The price in every store, the lowest it has ever been, and what players think.
//
// Everything comes from CheapShark (gamePrices.ts): PC games, US stores, US dollars. The model names games or limits and
// nothing else; the verdict, the order and every figure are plain code (shared/games/deals.ts), the same code the card
// uses when someone moves a slider. A saved card and the person's own list ask again with `ids` when someone opens them,
// and a target price never leaves the device.

import type { GameDeal, GameDealsArtifact } from '../../../../apiTypes.js';
import { dayWords, fits, fullPrice, leadWords, orderGames, usd, verdictOf, verdictWords } from '../../../../shared/games/deals.js';
import { countryName } from '../trip/place.js';
import { plain } from '../trip/read.js';
import { askDeals, askGames, askNames, CHEAPSHARK, IDS_AT_ONCE, nearGames, otherWriting, pickGame, storeNames, titleFit, type StoreNames } from './gamePrices.js';
import { notAnswered, notFound } from './sourceAnswers.js';
import type { ChatTool, ToolContext, ToolExecResult } from './types.js';

const MAX_GAMES = 8;
/** Games on a browsing card. Their lowest prices come with one more question. */
const MOST_SHOWN = 24;
const NAME = "The game price list";

const title = (v: unknown): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) : '');
const titles = (v: unknown): string[] => {
  const out = new Map<string, string>();
  for (const x of Array.isArray(v) ? v : v ? [v] : []) if (/[\p{L}\p{N}]/u.test(title(x))) out.set(plain(title(x)), title(x));
  return [...out.values()].slice(0, MAX_GAMES);
};
const between = (v: unknown, min: number, max: number): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[^\d.]/g, '')) : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
};
const slug = (s: string): string => plain(s).replace(/\s+/g, '-').slice(0, 60);

type Found = { game: GameDeal } | { missing: string; near: { id: string; title: string }[] } | { unread: string; err: unknown };
/**
 * One title: the deal lists first (they carry the ratings), then the plain list of names. The very title anywhere wins over
 * a longer one that came first: the deal list is cut, and the game itself may be on no deal at all.
 */
const findOne = async (asked: string, stores: StoreNames, signal?: AbortSignal): Promise<Found> => {
  try {
    const seen: GameDeal[] = [];
    const same = (): GameDeal | undefined => seen.find((g) => titleFit(asked, g.title) === 1);
    const other = otherWriting(asked);
    for (const name of [asked, other]) {
      if (name && !same()) seen.push(...(await askDeals({ title: name }, stores, signal)).games);
    }
    for (const name of [asked, other]) {
      if (name && !same() && !(name === other && pickGame(asked, seen))) seen.push(...(await askNames(name, signal)).map((g) => ({ ...g, stores: [] })));
    }
    const hit = pickGame(asked, seen);
    if (!hit) return { missing: asked, near: nearGames(asked, seen) };
    return { game: titleFit(asked, hit.title) === 1 ? hit : { ...hit, asked } };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { unread: asked, err };
  }
};

/** The look-up knows every store and the lowest price; the deal lists know the ratings. */
const together = (listed: GameDeal, looked: GameDeal | undefined): GameDeal =>
  looked ? { ...listed, ...looked, ...(looked.art ?? listed.art ? { art: looked.art ?? listed.art } : {}), stores: looked.stores.length ? looked.stores : listed.stores } : listed;

/** Without the names it cannot be told which stores have closed, and a closed one keeps its last price in the list. */
const NAMES_MISSED = 'The names of the stores did not come, so a price may be from a store that has closed. Look there before you count on it.';
const inOne = (...parts: (string | undefined)[]): string | undefined => parts.filter(Boolean).join(' ') || undefined;
const LOWEST_MISSED = 'The lowest prices on record did not come, so how good these prices are is not known.';

/** Adds every store and the lowest price ever. Without them the card still stands, and says what is missing. */
const withLowest = async (games: GameDeal[], stores: StoreNames, signal?: AbortSignal): Promise<{ games: GameDeal[]; why?: string; at: number }> => {
  try {
    const { games: looked, at } = await askGames(games.map((g) => g.id), stores, signal);
    return { games: games.map((g) => together(g, looked.get(g.id))), at, ...(looked.size ? {} : { why: LOWEST_MISSED }) };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { games, why: LOWEST_MISSED, at: Date.now() };
  }
};

const line = (g: GameDeal): string => {
  const v = verdictOf(g);
  const parts = [
    v.best ? `${usd(v.now ?? 0)}${v.best.store ? ` at ${v.best.store}` : ''}${v.off >= 1 ? `, ${v.off}% off ${usd(fullPrice(g.stores))}` : ''}` : 'no store in the list sells it now',
    g.lowest ? `lowest ever ${usd(g.lowest.price)}${g.lowest.on ? ` on ${dayWords(g.lowest.on)}` : ''}` : 'lowest ever not listed',
    g.players ? `${g.players.percent}% of ${g.players.count.toLocaleString('en-US')} players liked it` : 'no player rating listed'
  ];
  return `- ${g.title}: ${parts.join('; ')}. ${verdictWords(g, v)}`;
};

const RULES =
  'Say in one or two sentences whether now is a good moment, only from these figures. Never predict a sale or a later price, and never give a price from memory. The card shows every store, so do not list them.';

const answerText = (d: GameDealsArtifact, ctx?: ToolContext): string => {
  const abroad = ctx?.location?.country && ctx.location.country.toUpperCase() !== 'US' ? countryName(ctx.location.country) : undefined;
  return [
    `Game prices from CheapShark, US stores, US dollars, read now. ${leadWords(d)}`,
    ...d.games.slice(0, 10).map(line),
    d.games.length > 10 ? `And ${d.games.length - 10} more on the card.` : '',
    ...d.games.flatMap((g) => (g.asked ? [`They asked for "${g.asked}". What the list has for it is "${g.title}": say that this is the one the price is for.`] : [])),
    d.missing?.length ? `Not in this list (PC games in US stores): ${d.missing.join(', ')}. Say so, and do not guess a price.` : '',
    ...(d.near ?? []).map((n) => `Close to "${n.asked}" in name, but other games: ${n.games.map((g) => g.title).join(', ')}. Never give their price for it.`),
    d.unread?.length ? `Could not be looked up just now: ${d.unread.join(', ')}. Say so.` : '',
    d.why ? `${d.why} Say so in a few words.` : '',
    d.picked ? 'You chose these titles yourself: say that they are your picks.' : '',
    abroad ? `They seem to be in ${abroad}: say that prices there can differ.` : '',
    RULES
  ].filter(Boolean).join('\n');
};

const result = (d: GameDealsArtifact, ctx?: ToolContext): ToolExecResult => ({
  content: answerText(d, ctx),
  artifacts: [{ type: 'game_deals', data: d }],
  citations: [{ url: CHEAPSHARK.url, title: 'CheapShark: PC game prices in US stores' }],
  ...(d.state === 'part' && d.why ? { notice: { level: 'warn' as const, message: d.why } } : {})
});

const DESCRIPTION =
  'Whether now is a good time to buy a PC game: the price in each US store now, the lowest price ever with its date, player and critic ratings, and a list of games with a target price that the person keeps on the card. ' +
  'Use for "is Hades 2 cheap right now", "should I wait for a sale on X", "compare the price of X and Y", "good co-op games under 15 dollars" (name up to 8 real titles yourself), "best game deals today", "tell me when X is under 20" (it checks when they open the list; there are no alerts). ' +
  'PC games in US stores and US dollars only: not console or phone games, not consoles or other hardware, not board games, and not how to play a game. It has no price history and cannot say when the next sale is.';

export const makeGameDealsTool = (ctx?: ToolContext): ChatTool => ({
  name: 'find_game_deals',
  description: DESCRIPTION,
  parameters: {
    type: 'object',
    properties: {
      games: { type: 'array', items: { type: 'string' }, maxItems: MAX_GAMES, description: 'Exact titles, up to 8: the ones they named, or for a kind of game ("co-op", "cozy") real titles that fit. Leave out to see what is on sale.' },
      max_price: { type: 'number', description: 'The most to pay in US dollars, only if they said one.' },
      min_rating: { type: 'integer', minimum: 40, maximum: 99, description: 'At least this share of players liked it, in percent. For "good" or "well reviewed" use 80.' },
      sort: { type: 'string', enum: ['deals', 'biggest_cut', 'best_liked', 'cheapest'], description: 'When no games are named. Default deals.' },
      mine: { type: 'boolean', description: 'They ask about the list of games they keep. It opens on the card; you cannot see it.' }
    }
  },
  execute: async (args, signal): Promise<ToolExecResult> => {
    const now = (): string => new Date().toISOString();
    const ids = Array.isArray(args?.ids) ? [...new Set(args.ids.map(String).filter((x) => /^\d{1,12}$/.test(x)))].slice(0, IDS_AT_ONCE) : [];
    const named = titles(args?.games);
    const no = { source: NAME, title: named.length ? `Find the price of ${named[0]}` : 'Find game deals', search: named.length ? `${named[0]} PC price` : 'PC game deals', tool: 'find_game_deals', args };

    // A card or a list that asks again: these games and nothing else.
    if (ids.length) {
      const stores = await storeNames(signal);
      try {
        const { games, at } = await askGames(ids, stores, signal);
        const d: GameDealsArtifact = { id: `ids-${ids.length}`, asks: 'games', games: ids.flatMap((id) => games.get(id) ?? []), ...(stores.size ? { state: 'read' } : { state: 'part', why: NAMES_MISSED }), checkedAt: new Date(at).toISOString() };
        return d.games.length ? result(d, ctx) : notFound(no);
      } catch (err) {
        return notAnswered(no, err, signal);
      }
    }

    const most = between(args?.max_price, 0.5, 500);
    const rating = between(args?.min_rating, 1, 99);
    const limits = { ...(most !== undefined ? { most } : {}), ...(rating !== undefined ? { rating } : {}) };
    if (args?.mine === true && !named.length) {
      const d: GameDealsArtifact = { id: 'mine', asks: 'mine', games: [], state: 'read', checkedAt: now() };
      return {
        content: 'Their own list of games is open on the card. It is private and you cannot see it. Say in one line that prices are checked when they open it, and that there are no alerts.',
        artifacts: [{ type: 'game_deals', data: d }]
      };
    }

    const stores = await storeNames(signal);
    if (named.length) {
      const found = await Promise.all(named.map((name) => findOne(name, stores, signal)));
      const hits = [...new Map(found.flatMap((f) => ('game' in f ? [[f.game.id, f.game] as const] : []))).values()];
      const missing = found.flatMap((f) => ('missing' in f ? [f.missing] : []));
      const near = found.flatMap((f) => ('missing' in f && f.near.length ? [{ asked: f.missing, games: f.near }] : []));
      const unread = found.flatMap((f) => ('unread' in f ? [f.unread] : []));
      if (!hits.length) {
        const failed = found.find((f) => 'unread' in f);
        if (failed && 'err' in failed) return notAnswered(no, failed.err, signal);
        return notFound(no, `CheapShark lists no PC game called ${named.map((n) => `"${n}"`).join(' or ')}. It covers PC games in US stores. Say so in one line and do not give a price from memory.${near.length ? ` Other games with a name like it: ${near.flatMap((n) => n.games.map((g) => g.title)).join(', ')}. Ask if they mean one of those.` : ''}`);
      }
      const { games, why: noLow, at } = await withLowest(hits, stores, signal);
      const why = inOne(noLow, stores.size ? '' : NAMES_MISSED, unread.length ? `${unread.join(', ')} could not be looked up just now.` : '');
      // Whose choice the titles were: theirs when they wrote them.
      const theirs = plain(ctx?.said ?? ctx?.asked ?? '');
      const picked = Boolean(theirs) && named.length > 1 && named.filter((n) => theirs.includes(plain(n))).length < named.length / 2;
      return result({
        id: named.map(slug).sort().join('_').slice(0, 120),
        asks: 'games',
        games,
        ...(missing.length ? { missing } : {}),
        ...(near.length ? { near } : {}),
        ...(unread.length ? { unread } : {}),
        ...limits,
        ...(picked ? { picked: true as const } : {}),
        state: why ? 'part' : 'read',
        ...(why ? { why } : {}),
        checkedAt: new Date(at).toISOString()
      }, ctx);
    }

    try {
      const sort = args?.sort === 'biggest_cut' ? 'Savings' : args?.sort === 'best_liked' ? 'Reviews' : args?.sort === 'cheapest' ? 'Price' : undefined;
      const { games: all } = await askDeals({ ...limits, ...(sort ? { sort } : {}) }, stores, signal);
      const some = all.filter((g) => fits(g, { most: most ?? null, rating: rating ?? 0 })).slice(0, MOST_SHOWN);
      if (!some.length) return notFound(no, 'No game on sale fits these limits right now. Say so in one line and offer a higher price or a lower rating.');
      const { games, why: noLow, at } = await withLowest(some, stores, signal);
      const why = inOne(noLow, stores.size ? '' : NAMES_MISSED);
      // In the order they asked for, on the card as well.
      const order = sort === 'Savings' ? 'cut' : sort === 'Price' ? 'cheap' : 'liked';
      return result({
        id: `sale-${most ?? 'any'}-${rating ?? 'any'}-${sort ?? 'deals'}`.toLowerCase(),
        asks: 'sale',
        games: orderGames(games, order),
        order,
        ...limits,
        state: why ? 'part' : 'read',
        ...(why ? { why } : {}),
        checkedAt: new Date(at).toISOString()
      }, ctx);
    } catch (err) {
      return notAnswered(no, err, signal);
    }
  }
});

