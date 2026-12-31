import React, { useState } from 'react';
import type { ProductFinderArtifact, ProductItem, ProductQuote } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { bestOffer, offersFor, priceText, type ProductChoices } from '../../../../shared/products/rank';
import { RECALL_SOURCES } from '../../../../shared/recalls/sources';
import { dayWords } from '../../../../shared/recalls/words';
import { Button } from '../../../ds/Button';
import { SourceLink } from '../../SourceLink';
import { MUTED, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL_SIZE, WIDGET_TITLE, WIDGET_VALUE } from '../../studioDesign';
import { QuietLink } from '../MarketParts';
import { composeInChat } from '../liveWords';
import { RecallWord, SpecValue, type Change } from './ProductParts';
import { noPrice, offerNotes, recallCover, recallSentence, recallState } from './finderWords';
import type { ShopPrices } from './useShopPrices';

// Everything known about one product: where it is sold for how much, what testers said for and against it with their
// words copied, and what the recall lists say.

const HEAD = cn(WIDGET_VALUE, 'm-0 mb-1.5');
const FEW = 4;

export const Offers: React.FC<{ d: ProductFinderArtifact; item: ProductItem; choices: ProductChoices; prices: ShopPrices }> = ({ d, item, choices, prices }) => {
  const [all, setAll] = useState(false);
  const mine = offersFor(item, { currency: d.currency, used: choices.used });
  const lead = bestOffer(item, { currency: d.currency, used: choices.used });
  // What can be bought now comes first, then the rest by price.
  const offers = lead ? [lead, ...mine.filter((o) => o !== lead)] : [];
  const other = item.offers.filter((o) => o.currency !== d.currency);
  const shown = all ? offers : offers.slice(0, FEW);
  if (!offers.length && !other.length) return <p className={cn('m-0', WIDGET_LABEL_SIZE, MUTED)}>{`${noPrice(item, prices, d.currency)}.`}</p>;
  return (
    <>
      {shown.length ? (
        <ul className="product-offers">
          {shown.map((o) => (
            <li key={o.id}>
              <span className={cn(WIDGET_VALUE, 'text-right')}>{priceText(o.price, o.currency)}</span>
              <span className="min-w-0">
                <span className={cn('block', WIDGET_BODY)}><QuietLink href={o.url}>{o.seller}</QuietLink></span>
                <span className={cn('block', WIDGET_CAPTION)}>{[...offerNotes(o), ...(o.was && o.was > o.price ? [`the shop says it was ${priceText(o.was, o.currency)}`] : [])].join(', ')}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {offers.length > FEW ? <Button size="sm" variant="ghost" className="-mx-3 mt-1" onClick={() => setAll(!all)}>{all ? 'Fewer shops' : `All ${offers.length} offers`}</Button> : null}
      {other.length ? <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>{`${other.length === 1 ? 'One more shop asks' : `${other.length} more shops ask`} in another currency: ${other.slice(0, 2).map((o) => `${priceText(o.price, o.currency)} at ${o.seller}`).join(', ')}. ${other.length === 1 ? 'It is' : 'They are'} not compared.`}</p> : null}
    </>
  );
};

const Quotes: React.FC<{ quotes: readonly ProductQuote[]; about: string }> = ({ quotes, about }) => (
  <ul className="m-0 flex list-none flex-col gap-2 p-0">
    {quotes.slice(0, 3).map((q) => (
      <li key={`${q.url}${q.text}`} className={WIDGET_BODY}>
        {`“${q.text}” `}
        <span className={WIDGET_CAPTION}>
          <SourceLink mark source={{ url: q.url, site: q.site, snippet: q.text }} fact={about} className="text-[var(--ds-muted)]">{q.site}</SourceLink>
        </span>
      </li>
    ))}
  </ul>
);

export const Opinions: React.FC<{ item: ProductItem }> = ({ item }) => {
  if (!item.liked.length && !item.disliked.length)
    return (
      <section>
        <h4 className={HEAD}>What testers said</h4>
        <p className={cn('m-0', WIDGET_LABEL_SIZE, MUTED)}>{item.pages.length ? 'The pages that were read list nothing for or against it.' : 'No test of it was found or could be read.'}</p>
      </section>
    );
  return (
    <>
      <section>
        <h4 className={HEAD}>What testers liked</h4>
        {item.liked.length ? <Quotes quotes={item.liked} about={`Liked about the ${item.name}`} /> : <p className={cn('m-0', WIDGET_LABEL_SIZE, MUTED)}>Nothing was listed.</p>}
      </section>
      <section>
        <h4 className={HEAD}>What they did not</h4>
        {item.disliked.length ? <Quotes quotes={item.disliked} about={`Disliked about the ${item.name}`} /> : <p className={cn('m-0', WIDGET_LABEL_SIZE, MUTED)}>Nothing was listed.</p>}
      </section>
    </>
  );
};

export const Recalls: React.FC<{ item: ProductItem }> = ({ item }) => {
  const r = item.recalls;
  const state = recallState(r);
  const notices = state === 'match' ? r!.notices.filter((n) => n.strength === 'exact') : state === 'close' ? r!.notices : [];
  return (
    <section>
      <h4 className={cn(HEAD, 'flex items-center gap-2')}>
        Safety recalls
        {notices.length ? <RecallWord item={item} className="font-normal" /> : null}
      </h4>
      <p className={cn('m-0', WIDGET_BODY)}>{recallSentence(r)}</p>
      {notices.length ? (
        <ul className="m-0 mt-1.5 flex list-none flex-col gap-1.5 p-0">
          {notices.map((n) => (
            <li key={n.id} className={WIDGET_BODY}>
              <QuietLink href={n.url}>{n.title}</QuietLink>
              <span className={cn('block', WIDGET_CAPTION)}>{[RECALL_SOURCES[n.source].covers, dayWords(n.date), n.why].filter(Boolean).join(', ')}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {recallCover(r) ? <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>{recallCover(r)}</p> : null}
    </section>
  );
};

export const PagesRead: React.FC<{ item: ProductItem }> = ({ item }) =>
  item.pages.length ? (
    <p className={cn('m-0', WIDGET_CAPTION)}>
      {'Read for this: '}
      {item.pages.slice(0, 4).map((p, i) => (
        <React.Fragment key={p.url}>
          {i ? ', ' : ''}
          <QuietLink href={p.url}>{p.site}</QuietLink>
          {p.kind === 'maker' ? ' (the maker)' : ''}
        </React.Fragment>
      ))}
    </p>
  ) : null;

/** The needs of the question, answered for one product. */
export const SpecList: React.FC<{ d: ProductFinderArtifact; item: ProductItem }> = ({ d, item }) =>
  d.needs.length ? (
    <dl className="product-specs">
      {d.needs.map((n) => (
        <div key={n.id}>
          <dt className={cn(WIDGET_LABEL_SIZE, MUTED)}>{n.label}</dt>
          <dd className="m-0 min-w-0"><SpecValue spec={item.specs.find((s) => s.need === n.id)} label={n.label} best /></dd>
        </div>
      ))}
    </dl>
  ) : null;

export const ProductActions: React.FC<{ item: ProductItem; choices: ProductChoices; change: Change; canPick: boolean; canLeave: boolean }> = ({ item, choices, change, canPick, canLeave }) => {
  const picked = choices.pick === item.id;
  return (
    <div className="flex flex-wrap gap-2">
      {canPick ? <Button size="sm" variant={picked ? 'default' : 'outline'} aria-pressed={picked} onClick={() => change({ pick: picked ? null : item.id })}>{picked ? 'Your pick' : 'Pick this one'}</Button> : null}
      <Button size="sm" variant={canPick ? 'ghost' : 'outline'} onClick={() => composeInChat(`Tell me more about the ${item.name}: `)}>Ask about it</Button>
      {canLeave ? <Button size="sm" variant="ghost" onClick={() => change({ out: [...choices.out, item.id], ...(picked ? { pick: null } : {}) })}>Leave out</Button> : null}
    </div>
  );
};

/**
 * `named`: the product's name and its buttons lead, where nothing above it says which one this is. `only`: there is no
 * other product to pick it over.
 */
export const ProductDetail: React.FC<{ d: ProductFinderArtifact; item: ProductItem; choices: ProductChoices; change: Change; prices: ShopPrices; canLeave?: boolean; only?: boolean; specs?: boolean; named?: boolean }> = ({ d, item, choices, change, prices, canLeave = false, only = false, specs = false, named = false }) => {
  const actions = <ProductActions item={item} choices={choices} change={change} canPick={!only} canLeave={canLeave} />;
  return (
    <div className="product-detail">
      {named ? (
        <div data-wide="" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h3 className={WIDGET_TITLE}>{item.name}</h3>
          {actions}
        </div>
      ) : null}
      {specs && d.needs.length ? <section data-wide=""><SpecList d={d} item={item} /></section> : null}
      <div>
        <section>
          <h4 className={HEAD}>Where to buy</h4>
          <Offers d={d} item={item} choices={choices} prices={prices} />
        </section>
        <Recalls item={item} />
      </div>
      <div>
        <Opinions item={item} />
        <PagesRead item={item} />
      </div>
      {named ? null : <div data-wide="">{actions}</div>}
    </div>
  );
};
