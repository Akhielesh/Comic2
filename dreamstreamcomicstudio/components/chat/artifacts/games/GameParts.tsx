import React, { useState } from 'react';
import type { GameDeal, GameStorePrice } from '../../../../apiTypes';
import { dayWords, fullPrice, usd, verdictOf, type Verdict } from '../../../../shared/games/deals';
import { addWish, dropWish, isWished, MOST_WISHES, setTarget, suggestTarget } from '../../../../shared/games/wishes';
import { newRowId } from '../../../../services/board/datasets';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { Icon } from '../../../icons';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_VALUE } from '../../studioDesign';
import { FactList, safeHref } from '../kit';
import { Lever } from '../MarkedSlider';
import type { MyGames } from './useGames';

// The small parts every layout of the game deals card is made of.

/** The store's own small picture. `stage`: at its own size over itself, large and soft. A game with none gets a plain plate. */
export const GameArt: React.FC<{ game: Pick<GameDeal, 'title' | 'art'>; stage?: boolean; className?: string }> = ({ game, stage, className }) => {
  const [gone, setGone] = useState('');
  const src = game.art && game.art !== gone && /^(https:|data:image\/)/i.test(game.art) ? game.art : null;
  return (
    <span aria-hidden="true" className={cn('game-art', stage ? 'game-stage' : 'game-art-row', RADIUS_CONTROL, className)}>
      {src && stage ? <img data-back="" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null}
      {src ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setGone(src)} /> : <Icon name="gamepad" size={stage ? 24 : 20} className={MUTED} />}
    </span>
  );
};

/** From nothing to the full price: what is asked now, and a tick at the lowest it has ever been. */
export const PriceLine: React.FC<{ game: Pick<GameDeal, 'stores' | 'lowest'>; v: Verdict; large?: boolean }> = ({ game, v, large }) => {
  if (!(v.full > 0) || v.now === undefined) return null;
  const low = game.lowest ? Math.min(game.lowest.price, v.now) : undefined;
  return (
    <span aria-hidden="true" className="price-line" data-size={large ? 'large' : undefined} style={{ '--now': Math.min(1, v.now / v.full), ...(low !== undefined ? { '--low': Math.min(1, low / v.full) } : {}) } as React.CSSProperties}>
      <i />
      {low !== undefined ? <b /> : null}
    </span>
  );
};

/** "Lowest ever $9.99, March 2024", in words that are true when it is not known. */
export const lowestText = (game: Pick<GameDeal, 'lowest'>, short = false): string => {
  if (!game.lowest) return 'Lowest ever not listed';
  const on = short ? '' : dayWords(game.lowest.on, true);
  return `Lowest ever ${usd(game.lowest.price)}${on ? `, ${on}` : ''}`;
};
export const storeOf = (s: GameStorePrice | undefined): string => s?.store ?? 'one store';
/** "75% off", or what is so when it is not on sale. */
export const cutText = (v: Verdict): string => (v.kind === 'none' ? '' : v.kind === 'free' ? `was ${usd(v.full)}` : v.off >= 1 ? `${v.off}% off` : 'Full price');

/** The two points that are known, on one line, with words under it. */
export const PriceStory: React.FC<{ game: GameDeal; v: Verdict }> = ({ game, v }) =>
  v.now === undefined ? (
    <p className={cn('m-0', WIDGET_LABEL)}>{lowestText(game)}</p>
  ) : (
    <div>
      <PriceLine game={game} v={v} large />
      <div className={cn('mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5', WIDGET_LABEL)}>
        <span>{lowestText(game)}</span>
        <span>Full price {usd(v.full)}</span>
      </div>
    </div>
  );

/** Every store that sells it, cheapest first, each with its own link. */
export const StoreRows: React.FC<{ game: GameDeal }> = ({ game }) => {
  const full = fullPrice(game.stores);
  const low = game.lowest ? Math.min(game.lowest.price, game.stores[0]?.price ?? Infinity) : undefined;
  if (!game.stores.length) return <p className={cn('m-0', WIDGET_LABEL)}>No store in this list sells it now.</p>;
  return (
    <ul className="store-rows" aria-label={`Stores that sell ${game.title}`}>
      {game.stores.map((s, i) => {
        const href = safeHref(s.url);
        const row = (
          <>
            <span className={cn('min-w-0 truncate', WIDGET_BODY, i === 0 && 'font-semibold')}>{s.store ?? 'Store not named'}</span>
            <span aria-hidden="true" className="price-line" style={{ '--now': full > 0 ? Math.min(1, s.price / full) : 0, ...(low !== undefined && full > 0 ? { '--low': Math.min(1, low / full) } : {}) } as React.CSSProperties}><i />{low !== undefined ? <b /> : null}</span>
            <span className={cn('text-end', i === 0 ? WIDGET_VALUE : cn(WIDGET_BODY, 'tabular-nums'))}>{usd(s.price)}</span>
          </>
        );
        return (
          <li key={`${s.store ?? ''}${s.url}`}>
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className={cn('store-row can-hover:hover:bg-[var(--ds-hover)]', TRANSITION, FOCUS_RING)} aria-label={`${s.store ?? 'A store'}: ${usd(s.price)}. Opens the store through CheapShark.`}>{row}</a>
            ) : <span className="store-row">{row}</span>}
          </li>
        );
      })}
    </ul>
  );
};

/** The two ratings and the day it came out, each with who says so. */
export const GameFacts: React.FC<{ game: GameDeal }> = ({ game }) => {
  const { players: p, critics: c } = game;
  const facts = [
    { id: 'players', label: 'Players', value: p ? `${p.percent}% liked it` : 'Not listed', ...(p ? { note: `${p.count.toLocaleString('en-US')} reviews on Steam${p.words ? `, "${p.words}"` : ''}` } : {}) },
    { id: 'critics', label: 'Critics', value: c ? `${c.score} of 100` : 'Not listed', ...(c ? { note: 'Metacritic score' } : {}) },
    ...(game.released ? [{ id: 'released', label: 'Came out', value: dayWords(game.released) }] : [])
  ];
  return <FactList facts={facts} />;
};

const TARGET_STEP = (full: number): number => (full > 20 ? 1 : 0.5);

/** Put it on their own list, and the price that would be right. */
export const KeepGame: React.FC<{ game: GameDeal; mine: MyGames }> = ({ game, mine }) => {
  const kept = isWished(mine.data, game.id);
  const v = verdictOf(game);
  if (!mine.ready) return null;
  if (!kept) {
    const target = suggestTarget(game);
    const full = mine.data.wishes.length >= MOST_WISHES;
    return (
      <div>
        <Button size="sm" variant="outline" disabled={full} onClick={() => mine.edit((d) => addWish(d, game, newRowId('g'), mine.today, target), `Kept ${game.title}`, `${game.title} is on your list`)}>
          <Icon name="bookmark" size={16} />
          Keep it with a target price
        </Button>
        <p className={cn('m-0 mt-1.5', WIDGET_CAPTION)}>{full ? `Your list holds ${MOST_WISHES} games. Take one off first.` : 'Prices are checked when you open your list. There are no alerts.'}</p>
      </div>
    );
  }
  const top = Math.max(1, Math.ceil(Math.max(v.full, v.now ?? 0, kept.target ?? 0, kept.seen?.price ?? 0)));
  const target = kept.target;
  const met = target !== undefined && v.now !== undefined && v.now <= target + 0.005;
  return (
    <div>
      <Lever
        label="Buy it at"
        value={target ?? top}
        text={target === undefined ? 'No target yet' : `${usd(target)} or less`}
        range={{ min: 0, max: top, step: TARGET_STEP(top) }}
        onChange={(n) => mine.edit((d) => setTarget(d, game.id, n), `Set a price for ${game.title}`)}
        marks={game.lowest && game.lowest.price > 0 ? { turn: game.lowest.price } : undefined}
      >
        {met ? 'It costs that or less right now.' : target !== undefined && game.lowest && target < game.lowest.price - 0.005 ? 'Lower than it has ever been, so it may never happen.' : game.lowest ? 'The mark is its lowest price ever.' : 'Checked when you open your list.'}
      </Lever>
      <Button size="sm" variant="ghost" className="-mx-3 mt-0.5" onClick={() => mine.edit((d) => dropWish(d, game.id), `Took ${game.title} off`, `${game.title} is off your list`)}>Take it off my list</Button>
    </div>
  );
};
