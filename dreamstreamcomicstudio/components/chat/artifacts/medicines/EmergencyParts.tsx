// The number to call, as the leaflet card and the chat itself (HelpNow.tsx) show it: a link that dials, the line at the
// top of a card, and the choice of a country. Small, because the chat loads it with its first screen: help cannot wait
// for a file, and it has to be there without a connection.
import React, { createContext, useContext } from 'react';
import { cn } from '../../../../lib/utils';
import { dials, EMERGENCY_COUNTRIES, emergencyFor, signWords, UNKNOWN_PLACE, type Sign } from '../../../../shared/medicines/emergency';
import { buttonClasses } from '../../../ds/Button';
import { Select } from '../../../ds/Select';
import { Icon } from '../../../icons';
import { FOCUS_RING, INK, STATUS_INK, WIDGET_BODY, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD } from '../../studioDesign';

/**
 * Set around an answer whose question already has the numbers above it: the country they are for, or '' when it is not
 * known. A card under it then says them in one quiet line, for the same country, instead of a second time in full.
 */
export const HelpAbove = createContext<string | null>(null);
export const useHelpAbove = (): string | null => useContext(HelpAbove);

const Call: React.FC<{ number: string }> = ({ number }) => (
  <a href={dials(number)} className={cn('inline-block rounded-[var(--ds-radius-sm)] font-semibold underline decoration-[color:var(--ds-faint)] underline-offset-2 can-hover:hover:decoration-current', FOCUS_RING)}>{number}</a>
);

/** A button that dials: "Call 911", or who answers and the number. On a phone the number goes to a second line in one piece. */
export const CallButton: React.FC<{ number: string; says?: string; variant?: 'default' | 'outline' | 'destructive' }> = ({ number, says, variant = 'outline' }) => (
  <a href={dials(number)} className={buttonClasses({ variant, className: 'h-auto min-h-9 max-w-full whitespace-normal py-1.5 text-left coarse:min-h-11' })}>
    <span>{says ? `${says}: ` : 'Call '}<span className="inline-block">{number}</span></span>
  </a>
);

/** At the top of the card whenever a label or the question is about an emergency. Loud only when the question was. */
export const EmergencyLine: React.FC<{ signs: readonly Sign[]; urgent?: boolean; country?: string }> = ({ signs, urgent, country }) => {
  if (!signs.length) return null;
  const call = emergencyFor(country, signs);
  if (urgent) {
    return (
      <section aria-label="Emergency" className="flex flex-col gap-2.5">
        <p className={cn('m-0 flex items-start gap-2 font-semibold', WIDGET_LEAD)}>
          <Icon name="warning" size={20} className={cn('mt-0.5 shrink-0', STATUS_INK.error)} />
          <span>If someone took too much, has trouble breathing or may hurt themselves, get help now. Do not wait for this page.</span>
        </p>
        {call.number ? null : <p className={cn('m-0', WIDGET_BODY)}>{`Call ${UNKNOWN_PLACE}.`}</p>}
        <div className="flex flex-wrap gap-2">
          {call.number ? <CallButton number={call.number} variant="destructive" /> : null}
          {call.also.map((l) => <CallButton key={l.number} number={l.number} says={l.says} />)}
        </div>
        {call.note ? <p className={cn('m-0', WIDGET_LABEL)}>{call.note}</p> : null}
      </section>
    );
  }
  return (
    <p className={cn('m-0', WIDGET_LABEL_SIZE, INK)}>
      {`${signWords(signs)}: call `}
      {call.number ? <Call number={call.number} /> : UNKNOWN_PLACE}
      {call.also.map((l) => <React.Fragment key={l.number}>{'. '}<span className="inline-block">{`${l.says}: `}<Call number={l.number} /></span></React.Fragment>)}
      .{call.note ? ` ${call.note}` : null}
    </p>
  );
};

let names: { value: string; label: string }[] | null = null;
/** The countries by their English names, put together the first time somebody sees the choice. */
const countries = (): { value: string; label: string }[] => {
  if (!names) {
    const called = typeof Intl !== 'undefined' && 'DisplayNames' in Intl ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
    names = EMERGENCY_COUNTRIES.map((c) => ({ value: c, label: called?.of(c) ?? c })).sort((a, b) => a.label.localeCompare(b.label));
  }
  return names;
};
export const CountryPick: React.FC<{ country?: string; onChange: (country: string) => void }> = ({ country, onChange }) => (
  <label className={cn('flex flex-wrap items-center gap-x-2 gap-y-1', WIDGET_LABEL)}>
    Emergency number for
    <Select size="sm" wrapperClassName="w-44" value={country && EMERGENCY_COUNTRIES.includes(country) ? country : ''} placeholder="Pick a country" onChange={(e) => onChange(e.target.value)} options={countries()} />
  </label>
);
