// One press for what an answer did not get to: it asks the chat for exactly those parts, and says that it was sent.
import React from 'react';
import { Check, RotateCcw } from 'lucide-react';
import type { TripBoardData, TripSectionKey, TripWhen } from '../../../shared/trip/types';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds';
import { WRAP_TEXT } from '../studioDesign';
import { useAskChat } from './askChat';
import { TextButton } from './listParts';
import { formatDay } from './format';
import { todayHere } from './listModel';
import { agedParts, askAgain, askPrices, cutParts, cutWords } from './seek';

export const LookAgain: React.FC<{ board: Pick<TripBoardData, 'brief'>; keys: readonly TripSectionKey[]; /** In a line of words, not on its own. */ quiet?: boolean; className?: string }> = ({ board, keys, quiet, className }) => {
  const { ask, said } = useAskChat();
  if (!keys.length) return null;
  if (quiet) return said ? <span role="status">{said}</span> : <TextButton aria-label={`Look again for ${cutWords(keys)}`} className={className} onClick={() => ask(askAgain(board.brief, keys))}>Look again</TextButton>;
  return (
    <Button size="sm" variant="outline" aria-label={`Look again for ${cutWords(keys)}`} disabled={!!said} onClick={() => ask(askAgain(board.brief, keys))} className={cn('shrink-0', className)}>
      {said ? <Check aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}
      {said ?? 'Look again'}
    </Button>
  );
};

/** At the head of a board whose answer ended early: what is missing, in one line. Nothing when all of it was looked at. */
export const Unfinished: React.FC<{ board: TripBoardData; className?: string }> = ({ board, className }) => {
  const cut = cutParts(board);
  if (!cut.length) return null;
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] leading-5 text-[var(--ds-ink)]', className)}>
      <p className={cn('m-0 min-w-0', WRAP_TEXT)}><span className="font-medium">Not finished: </span>{cutWords(cut)}.</p>
      <LookAgain board={board} keys={cut} />
    </div>
  );
};

/** At the head of a board from another day (agedBoard): its prices are of that day. Nothing once the trip has begun. */
export const OldPrices: React.FC<{ board: TripBoardData; when: TripWhen; className?: string }> = ({ board, when, className }) => {
  const { ask, said } = useAskChat();
  const keys = agedParts(board);
  const read = todayHere(new Date(board.asOf));
  if (!keys.length || when.start <= todayHere()) return null;
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] leading-5 text-[var(--ds-ink)]', className)}>
      <p className={cn('m-0 min-w-0', WRAP_TEXT)}>{`The prices are from ${formatDay(read, 'full')} and may have changed since.`}</p>
      <Button size="sm" variant="outline" aria-label={`Look up the prices again: ${cutWords(keys)}`} disabled={!!said} onClick={() => ask(askPrices(board.brief, keys))} className="shrink-0">
        {said ? <Check aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}
        {said ?? 'Look again'}
      </Button>
    </div>
  );
};
