// The pieces of the recall card: a state in words, a photo with its credit, the list of notices with one open, where we
// looked, and the recalls by year.
import React, { useMemo, useState } from 'react';
import type { RecallAnswer, RecallArea, RecallKind, RecallNotice, RecallSourceCheck, RecallStrength, RecallThing } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import type { NoticeMark } from '../../../../shared/board/data/types';
import { findCode } from '../../../../shared/recalls/match';
import { coversWords, gapsFor, RECALL_SOURCES } from '../../../../shared/recalls/sources';
import type { ThingState } from '../../../../shared/recalls/things';
import { dayWords, listOf, missedChecks, partChecks, stateName, strengthName } from '../../../../shared/recalls/words';
import { Button } from '../../../ds/Button';
import { Icon } from '../../../icons';
import {
  FOCUS_RING, INK, MUTED, RADIUS_CONTROL, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_TITLE, WIDGET_VALUE,
  type StatusState
} from '../../studioDesign';
import { Glance, GlanceMeta, LinkGroup, relativeTime, safeHref, useLinked, useMeasure, useWidgetView } from '../kit';
import { QuietLink } from '../MarketParts';
import './recalls.css';

// ── States in words ──────────────────────────────────────────────────────────

/** "No match" has no colour on purpose: green would say "safe", and nobody can know that. */
const STATE_INK: Record<ThingState, StatusState> = { match: 'error', close: 'attention', ask: 'attention', unsure: 'attention', similar: 'active', none: 'active', never: 'waiting', handled: 'waiting' };
export const stateWords = (state: ThingState, fresh = false, kind?: RecallKind): string => {
  const words = state === 'never' ? 'Not checked yet' : state === 'handled' ? 'Nothing left to do' : stateName(state, kind);
  return fresh ? `New: ${words.charAt(0).toLowerCase()}${words.slice(1)}` : words;
};
export const StateWords: React.FC<{ state: ThingState; fresh?: boolean; kind?: RecallKind; className?: string }> = ({ state, fresh, kind, className }) => (
  <span className={cn('shrink-0', WIDGET_LABEL_SIZE, STATUS_INK[STATE_INK[state]], (state === 'match' || fresh) && 'font-semibold', className)}>{stateWords(state, fresh, kind)}</span>
);

/** "Checked just now", "Checked 3d ago". */
export const checkedWords = (at: string | undefined): string => {
  const when = at ? relativeTime(at) : '';
  return when ? `Checked ${when}` : '';
};

/** What a source calls the paragraph about what was done: advice to people, or what the authorities did. */
export const remedyName = (n: Pick<RecallNotice, 'source'>): string => (n.source === 'safety_gate' ? 'What the authorities did' : 'What to do now');
export const remedyWords = (n: Pick<RecallNotice, 'source' | 'remedy'>): string => n.remedy ?? (n.source === 'safety_gate' ? 'Not listed. Look at the official notice before you use it again.' : 'The notice does not say. Look at the official notice or ask the seller before you use it again.');

// ── A picture ────────────────────────────────────────────────────────────────

export const noticePhoto = (n: Pick<RecallNotice, 'image'> | undefined): string | undefined => safeHref(n?.image) || undefined;
export const Photo: React.FC<{ notice: RecallNotice; credit?: boolean; className?: string }> = ({ notice, credit = false, className }) => {
  const [gone, setGone] = useState(false);
  const src = noticePhoto(notice);
  if (!src || gone) return null;
  const who = RECALL_SOURCES[notice.source].credit;
  const img = <img src={src} alt={credit ? `Shown in the notice: ${notice.products?.[0] ?? notice.title}` : ''} title={credit ? undefined : `Photo: ${who}`} loading="lazy" referrerPolicy="no-referrer" onError={() => setGone(true)} className={cn('bg-[var(--ds-well)] object-contain', RADIUS_CONTROL, className)} />;
  return credit ? (
    <figure className="m-0">
      {img}
      <figcaption className={cn('mt-1', WIDGET_CAPTION)}>Photo: {who}</figcaption>
    </figure>
  ) : img;
};

// ── One notice ───────────────────────────────────────────────────────────────

const Part: React.FC<{ name: string; children: React.ReactNode }> = ({ name, children }) => (
  <div>
    <h5 className={cn('m-0', WIDGET_LABEL, 'font-normal')}>{name}</h5>
    <div className={WIDGET_BODY}>{children}</div>
  </div>
);

const LONG = 260;
/** A long list of numbers, short until it is asked for. What the person typed is marked, and the short version is cut around it. */
export const Marked: React.FC<{ text: string; codes: ReadonlyArray<string | undefined>; cut?: boolean; url: string }> = ({ text, codes, cut, url }) => {
  const [all, setAll] = useState(false);
  const span = codes.map((c) => findCode(text, c)).find(Boolean) ?? null;
  const short = !all && text.length > LONG + 60;
  const from = short && span && span.to > LONG ? Math.max(0, span.from - 120) : 0;
  const to = short ? Math.min(text.length, Math.max(from + LONG, (span?.to ?? 0) + 40)) : text.length;
  const inside = span && span.from >= from && span.to <= to ? span : null;
  return (
    <>
      <span>
        {from > 0 ? '\u2026 ' : ''}
        {inside ? (
          <>
            {text.slice(from, inside.from)}
            <mark className="rounded-[var(--ds-radius-sm)] bg-[var(--ds-ink)] px-1 font-semibold text-[var(--ds-canvas)]">{text.slice(inside.from, inside.to)}</mark>
            {text.slice(inside.to, to)}
          </>
        ) : text.slice(from, to)}
        {to < text.length ? '\u2026' : ''}
      </span>
      {short ? <Button size="sm" variant="link" className="ml-1 h-auto p-0 coarse:min-h-11" onClick={() => setAll(true)}>Show all of it</Button> : null}
      {cut && (all || !short) ? <span className={cn('block', WIDGET_LABEL)}>The list goes on in <QuietLink href={url}>the official notice</QuietLink>.</span> : null}
    </>
  );
};

export interface NoticeActions {
  markOf: (n: RecallNotice) => NoticeMark | undefined;
  mark: (n: RecallNotice, as: NoticeMark | null) => void;
  /** Being dealt with is only remembered for things on the person's list. */
  canFinish: boolean;
}

const STRENGTH_STATE: Record<RecallStrength, StatusState> = { exact: 'error', brand: 'attention', similar: 'waiting' };

export const NoticePage: React.FC<{ notice: RecallNotice; thing: RecallThing; actions: NoticeActions; titled?: boolean }> = ({ notice: n, thing, actions, titled = true }) => {
  const mark = actions.markOf(n);
  const set = mark === 'not_mine' || mark === 'done' ? mark : undefined;
  const source = RECALL_SOURCES[n.source];
  const typed = [thing.model, thing.lot];
  const names = (text?: string) => typed.some((c) => findCode(text, c));
  const car = n.source === 'nhtsa';
  // The rest of its words are here when the list of models is missing, or when only they name the person's own.
  const rest = !car && (!n.codes || (names(n.text) && !names(n.codes))) ? n.text : undefined;
  const facts = [
    n.contact ? { name: 'Who to contact', words: n.contact } : null,
    n.units ? { name: 'How many', words: n.units } : null,
    n.sold ? { name: 'Sold at', words: n.sold } : null,
    n.injuries ? { name: 'Reported', words: n.injuries } : null,
    n.grade ? { name: 'How serious the agency calls it', words: [n.grade.label, n.grade.means].filter(Boolean).join(': ') } : null
  ].filter((f): f is { name: string; words: string } => !!f);
  return (
    <div className="recall-notice-room">
      <article className="flex min-w-0 flex-col gap-3.5" aria-label={n.title}>
        <div className="recall-notice" data-photo={noticePhoto(n) ? '' : undefined}>
          <div className="flex min-w-0 flex-col gap-3">
            {titled ? (
              <div>
                <h4 className={cn(WIDGET_TITLE, 'line-clamp-none')}>{n.title}</h4>
                <GlanceMeta className="mt-0.5" items={[n.date ? dayWords(n.date) : 'No date listed', source.short, n.number ? `Number ${n.number}` : null]} />
              </div>
            ) : null}
            <p className={cn('m-0', WIDGET_LABEL)}>
              {titled ? <span className={cn('font-semibold', STATUS_INK[STRENGTH_STATE[n.strength]])}>{`${strengthName(n.strength, thing.kind)}. `}</span> : null}
              {n.why}
              {car ? <> <QuietLink href={source.page}>Look up your own by its VIN</QuietLink></> : null}
            </p>
            {n.urgent ? (
              <p className={cn('m-0 flex items-start gap-2 font-semibold', WIDGET_LABEL_SIZE, STATUS_INK.error)}>
                <Icon name="warning" size={20} className="-my-px shrink-0" />
                {n.urgent}
              </p>
            ) : null}
            <Part name="What is wrong">
              {car && n.text ? <Marked text={n.text} codes={[]} url={n.url} /> : null}
              {n.hazard ? <span className={cn('block', car && n.text && 'mt-1')}>{n.hazard}</span> : car && n.text ? null : 'Not listed in the part of the notice we get.'}
            </Part>
            <Part name={remedyName(n)}>
              {n.offer && n.source !== 'safety_gate' ? <span className="font-semibold">{`${n.offer}. `}</span> : null}
              {remedyWords(n)}
            </Part>
          </div>
          <Photo notice={n} credit className="max-h-44 w-full overflow-hidden" />
        </div>
        {!car && (n.products?.length || n.codes || rest) ? (
          <Part name="Which ones">
            {n.products?.length ? <Marked text={n.products.join('; ')} codes={typed} url={n.url} /> : null}
            {n.codes ? <span className={cn('block', n.products?.length && 'mt-1')}><Marked text={n.codes} codes={typed} cut={n.codesCut && !rest} url={n.url} /></span> : null}
            {rest ? <span className={cn('block', (n.products?.length || n.codes) && 'mt-1')}><Marked text={rest} codes={typed} cut={n.codesCut} url={n.url} /></span> : null}
          </Part>
        ) : null}
        {facts.length ? <div className="grid gap-x-6 gap-y-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr))]">{facts.map((f) => <Part key={f.name} name={f.name}>{f.words}</Part>)}</div> : null}
        <div className="flex flex-wrap items-center gap-2">
          <a href={safeHref(n.url) || undefined} target="_blank" rel="noopener noreferrer" className={cn('mr-auto inline-flex min-h-8 items-center gap-1.5 underline decoration-[color:var(--ds-faint)] underline-offset-4 can-hover:hover:decoration-current coarse:min-h-11', WIDGET_BODY, 'font-medium', RADIUS_CONTROL, FOCUS_RING)}>
            Read the official notice
            <Icon name="open-out" size={16} />
          </a>
          {set ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className={WIDGET_LABEL}>{set === 'done' ? 'You dealt with this one' : 'You said this is not yours'}</span>
              <Button size="sm" variant="ghost" onClick={() => actions.mark(n, null)}>Take that back</Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => actions.mark(n, 'not_mine')}>Not mine</Button>
              {actions.canFinish && n.strength !== 'similar' ? <Button size="sm" variant="outline" onClick={() => actions.mark(n, 'done')}>I dealt with it</Button> : null}
            </div>
          )}
        </div>
      </article>
    </div>
  );
};

// ── The list, with one open ──────────────────────────────────────────────────

const Row: React.FC<{ notice: RecallNotice; open: boolean; beside: boolean; fresh: boolean; dealt?: string; onPress: () => void; controls: string }> = ({ notice: n, open, beside, fresh, dealt, onPress, controls }) => {
  const link = useLinked(n.date?.slice(0, 4) ?? 'none');
  return (
    <button
      type="button"
      {...link.bind}
      onClick={onPress}
      aria-expanded={open}
      aria-controls={controls}
      className={cn('-mx-2 flex min-w-0 items-start gap-3 px-2 py-2 text-left can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', open && beside && 'bg-[var(--ds-active)]', !open && link.dim && 'opacity-60', RADIUS_CONTROL, TRANSITION, FOCUS_RING, '-outline-offset-2')}
    >
      <span className="min-w-0 flex-1">
        <span className={cn('block', WIDGET_BODY, open ? 'font-semibold' : 'line-clamp-2')}>{n.title}</span>
        <span className={cn('block', WIDGET_CAPTION)}>
          {fresh ? <span className={cn('font-semibold', STATUS_INK.attention)}>New, </span> : null}
          {[n.date ? dayWords(n.date) : 'no date listed', RECALL_SOURCES[n.source].short, open && !beside && n.number ? `number ${n.number}` : '', dealt].filter(Boolean).join(', ')}
        </span>
      </span>
      {beside ? null : <Icon name="chevron-down" size={16} className={cn('mt-0.5 shrink-0 text-[var(--ds-muted)] transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', open && 'rotate-180')} />}
    </button>
  );
};

/** Recalls for each year, as bars that also filter the list. */
export const YearBars: React.FC<{ notices: readonly RecallNotice[]; year: string | null; onYear: (year: string | null) => void }> = ({ notices, year, onYear }) => {
  const years = useMemo(() => byYear(notices), [notices]);
  if (years.length < 2) return null;
  const top = Math.max(...years.map((y) => y.count));
  return (
    <div role="group" aria-label="Recalls by year" className="flex max-w-[30rem] items-end gap-1">
      {years.map((y) => <YearBar key={y.year} {...y} top={top} on={year === y.year} other={year !== null && year !== y.year} onPress={() => onYear(year === y.year ? null : y.year)} />)}
    </div>
  );
};
const YearBar: React.FC<{ year: string; count: number; top: number; on: boolean; other: boolean; onPress: () => void }> = ({ year, count, top, on, other, onPress }) => {
  const link = useLinked(year);
  const lit = on || link.on;
  return (
    <button
      type="button"
      {...link.bind}
      disabled={!count}
      aria-pressed={on}
      onClick={onPress}
      aria-label={count ? `${year}: ${count} recall${count === 1 ? '' : 's'}. ${on ? 'Show every year' : 'Show only these'}` : `${year}: none`}
      className={cn('flex min-w-7 flex-1 flex-col items-center gap-0.5 pt-1 can-hover:enabled:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}
    >
      <span className={cn(WIDGET_CAPTION_SIZE, lit ? cn(INK, 'font-semibold') : MUTED, !count && 'invisible')}>{count}</span>
      <span aria-hidden="true" className={cn('w-full max-w-6 rounded-t-[2px]', lit ? 'bg-[var(--ds-chart-1)]' : 'bg-[var(--ds-chart-3)]', TRANSITION, (other || link.dim) && !lit && 'opacity-40')} style={{ height: count ? Math.max(4, Math.round((count / top) * 28)) : 1 }} />
      <span className={cn(WIDGET_CAPTION_SIZE, lit ? cn(INK, 'font-semibold') : MUTED)}>{year}</span>
    </button>
  );
};
/** Every year from the first notice to the last, the empty ones too. At most the ten latest. */
export const byYear = (notices: readonly RecallNotice[]): { year: string; count: number }[] => {
  const all = notices.flatMap((n) => (/^\d{4}/.test(n.date ?? '') ? [Number(n.date!.slice(0, 4))] : []));
  if (!all.length) return [];
  const last = Math.max(...all);
  const first = Math.max(Math.min(...all), last - 9);
  return Array.from({ length: last - first + 1 }, (_, i) => ({ year: String(first + i), count: all.filter((y) => y === first + i).length }));
};

const ORDER: readonly RecallStrength[] = ['exact', 'brand', 'similar'];
const SHOWN = 6;
/** The person closed the open one. */
const SHUT = 'none';

/** Notices grouped by how well they fit, one of them open. */
export const NoticeDesk: React.FC<{ id: string; thing: RecallThing; notices: readonly RecallNotice[]; actions: NoticeActions; found?: RecallAnswer['found']; onOpened?: (n: RecallNotice) => void }> = ({ id, thing, notices, actions, found, onOpened }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const [picked, setPicked] = useWidgetView<string>(`recall-open-${id}`, '');
  const [year, setYear] = useWidgetView<string | null>(`recall-year-${id}`, null);
  const [more, setMore] = useWidgetView<string[]>(`recall-more-${id}`, []);
  const listId = React.useId();
  const dealtWith = (n: RecallNotice) => ['not_mine', 'done'].includes(actions.markOf(n) ?? '');
  const years = byYear(notices);
  const byDate = year && years.some((y) => y.year === year) ? notices.filter((n) => n.date?.startsWith(year)) : notices;
  // What the person has answered goes to the end of its group, so the next open one comes up.
  const groups = ORDER.map((strength) => ({ strength, all: byDate.filter((n) => n.strength === strength).sort((a, b) => Number(dealtWith(a)) - Number(dealtWith(b))) })).filter((g) => g.all.length);
  if (!groups.length) return null;
  const closest = groups[0].strength;
  /** "Only similar" is there to look through, never in the way of a closer one. */
  const shut = (s: RecallStrength) => s === 'similar' && closest !== 'similar' && !more.includes(s);
  const rows = groups.map((g) => ({ ...g, rows: shut(g.strength) ? [] : more.includes(`${g.strength}+`) ? g.all : g.all.slice(0, SHOWN) }));
  const visible = rows.flatMap((g) => g.rows);
  const open = picked === SHUT ? undefined : visible.find((n) => n.id === picked) ?? visible[0];
  // A list worth its own column stands beside the open notice; a short one opens in place, at the full width.
  const beside = size.width >= 640 && visible.length >= 5;
  const single = visible.length === 1 && rows.every((g) => g.rows.length === g.all.length);
  const press = (n: RecallNotice) => {
    if (open?.id === n.id && !beside) return setPicked(SHUT);
    setPicked(n.id);
    onOpened?.(n);
  };
  const page = open ? (
    <div key="open" id={listId} className="recall-open ds-fade-in" data-single={single || undefined}>
      <NoticePage key={open.id} notice={open} thing={thing} actions={actions} titled={beside || single} />
    </div>
  ) : null;
  let count = 0;
  const body = rows.map((g, i) => {
    const total = found && notices === byDate ? Math.max(found[g.strength], g.all.length) : g.all.length;
    count += 1 + g.rows.length;
    const left = shut(g.strength) ? 0 : g.all.length - g.rows.length;
    if (left) count += 1;
    return (
      <React.Fragment key={g.strength}>
        <div className={cn('flex flex-wrap items-center gap-x-2', i > 0 && 'pt-2')}>
          <h4 className={cn('m-0 py-1.5', WIDGET_LABEL_SIZE, g.strength === 'similar' ? MUTED : cn('font-semibold', STATUS_INK[STRENGTH_STATE[g.strength]]))}>{`${strengthName(g.strength, thing.kind)}, ${total}`}</h4>
          {shut(g.strength) ? <Button size="sm" variant="ghost" className="-my-0.5 h-8" onClick={() => setMore((m) => [...m, g.strength])}>{total === 1 ? 'Look at it' : 'Look through them'}</Button> : total > g.all.length ? <span className={WIDGET_LABEL}>{`The ${g.all.length} closest are here.`}</span> : null}
        </div>
        {g.rows.map((n) => (
          <React.Fragment key={n.id}>
            <Row notice={n} open={open?.id === n.id} beside={beside} fresh={!!onOpened && !actions.markOf(n) && n.strength !== 'similar'} dealt={actions.markOf(n) === 'done' ? 'dealt with' : actions.markOf(n) === 'not_mine' ? 'not yours' : undefined} onPress={() => press(n)} controls={listId} />
            {open?.id === n.id ? page : null}
          </React.Fragment>
        ))}
        {left ? (
          <Button size="sm" variant="ghost" className="-mx-3 justify-self-start" onClick={() => setMore((m) => [...m, `${g.strength}+`])}>{`Show ${left} more`}</Button>
        ) : null}
      </React.Fragment>
    );
  });
  return (
    <LinkGroup>
      <Glance>
        <div ref={attach} className="flex flex-col gap-3">
          {years.length > 2 && (year || visible.length >= 5) ? <YearBars notices={notices} year={year} onYear={setYear} /> : null}
          {single ? page : <div className="recall-desk" data-beside={beside || undefined} style={{ '--rows': count } as React.CSSProperties}>{body}</div>}
        </div>
      </Glance>
    </LinkGroup>
  );
};

// ── Where we looked ──────────────────────────────────────────────────────────

const checkWords = (c: RecallSourceCheck): string => {
  const from = c.from ? `, back to ${dayWords(c.from)}` : '';
  if (c.state === 'missed') return `Did not answer${c.why ? `: ${c.why}` : ''}`;
  if (c.state === 'ask') return 'Needs one more detail from you';
  return `${c.state === 'part' ? `Answered in part${c.why ? `: ${c.why}` : ''}` : 'Answered'}${from}${c.asOf ? `. Its own list was updated ${dayWords(c.asOf)}` : ''}`;
};

/** The sources that did not answer, or not whole, said where it cannot be missed. `said`: the sentence above names them already. */
export const MissedLine: React.FC<{ answers: ReadonlyArray<Pick<RecallAnswer, 'checks'>>; onRetry?: () => void; busy?: boolean; said?: boolean; className?: string }> = ({ answers, onRetry, busy, said, className }) => {
  const of = (checks: (a: Pick<RecallAnswer, 'checks'>) => RecallSourceCheck[]) => [...new Set(answers.flatMap((a) => checks(a).map((c) => c.source)))];
  const missed = of(missedChecks);
  const part = of(partChecks).filter((s) => !missed.includes(s));
  if (!(missed.length + part.length) || (said && !onRetry)) return null;
  const words = [missed.length ? `${listOf(missed.map(coversWords))} did not answer.` : '', part.length ? `${listOf(part.map(coversWords))} answered only in part.` : ''].filter(Boolean).join(' ');
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1', className)}>
      {said ? null : <p className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.attention)}>{words}</p>}
      {onRetry ? <Button size="sm" variant="outline" loading={busy} onClick={onRetry}>Ask again</Button> : null}
    </div>
  );
};

export const WhereWeLooked: React.FC<{ answer: Pick<RecallAnswer, 'thing' | 'checks' | 'checkedAt'>; areas: readonly RecallArea[]; children?: React.ReactNode }> = ({ answer, areas, children }) => {
  const gaps = gapsFor(answer.thing, areas);
  const credits = [...new Set(answer.checks.map((c) => RECALL_SOURCES[c.source].credit))].filter((c) => /provided by|Contains/.test(c));
  return (
    <section aria-label="Where we looked" className="flex flex-col gap-2 border-t border-[var(--ds-hairline-soft)] pt-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <h4 className={cn('m-0', WIDGET_VALUE)}>Where we looked</h4>
        {children}
      </div>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {answer.checks.map((c) => (
          <li key={c.source} className={cn('min-w-0', WIDGET_LABEL_SIZE, c.state === 'ok' ? MUTED : STATUS_INK.attention)}>
            <QuietLink href={RECALL_SOURCES[c.source].page} className="mr-2 text-[var(--ds-ink)]">{RECALL_SOURCES[c.source].name}</QuietLink>
            {`${RECALL_SOURCES[c.source].covers}. ${checkWords(c)}.`}
          </li>
        ))}
        {gaps.map((g) => (
          <li key={g.url} className={cn('min-w-0', WIDGET_LABEL)}>{g.words} <QuietLink href={g.url}>{g.link}</QuietLink></li>
        ))}
      </ul>
      {credits.length ? <p className={cn('m-0', WIDGET_CAPTION)}>{credits.join('. ')}.</p> : null}
    </section>
  );
};
