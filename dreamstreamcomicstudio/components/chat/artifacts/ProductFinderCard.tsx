import React, { useId, useMemo, useRef } from 'react';
import type { ProductFinderArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { offersFor, priceText, rankProducts, whyFirst, type RankedProduct } from '../../../shared/products/rank';
import { Button } from '../../ds/Button';
import { Checkbox } from '../../ds/Checkbox';
import { FOCUS_RING, RADIUS_CONTROL, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCompact, useLiveData, useMeasure, usePeek, useWidgetView } from './kit';
import { QuietLink } from './MarketParts';
import { CompareTable } from './products/CompareTable';
import { NO_HISTORY, OneProduct, PriceStrip, standingLine } from './products/OneProduct';
import { ProductDetail } from './products/ProductDetail';
import { BudgetLine, PriceNote, anyPhoto, ProductPhoto, RecallWord } from './products/ProductParts';
import { MatterList, ProductRows } from './products/ProductRows';
import { useChoices } from './products/choices';
import { noPrice, peekWords, photoCredits, recallState, rowReason, unbroken, versionNote } from './products/finderWords';
import { useShopPrices } from './products/useShopPrices';
import './products/products.css';

// Products to choose from, for a need, or one product and whether its price is a good one.
//  - compact: why the first one leads in a sentence, the best few with their price and shop, and the budget to slide.
//  - detailed: the products side by side, a row for each thing that matters with its own slider, and everything known
//    about the one that is pressed. Where a table has no room, a list that opens in place.
// The order is worked out here, at once, by the same code the server used (shared/products/rank.ts). Prices are asked
// for again when the card is opened later than ten minutes after they were read (products/useShopPrices.ts).

/** Wide enough for a column of names and three products beside it. */
const TABLE_FROM = 560;

export const ProductFinderCard: React.FC<{ data: ProductFinderArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const live = useLiveData();
  const panelId = useId();
  const seen = useRef<HTMLDivElement>(null);
  const prices = useShopPrices(data, seen);
  const d = prices.data;
  const [choices, change] = useChoices(data);
  const [picked, setPicked] = useWidgetView<string>(`open-${data.id}`, '');
  const [rowOpen, setRowOpen] = useWidgetView<string>(`row-${data.id}`, '');
  const [measure, { width }] = useMeasure<HTMLDivElement>();
  const ranking = useMemo(() => rankProducts(d, choices), [d, choices]);
  const [first] = ranking.list;
  const left = d.products.filter((p) => choices.out.includes(p.id));
  const one = d.asks === 'one' && d.products.length === 1;
  const pictures = anyPhoto(d.products);
  const wide = width === 0 || width >= TABLE_FROM;
  const chosen = ranking.list.find((p) => p.item.id === picked) ?? first;
  const hasUsed = d.products.some((p) => p.offers.some((o) => o.condition === 'used' && o.currency === d.currency));

  if (!first) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <SurfaceTitle>{data.title}</SurfaceTitle>
          <p className={cn(WIDGET_LEAD, 'mt-1')}>{data.missing?.join(' ') || 'No product that fits was found.'}</p>
        </SurfaceBody>
      </Surface>
    );
  }

  const say = unbroken(whyFirst(d, ranking) || rowReason(first, ranking, d), d);
  const place = [d.countryName, d.currency];
  // Any change is a moment to look at the shops again if their prices ran out, and never otherwise.
  const move = (next: Parameters<typeof change>[0]) => {
    change(next);
    if (prices.state === 'old') prices.ask?.();
  };
  const usedToo = hasUsed ? <Checkbox checked={choices.used} onCheckedChange={(on) => move({ used: on === true })} label="Count used ones too" /> : null;
  const budget = <BudgetLine d={d} ranking={ranking} choices={choices} change={move} />;

  if (compact) {
    const open = showAll && ((id: string) => {
      setPicked(id);
      setRowOpen(id);
      showAll();
    });
    return (
      <Surface tone="plain">
        <div ref={seen}>
          <SurfaceBody className="pt-[var(--widget-pad)]">
            <LinkGroup>
              {one ? (
                <div className="glance">
                  <div className="product-glance-one">
                    {first.item.photo ? <ProductPhoto item={first.item} need={d.need} icon={32} className="size-[4.5rem]" /> : null}
                    <div className="min-w-0">
                      <h3 className={WIDGET_TITLE}>{first.item.name}</h3>
                      <p className={WIDGET_LEAD}>{first.recalled ? 'A safety recall names this model. ' : ''}{standingLine(d, first, choices, prices)}</p>
                    </div>
                    <div data-part="strip"><PriceStrip d={d} p={first} choices={choices} /></div>
                  </div>
                </div>
              ) : (
                <>
                  <SurfaceTitle>{data.title}</SurfaceTitle>
                  <PeekLine className={cn(WIDGET_MEASURE, 'mt-0.5')}>{say}</PeekLine>
                  <div className="glance mt-3">
                    <ol className="product-glance" aria-label="Best fit first">
                      {ranking.list.slice(0, 4).map((p) => <GlanceProduct key={p.item.id} p={p} d={d} reason={rowReason(p, ranking, d)} pick={choices.pick === p.item.id} used={choices.used} picture={pictures} none={prices.shown ? noPrice(p.item, prices, d.currency) : ''} onOpen={open} />)}
                    </ol>
                  </div>
                  {prices.shown ? <div className="mt-4">{budget}</div> : null}
                </>
              )}
            </LinkGroup>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2">
                <GlanceMeta items={[<PriceNote key="prices" prices={prices} />, prices.shown || prices.ask ? place.join(', ') : null, one && prices.shown ? NO_HISTORY : null]} />
              </div>
              {showAll ? <Button size="sm" variant="ghost" className="-mx-3" onClick={showAll}>{one ? 'Shops, tests and recalls' : `Compare ${ranking.list.length === 2 ? 'both' : `all ${ranking.list.length}`}`}</Button> : null}
            </div>
          </SurfaceBody>
        </div>
      </Surface>
    );
  }

  const photos = photoCredits(d.products);
  return (
    <Surface>
      <div ref={seen}>
        <div ref={measure}>
          <SurfaceBody className="pt-[var(--widget-pad)]">
            <LinkGroup>
              {one ? (
                <div className="glance"><OneProduct d={d} p={first} choices={choices} change={move} prices={prices} /></div>
              ) : (
                <div className="glance">
                  <SurfaceTitle>{data.title}</SurfaceTitle>
                  <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-1')} aria-live="polite">{say}</p>
                  <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2">
                    {prices.shown ? <div className="min-w-0 flex-[1_1_20rem]">{budget}</div> : <PriceNote prices={prices} className={WIDGET_LABEL} />}
                    {wide ? usedToo : null}
                  </div>
                  <div className="mt-3">
                    {wide ? (
                      <>
                        <CompareTable d={d} ranking={ranking} choices={choices} change={move} prices={prices} selected={chosen.item.id} onSelect={setPicked} panelId={panelId} />
                        <section id={panelId} aria-label={chosen.item.name} className="mt-4">
                          <ProductDetail key={chosen.item.id} d={d} item={chosen.item} choices={choices} change={move} prices={prices} canLeave={ranking.list.length > 1} named />
                        </section>
                      </>
                    ) : (
                      <>
                        <MatterList ranking={ranking} choices={choices} change={move} more={usedToo} />
                        <ProductRows d={d} ranking={ranking} choices={choices} change={move} prices={prices} open={rowOpen} onOpen={setRowOpen} />
                      </>
                    )}
                  </div>
                </div>
              )}
            </LinkGroup>
            {left.length ? (
              <div className={cn('mt-4 flex flex-wrap items-center gap-x-2 gap-y-1', WIDGET_LABEL)}>
                Left out:
                {left.map((p) => (
                  <Button key={p.id} size="sm" variant="outline" aria-label={`Put back the ${p.name}`} onClick={() => move({ out: choices.out.filter((id) => id !== p.id) })}>{p.name}, put back</Button>
                ))}
                {live.canRefresh ? <Button size="sm" variant="ghost" loading={live.refreshing} onClick={() => void live.refresh({ leave_out: left.map((p) => p.name) })}>Find others instead</Button> : null}
              </div>
            ) : null}
            {one && live.canRefresh ? <div className="mt-3"><Button size="sm" variant="outline" loading={live.refreshing} onClick={() => void live.refresh({ with_alternatives: true })}>Compare with others like it</Button></div> : null}
            {data.missing?.length ? <p className={cn('m-0 mt-4', WIDGET_CAPTION)}>{data.missing.join(' ')}</p> : null}
            <div className="mt-4 empty:hidden">
              <GlanceMeta
                items={[
                  prices.shown || one ? <PriceNote key="prices" prices={prices} /> : null,
                  prices.shown || prices.ask ? `Offers for ${d.countryName} in ${d.currency}` : null,
                  photos.length ? <React.Fragment key="photos">Photos: {photos.map((c, i) => <React.Fragment key={c.site}>{i ? ', ' : ''}<QuietLink href={c.url}>{c.site}</QuietLink></React.Fragment>)}</React.Fragment> : null
                ]}
              />
            </div>
          </SurfaceBody>
        </div>
      </div>
    </Surface>
  );
};

/** One product in the glance: a row on a narrow card, a column on a wide one. */
const GlanceProduct: React.FC<{ p: RankedProduct; d: ProductFinderArtifact; reason: string; pick: boolean; used: boolean; picture: boolean; none: string; onOpen?: (id: string) => void }> = ({ p, d, reason, pick, used, picture, none, onOpen }) => {
  const peek = usePeek(p.item.id, peekWords(p.item));
  const state = recallState(p.item.recalls);
  const others = new Set(offersFor(p.item, { currency: d.currency, used }).map((o) => o.seller)).size - 1;
  const words = (
    <>
      {picture ? <ProductPhoto item={p.item} need={d.need} className="product-glance-photo" /> : null}
      <span className="min-w-0" data-part="name">
        <span className={cn('block', WIDGET_VALUE)}>{unbroken(p.item.name, d)}</span>
        <span className={cn('block', WIDGET_CAPTION)}>{pick ? 'Your pick. ' : ''}{reason}</span>
        {state === 'match' || state === 'close' ? <RecallWord item={p.item} /> : null}
      </span>
    </>
  );
  return (
    <li data-on={peek.on ? '' : undefined} {...peek.bind}>
      {onOpen ? (
        <button type="button" onClick={() => onOpen(p.item.id)} aria-label={`${p.item.name}. ${reason}. Show everything about it`} className={cn('product-glance-item', RADIUS_CONTROL, FOCUS_RING)}>{words}</button>
      ) : (
        <span className="product-glance-item">{words}</span>
      )}
      <span data-part="price">
        {p.offer ? (
          <>
            <span className={cn('block', WIDGET_VALUE)}>{priceText(p.offer.price, p.offer.currency)}</span>
            <span className={cn('block', WIDGET_CAPTION)}><QuietLink href={p.offer.url}>{p.offer.seller}</QuietLink>{others > 0 ? ` and\u00a0${others}\u00a0more` : ''}</span>
            {versionNote(p.offer) ? <span className={cn('block', WIDGET_CAPTION)}>{versionNote(p.offer)}</span> : null}
          </>
        ) : none ? (
          <span className={cn('block', WIDGET_CAPTION)}>{none}</span>
        ) : null}
      </span>
    </li>
  );
};
