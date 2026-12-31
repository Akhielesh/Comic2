// What changed since someone last looked (docs/design/widgets.md). In a glance the biggest change is the sentence and the
// next ones follow in a line each. In full: the big things, then the small ones, before and after side by side, and how
// far things moved on one scale.
import React, { useMemo } from 'react';
import type { WhatsChangedArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { Icon } from '../../icons';
import { INK, MUTED, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { GlanceMeta, LinkGroup, Surface, SurfaceBody, SurfaceTitle, useCompact, useLinked, useWidgetView } from './kit';
import { BarRows } from './data/BarRows';
import { byTime, countWords, KIND, readChanges, type Changed, type ChangeKind } from './data/changesModel';
import { Change } from './data/Change';
import { QuietLink } from './MarketParts';
import { composeInChat } from './liveWords';
import { whenText } from './marketWords';

const Title: React.FC<{ change: Changed }> = ({ change: c }) => (c.url ? <QuietLink href={c.url}>{c.title}</QuietLink> : <>{c.title}</>);

const Values: React.FC<{ change: Changed }> = ({ change: c }) =>
  c.after ? (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      {c.before ? <><span className={WIDGET_LABEL}><bdi>{c.before}</bdi></span><span className="sr-only">, now </span><Icon name="arrow-right" size={14} className={cn('self-center', MUTED)} /></> : null}
      <span className={WIDGET_VALUE}><bdi>{c.after}</bdi></span>
    </span>
  ) : null;

const Row: React.FC<{ change: Changed }> = ({ change: c }) => {
  const link = useLinked(c.id);
  return (
    <li {...link.bind} className={cn('flex gap-3 border-0 border-t border-solid border-[var(--ds-hairline-soft)] py-2.5', link.dim && 'opacity-60')}>
      <Icon name={KIND[c.kind].icon} size={20} className={cn('shrink-0', c.big ? INK : MUTED)} />
      <div className="min-w-0 flex-1">
        <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT, c.big && 'font-semibold')}><Title change={c} /></p>
        {c.detail ? <p className={cn('m-0', WIDGET_LABEL, WIDGET_MEASURE, WRAP_TEXT)}>{c.detail}</p> : null}
        <GlanceMeta items={[c.at ? whenText(c.at) : null, c.source]} />
      </div>
      {c.after || c.move ? <div className="flex max-w-[40%] shrink-0 flex-col items-end gap-0.5 text-end"><Values change={c} />{c.move ? <Change metric={c.move} /> : null}</div> : null}
    </li>
  );
};

type Show = 'all' | ChangeKind;

export const WhatsChangedCard: React.FC<{ data: WhatsChangedArtifact }> = ({ data }) => {
  const compact = useCompact();
  const changes = useMemo(() => readChanges(data), [data]);
  const [show, setShow] = useWidgetView<Show>('show', 'all');
  const [order, setOrder] = useWidgetView<'size' | 'time'>('order', 'size');
  const title = data.title ?? 'What changed';
  const checked = data.checkedAt ? `Checked ${whenText(data.checkedAt)}` : null;

  if (!changes.length) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <p className={WIDGET_LEAD}>{`Nothing changed${data.since ? ` ${data.since}` : ''}.`}</p>
          <GlanceMeta items={[checked]} />
        </SurfaceBody>
      </Surface>
    );
  }

  if (compact) {
    const [first, ...rest] = changes;
    const next = rest.slice(0, 2);
    const more = rest.length - next.length;
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT)}><Title change={first} /></p>
          {first.after || first.move ? <div className="flex flex-wrap items-center gap-x-2.5"><Values change={first} />{first.move ? <Change metric={first.move} text={first.move.short} /> : null}</div> : null}
          {next.length ? (
            <ul className="m-0 mt-1.5 grid list-none gap-0.5 p-0">
              {next.map((c) => (
                <li key={c.id} className="flex items-center gap-2">
                  <Icon name={KIND[c.kind].icon} size={16} className={cn('shrink-0', MUTED)} />
                  <span className={cn('min-w-0 truncate', WIDGET_BODY)}><Title change={c} /></span>
                  <span className="shrink-0"><Values change={c} /></span>
                  {c.move && !c.after ? <Change metric={c.move} text={c.move.short} /> : null}
                </li>
              ))}
            </ul>
          ) : null}
          <GlanceMeta className="mt-1.5" items={[countWords(changes.length, data.since), more > 0 && `${more} more in the full view`, checked]} />
        </SurfaceBody>
      </Surface>
    );
  }

  const kinds = (Object.keys(KIND) as ChangeKind[]).filter((k) => changes.some((c) => c.kind === k));
  const now = kinds.includes(show as ChangeKind) ? show : 'all';
  const kept = now === 'all' ? changes : changes.filter((c) => c.kind === now);
  const timed = changes.filter((c) => c.at).length > 1;
  const list = timed && order === 'time' ? byTime(kept) : kept;
  const split = order === 'size' || !timed;
  const big = split ? list.filter((c) => c.big) : [];
  const small = split ? list.filter((c) => !c.big) : list;
  const moved = kept.filter((c) => typeof c.deltaPercent === 'number' && Number.isFinite(c.deltaPercent));
  const reach = Math.max(...moved.map((c) => Math.abs(c.deltaPercent!)), 0);
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <LinkGroup>
          <SurfaceTitle>{title}</SurfaceTitle>
          <GlanceMeta items={[countWords(changes.length, data.since), checked]} />
          {data.summary ? <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT, 'mt-2')}>{data.summary}</p> : null}
          {(kinds.length > 1 && changes.length > 4) || timed ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              {kinds.length > 1 && changes.length > 4 ? <Segmented<Show> size="sm" label="Which changes" value={now} onChange={setShow} options={[{ value: 'all', label: 'All' }, ...kinds.map((k) => ({ value: k, label: KIND[k].many }))]} /> : <span />}
              {timed ? <Segmented<'size' | 'time'> size="sm" label="Order" value={order} onChange={setOrder} options={[{ value: 'size', label: 'Biggest first' }, { value: 'time', label: 'Newest first' }]} /> : null}
            </div>
          ) : null}
          {big.length ? <ul className="m-0 mt-3 list-none p-0">{big.map((c) => <Row key={c.id} change={c} />)}</ul> : null}
          {small.length ? (
            <section className="mt-3">
              {big.length ? <h4 className={cn(WIDGET_TITLE, 'mb-1.5')}>Smaller things</h4> : null}
              <ul className="m-0 list-none p-0">{small.map((c) => <Row key={c.id} change={c} />)}</ul>
            </section>
          ) : null}
          {moved.length > 1 ? (
            <section className="mt-3">
              <h4 className={cn(WIDGET_TITLE, 'mb-1.5')}>How far things moved</h4>
              <BarRows
                label="How far things moved"
                low={moved.some((c) => c.deltaPercent! < 0) ? -reach : 0}
                high={moved.some((c) => c.deltaPercent! > 0) ? reach : 0}
                thick={10}
                rows={[...moved].sort((a, b) => b.deltaPercent! - a.deltaPercent!).map((c) => ({ id: c.id, name: c.title, value: c.deltaPercent!, text: `${c.deltaPercent! > 0 ? '+' : ''}${c.deltaPercent!.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`, color: 'var(--ds-hue-1)' }))}
              />
            </section>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-x-3">
            <Button size="sm" variant="ghost" className="-ms-2.5" onClick={() => composeInChat(`What changed since ${data.checkedAt ? whenText(data.checkedAt) : 'you last looked'}?`)}><Icon name="refresh" size={16} />Look again</Button>
            {changes.some((c) => c.source || c.url) ? null : <span className={WIDGET_CAPTION}>No source was named for these changes</span>}
          </div>
        </LinkGroup>
      </SurfaceBody>
    </Surface>
  );
};
