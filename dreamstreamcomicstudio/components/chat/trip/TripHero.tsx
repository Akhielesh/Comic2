// The head of a Trip Board: what the trip is called, where it goes, who goes and for how long, and how much of it was
// really read somewhere. The picture is beside the words, never under them, with the name of who took it.
import React, { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { TripBoardData, TripWhen } from '../../../shared/trip/types';
import { cn } from '../../../lib/utils';
import { LiveDot, RevealImage } from '../../ds';
import { DISPLAY_CARD_TITLE, DISPLAY_SECTION, RADIUS_CONTROL, RADIUS_PANEL, WRAP_TEXT } from '../studioDesign';
import { dietSentence, factWords, progressOf, routeOf, whoWords } from './boardFacts';
import { formatClock, formatDay } from './format';
import { todayHere } from './listModel';
import { BODY, QUIET } from './listParts';
import { coverOf, stopPhotos } from './boardPhotos';
import { OldPrices, Unfinished } from './LookAgain';
import { PhotoCredit } from './PlacePhoto';
import { PlaceName } from './PlaceName';
import { nightsWords } from './railModel';

/** "Checked today at 2:03 PM", "Checked Dec 30, 2026". */
export const checkedWords = (asOf: string, now = new Date()): string | null => {
  const at = new Date(asOf);
  if (Number.isNaN(at.getTime())) return null;
  const day = todayHere(at);
  return day === todayHere(now) ? `Checked today at ${formatClock(at.getHours() * 60 + at.getMinutes())}` : `Checked ${formatDay(day, 'full')}`;
};

const Route: React.FC<{ board: TripBoardData; when: TripWhen; page: boolean }> = ({ board, when, page }) => (
  <ol aria-label="The way" className={cn('m-0 flex list-none flex-wrap items-baseline gap-x-2 gap-y-0.5 p-0 leading-5 tabular-nums text-[var(--ds-ink)]', page ? 'text-[length:var(--ds-text-base)]' : 'text-[13px]')}>
    {routeOf(board.brief, when).map((s, i) => (
      <li key={s.key} className="flex min-w-0 items-baseline gap-x-2">
        {i ? <ArrowRight aria-hidden="true" className="size-3.5 shrink-0 self-center text-[var(--ds-muted)] rtl:-scale-x-100" /> : null}
        <span className={cn('min-w-0', WRAP_TEXT)}>
          <PlaceName className="font-medium">{s.name}</PlaceName>
          {s.nights !== undefined ? <span className="text-[var(--ds-muted)]">{` ${nightsWords(s.nights)}`}</span> : null}
        </span>
      </li>
    ))}
  </ol>
);

/** What the helpers are at, in one line. It takes the place of the count of facts until they are done. */
const Making: React.FC<{ board: TripBoardData }> = ({ board }) => {
  const progress = progressOf(board);
  if (!progress) return null;
  return (
    <p role="status" className={cn(BODY, WRAP_TEXT, 'm-0 flex items-start gap-2 tabular-nums')}>
      <LiveDot className="mt-1.5 shrink-0" />
      <span className="min-w-0">
        <span className="font-medium">{`${progress.done} of ${progress.total} parts checked.`}</span> <span className="text-[var(--ds-muted)]">{progress.now}</span>
      </span>
    </p>
  );
};

export const TripHero: React.FC<{ board: TripBoardData; when: TripWhen; mode: 'card' | 'page' }> = ({ board, when, mode }) => {
  const { brief } = board;
  const page = mode === 'page';
  // On the page the stops have their own pictures under the head (StopStrip): one here would be the same picture twice.
  const strip = useMemo(() => page && stopPhotos(board).size > 0, [board, page]);
  const cover = useMemo(() => (strip ? null : coverOf(board)), [board, strip]);
  const [gone, setGone] = useState<string | null>(null);
  const facts = useMemo(() => factWords(board), [board]);
  const making = !!progressOf(board);
  const diet = dietSentence(brief);
  const checked = checkedWords(board.asOf);
  const photo = cover && gone !== cover.src ? cover : null;
  const Title = page ? 'h2' : 'h3';

  return (
    <header
      className={cn(
        'grid min-w-0 gap-x-8 gap-y-4',
        strip && 'items-end [@container(min-width:56rem)]:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] [@container(min-width:56rem)]:gap-x-12',
        photo && (page ? '[@container(min-width:44rem)]:grid-cols-[minmax(0,1fr)_minmax(16rem,26rem)]' : '[@container(min-width:30rem)]:grid-cols-[minmax(0,1fr)_11rem] gap-x-5')
      )}
    >
      {/* Over the row of stops the words stand on two sides: the name of the trip, and who it is for. */}
      <div className={cn('min-w-0', page ? 'space-y-3 self-end' : 'space-y-1.5', strip && 'contents')}>
        <div className={cn('min-w-0', page ? 'space-y-3' : 'space-y-1.5')}>
          <Title className={cn(page ? DISPLAY_SECTION : DISPLAY_CARD_TITLE, WRAP_TEXT, 'm-0 text-[var(--ds-ink)]')}>{brief.title}</Title>
          <Route board={board} when={when} page={page} />
        </div>
        <div className={cn('min-w-0', page ? 'space-y-2' : 'space-y-1.5')}>
        <p className={cn(BODY, WRAP_TEXT, 'm-0 tabular-nums')}>
          {whoWords(brief, when)}
          {diet ? <span className="text-[var(--ds-muted)]">{`. ${diet}.`}</span> : '.'}
        </p>
        {making ? <Making board={board} /> : facts || checked ? (
          <p className={cn(QUIET, WRAP_TEXT, 'm-0 tabular-nums')}>{[facts, checked].filter(Boolean).join('. ')}.</p>
        ) : null}
        {brief.assumed.length && page ? (
          <p className={cn(QUIET, WRAP_TEXT, 'm-0 max-w-[80ch]')}>
            Taken as given: {brief.assumed.map((a) => a.trim().replace(/[.\s]+$/, '')).join('. ')}. Tell the chat if that is wrong.
          </p>
        ) : null}
        <Unfinished board={board} />
        <OldPrices board={board} when={when} />
        </div>
      </div>
      {photo ? (
        <figure className={cn('m-0 min-w-0', !page && 'order-first [@container(min-width:30rem)]:order-none')}>
          <div onErrorCapture={() => setGone(photo.src)} className={cn('relative w-full overflow-hidden bg-[var(--ds-well)]', page ? cn('aspect-[16/9]', RADIUS_PANEL) : cn('aspect-[21/9] [@container(min-width:30rem)]:aspect-[3/2]', RADIUS_CONTROL))}>
            <RevealImage src={page ? photo.src : photo.small} alt={photo.alt} revealKey={photo.src} referrerPolicy="no-referrer" fallback={null} />
          </div>
          <figcaption className={cn(QUIET, WRAP_TEXT, 'mt-1')}><PhotoCredit photo={photo} /></figcaption>
        </figure>
      ) : null}
    </header>
  );
};
