// For a family whose children's ages nobody has said: one quiet line, and behind it one choice for each child. The ages
// go to the chat, which looks up the fares and the rooms again. A plan never waits for them.
import React, { useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { agesInWords, agesOf, OLDEST_CHILD } from '../../../shared/trip/ages';
import type { TripBoardData } from '../../../shared/trip/types';
import { cn } from '../../../lib/utils';
import { Button, Select } from '../../ds';
import { WRAP_TEXT } from '../studioDesign';
import { useAskChat } from './askChat';
import { BODY, TextButton } from './listParts';
import { askPrices } from './seek';

const AGES = Array.from({ length: OLDEST_CHILD + 1 }, (_, age) => ({ value: String(age), label: age ? String(age) : 'Under 1' }));

/** The whole request, as a person would say it. */
export const askWithAges = (brief: Pick<TripBoardData['brief'], 'title'>, ages: readonly number[]): string => {
  const sorted = [...ages].sort((a, b) => a - b);
  const oldest = sorted[sorted.length - 1];
  return `Our ${ages.length === 1 ? 'child is' : 'children are'} ${agesInWords(sorted)}${oldest ? ` ${oldest === 1 ? 'year' : 'years'} old` : ''}. ${askPrices(brief, ['flights', 'stays'])}`;
};

export const ChildAges: React.FC<{ board: Pick<TripBoardData, 'brief'>; className?: string }> = ({ board: { brief }, className }) => {
  const [open, setOpen] = useState(false);
  const [ages, setAges] = useState<readonly string[]>([]);
  const { ask, said } = useAskChat();
  const { children = 0 } = brief;
  if (!children || agesOf(brief)) return null;
  const whose = children === 1 ? "child's age" : "children's ages";
  if (!open) return <p className={cn('m-0', className)}><TextButton aria-expanded={false} onClick={() => setOpen(true)}>{`Add the ${whose} for truer prices`}</TextButton></p>;
  const all = Array.from({ length: children }, (_, i) => ages[i] ?? '');
  return (
    <form
      aria-label={`Add the ${whose}`}
      className={cn('flex min-w-0 flex-wrap items-end gap-x-3 gap-y-2', className)}
      onSubmit={(event) => {
        event.preventDefault();
        if (all.every(Boolean)) ask(askWithAges(brief, all.map(Number)));
      }}
    >
      {all.map((age, i) => (
        <label key={i} className={cn(BODY, WRAP_TEXT, 'grid gap-1')}>
          {children === 1 ? 'Age of the child' : `Child ${i + 1}`}
          <Select size="sm" wrapperClassName="w-28" placeholder="Age" options={AGES} value={age} autoFocus={i === 0} onChange={(event) => setAges(all.map((a, at) => (at === i ? event.target.value : a)))} />
        </label>
      ))}
      <Button type="submit" size="sm" variant="outline" disabled={!!said || !all.every(Boolean)}>
        {said ? <Check aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}
        {said ?? 'Look up the prices again'}
      </Button>
    </form>
  );
};
