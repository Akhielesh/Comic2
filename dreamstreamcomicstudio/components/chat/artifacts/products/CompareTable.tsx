import React from 'react';
import type { ProductFinderArtifact } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { leadersOf, priceText, type Criterion, type ProductChoices, type RankedProduct, type Ranking } from '../../../../shared/products/rank';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL_SIZE, WIDGET_VALUE } from '../../studioDesign';
import { QuietLink } from '../MarketParts';
import { useLinked } from '../kit';
import { MatterSlider, NeedName, SHOWN_ONLY, ProductPhoto, anyPhoto, RecallWord, SpecValue, useGlide, type Change } from './ProductParts';
import { noPrice, offerNotes, ratingText, unbroken, votesText } from './finderWords';
import type { ShopPrices } from './useShopPrices';

// The products side by side, the best fit first. Each row is a thing that matters, and its slider stands right at it:
// moving one moves the columns. A press on a product opens everything known about it below the table.

interface TableProps {
  d: ProductFinderArtifact;
  ranking: Ranking;
  choices: ProductChoices;
  change: Change;
  prices: ShopPrices;
  selected: string;
  onSelect: (id: string) => void;
  panelId: string;
}

const Cell: React.FC<{ id: string; selected: boolean; head?: boolean; children: React.ReactNode }> = ({ id, selected, head = false, children }) => {
  const link = useLinked(id);
  const all = { 'data-glide': id, 'data-on': link.on ? '' : undefined, 'data-selected': selected ? '' : undefined, onPointerEnter: link.bind.onPointerEnter, onPointerLeave: link.bind.onPointerLeave };
  return head ? <th scope="col" {...all}>{children}</th> : <td {...all}>{children}</td>;
};

const Head: React.FC<Omit<TableProps, 'ranking' | 'change' | 'prices'> & { p: RankedProduct; pictures: boolean }> = ({ p, d, choices, selected, onSelect, panelId, pictures }) => (
  <button type="button" aria-expanded={selected === p.item.id} aria-controls={panelId} onClick={() => onSelect(p.item.id)} className={cn('product-head', RADIUS_CONTROL, FOCUS_RING)}>
    {pictures ? <ProductPhoto item={p.item} need={d.need} className="mb-2 h-24 w-full" icon={32} /> : null}
    <span className={cn('block', WIDGET_VALUE)}>{unbroken(p.item.name, d)}</span>
    {choices.pick === p.item.id ? <span className={cn('block', WIDGET_CAPTION)}>Your pick</span> : null}
  </button>
);

const PriceCell: React.FC<{ p: RankedProduct; best: boolean; d: ProductFinderArtifact; prices: ShopPrices; anyUnsaid: boolean }> = ({ p, best, d, prices, anyUnsaid }) => {
  const o = p.offer;
  if (!o) return <span className={cn(WIDGET_LABEL_SIZE, MUTED, 'leading-5')}>{noPrice(p.item, prices, d.currency)}</span>;
  const notes = offerNotes(o).filter((n) => n !== 'in stock' && (anyUnsaid || n !== 'stock not listed'));
  return (
    <span className="flex flex-col">
      <span className={cn(WIDGET_VALUE, !best && 'font-normal')}>
        {priceText(o.price, o.currency)}
        {best ? <span className="sr-only">, the lowest here</span> : null}
      </span>
      <span className={WIDGET_CAPTION}><QuietLink href={o.url}>{o.seller}</QuietLink></span>
      {[...(p.over !== null ? [p.misses[0]] : []), ...notes].map((n) => <span key={n} className={WIDGET_CAPTION}>{n}</span>)}
    </span>
  );
};

const valueOf = (c: Criterion, p: RankedProduct, best: boolean, props: TableProps): React.ReactNode => {
  if (c.id === 'price') return <PriceCell p={p} best={best} d={props.d} prices={props.prices} anyUnsaid={props.ranking.list.some((x) => x.offer?.inStock !== undefined)} />;
  if (c.id === 'rating')
    return p.item.rating ? (
      <span className="flex flex-col">
        <span className={cn(WIDGET_VALUE, !best && 'font-normal')}>{ratingText(p.item.rating)}</span>
        <span className={WIDGET_CAPTION}>{votesText(p.item.rating)}</span>
      </span>
    ) : (
      <span className={cn(WIDGET_LABEL_SIZE, MUTED, 'leading-5')}>Not rated</span>
    );
  return <SpecValue spec={p.item.specs.find((s) => s.need === c.id)} best={best} label={c.label} />;
};

export const CompareTable: React.FC<TableProps> = (props) => {
  const { d, ranking, choices, change, selected } = props;
  const pictures = anyPhoto(d.products);
  const order = ranking.list.map((p) => p.item.id).join(' ');
  const ref = useGlide<HTMLTableElement>(order);
  // A need no page answers for any product still has its row: that it is not known is worth knowing.
  const silent = d.needs.filter((n) => !ranking.criteria.some((c) => c.id === n.id));
  return (
    <div className="product-scroll ds-fade-edge-x" tabIndex={ranking.list.length > 4 ? 0 : undefined} role={ranking.list.length > 4 ? 'region' : undefined} aria-label={ranking.list.length > 4 ? 'Products side by side' : undefined}>
      <table ref={ref} className="product-table" style={{ '--products': ranking.list.length } as React.CSSProperties}>
        <caption className="sr-only">{`${d.title}. The best fit is first.`}</caption>
        <thead>
          <tr>
            <td className="product-side align-bottom">
              <span className={cn('block', WIDGET_VALUE)}>Best fit first</span>
              <span className={WIDGET_CAPTION}>Slide to say what matters</span>
            </td>
            {ranking.list.map((p) => <Cell key={p.item.id} id={p.item.id} selected={selected === p.item.id} head><Head {...props} p={p} pictures={pictures} /></Cell>)}
          </tr>
        </thead>
        <tbody>
          {ranking.criteria.map((c) => {
            const best = leadersOf(c, ranking);
            return (
              <tr key={c.id}>
                <th scope="row" className="product-side">
                  <NeedName c={c} className="mb-1" />
                  {c.shownOnly ? <span className={WIDGET_CAPTION}>{SHOWN_ONLY}</span> : <MatterSlider c={c} choices={choices} change={change} />}
                </th>
                {ranking.list.map((p) => <Cell key={p.item.id} id={p.item.id} selected={selected === p.item.id}>{valueOf(c, p, best.has(p.item.id), props)}</Cell>)}
              </tr>
            );
          })}
          {silent.length ? (
            <tr>
              <th scope="row" className="product-side"><span className={cn('block', WIDGET_BODY)}>{silent.map((n) => n.label).join(', ')}</span></th>
              <td colSpan={ranking.list.length} className={cn(WIDGET_LABEL_SIZE, MUTED)}>No page that was read says, for any of them</td>
            </tr>
          ) : null}
          <tr>
            <th scope="row" className="product-side"><span className={WIDGET_BODY}>Safety recalls</span></th>
            {ranking.list.map((p) => <Cell key={p.item.id} id={p.item.id} selected={selected === p.item.id}><RecallWord item={p.item} className="leading-5" /></Cell>)}
          </tr>
        </tbody>
      </table>
    </div>
  );
};
