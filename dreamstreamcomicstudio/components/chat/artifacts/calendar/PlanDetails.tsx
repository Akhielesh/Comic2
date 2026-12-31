// A plan opened in its place: where it is and when to leave, the way into the call, who comes, what to have looked at
// before, and what one may do with it. Everything that writes to somebody says so on the button.
import React, { useId, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { Button, Select, buttonClasses } from '../../../ds';
import { Icon, iconForFile } from '../../../icons';
import { FOCUS_RING, STATUS_INK, WIDGET_BODY, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_VALUE, WRAP_TEXT } from '../../studioDesign';
import { useAskChat } from '../../trip/askChat';
import { nameToAsk } from '../mail/words';
import { clock, farPlace, guestsOf, leavingFor, nameList, papersOf, placeOf, span, videoOf, wayKey, wordsOf, type Guest, type Plan } from './model';
import { setWay } from './useWays';

export const LINK = cn('rounded-[2px] underline decoration-[var(--ds-hairline)] underline-offset-2 can-hover:hover:decoration-current', FOCUS_RING);
export const Line: React.FC<{ icon: React.ComponentProps<typeof Icon>['name']; children: React.ReactNode; tall?: boolean }> = ({ icon, children, tall }) => (
  <div className={cn('flex min-w-0 items-start gap-2', WIDGET_BODY)}><Icon name={icon} size={20} className={cn('text-[var(--ds-muted)]', tall && 'mt-1.5')} /><div className={cn('min-w-0 flex-1', WRAP_TEXT)}>{children}</div></div>
);
const WAYS = [5, 10, 15, 20, 25, 30, 40, 45, 50, 60, 75, 90, 120];

/** Where it is, with the way there on a press. The place goes to the map only then. */
export const Place: React.FC<{ plan: Plan }> = ({ plan: { ev } }) => {
  const place = placeOf(ev);
  const far = farPlace(ev);
  return place ? (
    <Line icon="pin">
      <span className="flex min-w-0 flex-wrap gap-x-3">
        <span dir="auto" className="min-w-0">{place}</span>
        {far ? <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(far)}`} target="_blank" rel="noopener noreferrer" className={cn(LINK, 'text-[var(--ds-muted)]')}>The way in Google Maps</a> : null}
      </span>
    </Line>
  ) : null;
};

/** How long the way takes, as the person says it, and when to leave for it. */
export const TheWay: React.FC<{ plan: Plan; plans: readonly Plan[]; ways: Readonly<Record<string, number>> }> = ({ plan, plans, ways }) => {
  const id = useId();
  const far = farPlace(plan.ev);
  const leave = leavingFor(plan, plans, ways);
  if (!far || plan.allDay) return null;
  return (
    <Line icon="clock" tall>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <label htmlFor={`${id}-way`}>The way takes</label>
        <Select id={`${id}-way`} size="sm" wrapperClassName="w-auto" value={String(ways[wayKey(far)] ?? '')} onChange={(e) => setWay(far, Number(e.target.value) || null)} options={[{ value: '', label: 'how long?' }, ...WAYS.map((m) => ({ value: String(m), label: `${m} min` }))]} />
        {leave ? <span className={WIDGET_VALUE}>Leave by {clock(leave.at)}</span> : null}
      </span>
      {leave?.late ? <span className={cn('mt-1 block', STATUS_INK.attention)}>{leave.late.plan.title} ends {span(leave.late.short)} after that.</span> : null}
    </Line>
  );
};

/** "Dana and Lee come, Ines has not answered." */
const guestLine = (guests: readonly Guest[]): string => {
  const of = (a: Guest['answer']) => guests.filter((g) => g.answer === a).map((g) => g.name);
  const [yes, maybe, no, none] = [of('yes'), of('maybe'), of('no'), of('none')];
  const say = (names: string[], one: string, more: string) => (names.length ? `${nameList(names, 4)} ${names.length === 1 ? one : more}` : null);
  const parts = [say(yes, 'comes', 'come'), say(maybe, 'may come', 'may come'), say(none, 'has not answered', 'have not answered'), say(no, 'does not come', 'do not come')].filter(Boolean);
  return `${parts.join('. ')}.`;
};

export const PlanDetails: React.FC<{
  plan: Plan;
  plans: readonly Plan[];
  ways: Readonly<Record<string, number>>;
  now: number;
  canWrite: boolean;
  busy: boolean;
  error?: string;
  onEdit(): void;
  onDelete(): void;
  onAnswer(answer: 'accepted' | 'tentative' | 'declined'): void;
}> = ({ plan, plans, ways, now, canWrite, busy, error, onEdit, onDelete, onAnswer }) => {
  const { ev } = plan;
  const [sure, setSure] = useState(false);
  const { ask, said } = useAskChat();
  const past = plan.end < now;
  const video = videoOf(ev);
  const guests = guestsOf(ev);
  const papers = papersOf(ev);
  const text = wordsOf(ev);
  // Somebody else's plan waits for a yes or a no; one's own does not.
  const invited = (ev.attendees ?? []).some((a) => a.self && !a.organizer);
  const host = guests.find((g) => g.host)?.name ?? ev.organizer?.name ?? 'the host';
  // Only the day and the hour go along: the title may be somebody else's words.
  const when = `${new Date(plan.start).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}${plan.allDay ? '' : ` at ${clock(plan.start)}`}`;
  const who = guests[0];

  return (
    <div className="cal-inside grid min-w-0 gap-2.5">
      <Place plan={plan} />
      {past ? null : <TheWay plan={plan} plans={plans} ways={ways} />}
      {guests.length ? <Line icon="people">{guestLine(guests)}</Line> : null}
      {text ? <p className={cn('m-0 max-w-[70ch] whitespace-pre-wrap', WIDGET_BODY, WRAP_TEXT)} dir="auto">{text.length > 900 ? `${text.slice(0, 900).trimEnd()}…` : text}</p> : null}
      {papers.length ? (
        <ul aria-label="To look at before" className="m-0 grid min-w-0 list-none gap-1 p-0">
          {papers.map((p) => (
            <li key={p.url} className={cn('flex min-w-0 items-start gap-2', WIDGET_BODY)}>
              <Icon name={p.file ? iconForFile(p.title, 'attachment') : 'link'} size={20} className="text-[var(--ds-muted)]" />
              <a href={p.url} target="_blank" rel="noopener noreferrer" className={cn(LINK, 'min-w-0', WRAP_TEXT)} dir="auto">{p.title}</a>
            </li>
          ))}
        </ul>
      ) : null}
      {canWrite && invited && !past ? (
        <div role="group" aria-label={`Your answer, sent to ${host}`} className="flex min-w-0 flex-wrap items-center gap-2">
          <span className={WIDGET_LABEL}>Tell {host} if you come</span>
          {(['accepted', 'tentative', 'declined'] as const).map((r) => (
            <Button key={r} size="sm" variant={ev.responseStatus === r ? 'secondary' : 'outline'} aria-pressed={ev.responseStatus === r} disabled={busy} onClick={() => onAnswer(r)}>
              {ev.responseStatus === r ? <Icon name="check" size={16} /> : null}{r === 'accepted' ? 'Yes' : r === 'tentative' ? 'Maybe' : 'No'}
            </Button>
          ))}
        </div>
      ) : null}
      {error ? <p role="alert" className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.error)}>{error}</p> : null}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {video && !past ? <a href={video} target="_blank" rel="noopener noreferrer" className={buttonClasses({ size: 'sm' })}><Icon name="video" size={16} />Join the call</a> : null}
        {past ? null : <Button size="sm" variant="outline" onClick={() => ask(`Help me get ready for my plan on ${when}: look in my calendar, mail and files for what it is about and what I should bring.`)}><Icon name="search" size={16} />Help me get ready</Button>}
        {who ? <Button size="sm" variant="ghost" onClick={() => ask(`Find my latest mail with ${nameToAsk(who.name)}.`)}>Mail with {who.name.split(/\s+/)[0]}</Button> : null}
        {canWrite ? <Button size="sm" variant="ghost" disabled={busy} onClick={onEdit}>Change</Button> : null}
        {canWrite && !sure ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSure(true)}>Delete</Button> : null}
        {ev.htmlLink && /^https:\/\//i.test(ev.htmlLink) ? <a href={ev.htmlLink} target="_blank" rel="noopener noreferrer" className={buttonClasses({ size: 'sm', variant: 'ghost' })}><Icon name="open-out" size={16} />Google Calendar</a> : null}
      </div>
      {sure ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button size="sm" variant="destructive" loading={busy} onClick={onDelete}>{guests.length ? `Delete it and tell ${guests.length === 1 ? guests[0].name.split(/\s+/)[0] : `${guests.length} guests`}` : 'Delete it from your calendar'}</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSure(false)}>Keep it</Button>
        </div>
      ) : null}
      <span aria-live="polite" className={cn(said ? WIDGET_LABEL : 'sr-only')}>{said ?? ''}</span>
    </div>
  );
};
