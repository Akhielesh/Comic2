// A dashboard (docs/design/widgets.md): parts that belong together, on one page. In a glance it says what matters now out of
// all of them. In full every part works: lists are ticked, charts are read, the globe turns, and the order is the person's.
// Ticks and order are kept on this device, per dashboard.
import React, { useMemo, useState } from 'react';
import type { DashboardArtifact, DashboardWidget } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { announce } from '../../ds/announce';
import { Button } from '../../ds/Button';
import { Checkbox } from '../../ds/Checkbox';
import { IconButton } from '../../ds/IconButton';
import { Progress } from '../../ds/Progress';
import { Icon, type IconName } from '../../icons';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { useMinute } from './clocks/useMinute';
import { ChartGlance } from './data/chart/ChartGlance';
import { readChart } from './data/chart/model';
import { chartOf, factOf, itemsOf, legsOf, metricOf, nameOf, placesOf, targetOf, tellDashboard, untilWords, type Ticks } from './data/dashboardModel';
import { percentText } from './data/figures';
import { Globe } from './data/Globe';
import { Change } from './data/Change';
import { OriginLine } from './data/Origin';
import { GlanceGrid, LinkGroup, resolveTheme, safeHref, Sparkline, Surface, SurfaceBody, SurfaceTitle, useCompact } from './kit';
import './data/data.css';

const INKS = resolveTheme({ palette: 'brand' }).series;
const ICON: Partial<Record<DashboardWidget['kind'], IconName>> = { clock: 'clock', countdown: 'hourglass', list: 'checklist', globe: 'globe', note: 'note', links: 'link', chart: 'chart-line', progress: 'target' };

const keyOf = (kind: 'layout' | 'ticks', d: DashboardArtifact): string => `ds_dashboard_${kind}:${`${d.title}:${d.widgets.map((w) => w.id).sort().join(',')}`.slice(0, 180)}`;
const load = <T,>(key: string, good: (v: unknown) => v is T): T | null => {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    return good(value) ? value : null;
  } catch {
    return null;
  }
};
const save = (key: string, value: unknown): void => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode: it holds until the page closes.
  }
};
const isOrder = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isTicks = (v: unknown): v is Ticks => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'boolean');

// ── The parts ───────────────────────────────────────────────────────────────

const Nothing: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className={cn('m-0', WIDGET_LABEL)}>{children}</p>;

const Clocks: React.FC<{ w: DashboardWidget; now: number }> = ({ w, now }) => {
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones = w.timeZones?.length ? w.timeZones : [{ label: 'Here', tz: here }];
  const day = (tz: string) => new Date(now).toLocaleDateString('en-CA', { timeZone: tz });
  return (
    <ul className="m-0 grid list-none gap-2 p-0">
      {zones.slice(0, 6).map((z) => {
        let time = '';
        let note = '';
        try {
          time = new Date(now).toLocaleTimeString(undefined, { timeZone: z.tz, hour: 'numeric', minute: '2-digit' });
          const [there, mine] = [day(z.tz), day(here)];
          note = `${there === mine ? 'today' : there > mine ? 'tomorrow' : 'yesterday'}, ${new Date(now).toLocaleDateString(undefined, { timeZone: z.tz, weekday: 'long' })}`;
        } catch {
          // A zone nobody knows: said below instead of guessing a time.
        }
        return (
          <li key={`${z.label}:${z.tz}`} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0">
              <span className={cn('block', WIDGET_BODY, WRAP_TEXT)}>{z.label}</span>
              {note ? <span className={cn('block', WIDGET_CAPTION)}>{note}</span> : null}
            </span>
            {time ? <span className={cn('shrink-0', WIDGET_FIGURE)}><bdi dir="ltr">{time}</bdi></span> : <span className={cn('shrink-0', WIDGET_LABEL)}>Time zone not known</span>}
          </li>
        );
      })}
    </ul>
  );
};

const Countdown: React.FC<{ w: DashboardWidget; now: number }> = ({ w, now }) => {
  const at = targetOf(w);
  if (at === null) return <Nothing>No date came with this one.</Nothing>;
  const past = at <= now;
  const whole = /^\d{4}-\d\d-\d\d$/.test(w.target ?? '');
  const when = new Date(at).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', ...(whole ? {} : { hour: 'numeric', minute: '2-digit' }) });
  return (
    <div>
      <p className={cn('m-0', WIDGET_FIGURE)}><bdi>{past ? `${untilWords(now - at)} ago` : untilWords(at - now)}</bdi></p>
      <p className={cn('m-0', WIDGET_LABEL)}>{past ? 'It was ' : ''}{when}</p>
    </div>
  );
};

const Stat: React.FC<{ w: DashboardWidget }> = ({ w }) => {
  const m = metricOf(w);
  if (m.missing) return <Nothing>No figure came with this one.</Nothing>;
  return (
    <div>
      <p className="m-0 flex flex-wrap items-baseline gap-x-2.5">
        <span className={cn(WIDGET_FIGURE, WRAP_TEXT)}><bdi>{m.value}</bdi></span>
        <Change metric={m} />
      </p>
      {m.spark.length > 1 ? <div aria-hidden="true" className="mt-2"><Sparkline values={m.spark} color="var(--ds-muted)" height={36} fill={false} endDot /></div> : null}
    </div>
  );
};

const Goal: React.FC<{ w: DashboardWidget }> = ({ w }) => {
  const p = w.progress;
  if (!p || !Number.isFinite(p.value) || !(p.max > 0)) return <Nothing>No figure came with this one.</Nothing>;
  const words = p.label ?? `${p.value.toLocaleString()} of ${p.max.toLocaleString()}`;
  return (
    <div>
      <p className={cn('m-0', WIDGET_FIGURE)}>{percentText((p.value / p.max) * 100)}</p>
      <Progress className="mt-1.5" value={Math.min(100, (p.value / p.max) * 100)} aria-label={`${nameOf(w)}: ${words}`} />
      <p className={cn('m-0 mt-1.5', WIDGET_LABEL)}><bdi>{words}</bdi></p>
    </div>
  );
};

const FIRST = 7;
const Todo: React.FC<{ w: DashboardWidget; ticks: Ticks; onTick: (id: string, done: boolean) => void }> = ({ w, ticks, onTick }) => {
  const [all, setAll] = useState(false);
  const items = itemsOf(w, ticks);
  // A long list starts with what is still open, as it stood when it was drawn: a tick must not move the rows.
  const [first] = useState(() => new Set((items.length <= FIRST + 1 ? items : [...items.filter((i) => !i.done), ...items.filter((i) => i.done)].slice(0, FIRST)).map((i) => i.id)));
  if (!items.length) return <Nothing>Nothing on this list.</Nothing>;
  const shown = all ? items : items.filter((i) => first.has(i.id));
  return (
    <>
      <ul className="m-0 grid list-none gap-2 p-0">
        {shown.map((it) => (
          <li key={it.id} className="flex items-start justify-between gap-3 coarse:items-center">
            <Checkbox checked={it.done} onCheckedChange={(on) => onTick(it.id, on)} label={<span className={cn(TRANSITION, it.done && cn('line-through', MUTED))}>{it.text}</span>} />
            {it.meta ? <span className={cn('shrink-0 leading-5', WIDGET_CAPTION)}>{it.meta}</span> : null}
          </li>
        ))}
      </ul>
      {shown.length < items.length ? <Button size="sm" variant="ghost" className="-ms-2.5 mt-1" onClick={() => setAll(true)}>{`${items.length - shown.length} more`}<Icon name="chevron-down" size={16} /></Button> : null}
    </>
  );
};

const ChartPart: React.FC<{ w: DashboardWidget }> = ({ w }) => {
  const data = useMemo(() => ({ ...chartOf(w), title: nameOf(w) }), [w]);
  const chart = useMemo(() => readChart(data, INKS), [data]);
  if (!chart) return <Nothing>No figures came with this chart.</Nothing>;
  return <ChartGlance data={data} chart={chart} palette={INKS} bare />;
};

const Part: React.FC<{ w: DashboardWidget; now: number; ticks: Ticks; onTick: (id: string, done: boolean) => void }> = ({ w, now, ticks, onTick }) => {
  switch (w.kind) {
    case 'clock':
      return <Clocks w={w} now={now} />;
    case 'countdown':
      return <Countdown w={w} now={now} />;
    case 'stat':
      return <Stat w={w} />;
    case 'progress':
      return <Goal w={w} />;
    case 'chart':
      return <ChartPart w={w} />;
    case 'list':
      return <Todo w={w} ticks={ticks} onTick={onTick} />;
    case 'globe': {
      const places = placesOf(w);
      return places.length ? <Globe places={places} legs={legsOf(w)} label={nameOf(w)} /> : <Nothing>No places came with this one.</Nothing>;
    }
    case 'links':
      return (
        <ul className="m-0 grid list-none gap-1.5 p-0">
          {(w.links ?? []).slice(0, 12).map((l, i) => {
            const href = safeHref(l.url);
            const text = l.label || l.url;
            return (
              <li key={i} className={cn('min-w-0', WIDGET_BODY, WRAP_TEXT)}>
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className={cn('inline-flex items-baseline gap-1.5 underline decoration-[var(--ds-hairline)] underline-offset-2 can-hover:hover:decoration-current', RADIUS_CONTROL, FOCUS_RING)}>
                    {text}
                    <Icon name="open-out" size={14} className="self-center" />
                  </a>
                ) : text}
              </li>
            );
          })}
        </ul>
      );
    default:
      return <p className={cn('m-0 whitespace-pre-wrap', WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT)}>{w.text?.trim() || 'Nothing is written here.'}</p>;
  }
};

// ── The card ────────────────────────────────────────────────────────────────

const FACTS = 6;
/** Parts that carry figures somebody measured: their source is named, or its absence is said. */
const MEASURED = new Set<DashboardWidget['kind']>(['stat', 'chart']);

export const DashboardCard: React.FC<{ data: DashboardArtifact }> = ({ data }) => {
  const compact = useCompact();
  const now = useMinute();
  const widgets = useMemo(() => (Array.isArray(data.widgets) ? data.widgets.filter((w) => w && w.id && w.kind) : []), [data.widgets]);
  const [layoutKey, ticksKey] = useMemo(() => [keyOf('layout', { ...data, widgets }), keyOf('ticks', { ...data, widgets })], [data, widgets]);
  const ids = useMemo(() => widgets.map((w) => w.id), [widgets]);
  const [order, setOrder] = useState<string[]>(() => {
    const kept = load(layoutKey, isOrder);
    return kept && kept.length === ids.length && kept.every((id) => ids.includes(id)) ? kept : ids;
  });
  const [ticks, setTicks] = useState<Ticks>(() => load(ticksKey, isTicks) ?? {});
  const [arranging, setArranging] = useState(false);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const ordered = useMemo(() => order.map((id) => widgets.find((w) => w.id === id)).filter((w): w is DashboardWidget => Boolean(w)), [order, widgets]);
  const glimpse = useMemo(() => tellDashboard(ordered, ticks, now), [ordered, ticks, now]);
  if (!widgets.length) return null;

  const put = (next: string[]) => {
    setOrder(next);
    save(layoutKey, next);
  };
  const move = (id: string, to: number) => {
    const from = order.indexOf(id);
    if (from < 0 || to < 0 || to >= order.length || from === to) return;
    const next = order.filter((x) => x !== id);
    next.splice(to, 0, id);
    put(next);
    announce(`${nameOf(widgets.find((w) => w.id === id)!)} is now ${to + 1} of ${order.length}`);
  };
  const onTick = (id: string, done: boolean) => {
    const next = { ...ticks, [id]: done };
    setTicks(next);
    save(ticksKey, next);
  };
  const moved = order.join() !== ids.join();
  const measured = widgets.some((w) => MEASURED.has(w.kind));

  if (compact) {
    const shown = glimpse.facts.slice(0, FACTS);
    const more = glimpse.facts.length - shown.length + widgets.filter((w) => w.kind === 'links' && w.links?.length).length;
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <SurfaceTitle>{data.title}</SurfaceTitle>
          {glimpse.say ? <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)}>{glimpse.say}</p> : null}
          <GlanceGrid
            className="mt-2"
            most={shown.some((f) => f.value.length > 24) ? 2 : 3}
            facts={shown.map((f) => ({ id: f.id, label: f.label, value: <bdi className="line-clamp-2">{f.value}</bdi>, note: f.metric ? <Change metric={f.metric} text={f.metric.short} /> : f.note, share: f.share }))}
          />
          {measured || more > 0 || glimpse.empty ? <OriginLine className="mt-1.5" origin={data.source} bare={!measured} notes={[more > 0 && `${more} more ${more === 1 ? 'part' : 'parts'} in the full view`, glimpse.empty > 0 && `${glimpse.empty} came with nothing in ${glimpse.empty === 1 ? 'it' : 'them'}`]} /> : null}
        </SurfaceBody>
      </Surface>
    );
  }

  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <SurfaceTitle>{data.title}</SurfaceTitle>
            {data.subtitle ? <p className={cn('m-0', WIDGET_LABEL)}>{data.subtitle}</p> : null}
          </div>
          {widgets.length > 1 ? (
            <span className={cn('-my-1 flex shrink-0 items-center gap-1', !arranging && '-me-2.5')}>
              {arranging && moved ? <Button size="sm" variant="ghost" onClick={() => { put(ids); announce('Back in the first order'); }}>First order</Button> : null}
              <Button size="sm" variant={arranging ? 'secondary' : 'ghost'} aria-pressed={arranging} onClick={() => setArranging(!arranging)}>{arranging ? 'Done' : 'Arrange'}</Button>
            </span>
          ) : null}
        </div>
        {glimpse.say ? <p className={cn('mt-1', WIDGET_LEAD, WIDGET_MEASURE)}>{glimpse.say}</p> : null}
        <div className="data-box mt-4">
          <div className="dash-parts">
            {ordered.map((w, i) => (
              <section
                key={w.id}
                data-size={w.size ?? (w.kind === 'globe' ? 'md' : 'sm')}
                aria-label={nameOf(w)}
                draggable={arranging}
                onDragStart={(e) => { setDrag(w.id); e.dataTransfer.effectAllowed = 'move'; }}
                onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(w.id); } }}
                onDrop={(e) => { e.preventDefault(); if (drag) move(drag, i); setDrag(null); setOver(null); }}
                onDragEnd={() => { setDrag(null); setOver(null); }}
                className={cn('min-w-0 border-0 border-t border-solid border-[var(--ds-hairline)] pt-2.5', TRANSITION, arranging && 'cursor-grab', drag === w.id && 'opacity-50', over === w.id && drag !== w.id && 'border-[var(--ds-ink)]')}
              >
                <header className="mb-2 flex min-h-7 items-center gap-1.5">
                  {ICON[w.kind] ? <Icon name={w.kind === 'chart' && w.chartVariant === 'bar' ? 'chart-bar' : ICON[w.kind]!} size={16} className={cn('shrink-0', MUTED)} /> : null}
                  <h4 className={cn('m-0 min-w-0 flex-1 truncate font-semibold', WIDGET_LABEL_SIZE, INK)}>{nameOf(w)}</h4>
                  {w.kind === 'list' && !arranging ? <span className={WIDGET_CAPTION}><bdi>{factOf(w, ticks, now)?.value}</bdi></span> : null}
                  {arranging ? (
                    <>
                      <IconButton size="sm" label={`Move ${nameOf(w)} earlier`} disabled={i === 0} onClick={() => move(w.id, i - 1)}><Icon name="arrow-up" size={16} /></IconButton>
                      <IconButton size="sm" label={`Move ${nameOf(w)} later`} disabled={i === ordered.length - 1} onClick={() => move(w.id, i + 1)}><Icon name="arrow-down" size={16} /></IconButton>
                    </>
                  ) : null}
                </header>
                <LinkGroup><Part w={w} now={now} ticks={ticks} onTick={onTick} /></LinkGroup>
              </section>
            ))}
          </div>
        </div>
        <OriginLine className="mt-5" origin={data.source} bare={!measured} notes={[arranging ? 'Drag a part or use its arrows' : null, widgets.some((w) => w.kind === 'list') ? 'Ticks and the order are kept on this device' : moved ? 'The order is kept on this device' : null]} />
      </SurfaceBody>
    </Surface>
  );
};
