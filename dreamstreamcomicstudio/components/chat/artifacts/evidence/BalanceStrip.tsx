import React from 'react';
import type { EvidenceFinding, EvidenceSide } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { SIDE_NAMES, tierOf, type About, type Summary } from '../../../../shared/evidence/strength';
import { CHART_DIV_BG, FOCUS_RING, WIDGET_LABEL, WIDGET_VALUE } from '../../studioDesign';
import { usePeek } from '../kit';
import { peekWords } from './evidenceWords';
import './evidence.css';

/** The two ends of one scale, and grey for what settles nothing. */
export const SIDE_MARK: Record<EvidenceSide, string> = { for: CHART_DIV_BG[5], against: CHART_DIV_BG[1], unclear: 'bg-[var(--ds-faint)]' };

const Mark: React.FC<{ f: EvidenceFinding; side: EvidenceSide; about: About; lit?: string | null; onPick?: (id: string) => void }> = ({ f, side, about, lit, onPick }) => {
  const words = peekWords(f, about);
  const peek = usePeek(f.id, words);
  return (
    <button
      {...peek.button}
      onClick={(e) => {
        peek.button.onClick?.(e);
        onPick?.(f.id);
      }}
      aria-label={words}
      data-tier={tierOf(f, about) ?? 1}
      className={cn('evidence-mark', FOCUS_RING, '-outline-offset-2')}
    >
      <span className={cn(SIDE_MARK[side], (peek.dim || (lit && lit !== f.id && !peek.on)) && 'opacity-30')} />
    </button>
  );
};

/**
 * One mark for every separate source, as tall as it is strong, the strongest nearest the middle. Pointing at a mark
 * shows its words in the sentence above; pressing it goes to its quote where there is one to go to. `lit` is the quote
 * that is being looked at.
 */
export const BalanceStrip: React.FC<{ sum: Summary; about: About; lit?: string | null; onPick?: (id: string) => void }> = ({ sum, about, lit, onPick }) => {
  // A quote that has no mark here (not sorted yet, or withdrawn) dims nothing.
  const at = lit && Object.values(sum.sides).some((s) => s.lead.some((f) => f.id === lit)) ? lit : null;
  const sides: EvidenceSide[] = sum.sides.unclear.origins ? ['for', 'unclear', 'against'] : ['for', 'against'];
  return (
    <div role="group" aria-label="The separate sources on each side" className="evidence-strip" data-three={sides.length === 3 || undefined}>
      {sides.map((side) => {
        const { lead, origins } = sum.sides[side];
        return (
          <div key={side} data-side={side}>
            <div className="evidence-marks">{lead.map((f) => <Mark key={f.id} f={f} side={side} about={about} lit={at} onPick={onPick} />)}</div>
            <p className={cn('m-0 mt-1.5', WIDGET_LABEL)}><span className={WIDGET_VALUE}>{origins}</span> {SIDE_NAMES[side].toLowerCase()}</p>
          </div>
        );
      })}
    </div>
  );
};
