// Agents and tools at work: a line for each on one clock, so it shows who worked at the same time and who took longest.
import React, { useId, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { Collapse } from '../../../ds/Collapse';
import { LiveDot } from '../../../ds/LiveDot';
import { Icon } from '../../../icons';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT } from '../../studioDesign';
import { GlanceMeta, LinkGroup, Surface, SurfaceBody, SurfaceTitle, useCompact, useLinked } from '../kit';
import { useNow } from '../liveWords';
import { spanOf, tookWords, type Work, type Worker, type WorkState } from './workModel';
import './data.css';

const STATE: Record<WorkState, string> = { waiting: 'Waiting', working: 'At work', done: 'Done', failed: 'Did not finish', silent: 'Never reported back' };
const SHOWN = 12;

const inkOf = (state: WorkState): string => (state === 'failed' || state === 'silent' ? 'var(--ds-danger-mark)' : state === 'working' ? 'var(--ds-hue-1)' : 'var(--ds-chart-2)');

const Lane: React.FC<{ worker: Worker; from: number; to: number; now: number; thick: number }> = ({ worker: w, from, to, now, thick }) => {
  const span = Math.max(1, to - from);
  const start = w.from === undefined ? null : (w.from - from) / span;
  const length = w.from === undefined ? 0 : ((w.to ?? (w.state === 'working' ? now : w.from)) - w.from) / span;
  return (
    <span className="relative block w-full" style={{ height: thick }} aria-hidden="true">
      <span className="absolute inset-x-0 top-1/2 h-px bg-[var(--ds-hairline-soft)]" />
      {start !== null ? <span data-lane={w.state} className="absolute inset-y-0 min-w-1 rounded-[3px]" style={{ insetInlineStart: `${start * 100}%`, width: `${Math.min(1 - start, length) * 100}%`, background: inkOf(w.state) }} /> : null}
    </span>
  );
};

const hasMore = (w: Worker): boolean => Boolean((w.found && w.found.length > 60) || w.checks.length || w.lookups.length || (w.task && w.task.length > 90));

const Row: React.FC<{ worker: Worker; span: { from: number; to: number } | null; now: number }> = ({ worker: w, span, now }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  const link = useLinked(w.id);
  const more = hasMore(w);
  const took = w.from !== undefined && (w.to !== undefined || w.state === 'working') ? tookWords((w.to ?? now) - w.from) : null;
  const bad = w.state === 'failed' || w.state === 'silent';
  const inside = (
    <>
      <Icon name={bad ? 'warning' : w.icon} size={20} className={cn('shrink-0', bad ? STATUS_INK.error : MUTED)} />
      <span className="min-w-0">
        <span className={cn('block font-semibold', WIDGET_BODY, 'font-semibold', WRAP_TEXT)}>{w.who}{w.tries ? <span className={cn('font-normal', MUTED)}>{`, try ${w.tries}`}</span> : null}</span>
        {w.task ? <span className={cn('block', WIDGET_LABEL, WRAP_TEXT, !open && 'line-clamp-2')}><bdi>{w.task}</bdi></span> : null}
        {!open && w.found && (!more || bad) ? <span className={cn('line-clamp-1', WIDGET_CAPTION)}><bdi>{w.found}</bdi></span> : null}
      </span>
      {span ? <span data-part="lane"><Lane worker={w} from={span.from} to={span.to} now={now} thick={8} /></span> : null}
      <span data-part="state" className={cn('inline-flex items-center justify-end gap-1.5 text-end tabular-nums', WIDGET_LABEL_SIZE, bad ? STATUS_INK.error : MUTED)}>
        {w.state === 'working' ? <LiveDot className={INK} /> : null}
        <span>{w.state === 'done' && took ? <><span className="sr-only">Done in </span><bdi>{took}</bdi></> : <>{STATE[w.state]}{took && w.state === 'working' ? `, ${took}` : ''}</>}</span>
      </span>
      {more ? <Icon name="chevron-down" size={16} className={cn(MUTED, TRANSITION, open && 'rotate-180')} /> : null}
    </>
  );
  const shape = cn('work-row w-full py-2 text-start', link.dim && 'opacity-60');
  return (
    <li {...link.bind} className="border-0 border-t border-solid border-[var(--ds-hairline-soft)]">
      {more ? <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={cn(shape, RADIUS_CONTROL, FOCUS_RING, 'hover:bg-[var(--ds-hover)]')}>{inside}</button> : <div className={shape}>{inside}</div>}
      <Collapse open={open} id={id}>
        <div className="grid gap-1.5 pb-3 ps-8">
          {w.found ? <p className={cn(WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT, 'whitespace-pre-line')}>{w.found}</p> : null}
          {w.checks.length ? <p className={cn(WIDGET_LABEL, 'flex items-start gap-1.5')}><Icon name="info" size={16} className="mt-0.5 shrink-0" /><span>{w.checks.join('. ')}.</span></p> : null}
          {w.lookups.length ? (
            <ul className="m-0 grid list-none gap-0.5 p-0">
              {w.lookups.map((l, i) => <li key={i} className={cn('flex items-start gap-1.5', WIDGET_LABEL)}><Icon name={l.ok ? 'check' : 'close'} size={16} className="mt-0.5 shrink-0" /><span className={WRAP_TEXT}>{l.text}{l.ok ? '' : ' (did not work)'}</span></li>)}
            </ul>
          ) : null}
        </div>
      </Collapse>
    </li>
  );
};

export const WorkCard: React.FC<{ read: (now: number) => Work }> = ({ read }) => {
  const compact = useCompact();
  const [all, setAll] = useState(false);
  const first = read(Date.now());
  const ticking = useNow(first.running ? 1_000 : 60_000);
  const now = first.running ? Math.max(ticking, Date.now()) : ticking;
  const work = read(now);
  if (!work.workers.length) return null;
  const span = spanOf(work.workers, now);
  const took = span ? tookWords(span.to - span.from) : null;
  const time = took && (work.running ? `${took} so far` : `Took ${took}`);
  const together = work.workers.filter((w) => w.from !== undefined).length > 1 && span;

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT)}>{work.say}</p>
          {together ? (
            <span className="mt-2 grid gap-1">
              {work.workers.slice(0, 8).map((w) => <Lane key={w.id} worker={w} from={span.from} to={span.to} now={now} thick={4} />)}
            </span>
          ) : null}
          <GlanceMeta className="mt-1.5" items={[time, together && 'One line for each, on the same clock']} />
        </SurfaceBody>
      </Surface>
    );
  }

  const list = all ? work.workers : work.workers.slice(0, SHOWN);
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <LinkGroup>
          <SurfaceTitle>{work.title}</SurfaceTitle>
          <p className={cn(WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT, 'mt-1')}>{work.say}</p>
          <GlanceMeta items={[time, !span && !work.running && 'The times were not kept']} />
          <div className="data-box mt-3">
            <ul className="work-rows m-0 list-none p-0" data-timed={span ? '' : undefined} data-opens={work.workers.some(hasMore) ? '' : undefined}>
              {list.map((w) => <Row key={w.id} worker={w} span={span} now={now} />)}
            </ul>
          </div>
          {list.length < work.workers.length ? <Button size="sm" variant="ghost" className="-ms-3 mt-1" onClick={() => setAll(true)}>{`Show all ${work.workers.length}`}</Button> : null}
        </LinkGroup>
      </SurfaceBody>
    </Surface>
  );
};
