import React from 'react';
import type { ProductFinderArtifact } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { offersFor, priceStanding, priceText, standingWords, type ProductChoices, type RankedProduct } from '../../../../shared/products/rank';
import { WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_TITLE } from '../../studioDesign';
import { ProductDetail } from './ProductDetail';
import { ProductPhoto, type Change } from './ProductParts';
import { noPrice, ratingText, votesText } from './finderWords';
import type { ShopPrices } from './useShopPrices';

// One product: where its price stands among the shops that sell it now, then everything known about it. There is no
// price history, and the card says so rather than let someone think there is.

export const NO_HISTORY = 'This compares the shops as they are now. There is no price history here.';

export const standingOf = (d: ProductFinderArtifact, p: RankedProduct, choices: ProductChoices) => priceStanding(offersFor(p.item, { currency: d.currency, used: choices.used }), d.seenPrice);

/** The one sentence about its price. */
export const standingLine = (d: ProductFinderArtifact, p: RankedProduct, choices: ProductChoices, prices: ShopPrices): string => {
  const s = standingOf(d, p, choices);
  return s ? standingWords(s, d.currency, d.seenPrice) : `${noPrice(p.item, prices, d.currency)}.`;
};

/** Every shop on one line of prices, with the price someone was quoted standing among them. */
export const PriceStrip: React.FC<{ d: ProductFinderArtifact; p: RankedProduct; choices: ProductChoices }> = ({ d, p, choices }) => {
  const s = standingOf(d, p, choices);
  // Prices for different sizes do not stand on one line with a price whose size nobody said.
  if (!s || (s.mixed && d.seenPrice !== undefined)) return null;
  const all = [s.lowest.price, s.highest.price, ...(d.seenPrice !== undefined ? [d.seenPrice] : [])];
  const [low, high] = [Math.min(...all), Math.max(...all)];
  if (high <= low) return null;
  const at = (n: number) => (n - low) / (high - low);
  const shops = new Map<string, number>();
  for (const o of offersFor(p.item, { currency: d.currency, used: choices.used })) if (o.inStock !== false && !shops.has(o.seller)) shops.set(o.seller, o.price);
  return (
    <figure className="price-strip" aria-label={standingWords(s, d.currency, d.seenPrice)}>
      <div aria-hidden="true" className="price-strip-line">
        {[...shops].map(([seller, price]) => <span key={seller} title={`${seller}, ${priceText(price, d.currency)}`} style={{ '--at': at(price) } as React.CSSProperties} />)}
        {d.seenPrice !== undefined ? <b style={{ '--at': at(d.seenPrice) } as React.CSSProperties} className={cn(WIDGET_CAPTION, 'font-semibold')}><i>{`Yours, ${priceText(d.seenPrice, d.currency)}`}</i></b> : null}
      </div>
      <figcaption className={cn('flex justify-between', WIDGET_CAPTION)}>
        <span>{low === d.seenPrice ? '' : priceText(low, d.currency)}</span>
        <span>{high === d.seenPrice ? '' : priceText(high, d.currency)}</span>
      </figcaption>
    </figure>
  );
};

export const OneProduct: React.FC<{ d: ProductFinderArtifact; p: RankedProduct; choices: ProductChoices; change: Change; prices: ShopPrices }> = ({ d, p, choices, change, prices }) => (
  <>
    <div className="product-one">
      {p.item.photo ? <ProductPhoto item={p.item} need={d.need} icon={48} className="aspect-square w-full" /> : null}
      <div className="flex min-w-0 flex-col gap-2">
        <div>
          <h3 className={WIDGET_TITLE}>{p.item.name}</h3>
          <p className={cn('m-0', WIDGET_LABEL)}>{p.item.rating ? `${ratingText(p.item.rating)} in shops, ${votesText(p.item.rating)}` : 'No shop rating listed'}</p>
        </div>
        <p className={WIDGET_LEAD}>{p.recalled ? `A safety recall names this model. ${standingLine(d, p, choices, prices)}` : standingLine(d, p, choices, prices)}</p>
        {p.misses.length ? <p className={cn('m-0', WIDGET_LABEL)}>{`${p.misses.join(', ')}.`.replace(/^./, (c) => c.toUpperCase())}</p> : null}
      </div>
      <div data-part="prices" className="flex min-w-0 flex-col gap-2">
        <PriceStrip d={d} p={p} choices={choices} />
        <p className={cn('m-0', WIDGET_CAPTION)}>{NO_HISTORY}</p>
      </div>
    </div>
    <div className="mt-5">
      <ProductDetail d={d} item={p.item} choices={choices} change={change} prices={prices} only specs />
    </div>
  </>
);
