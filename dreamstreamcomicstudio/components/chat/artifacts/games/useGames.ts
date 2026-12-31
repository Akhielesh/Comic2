import { useCallback, useContext, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { GameDeal, GameDealsArtifact } from '../../../../apiTypes';
import { dayOf } from '../../../../shared/board/data/dates';
import { blankData } from '../../../../shared/board/data/shapes';
import type { GamesData } from '../../../../shared/board/data/types';
import type { GameChoices, GameOrder } from '../../../../shared/games/deals';
import { ORDERS } from '../../../../shared/games/deals';
import { keepSeen, orderWishes, WISHES_AT_ONCE } from '../../../../shared/games/wishes';
import { undoDatasetChange, useDataset, useDatasetEdit } from '../../../../services/board/datasets';
import { refreshArtifact } from '../../../../services/chatApi';
import { useRefreshWhenStale } from '../../../ds/useRefreshWhenStale';
import { toast } from '../../board/accountToast';
import { DatasetPreviewContext, useNow } from '../../board/data/parts';
import { useWidgetView } from '../kit';
import { type OwnRow, ownRows } from '../ownRows';

// What the game cards read and keep: prices asked for again when someone looks, the person's own limits for a card, and
// their list of games. Nothing runs on a clock, and a check sends the numbers of the games and nothing else.

/** Prices are looked at again after this long, when the card is in view. */
export const PRICES_AGE_MS = 45 * 60_000;

/** Two copies of a card (in the answer and opened large) ask once. */
const asking = new Map<string, Promise<GameDealsArtifact>>();
const askPrices = (ids: readonly string[]): Promise<GameDealsArtifact> => {
  const key = ids.join(' ');
  const running = asking.get(key);
  if (running) return running;
  const ask = refreshArtifact('find_game_deals', { ids })
    .then((r) => {
      const card = r.artifacts.find((a) => a.type === 'game_deals')?.data as GameDealsArtifact | undefined;
      if (!card?.games.length) throw new Error('no answer');
      return card;
    })
    .finally(() => asking.delete(key));
  asking.set(key, ask);
  return ask;
};

/** New prices beside what only the first answer had: ratings, scores and the day it came out. */
export const withNewPrices = (old: readonly GameDeal[], fresh: readonly GameDeal[]): GameDeal[] => {
  const by = new Map(fresh.map((g) => [g.id, g]));
  return old.map((g) => {
    const now = by.get(g.id);
    if (!now) return g;
    return { ...g, stores: now.stores, ...(now.lowest ? { lowest: now.lowest } : {}), ...(g.art || !now.art ? {} : { art: now.art }), ...(g.players || !now.players ? {} : { players: now.players }) };
  });
};

export interface GamePrices {
  games: GameDeal[];
  /** When the stores were last read (ISO). */
  checkedAt: string;
  state: 'read' | 'asking' | 'old';
  /** Ask again, on a press. Absent on a sample. */
  ask?: () => void;
}

export const useGamePrices = (d: GameDealsArtifact, ref: RefObject<HTMLElement | null>): GamePrices => {
  const [answer, setAnswer] = useWidgetView<GameDealsArtifact | null>(`game-prices-${d.id}`, null);
  const [busy, setBusy] = useWidgetView(`game-busy-${d.id}`, false);
  const [failed, setFailed] = useWidgetView(`game-failed-${d.id}`, false);
  const ids = useMemo(() => d.games.slice(0, WISHES_AT_ONCE).map((g) => g.id), [d.games]);
  const newer = answer && Date.parse(answer.checkedAt) >= Date.parse(d.checkedAt) ? answer : null;
  const games = useMemo(() => (newer ? withNewPrices(d.games, newer.games) : d.games), [d.games, newer]);
  const checkedAt = newer?.checkedAt ?? d.checkedAt;
  const can = ids.length > 0 && !d.example;
  const ask = useCallback(() => {
    setBusy(true);
    askPrices(ids)
      .then((card) => {
        setAnswer(card);
        setFailed(false);
      })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  }, [ids, setAnswer, setBusy, setFailed]);
  useRefreshWhenStale(ref, { lastAt: checkedAt, staleAfterMs: PRICES_AGE_MS, refresh: ask, enabled: can });
  return { games, checkedAt, state: busy ? 'asking' : failed ? 'old' : 'read', ...(can ? { ask } : {}) };
};

// --------------------------------------------------------- their own limits ---

// Beside what the question said when they were set: a question that says something else since then wins.
const ROWS = ownRows<GameChoices & { asked: GameChoices }>('ds.games.v1', 40);
export const startChoices = (d: GameDealsArtifact): GameChoices => ({ most: d.most ?? null, rating: d.rating ?? 0, order: d.order ?? (d.asks === 'sale' ? 'liked' : 'low') });
/** What was kept, laid over what the question asked for. Anything in another shape is left out. */
const laidOver = (d: GameDealsArtifact, row: OwnRow | null): GameChoices => {
  const start = startChoices(d);
  const kept = row?.value as (Partial<GameChoices> & { asked?: Partial<GameChoices> }) | undefined;
  if (!kept || typeof kept !== 'object') return start;
  const still = (of: keyof GameChoices): boolean => (kept.asked?.[of] ?? startChoices({ ...d, most: undefined, rating: undefined })[of]) === start[of];
  return {
    most: still('most') && (kept.most === null || (typeof kept.most === 'number' && kept.most >= 0)) ? kept.most : start.most,
    rating: still('rating') && typeof kept.rating === 'number' && kept.rating >= 0 && kept.rating <= 100 ? kept.rating : start.rating,
    order: still('order') && ORDERS.some((o) => o.value === kept.order) ? (kept.order as GameOrder) : start.order
  };
};
export const keptChoices = (d: GameDealsArtifact): GameChoices => laidOver(d, ROWS.get(d.id));
export const useGameChoices = (d: GameDealsArtifact): [GameChoices, (change: Partial<GameChoices>) => void] => {
  const row = ROWS.use(d.id);
  const choices = useMemo(() => laidOver(d, row), [d, row]);
  const change = useCallback((next: Partial<GameChoices>) => ROWS.put(d.id, { ...keptChoices(d), ...next, asked: startChoices(d) }), [d]);
  return [choices, change];
};

// ----------------------------------------------------------- their own list ---

export interface MyGames {
  ready: boolean;
  /** This browser would not keep the last change. */
  unsaved: boolean;
  /** Sample rows in the gallery: they can be changed, but no store is asked about them. */
  sample: boolean;
  data: GamesData;
  today: string;
  /** `say` shows what happened, with an Undo. */
  edit: (change: (d: GamesData) => GamesData, label: string, say?: string) => void;
}

export const useMyGames = (): MyGames => {
  const preview = useContext(DatasetPreviewContext);
  const saved = useDataset('games');
  const patch = useDatasetEdit('games', saved.dataset);
  const now = useNow();
  const kept = preview ? preview.read('games') : saved.dataset;
  const data = useMemo(() => (kept?.data as GamesData | undefined) ?? blankData('games'), [kept]);
  const edit = useCallback<MyGames['edit']>(
    (change, label, say) => {
      if (preview) {
        const before = (preview.read('games')?.data as GamesData | undefined) ?? blankData('games');
        preview.write('games', change(before));
        if (say) toast({ title: say, action: { label: 'Undo', onClick: () => preview.write('games', before) } });
        return;
      }
      const entry = patch(change, label);
      if (entry && say) toast({ title: say, action: { label: 'Undo', onClick: () => void undoDatasetChange(entry.id) } });
    },
    [preview, patch]
  );
  return { ready: !!preview || saved.status === 'ready', unsaved: !preview && saved.unsaved, sample: !!preview, data, today: dayOf(now), edit };
};

/** The moment of the last check in this page: the list itself only keeps the day. */
let checkedNow = 0;
/** For tests. */
export const forgetChecks = (): void => {
  checkedNow = 0;
};

export interface ListCheck {
  state: 'idle' | 'asking' | 'failed';
  start: () => void;
}
/** Looks up every game on the list when it comes into view and the last look is from another day, or on a press. */
export const useListCheck = (mine: MyGames, ref: RefObject<HTMLElement | null>, enabled = true): ListCheck => {
  const [state, setState] = useState<ListCheck['state']>('idle');
  // A check outlives the render that began it: it writes with the edit of the moment it ends.
  const latest = useRef(mine);
  latest.current = mine;
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const start = useCallback(() => {
    const now = latest.current;
    if (busy.current || now.sample || !now.data.wishes.length) {
      if (now.sample) toast({ title: 'These are sample games, so no store is asked about them' });
      return;
    }
    busy.current = true;
    setState('asking');
    const go = async () => {
      const ids = orderWishes(now.data).map((w) => w.game);
      let failed = false;
      for (let from = 0; from < ids.length && alive.current; from += WISHES_AT_ONCE) {
        try {
          const card = await askPrices(ids.slice(from, from + WISHES_AT_ONCE));
          latest.current.edit((d) => keepSeen(d, card, latest.current.today), 'Checked game prices');
        } catch {
          failed = true;
          break;
        }
      }
      if (!failed) checkedNow = Date.now();
      if (alive.current) setState(failed ? 'failed' : 'idle');
    };
    void go().finally(() => {
      busy.current = false;
    });
  }, []);
  const { wishes } = mine.data;
  const allToday = wishes.length > 0 && wishes.every((w) => (w.seen?.on ?? w.gone) === mine.today);
  useRefreshWhenStale(ref, { lastAt: allToday ? checkedNow || `${mine.today}T00:00:00` : null, staleAfterMs: allToday && !checkedNow ? 24 * 3_600_000 : PRICES_AGE_MS, refresh: start, enabled: enabled && mine.ready && !mine.sample && wishes.length > 0 });
  return { state, start };
};
