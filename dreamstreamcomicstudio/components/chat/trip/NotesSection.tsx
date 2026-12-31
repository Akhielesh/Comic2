// What the rules and the officials say: entry, passport, advice in the issuer's own words with its level, health,
// power, phone, money, customs. Every line carries the day it was published or read and the page it came from.
import React from 'react';
import { Info, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import type { TripBrief, TripNote, TripSource, TripWhen } from '../../../shared/trip/types';
import { endOf } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { WRAP_TEXT } from '../studioDesign';
import { SourceMarks } from '../SourceLink';
import type { TripSectionProps } from './contract';
import { formatDay, formatSpan } from './format';
import { datedLinks, daysInCountry, doBy, inTimeFor, passportUntil, todayHere } from './listModel';
import { BODY, GROUP_HEAD, itemAnchor, Links, LIST, QUIET, quietNote, Section, SMALL_HEAD, TextButton } from './listParts';

type Topic = TripNote['topic'];
const GROUPS: { head: string; topics: Topic[] }[] = [
  { head: 'Official advice', topics: ['advice'] },
  { head: 'Getting in', topics: ['visa', 'passport'] },
  { head: 'Health and safety', topics: ['health', 'altitude', 'safety', 'law'] },
  { head: 'When you are there', topics: ['money', 'power', 'phone', 'transport', 'custom'] }
];
const TOPIC: Record<Topic, string> = {
  advice: 'Advice', visa: 'Visa', passport: 'Passport', health: 'Health', altitude: 'Altitude', safety: 'Safety', law: 'Law',
  money: 'Money', power: 'Power', phone: 'Phone', transport: 'Transport', custom: 'Local habits'
};
/** Only the issuer's own level chooses the mark. The words beside it are the issuer's too. */
const TONE = { ok: ShieldCheck, care: ShieldAlert, stop: ShieldX } as const;

/** "Published 3 May 2026", or the day it was read when the page gives no date. */
const dateOf = (note: TripNote, sources: readonly TripSource[]): string | null => {
  const own = sources.filter((s) => note.src.includes(s.key));
  const published = own.map((s) => s.publishedAt).filter((d): d is string => !!d).sort().at(-1);
  if (published) return `Published ${formatDay(published.slice(0, 10), 'full')}`;
  const readOn = own.map((s) => s.readAt).filter(Boolean).sort().at(-1);
  return readOn ? `Read ${formatDay(readOn.slice(0, 10), 'full')}` : null;
};

/** Who can say whether it can still be done. */
const askWho = (topic: Topic): string => (topic === 'visa' || topic === 'passport' ? 'Ask the consulate now' : topic === 'health' || topic === 'altitude' ? 'Ask a doctor or a travel clinic now' : 'Ask now whether it can still be done');

/** The last day to do it on the chosen dates. Once that day has passed it says so, and what is still open: whom to ask, and dates that leave time. */
const DoBy: React.FC<{ note: TripNote; brief: TripBrief; when: TripWhen; onWhen?(when: TripWhen): void }> = ({ note, brief, when, onWhen }) => {
  const by = doBy(note, when);
  const today = todayHere();
  if (!by) return null;
  // A trip that has begun is past asking: the line stays as it was.
  if (by >= today || when.start < today) return <span className="font-medium tabular-nums"> For your dates: by {formatDay(by, 'full')}.</span>;
  const next = inTimeFor(note, brief, when, today);
  return (
    <span data-late="">
      <span className="font-medium tabular-nums"> {`For your dates that day has passed: it was ${formatDay(by, 'full')}. ${askWho(note.topic)}${next ? ', or go later' : ''}.`}</span>
      {next && onWhen ? <>{' '}<TextButton onClick={() => onWhen(next)}>{`Move the trip to ${formatSpan(next.start, endOf(next))}`}</TextButton></> : null}
    </span>
  );
};

const Note: React.FC<{ note: TripNote; sources: readonly TripSource[]; until: string | null; by: React.ReactNode; last?: Topic }> = ({ note, sources, until, by, last }) => {
  const Mark = note.topic === 'advice' && note.level ? (note.tone ? TONE[note.tone] : Info) : null;
  const date = dateOf(note, sources);
  return (
    <li id={itemAnchor(note.key)} className={cn('grid scroll-mt-20 gap-x-4 py-2', note.topic !== 'advice' && '[@container(min-width:30rem)]:grid-cols-[5.5rem_minmax(0,1fr)]')}>
      {/* The group's own heading already says "Official advice". */}
      {note.topic === 'advice' ? null : <span className={cn(SMALL_HEAD, 'leading-5')}>{last === note.topic ? <span className="sr-only">{TOPIC[note.topic]}</span> : TOPIC[note.topic]}</span>}
      <div className="min-w-0">
        {note.level ? (
          <p className="m-0 mb-0.5 flex gap-1.5 text-[length:var(--ds-text-base)] font-semibold leading-5 text-[var(--ds-ink)]">
            {Mark ? <Mark aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> : null}
            <span className={WRAP_TEXT}>{note.level}</span>
          </p>
        ) : null}
        <p className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[68ch]')}>
          {note.text}
          {until ? <span className="font-medium tabular-nums"> For your dates: valid until {formatDay(until, 'full')} or later.</span> : null}
          {by}
        </p>
        <p className={cn(QUIET, 'm-0 tabular-nums')}>
          {date ? `${date} ` : null}
          <SourceMarks src={note.src} sources={sources} />
        </p>
      </div>
    </li>
  );
};

export const NotesSection: React.FC<TripSectionProps> = ({ board, view, onWhen }) => {
  const { notes, sources, brief } = board;
  const links = board.gaps.filter((g) => g.section === 'entry').flatMap((g) => datedLinks(g.links, view.when, brief));
  if (!notes.length) {
    const none = quietNote({ board }, 'entry', 'No entry rules or official advice were found.');
    return none ? <Section name="notes" title="Before you go" said={none}><Links links={links} /></Section> : null;
  }
  const groups = GROUPS.map((g) => ({ ...g, notes: g.topics.flatMap((t) => notes.filter((n) => n.topic === t)) })).filter((g) => g.notes.length);
  const entry = groups.some((g) => g.head === 'Getting in');
  return (
    <Section
      name="notes"
      title="Before you go"
      said={entry ? 'Entry rules change and depend on your passport. The issuing government has the last word.' : 'No entry rules were found. Check with the government of the country before you book.'}
    >
      {/* Two columns on a wide board: each group stays whole. */}
      <div className="gap-x-10 [@container(min-width:56rem)]:columns-2">
        {groups.map((g) => (
          <div key={g.head} className="mb-4 break-inside-avoid last:mb-0">
            <h4 className={cn(GROUP_HEAD, 'border-b border-[var(--ds-hairline)] pb-1')}>{g.head}</h4>
            <ul className={LIST}>
              {g.notes.map((n, i) => (
                <Note key={n.key} note={n} sources={sources} last={g.notes[i - 1]?.topic} until={n.topic === 'passport' || n.validity ? passportUntil(n, daysInCountry(n, brief, view.when)) : null} by={<DoBy note={n} brief={brief} when={view.when} onWhen={onWhen} />} />
              ))}
            </ul>
          </div>
        ))}
      </div>
      {entry ? null : <Links links={links} />}
    </Section>
  );
};
