import React, { useRef } from 'react';
import type { WishedGame } from '../../../../shared/board/data/types';
import { usd } from '../../../../shared/games/deals';
import { dropWish, isMet, lastCheck, orderWishes, setTarget } from '../../../../shared/games/wishes';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { Input } from '../../../ds/Input';
import { Icon } from '../../../icons';
import { WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../../studioDesign';
import { GlanceMeta } from '../kit';
import { QuietLink } from '../MarketParts';
import { dayText } from '../marketWords';
import { GameArt } from './GameParts';
import { useListCheck, type MyGames as Mine } from './useGames';

// The person's own list: the games that reached their price first, then the ones closest to it. It is checked when they
// look at it and when they press, never on its own.

/** What the list says in one sentence. */
export const listWords = (wishes: readonly WishedGame[]): string => {
  if (!wishes.length) return 'No games on your list yet.';
  const met = wishes.filter(isMet);
  if (met.length === 1) return `${met[0].title} costs your price or less.`;
  if (met.length) return `${met.length} games cost your price or less.`;
  return wishes.some((w) => w.target !== undefined) ? 'None has reached your price yet.' : `${wishes.length === 1 ? '1 game' : `${wishes.length} games`} on your list.`;
};

/** How far a game is from its target, in words. */
export const gapWords = (w: WishedGame): string => {
  if (!w.seen) return w.gone ? 'No store sold it at the last check' : 'Not checked yet';
  if (w.target === undefined) return w.seen.lowest !== undefined && w.seen.price <= w.seen.lowest + 0.005 ? 'Lowest price ever, no target set' : 'No target set';
  if (isMet(w)) return `Your price: ${usd(w.target)}`;
  return `${usd(w.seen.price - w.target)} over your ${usd(w.target)}`;
};

const Row: React.FC<{ w: WishedGame; mine: Mine; brief?: boolean }> = ({ w, mine, brief }) => (
  <li className="game-item">
    <div data-part="head">
      <div className="game-row" data-mine={brief ? undefined : ''}>
        <GameArt game={w} />
        <div data-part="name">
          <span className={cn('line-clamp-2', WIDGET_BODY, isMet(w) && 'font-semibold')}>{w.title}</span>
          <span className={cn('block', WIDGET_CAPTION)}>{gapWords(w)}</span>
        </div>
        {brief ? null : (
          <label data-part="target" className={cn('flex items-center gap-2', WIDGET_LABEL)}>
            <span className="shrink-0">Your price</span>
            <Input
              key={w.target ?? 'none'}
              inputMode="decimal"
              aria-label={`Your price for ${w.title}, in US dollars`}
              defaultValue={w.target === undefined ? '' : String(w.target)}
              placeholder="$"
              className="h-8 w-20 px-2 tabular-nums"
              onBlur={(e) => {
                const raw = e.currentTarget.value.trim();
                // Words are not a price: what was there stays.
                if (raw && !/\d/.test(raw)) {
                  e.currentTarget.value = w.target === undefined ? '' : String(w.target);
                  return;
                }
                const typed = raw.replace(/[^\d.,]/g, '').replace(',', '.');
                const n = typed === '' ? undefined : Number(typed);
                if (n !== w.target && (n === undefined || (Number.isFinite(n) && n < 1000))) mine.edit((d) => setTarget(d, w.game, n), `Set a price for ${w.title}`);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          </label>
        )}
        <div data-part="price">
          <span className={cn('block', WIDGET_VALUE)}>{w.seen ? (w.seen.url ? <QuietLink href={w.seen.url} label={`${usd(w.seen.price)} for ${w.title}. Opens the store through CheapShark.`}>{usd(w.seen.price)}</QuietLink> : usd(w.seen.price)) : 'No price'}</span>
          {w.seen?.store ? <span className={cn('block', WIDGET_CAPTION)}>{w.seen.store}</span> : null}
        </div>
        {brief ? null : (
          <Button data-part="more" size="icon" variant="ghost" className="-me-2 size-8 coarse:-me-3.5" aria-label={`Take ${w.title} off the list`} onClick={() => mine.edit((d) => dropWish(d, w.game), `Took ${w.title} off`, `${w.title} is off your list`)}>
            <Icon name="close" size={16} />
          </Button>
        )}
      </div>
    </div>
  </li>
);

export const MyGamesList: React.FC<{ mine: Mine; most?: number; lead?: boolean; onAll?: () => void }> = ({ mine, most, lead, onAll }) => {
  const seen = useRef<HTMLDivElement>(null);
  const check = useListCheck(mine, seen);
  const all = orderWishes(mine.data);
  const shown = most ? all.slice(0, most) : all;
  const day = lastCheck(mine.data);
  const Heading = lead ? 'h3' : 'h4';
  if (!mine.ready) return <div ref={seen} aria-busy="true" className="min-h-24" />;
  return (
    <div ref={seen}>
      <Heading className={cn(lead ? WIDGET_TITLE : cn('m-0', WIDGET_VALUE))}>{lead ? listWords(all) : 'Your list'}</Heading>
      <p className={cn('m-0 mt-0.5', lead ? WIDGET_LEAD : WIDGET_LABEL, WIDGET_MEASURE)}>
        {all.length ? (lead ? 'Checked each time you open this. There are no alerts.' : `${listWords(all)} Checked each time you open this.`) : 'Ask about a game, open it, and keep it with the price you would pay.'}
      </p>
      {shown.length ? <ol className="game-list m-0 mt-2 list-none p-0">{shown.map((w) => <Row key={w.id} w={w} mine={mine} brief={Boolean(most)} />)}</ol> : null}
      {all.length ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <GlanceMeta
            items={[
              <span key="when" role="status">{check.state === 'asking' ? 'Asking the stores' : check.state === 'failed' ? `The stores did not answer just now${day ? `. Prices from ${dayText(day)}` : ''}` : day ? `Checked ${day === mine.today ? 'today' : dayText(day)}` : 'Not all checked yet'}</span>,
              'US prices',
              mine.unsaved ? 'This browser is not keeping changes' : null
            ]}
          />
          <span className="-me-3 flex shrink-0 items-center gap-1">
            {onAll && all.length > shown.length ? <Button size="sm" variant="ghost" onClick={onAll}>All {all.length} games</Button> : null}
            <Button size="sm" variant="ghost" className="shrink-0" loading={check.state === 'asking'} onClick={check.start}>Check now</Button>
          </span>
        </div>
      ) : null}
    </div>
  );
};
