import React, { useLayoutEffect, useRef, useState } from 'react';
import type { ProductFinderArtifact, ProductItem, ProductSpec } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { bestOffer, needWords, priceText, type Criterion, type ProductChoices, type Ranking } from '../../../../shared/products/rank';
import { Button } from '../../../ds/Button';
import { Slider } from '../../../ds/Slider';
import { motionEase, motionMs } from '../../../ds/useImageReveal';
import { useReducedMotion } from '../../../ds/useReducedMotion';
import { Icon, iconForProduct } from '../../../icons';
import { SourceLink } from '../../SourceLink';
import { MUTED, RADIUS_CONTROL, TONE_TEXT, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_VALUE } from '../../studioDesign';
import { useLinked } from '../kit';
import { budgetScale, budgetText, priceNote, recallShort, recallState } from './finderWords';
import { STOP_WORDS, canMust, stopOf, withStop } from './choices';
import type { ShopPrices } from './useShopPrices';

// The small parts every layout of the product card is made of.

/** Some of them have a picture. When none has, a row of empty plates says nothing, so there are none. */
export const anyPhoto = (items: readonly ProductItem[]): boolean => items.some((p) => p.photo);

/** The shop's own picture on a white ground, as shops photograph things; an icon of its kind when there is none. */
export const ProductPhoto: React.FC<{ item: ProductItem; need: string; className?: string; icon?: number }> = ({ item, need, className, icon = 24 }) => {
  const [gone, setGone] = useState('');
  const src = item.photo?.src;
  const ok = src && src !== gone && /^(https:|data:image\/)/i.test(src);
  return (
    <span aria-hidden="true" data-empty={ok ? undefined : ''} className={cn('product-photo', RADIUS_CONTROL, className)}>
      {ok ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setGone(src)} /> : <Icon name={iconForProduct(`${need} ${item.title ?? item.name}`)} size={icon} className={MUTED} />}
    </span>
  );
};

export type Change = (change: Partial<ProductChoices>) => void;

const Mark: React.FC<{ id: string; at: number; over: boolean; name: string }> = ({ id, at, over }) => {
  const link = useLinked(id);
  return <span {...link.bind} data-over={over ? '' : undefined} data-on={link.on ? '' : undefined} className="budget-mark" style={{ '--at': at } as React.CSSProperties} />;
};

/** What a row or a slider is called, with the limit someone set for it under it. */
export const NeedName: React.FC<{ c: Criterion; className?: string }> = ({ c, className }) => {
  const [name, limit] = c.need ? needWords(c.need).split(/, (?=at (?:most|least) )/) : [c.label];
  return (
    <span className={cn('block', WIDGET_BODY, className)}>
      {name}
      {limit ? <span className={cn('block', WIDGET_CAPTION)}>{limit}</span> : null}
    </span>
  );
};

/** The budget as a slider, with each product standing at its price above it. Moving it moves the order at once. */
export const BudgetLine: React.FC<{ d: ProductFinderArtifact; ranking: Ranking; choices: ProductChoices; change: Change; className?: string }> = ({ d, ranking, choices, change, className }) => {
  const points = ranking.list.flatMap((p) => (p.offer ? [{ id: p.item.id, name: p.item.name, price: p.offer.price }] : []));
  // The scale stands still while the slider moves and when a product is left out: it follows the prices on the card and
  // what was asked for, not the hand.
  const scale = budgetScale(d.products.flatMap((p) => bestOffer(p, { currency: d.currency, used: choices.used })?.price ?? []), d.budget ?? null);
  if (!scale) return null;
  const value = choices.budget === null ? scale.max : Math.min(choices.budget, scale.max);
  const say = (v: number) => (v >= scale.max ? 'No limit' : priceText(v, d.currency));
  return (
    <div className={cn('budget-line', className)}>
      <span className={WIDGET_LABEL} id={`budget-${d.id}`}>Budget</span>
      <span aria-hidden="true" className="budget-marks">
        {points.map((p) => <Mark key={p.id} id={p.id} name={p.name} at={(Math.min(p.price, scale.max) - scale.min) / (scale.max - scale.min)} over={choices.budget !== null && p.price > choices.budget} />)}
      </span>
      <Slider className="product-range" aria-labelledby={`budget-${d.id}`} min={scale.min} max={scale.max} step={scale.step} value={value} valueText={say} onValueChange={(v) => change({ budget: v >= scale.max ? null : v })} />
      <output className={WIDGET_VALUE}>{budgetText(choices.budget, d.currency)}</output>
    </div>
  );
};

/** For a figure that is neither better high nor low, such as a heel drop: the row is there and moves nothing. */
export const SHOWN_ONLY = 'For you to judge';

/** How much one thing matters, from not at all to must have. */
export const MatterSlider: React.FC<{ c: Criterion; choices: ProductChoices; change: Change }> = ({ c, choices, change }) => {
  const stop = stopOf(c);
  return (
    <span className="flex items-center gap-2">
      <Slider
        className="product-range w-16 shrink-0"
        aria-label={`How much ${c.label.toLowerCase()} matters`}
        min={0}
        max={canMust(c) ? 4 : 3}
        step={1}
        value={stop}
        valueText={(v) => STOP_WORDS[v]}
        onValueChange={(v) => change(withStop(choices, c, v))}
      />
      <span className={WIDGET_CAPTION}>{STOP_WORDS[stop].replaceAll(' ', '\u00a0')}</span>
    </span>
  );
};

/** What a page says about one need: the value, and whose word it is. Two pages that differ are both shown. */
export const SpecValue: React.FC<{ spec: ProductSpec | undefined; best?: boolean; label: string }> = ({ spec, best = false, label }) => {
  if (!spec) return <span className={cn(WIDGET_LABEL_SIZE, MUTED, 'leading-5')}>No page says</span>;
  return (
    <span className="flex min-w-0 flex-col">
      <span className={cn(WIDGET_VALUE, !best && 'font-normal')}>
        {spec.text}
        {best ? <span className="sr-only">, the best here</span> : null}
      </span>
      <span className={cn(WIDGET_CAPTION, 'min-w-0')}>
        <SourceLink mark source={{ url: spec.url, site: spec.site, snippet: spec.says }} fact={`${label}: ${spec.text}`} className="text-[var(--ds-muted)]">{spec.site}</SourceLink>
        {spec.other ? (
          <>
            {', but '}
            <SourceLink mark source={{ url: spec.other.url, site: spec.other.site, ...(spec.other.says ? { snippet: spec.other.says } : {}) }} fact={`${label}: ${spec.other.text}`} className="text-[var(--ds-muted)]">{spec.other.site}</SourceLink>
            {` says ${spec.other.text}`}
          </>
        ) : null}
      </span>
    </span>
  );
};

/** A recall in two or three words. Only a match, or what may be one, takes a colour, and it always has its words. */
export const RecallWord: React.FC<{ item: ProductItem; className?: string }> = ({ item, className }) => {
  const state = recallState(item.recalls);
  const warn = state === 'match' ? TONE_TEXT.danger : state === 'close' ? TONE_TEXT.warning : MUTED;
  return (
    <span className={cn('inline-flex items-start gap-1', WIDGET_LABEL_SIZE, warn, className)}>
      {state === 'match' || state === 'close' ? <Icon name="warning" size={14} className="mt-0.5 shrink-0" /> : null}
      {/* The words set the line, so a sign before them does not lift the cell out of its row. */}
      <span className="self-baseline">{recallShort(item.recalls)}</span>
    </span>
  );
};

/** When the prices are from, and the way to ask again. */
export const PriceNote: React.FC<{ prices: ShopPrices; className?: string }> = ({ prices, className }) => (
  <span role="status" className={cn('inline-flex flex-wrap items-center gap-x-2', className)}>
    {priceNote(prices)}
    {prices.ask && (prices.state === 'old' || prices.state === 'down') ? (
      <Button size="sm" variant="outline" onClick={prices.ask}>Ask again</Button>
    ) : null}
  </span>
);

/**
 * When the order changes, each thing slides from where it was to where it is, so the eye can follow it. `data-glide` on
 * an element says whose it is. Nothing slides under reduced motion.
 */
export const useGlide = <T extends HTMLElement>(order: string): React.RefObject<T | null> => {
  const ref = useRef<T>(null);
  const reduced = useReducedMotion();
  const was = useRef<{ order: string; at: Map<string, { x: number; y: number }> } | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const at = new Map<string, { x: number; y: number }>();
    const parts = [...root.querySelectorAll<HTMLElement>('[data-glide]')];
    for (const el of parts) if (!at.has(el.dataset.glide!)) at.set(el.dataset.glide!, { x: el.offsetLeft, y: el.offsetTop });
    const before = was.current;
    was.current = { order, at };
    if (!before || before.order === order || reduced || typeof root.animate !== 'function') return;
    const timing = { duration: motionMs(root, '--ds-motion-slow', 300), easing: motionEase(root, '--ds-ease', 'ease-out') };
    for (const el of parts) {
      const [from, to] = [before.at.get(el.dataset.glide!), at.get(el.dataset.glide!)!];
      if (from && (from.x !== to.x || from.y !== to.y)) el.animate([{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` }, { transform: 'none' }], timing);
    }
  });
  return ref;
};
