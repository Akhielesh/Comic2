import React, { useId, useMemo, useRef } from 'react';
import type { GameDeal, GameDealsArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { fits, leadWords, orderGames, ORDERS, priceCeiling, usd, verdictOf, verdictPeek, verdictShort, verdictWords, type GameChoices, type GameOrder } from '../../../shared/games/deals';
import { isWished } from '../../../shared/games/wishes';
import { Button, buttonClasses, labelChildren } from '../../ds/Button';
import { Collapse } from '../../ds/Collapse';
import { Select } from '../../ds/Select';
import { Icon } from '../../icons';
import { FOCUS_RING, MUTED, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { GlanceMeta, LinkGroup, PeekLine, safeHref, Surface, SurfaceBody, useCardFrame, useCompact, useLiveData, usePeek, useWidgetView } from './kit';
import { Lever } from './MarkedSlider';
import { QuietLink } from './MarketParts';
import { whenText } from './marketWords';
import { cutText, GameArt, GameFacts, KeepGame, PriceLine, PriceStory, storeOf, StoreRows } from './games/GameParts';
import { MyGamesList } from './games/MyGames';
import { useGameChoices, useGamePrices, useMyGames, type GamePrices, type MyGames } from './games/useGames';
import { useGlide } from './products/ProductParts';
import './games/games.css';

// PC games and whether now is a good moment to buy.
//  - compact: the answer in a sentence, the games with their art, price and how far that is from the lowest ever.
//  - detailed: limits to drag, an order to choose, every store of a game, and the person's own list with target prices.
// Two points are known for a game, the price now and the lowest ever, and only those two are drawn: there is no history.
// The sums are shared/games/deals.ts. Prices are asked for again when the card is looked at later.

export const GameDealsCard: React.FC<{ data: GameDealsArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const seen = useRef<HTMLDivElement>(null);
  const prices = useGamePrices(data, seen);
  const mine = useMyGames();
  const [choices, change] = useGameChoices(data);
  const [open, setOpen] = useWidgetView<string>(`game-open-${data.id}`, '');
  const d = useMemo(() => ({ ...data, games: prices.games }), [data, prices.games]);
  const fitting = useMemo(() => orderGames(d.games.filter((g) => fits(g, choices)), choices.order), [d.games, choices]);
  const one = d.games.length === 1 ? d.games[0] : null;
  const lead = one ? verdictWords(one) : leadWords({ games: fitting.length ? fitting : d.games });

  const body = ((): React.ReactNode => {
    if (d.asks === 'mine') return <MyGamesList mine={mine} lead most={compact ? 3 : undefined} onAll={showAll} />;
    if (!d.games.length) {
      return (
        <>
          <h3 className={WIDGET_TITLE}>{leadWords(d)}</h3>
          <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-0.5')}>{d.why ?? 'Try a higher price or another title.'}</p>
        </>
      );
    }
    if (one) return <OneGame d={d} game={one} lead={lead} prices={prices} mine={mine} compact={compact} />;
    if (compact) return <SeveralGlance d={d} games={fitting} lead={lead} prices={prices} mine={mine} choices={choices} change={change} onOpen={showAll && ((id) => { setOpen(id); showAll(); })} />;
    return <Several d={d} games={fitting} lead={lead} prices={prices} mine={mine} choices={choices} change={change} open={open} setOpen={setOpen} />;
  })();

  return (
    <Surface tone={compact ? 'plain' : undefined}>
      <div ref={seen}>
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <div className="glance">{body}</div>
        </SurfaceBody>
      </div>
    </Surface>
  );
};

// ------------------------------------------------------------ small parts ---

/** The store with the lowest price, as the way to it. */
const StoreButton: React.FC<{ game: GameDeal }> = ({ game }) => {
  const best = game.stores[0];
  const href = best && safeHref(best.url);
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: 'outline', size: 'sm' })}>
      {labelChildren(`See it at ${storeOf(best)}`)}
      <Icon name="open-out" size={16} />
    </a>
  );
};

/** Where the prices come from, when, and what they are. */
const Foot: React.FC<{ d: GameDealsArtifact; prices: GamePrices; more?: React.ReactNode; full?: boolean }> = ({ d, prices, more, full }) => {
  const at = whenText(prices.checkedAt);
  const when = d.example ? 'Sample prices' : prices.state === 'asking' ? 'Asking the stores' : prices.state === 'old' ? `The stores did not answer just now. Prices from ${at}` : `Prices from ${at}`;
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div className="min-w-0">
        <GlanceMeta items={[<span key="when" role="status">{when}</span>, 'PC games, US prices in US dollars', <QuietLink key="who" href="https://www.cheapshark.com">CheapShark</QuietLink>]} />
        {full ? <p className={cn('m-0 mt-1', WIDGET_CAPTION, WIDGET_MEASURE)}>Store links go through CheapShark, which lists the prices. It keeps the lowest price and its day, not every price in between, so nobody here can say when the next sale is.</p> : null}
      </div>
      {more}
    </div>
  );
};

/** Their own list, under what they asked about. */
const ListBelow: React.FC<{ mine: MyGames }> = ({ mine }) => <div className="mt-5 border-t border-[var(--ds-hairline-soft)] pt-4"><MyGamesList mine={mine} /></div>;

/** What did not come, in words, and what to look at instead. */
const Missed: React.FC<{ d: GameDealsArtifact }> = ({ d }) => {
  const live = useLiveData();
  const near = (d.near ?? []).flatMap((n) => n.games);
  const other = d.games.flatMap((g) => (g.asked ? [`For ${g.asked} the list has ${g.title}.`] : []));
  const lines = [...other, d.missing?.length ? `Not listed: ${d.missing.join(', ')}. The list covers PC games in US stores.` : '', near.length && !live.canRefresh ? `Other games with a name like it: ${near.map((g) => g.title).join(', ')}.` : '', d.why ?? '', d.picked ? 'The assistant picked these titles.' : ''].filter(Boolean);
  if (!lines.length) return null;
  return (
    <div className="mt-2">
      <p className={cn('m-0', WIDGET_LABEL, WIDGET_MEASURE)}>{lines.join(' ')}</p>
      {near.length && live.canRefresh ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <span className={WIDGET_LABEL}>Look up instead</span>
          {near.map((g) => <Button key={g.id} size="sm" variant="outline" disabled={live.refreshing} onClick={() => void live.refresh({ games: [...d.games.map((x) => x.title), g.title].slice(-8) })}>{g.title}</Button>)}
        </div>
      ) : null}
    </div>
  );
};

// ---------------------------------------------------------------- one game ---

const OneGame: React.FC<{ d: GameDealsArtifact; game: GameDeal; lead: string; prices: GamePrices; mine: MyGames; compact: boolean }> = ({ d, game, lead, prices, mine, compact }) => {
  const { showAll } = useCardFrame();
  const v = verdictOf(game);
  const kept = isWished(mine.data, game.id);
  return (
    <>
      <div className="game-one">
        <GameArt game={game} stage />
        <div className="min-w-0">
          <h3 className={WIDGET_TITLE}>{game.title}</h3>
          <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-0.5')} aria-live="polite">{lead}</p>
          {v.now !== undefined ? (
            <p className="m-0 mt-2 flex flex-wrap items-baseline gap-x-2">
              <span className={WIDGET_FIGURE}>{usd(v.now)}</span>
              <span className={WIDGET_LABEL}>{cutText(v)} at {storeOf(v.best)}</span>
            </p>
          ) : null}
          <div className="mt-3"><PriceStory game={game} v={v} /></div>
          {compact ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <StoreButton game={game} />
              {showAll ? <Button size="sm" variant="ghost" onClick={showAll}>{game.stores.length > 1 ? `All ${game.stores.length} stores and a target price` : 'Ratings and a target price'}</Button> : null}
            </div>
          ) : null}
        </div>
      </div>
      {compact ? null : (
        <div className="game-open-body mt-6">
          <section aria-label="Stores">
            <h4 className={cn('m-0 mb-1', WIDGET_VALUE)}>Every store now</h4>
            <StoreRows game={game} />
          </section>
          <div className="flex min-w-0 flex-col gap-5">
            <GameFacts game={game} />
            <KeepGame game={game} mine={mine} />
          </div>
        </div>
      )}
      <Missed d={d} />
      <Foot d={d} prices={prices} full={!compact} />
      {!compact && mine.data.wishes.length > (kept ? 1 : 0) ? <ListBelow mine={mine} /> : null}
    </>
  );
};

// ----------------------------------------------------------- several games ---

const GameRow: React.FC<{ game: GameDeal; mine: MyGames; open?: boolean; panelId?: string; onPress?: () => void }> = ({ game, mine, open, panelId, onPress }) => {
  const v = verdictOf(game);
  const peek = usePeek(game.id, verdictPeek(game, v));
  const kept = isWished(mine.data, game.id);
  const href = v.best && safeHref(v.best.url);
  return (
    <div data-part="head" data-press={onPress ? '' : undefined} {...peek.bind}>
      <div className="game-row" data-more={panelId ? '' : undefined}>
        <GameArt game={game} />
        <div data-part="name">
          {onPress ? (
            <button type="button" onClick={onPress} aria-expanded={open} aria-controls={panelId} className={cn('game-open block max-w-full text-start', WIDGET_BODY, 'font-semibold', FOCUS_RING)}><span className="line-clamp-2">{game.title}</span></button>
          ) : <span className={cn('line-clamp-2', WIDGET_BODY, 'font-semibold')}>{game.title}</span>}
          <span className={cn('block', WIDGET_CAPTION)}>{verdictShort(v)}{kept ? '. On your list' : ''}</span>
        </div>
        <div data-part="liked">
          <span className={cn('block tabular-nums', WIDGET_BODY)}>{game.players ? `${game.players.percent}%` : 'Not rated'}</span>
          <span className={cn('block', WIDGET_CAPTION)}>{game.players ? 'liked it' : 'by players'}</span>
        </div>
        <div data-part="bar">
          <PriceLine game={game} v={v} />
          <span className={cn('game-low mt-1.5 block', WIDGET_CAPTION)}>{game.lowest ? `Lowest ${usd(game.lowest.price)}` : 'Lowest not listed'}</span>
        </div>
        <div data-part="price">
          <span className={cn('block', WIDGET_VALUE)}>{v.now === undefined ? 'No price' : href ? <QuietLink href={href} label={`${usd(v.now)} at ${storeOf(v.best)}. Opens the store through CheapShark.`}>{usd(v.now)}</QuietLink> : usd(v.now)}</span>
          <span className={cn('block', WIDGET_CAPTION)}>{cutText(v)}</span>
        </div>
        {panelId ? <span data-part="more" aria-hidden="true" className={cn(MUTED, TRANSITION, open && 'rotate-180')}><Icon name="chevron-down" size={16} /></span> : null}
      </div>
    </div>
  );
};

/** The answer, and under it how to read the lines, until a game is pointed at. */
const LeadLines: React.FC<{ lead: string; games: readonly GameDeal[] }> = ({ lead, games }) => (
  <>
    <h3 className={cn(WIDGET_TITLE, WIDGET_MEASURE)} aria-live="polite">{lead}</h3>
    <PeekLine className={cn('mt-0.5', WIDGET_LABEL, WIDGET_MEASURE)}>Bar: now against full price.{games.some((g) => g.lowest) ? ' Tick: lowest ever.' : ''}</PeekLine>
  </>
);

/** More games than this, and a glance lets the price choose which ones it shows. */
const MOST_IN_GLANCE = 4;

const MostToPay: React.FC<{ d: GameDealsArtifact; choices: GameChoices; change: (next: Partial<GameChoices>) => void }> = ({ d, choices, change }) => {
  const top = priceCeiling(d.games);
  const most = choices.most === null ? top : Math.min(top, choices.most);
  return <Lever label="Pay up to" value={most} text={most >= top ? 'Any price' : usd(most)} range={{ min: 0, max: top, step: top > 20 ? 1 : 0.5 }} onChange={(v) => change({ most: v >= top ? null : v })} />;
};
const NoneFit: React.FC = () => <p className={cn('m-0 mt-3', WIDGET_LEAD)}>No game here fits. Raise the price or lower the rating.</p>;

const SeveralGlance: React.FC<{ d: GameDealsArtifact; games: GameDeal[]; lead: string; prices: GamePrices; mine: MyGames; choices: GameChoices; change: (next: Partial<GameChoices>) => void; onOpen?: (id: string) => void }> = ({ d, games, lead, prices, mine, choices, change, onOpen }) => {
  const { showAll } = useCardFrame();
  const many = d.games.length > MOST_IN_GLANCE;
  const shown = games.slice(0, MOST_IN_GLANCE);
  return (
    <LinkGroup>
      <LeadLines lead={lead} games={d.games} />
      <ol className="game-list m-0 mt-2 list-none p-0">{shown.map((g) => <li key={g.id} className="game-item"><GameRow game={g} mine={mine} onPress={onOpen && (() => onOpen(g.id))} /></li>)}</ol>
      {games.length ? null : <NoneFit />}
      {many ? <div className="mt-3"><MostToPay d={d} choices={choices} change={change} /></div> : null}
      <Missed d={d} />
      <Foot d={d} prices={prices} more={showAll ? <Button size="sm" variant="ghost" className="-mx-3" onClick={showAll}>{d.games.length > shown.length ? `All ${d.games.length} games and stores` : 'Every store and a target price'}</Button> : undefined} />
    </LinkGroup>
  );
};

interface SeveralProps {
  d: GameDealsArtifact;
  games: GameDeal[];
  lead: string;
  prices: GamePrices;
  mine: MyGames;
  choices: GameChoices;
  change: (next: Partial<GameChoices>) => void;
  open: string;
  setOpen: (id: string) => void;
}
const Several: React.FC<SeveralProps> = ({ d, games, lead, prices, mine, choices, change, open, setOpen }) => {
  const id = useId();
  const glide = useGlide<HTMLOListElement>(games.map((g) => g.id).join(' '));
  const out = d.games.length - games.length;
  const limited = choices.most !== null || choices.rating > 0;
  return (
    <LinkGroup>
      <LeadLines lead={lead} games={d.games} />
      <div className="game-limits mt-4">
        <MostToPay d={d} choices={choices} change={change} />
        <Lever label="Liked by at least" value={choices.rating} text={choices.rating > 0 ? `${choices.rating}% of players` : 'Any rating'} range={{ min: 0, max: 95, step: 5 }} onChange={(v) => change({ rating: v })} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className={WIDGET_LABEL} aria-live="polite">
          {out === 0 ? `${games.length} games` : `${games.length} of ${d.games.length} games fit`}
          {out > 0 && limited ? <> <Button size="sm" variant="ghost" onClick={() => change({ most: null, rating: 0 })}>Show all</Button></> : null}
        </span>
        <label htmlFor={`${id}-order`} className={cn('flex items-center gap-2', WIDGET_LABEL)}>
          <span className="shrink-0">Order</span>
          <Select id={`${id}-order`} size="sm" wrapperClassName="w-44" options={ORDERS.map((o) => ({ ...o }))} value={choices.order} onChange={(e) => change({ order: e.target.value as GameOrder })} />
        </label>
      </div>
      {games.length ? (
        <ol ref={glide} className="game-list m-0 mt-2 list-none p-0" data-liked="">
          {games.map((g) => {
            const on = open === g.id;
            return (
              <li key={g.id} data-glide={g.id} className="game-item">
                <GameRow game={g} mine={mine} open={on} panelId={`${id}-${g.id}`} onPress={() => setOpen(on ? '' : g.id)} />
                <Collapse open={on} id={`${id}-${g.id}`}>
                  {on ? (
                    <div className="game-open-body pb-5 pt-2">
                      <section aria-label={`Stores for ${g.title}`}>
                        <p className={cn('m-0 mb-2', WIDGET_BODY)}>{verdictWords(g)}</p>
                        <StoreRows game={g} />
                      </section>
                      <div className="flex min-w-0 flex-col gap-5">
                        <PriceStory game={g} v={verdictOf(g)} />
                        <GameFacts game={g} />
                        <KeepGame game={g} mine={mine} />
                      </div>
                    </div>
                  ) : null}
                </Collapse>
              </li>
            );
          })}
        </ol>
      ) : <NoneFit />}
      <Missed d={d} />
      <Foot d={d} prices={prices} full />
      {mine.data.wishes.length ? <ListBelow mine={mine} /> : null}
    </LinkGroup>
  );
};
