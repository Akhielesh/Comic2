import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import type { ProductFinderArtifact } from '../../../../apiTypes';
import { refreshArtifact } from '../../../../services/chatApi';
import { PRICE_KEEP_MS, pricesFresh, pricesUntil, withFreshPrices } from '../../../../shared/products/keep';
import { useRefreshWhenStale } from '../../../ds/useRefreshWhenStale';
import { useWidgetView } from '../kit';

// The shops' prices on a card. They may be shown for ten minutes after the shops were asked, so a card that is opened
// later asks again: when it comes into view, when the person comes back to the page, or when they press for it. Never on
// a clock. The one timer here takes old prices off the card; it asks nobody.

/** Two copies of a card (in the answer and opened large) ask once. */
const asking = new Map<string, Promise<ProductFinderArtifact>>();

interface Asked {
  ids: readonly string[];
  /** The ones the shops had not answered about, by name. */
  names: readonly string[];
  /** Of the size they named, or the price of another one comes back. */
  sizes: readonly string[];
  country: string;
}
const askShops = ({ ids, names, sizes, country }: Asked): Promise<ProductFinderArtifact> => {
  const key = JSON.stringify([country, ids, names, sizes]);
  const running = asking.get(key);
  if (running) return running;
  const ask = refreshArtifact('find_products', { need: 'prices', offers_for: ids, ...(names.length ? { names_for: names } : {}), ...(sizes.length ? { sizes } : {}), country })
    .then((r) => {
      const card = r.artifacts.find((a) => a.type === 'product_finder')?.data as ProductFinderArtifact | undefined;
      if (!card?.pricesOnly) throw new Error('no answer');
      if (card.prices.state !== 'read') throw new Error(card.prices.why ?? 'no answer');
      return card;
    })
    .finally(() => asking.delete(key));
  asking.set(key, ask);
  return ask;
};

export interface ShopPrices {
  /** The card's data with the latest prices, and without any that are too old to show. */
  data: ProductFinderArtifact;
  /** Prices are on the card. */
  shown: boolean;
  /** asking: the shops are being asked. old: they were read too long ago. down: no answer. none: no shop lists any of these. */
  state: 'read' | 'asking' | 'old' | 'down' | 'none';
  /** When the shops last answered (ISO). Absent when they never did. */
  readAt?: string;
  /** Ask again, on a press. Absent when there is nothing to ask for. */
  ask?: () => void;
}

export const useShopPrices = (given: ProductFinderArtifact, ref: RefObject<HTMLElement | null>): ShopPrices => {
  const [answer, setAnswer] = useWidgetView<ProductFinderArtifact | null>(`prices-${given.id}`, null);
  const [busy, setBusy] = useWidgetView(`prices-busy-${given.id}`, false);
  const [failed, setFailed] = useWidgetView(`prices-failed-${given.id}`, false);
  const [, look] = useState(0);
  // Whichever was read last: the card itself may have been asked for again.
  const data = useMemo(() => {
    const newer = answer && (given.prices.state !== 'read' || Date.parse(answer.prices.readAt) >= Date.parse(given.prices.readAt));
    return newer ? withFreshPrices(given, answer) : given;
  }, [given, answer]);

  const asked = useMemo<Asked>(() => ({ ids: given.products.flatMap((p) => p.ids ?? []), names: given.products.filter((p) => p.unasked).map((p) => p.name), sizes: given.sizes ?? [], country: given.country }), [given]);
  const some = asked.ids.length + asked.names.length > 0;
  const until = pricesUntil(data.prices);
  const fresh = pricesFresh(data.prices);
  useEffect(() => {
    if (until === null || !fresh) return;
    const timer = setTimeout(() => look((n) => n + 1), Math.min(until - Date.now(), PRICE_KEEP_MS) + 50);
    return () => clearTimeout(timer);
  }, [until, fresh]);

  const can = some && !given.prices.example;
  const ask = useCallback(() => {
    if (!some) return;
    setBusy(true);
    askShops(asked)
      .then((card) => {
        setAnswer(card);
        setFailed(false);
      })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  }, [asked, some, setAnswer, setBusy, setFailed]);
  useRefreshWhenStale(ref, { lastAt: data.prices.state === 'unkept' ? null : data.prices.readAt, staleAfterMs: PRICE_KEEP_MS, refresh: ask, enabled: can });

  const bare = useMemo(() => (fresh ? data : { ...data, products: data.products.map((p) => (p.offers.length ? { ...p, offers: [] } : p)) }), [data, fresh]);
  const listed = data.products.some((p) => p.offers.length);
  const state = ((): ShopPrices['state'] => {
    if (fresh) return listed ? 'read' : 'none';
    if (busy) return 'asking';
    if (failed || data.prices.state === 'down') return 'down';
    return can ? 'old' : 'none';
  })();
  return { data: bare, shown: fresh && listed, state, ...(data.prices.state === 'down' ? {} : { readAt: data.prices.readAt }), ...(can ? { ask } : {}) };
};
