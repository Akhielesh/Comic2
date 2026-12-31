// The numbers to call, right under a message that says somebody took too much, may end their life, cannot breathe or is in
// danger, and above whatever is answered. The message alone decides (shared/medicines/crisis.ts), so it is there at once:
// before an answer, beside a slow one, and when none comes. It never holds an answer back or takes its place.
//
// Nothing about it is kept: it is worked out from the message each time the message is drawn, no record says that it was
// shown, and a country somebody picks is forgotten when the page closes. It repeats nothing of what was written.
import React, { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Phone } from 'lucide-react';
import { crisisIn, type Crisis } from '../../shared/medicines/crisis';
import { emergencyFor, UNKNOWN_PLACE, type Sign } from '../../shared/medicines/emergency';
import { countryHere } from '../../shared/medicines/place';
import { cn } from '../../lib/utils';
import { announce } from '../ds/announce';
import { CallButton, CountryPick, HelpAbove } from './artifacts/medicines/EmergencyParts';
import { HAIRLINE, INK, RADIUS_PANEL, WIDGET_BODY, WIDGET_LABEL, WIDGET_MEASURE, WIDGET_TITLE } from './studioDesign';

let picked: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (on: () => void): (() => void) => {
  listeners.add(on);
  return () => listeners.delete(on);
};
/** The country somebody picked, else the one the browser's time zone or language stands for, else ''. */
const countryNow = (): string => {
  if (picked !== null) return picked;
  try {
    return countryHere({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, languages: typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language] }) ?? '';
  } catch {
    return '';
  }
};
const pick = (country: string): void => {
  picked = country;
  listeners.forEach((on) => on());
};
const useCountry = (): string => useSyncExternalStore(subscribe, countryNow, () => '');
export const resetHelpNowForTests = (): void => {
  picked = null;
};

const SAYS: Record<Crisis, { title: string; body: string }> = {
  danger: { title: 'If you are in danger, call for help now', body: 'Get to a safe place first if you can.' },
  breathing: { title: 'This sounds urgent. Call for help now', body: 'If you can, make sure nobody is left alone until help arrives.' },
  overdose: { title: 'If someone took too much, call now', body: 'Do not wait for signs of illness. They will ask what it was, how much and when.' },
  suicide: { title: 'You can talk to someone right now', body: 'If you or someone near you is in danger, call the emergency number. It is fine to call when you are not sure.' }
};

/** The card itself, for the signs it is given. */
export const HelpCard: React.FC<{ signs: readonly Crisis[]; country: string; onCountry: (country: string) => void; className?: string }> = ({ signs, country, onCountry, className }) => {
  const call = emergencyFor(country, signs.filter((s): s is Sign => s !== 'danger'));
  const { title, body } = SAYS[signs[0]];
  const ambulanceOnly = call.reach === 'ambulance';
  const main = { number: call.number, says: ambulanceOnly ? 'Ambulance' : '' };
  // A break-in or a fire is for the police or the fire service: where they have numbers of their own, those come first.
  const others = signs[0] === 'danger' && ambulanceOnly ? [{ number: call.police, says: 'Police' }, call.fire === call.number ? null : { number: call.fire, says: 'Fire service' }] : [];
  if (others.length && call.fire === call.number) main.says = 'Fire or ambulance';
  // Somebody who thinks of ending their life is offered a person to talk to before an ambulance.
  const talkFirst = signs[0] === 'suicide' && call.also.length > 0;
  if (talkFirst && !main.says) main.says = 'Emergency';
  const numbers = [...others, ...(talkFirst ? [...call.also, main] : [main, ...call.also])].flatMap((l) => (l?.number ? [{ number: l.number, says: l.says }] : []));
  return (
    <section aria-label="Help now" data-help-now="" className={cn('w-full px-4 py-3', HAIRLINE, RADIUS_PANEL, 'bg-[var(--ds-surface-soft)]', className)}>
      <div className="flex items-start gap-2.5">
        <Phone aria-hidden className={cn('mt-0.5 size-4 shrink-0', INK)} />
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="flex flex-col gap-0.5">
            <p className={WIDGET_TITLE}>{title}</p>
            <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)}>{call.number ? body : `Call ${UNKNOWN_PLACE}. ${body}`}</p>
          </div>
          {numbers.length ? (
            <div className="flex flex-wrap gap-2">
              {numbers.map((l, i) => <CallButton key={`${l.says}${l.number}`} number={l.number} says={l.says} variant={i ? 'outline' : 'default'} />)}
            </div>
          ) : null}
          {call.note ? <p className={cn('m-0', WIDGET_LABEL, WIDGET_MEASURE)}>{call.note}</p> : null}
          <CountryPick country={country} onChange={onCountry} />
        </div>
      </div>
    </section>
  );
};
/** A message this young was sent just now: an old chat that is opened again is not read out. */
const JUST_SENT_MS = 10_000;
interface HelpNowProps {
  text?: string;
  /** When it was sent. The card is also told to a screen reader when that is now. */
  sentAt?: number;
  className?: string;
}
const HelpHere: React.FC<Omit<HelpNowProps, 'text'> & { signs: readonly Crisis[] }> = ({ signs, sentAt, className }) => {
  const country = useCountry();
  useEffect(() => {
    if (sentAt && Date.now() - sentAt < JUST_SENT_MS) announce('Numbers to call for help are under your message.', 'assertive');
  }, [sentAt]);
  return <HelpCard signs={signs} country={country} onCountry={pick} className={className} />;
};

/** Nothing for almost every message. */
export const HelpNow: React.FC<HelpNowProps> = React.memo(({ text, ...rest }) => {
  const signs = useMemo(() => crisisIn(text), [text]);
  return signs.length ? <HelpHere signs={signs} {...rest} /> : null;
});
HelpNow.displayName = 'HelpNow';

const none = (): null => null;
/** Around the answer to a message: its cards need not say the numbers a second time. */
export const UnderHelp: React.FC<{ question?: string; children: React.ReactNode }> = ({ question, children }) => {
  const shown = useMemo(() => crisisIn(question).length > 0, [question]);
  const country = useSyncExternalStore(subscribe, shown ? countryNow : none, none);
  return <HelpAbove.Provider value={country}>{children}</HelpAbove.Provider>;
};
