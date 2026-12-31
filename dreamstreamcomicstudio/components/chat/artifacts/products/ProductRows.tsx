import React, { useId, useState } from 'react';
import type { ProductFinderArtifact } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { priceText, type ProductChoices, type RankedProduct, type Ranking } from '../../../../shared/products/rank';
import { Collapse } from '../../../ds/Collapse';
import { Icon } from '../../../icons';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, WIDGET_CAPTION, WIDGET_LABEL_SIZE, WIDGET_VALUE } from '../../studioDesign';
import { useLinked } from '../kit';
import { ProductDetail } from './ProductDetail';
import { MatterSlider, NeedName, SHOWN_ONLY, ProductPhoto, anyPhoto, RecallWord, useGlide, type Change } from './ProductParts';
import { noPrice, recallState, rowReason, versionNote } from './finderWords';
import type { ShopPrices } from './useShopPrices';

// The same comparison where a table has no room (a phone, half a row): the products under each other, the best fit
// first, each opening in its place, and the sliders together behind one line.

const Chevron: React.FC<{ open: boolean }> = ({ open }) => (
  <Icon name="chevron-down" size={16} className={cn('shrink-0 transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', MUTED, open && 'rotate-180')} />
);

export const MatterList: React.FC<{ ranking: Ranking; choices: ProductChoices; change: Change; more?: React.ReactNode }> = ({ ranking, choices, change, more }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={cn('flex w-full items-center justify-between gap-2 py-1.5 text-left font-medium coarse:min-h-11', RADIUS_CONTROL, WIDGET_LABEL_SIZE, FOCUS_RING)}>
        What matters to you
        <Chevron open={open} />
      </button>
      <Collapse open={open} id={id}>
        <ul className="m-0 flex list-none flex-col gap-2 p-0 pb-2">
          {ranking.criteria.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-3">
              <NeedName c={c} />
              <span className="w-[11.5rem]">{c.shownOnly ? <span className={WIDGET_CAPTION}>{SHOWN_ONLY}</span> : <MatterSlider c={c} choices={choices} change={change} />}</span>
            </li>
          ))}
          {more ? <li>{more}</li> : null}
        </ul>
      </Collapse>
    </div>
  );
};

interface RowsProps {
  d: ProductFinderArtifact;
  ranking: Ranking;
  choices: ProductChoices;
  change: Change;
  prices: ShopPrices;
  open: string;
  onOpen: (id: string) => void;
}

const Row: React.FC<RowsProps & { p: RankedProduct }> = ({ p, d, ranking, choices, change, prices, open, onOpen }) => {
  const id = useId();
  const link = useLinked(p.item.id);
  const on = open === p.item.id;
  const state = recallState(p.item.recalls);
  return (
    <li data-glide={p.item.id} data-on={link.on ? '' : undefined} className="product-row">
      <button type="button" aria-expanded={on} aria-controls={id} onClick={() => onOpen(on ? '' : p.item.id)} {...link.bind} className={cn('product-row-head', RADIUS_CONTROL, FOCUS_RING)}>
        {anyPhoto(d.products) ? <ProductPhoto item={p.item} need={d.need} className="size-14" /> : null}
        <span className="min-w-0">
          <span className={cn('block', WIDGET_VALUE)}>{p.item.name}</span>
          <span className={cn('block', WIDGET_CAPTION)}>{choices.pick === p.item.id ? 'Your pick. ' : ''}{rowReason(p, ranking, d)}</span>
          {state === 'match' || state === 'close' ? <RecallWord item={p.item} /> : null}
        </span>
        <span className="flex flex-col items-end text-right">
          {p.offer ? (
            <>
              <span className={WIDGET_VALUE}>{priceText(p.offer.price, p.offer.currency)}</span>
              <span className={cn('max-w-28', WIDGET_CAPTION)}>{p.offer.seller}</span>
              {versionNote(p.offer) ? <span className={cn('max-w-28', WIDGET_CAPTION)}>{versionNote(p.offer)}</span> : null}
            </>
          ) : prices.shown ? (
            <span className={cn('max-w-24', WIDGET_CAPTION)}>{noPrice(p.item, prices, d.currency)}</span>
          ) : null}
        </span>
        <Chevron open={on} />
      </button>
      <Collapse open={on} id={id}>
        <div className="pb-4 pt-2">
          <ProductDetail d={d} item={p.item} choices={choices} change={change} prices={prices} canLeave={ranking.list.length > 1} specs />
        </div>
      </Collapse>
    </li>
  );
};

export const ProductRows: React.FC<RowsProps> = (props) => {
  const ref = useGlide<HTMLOListElement>(props.ranking.list.map((p) => p.item.id).join(' '));
  return (
    <ol ref={ref} aria-label="Best fit first" className="relative m-0 flex list-none flex-col p-0">
      {props.ranking.list.map((p) => <Row key={p.item.id} {...props} p={p} />)}
    </ol>
  );
};
