// A layout composed for one answer (docs/design/widgets.md): the blocks are chosen by the answer, the look is the same as
// everywhere. Its groups are headings and space, never boxes in a box; groups that give the same facts are drawn as one
// comparison. In a glance it says its conclusion and its first figures. No raw HTML: data/generativeModel.ts reads the
// tree into something safe before anything here draws it.
import React, { useMemo } from 'react';
import type { GenerativeUIArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Icon, type IconName } from '../../icons';
import { INK, MUTED, RADIUS_PANEL, STATUS_INK, type StatusState, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { ChartCard } from './ChartCard';
import { DataTableCard } from './DataTableCard';
import { InlineMap } from './InlineMap';
import { FactList, GlanceGrid, LinkGroup, resolveTheme, Sparkline, Surface, SurfaceBody, SurfaceTitle, useCompact, type GlanceFact } from './kit';
import { BarRows } from './data/BarRows';
import { Change } from './data/Change';
import { ChartGlance } from './data/chart/ChartGlance';
import { readChart } from './data/chart/model';
import { Compare } from './data/Compare';
import { formatDatum, percentText } from './data/figures';
import { compareOf, findCompared, flatten, normalizeGenerativeUI, sayOf, type NormalizedGenerativeUI, type NormBlock } from './data/generativeModel';
import { readMetrics } from './data/metricModel';
import { OriginLine } from './data/Origin';
import './data/data.css';

export { normalizeGenerativeUI };

const INKS = resolveTheme({ palette: 'brand' }).series;
type Of<K extends NormBlock['kind']> = Extract<NormBlock, { kind: K }>;
const is = <K extends NormBlock['kind']>(kind: K) => (b: NormBlock): b is Of<K> => b.kind === kind;

const TONE: Record<string, { state?: StatusState; icon: IconName }> = {
  good: { state: 'healthy', icon: 'check' }, warn: { state: 'attention', icon: 'warning' }, bad: { state: 'error', icon: 'warning' }, info: { icon: 'info' }, neutral: { icon: 'info' }
};
const GAP = ['gap-1', 'gap-2', 'gap-3', 'gap-4', 'gap-5'];
const ALIGN: Record<string, string> = { start: 'items-start', center: 'items-center', end: 'items-end', stretch: 'items-stretch', baseline: 'items-baseline' };
const RATIO: Record<string, string> = { '1:1': 'aspect-square', '4:3': 'aspect-[4/3]', '16:9': 'aspect-video' };

const metric = (b: Of<'metric'>) => readMetrics({ tiles: [{ label: b.label, value: b.value, unit: b.unit, delta: b.delta, deltaPercent: b.deltaPercent, spark: b.spark }] })[0];
const shareOf = (b: { value: number; max: number }): number => (b.max > 0 ? b.value / b.max : 0);
const ratingWords = (b: Of<'rating'>): string => `${b.value.toLocaleString(undefined, { maximumFractionDigits: 1 })} of ${b.max}`;

/** A figure as a fact of a glance. */
const factOf = (b: NormBlock): GlanceFact[] => {
  switch (b.kind) {
    case 'metric': {
      const m = metric(b);
      return [{ label: m.label, value: <bdi>{m.value}</bdi>, note: m.moved ? <Change metric={m} text={m.short} /> : undefined }];
    }
    case 'gauge':
    case 'progress':
      return [{ label: b.label || 'So far', value: <bdi>{b.max === 100 ? percentText(b.value) : `${formatDatum(b.value)} of ${formatDatum(b.max)}`}</bdi>, share: shareOf(b) }];
    case 'rating':
      return [{ label: b.label || 'Rating', value: <bdi>{ratingWords(b)}</bdi>, note: b.count !== undefined ? `${b.count.toLocaleString()} ratings` : undefined }];
    case 'keyValue':
      return b.items.map((it) => ({ label: it.label, value: <bdi className="line-clamp-2">{it.value}</bdi> }));
    default:
      return [];
  }
};

// ── Blocks ──────────────────────────────────────────────────────────────────

const Amount: React.FC<{ block: Of<'progress'> | Of<'gauge'> }> = ({ block: b }) => (
  <div>
    <div className="flex items-baseline justify-between gap-3">
      <span className={cn('min-w-0', WIDGET_BODY, WRAP_TEXT)}>{b.label || 'So far'}</span>
      <span className="shrink-0"><span className={WIDGET_VALUE}><bdi>{b.max === 100 ? percentText(b.value) : formatDatum(b.value)}</bdi></span>{b.max === 100 ? null : <span className={WIDGET_CAPTION}>{` of ${formatDatum(b.max)}`}</span>}</span>
    </div>
    <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--ds-well-strong)]">
      <div className="data-bar h-full rounded-full bg-[var(--ds-ink)]" style={{ width: `${Math.min(1, Math.max(0, shareOf(b))) * 100}%` }} />
    </div>
  </div>
);

const Kids: React.FC<{ blocks: readonly NormBlock[] }> = ({ blocks }) => <>{blocks.map((c, i) => <Block key={i} block={c} />)}</>;

/** The children in order, with runs of figures drawn as one set and matching groups as one comparison. */
const runs = (blocks: readonly NormBlock[]): NormBlock[][] => {
  const out: NormBlock[][] = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (last && b.kind === 'metric' && last[0].kind === 'metric') last.push(b);
    else out.push([b]);
  }
  return out;
};

const Figures: React.FC<{ blocks: readonly Of<'metric'>[] }> = ({ blocks }) => (
  <div className="data-box">
    <div className="data-grid" data-figures="" data-columns={Math.min(4, Math.max(2, blocks.length))}>
      {blocks.map((b, i) => {
        const m = metric(b);
        return (
          <div key={i} className="min-w-0">
            <p className={cn('m-0', WIDGET_LABEL, WRAP_TEXT)}>{m.label}</p>
            <p className="m-0 flex flex-wrap items-baseline gap-x-2.5">
              <span className={cn(m.missing ? WIDGET_CAPTION : blocks.length > 4 ? WIDGET_VALUE : WIDGET_FIGURE, WRAP_TEXT)}><bdi>{m.value}</bdi></span>
              <Change metric={m} />
            </p>
            {m.spark.length > 1 ? <div aria-hidden="true" className="mt-1.5"><Sparkline values={m.spark} color="var(--ds-muted)" height={28} fill={false} endDot /></div> : null}
          </div>
        );
      })}
    </div>
  </div>
);

const Inline: React.FC<{ block: Of<'badge'> | Of<'pill'> | Of<'rating'> | Of<'tags'> }> = ({ block: b }) => {
  switch (b.kind) {
    case 'badge': {
      const { state, icon } = TONE[b.tone];
      return <span className={cn('inline-flex items-center gap-1.5 font-semibold', WIDGET_LABEL_SIZE, state ? STATUS_INK[state] : INK)}>{state ? <Icon name={icon} size={16} /> : null}{b.text}</span>;
    }
    case 'pill': {
      const [m] = readMetrics({ tiles: [{ label: b.label ?? '', value: '', delta: b.change, deltaPercent: b.changePercent }] }).concat([]);
      return <span className="inline-flex items-baseline gap-1.5">{b.label ? <span className={WIDGET_LABEL}>{b.label}</span> : null}{m ? <Change metric={m} /> : null}</span>;
    }
    case 'rating':
      return (
        <span className="inline-flex flex-wrap items-center gap-x-1.5">
          {b.label ? <span className={WIDGET_LABEL}>{b.label}</span> : null}
          <Icon name="star" size={16} />
          <span className={WIDGET_VALUE}><bdi>{ratingWords(b)}</bdi></span>
          {b.count !== undefined ? <span className={WIDGET_CAPTION}>{`${b.count.toLocaleString()} ratings`}</span> : null}
        </span>
      );
    default:
      return <span className={cn(WIDGET_LABEL, WRAP_TEXT)}>{b.items.join(', ')}</span>;
  }
};

const Block: React.FC<{ block: NormBlock }> = ({ block }) => {
  switch (block.kind) {
    case '_invalid':
      return <p className={cn('m-0', WIDGET_CAPTION)}>This part could not be drawn.</p>;
    case 'stack':
    case 'section': {
      const compared = compareOf(block.children);
      const body = compared ? <Side blocks={block.children} /> : runs(block.children).map((run, i) => (run[0].kind === 'metric' ? <Figures key={i} blocks={run.filter(is('metric'))} /> : <Block key={i} block={run[0]} />));
      if (block.kind === 'stack') return <div className={cn('flex min-w-0 flex-col', GAP[block.gap], ALIGN[block.align], block.align === 'stretch' ? '' : '[&>*]:max-w-full')}>{body}</div>;
      return (
        <section className="min-w-0 border-0 border-t border-solid border-[var(--ds-hairline)] pt-3">
          {block.title ? <h4 className={cn(WIDGET_TITLE, WRAP_TEXT, 'mb-2')}>{block.title}</h4> : null}
          <div className="flex min-w-0 flex-col gap-3">{body}</div>
        </section>
      );
    }
    case 'row':
    case 'grid': {
      const kids = block.children;
      if (kids.length > 1 && kids.every(is('metric'))) return <Figures blocks={kids.filter(is('metric'))} />;
      if (compareOf(kids)) return <Side blocks={kids} />;
      if (block.kind === 'row' && kids.every((k) => ['badge', 'pill', 'rating', 'tags', 'text', 'heading'].includes(k.kind))) {
        return <div className={cn('flex flex-wrap gap-x-4 gap-y-1.5', ALIGN[block.align])}><Kids blocks={kids} /></div>;
      }
      const columns = block.kind === 'grid' ? block.columns : Math.min(kids.length, 3);
      return <div className="data-box"><div className="data-grid" data-columns={columns}>{kids.map((c, i) => <div key={i} className="min-w-0"><Block block={c} /></div>)}</div></div>;
    }
    case 'divider':
      return <hr className="m-0 w-full border-0 border-t border-solid border-[var(--ds-hairline-soft)]" />;
    case 'heading':
      return <h4 className={cn('m-0', block.level === 1 ? WIDGET_LEAD : WIDGET_TITLE, 'font-semibold', WRAP_TEXT)}>{block.text}</h4>;
    case 'text':
      return <p className={cn('m-0 whitespace-pre-wrap', block.tone === 'muted' ? WIDGET_LABEL : WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT, block.tone === 'strong' && 'font-semibold', block.align === 'center' ? 'mx-auto text-center' : block.align === 'right' ? 'ms-auto text-end' : '')}>{block.text}</p>;
    case 'badge':
    case 'pill':
    case 'rating':
    case 'tags':
      return <div className="flex leading-5"><Inline block={block} /></div>;
    case 'keyValue':
      return <FactList facts={block.items.map((it, i) => ({ id: `${i}:${it.label}`, label: it.label, value: <bdi>{it.value}</bdi> }))} />;
    case 'callout': {
      const { state, icon } = TONE[block.tone];
      return (
        <div className="flex gap-2.5">
          <Icon name={icon} size={20} className={cn('mt-px shrink-0', state ? STATUS_INK[state] : MUTED)} />
          <div className="min-w-0">
            {block.title ? <p className={cn('m-0', WIDGET_TITLE)}>{block.title}</p> : null}
            <p className={cn('m-0 whitespace-pre-wrap', WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT)}>{block.text}</p>
          </div>
        </div>
      );
    }
    case 'image':
      return (
        <figure className="m-0 min-w-0">
          <img src={block.src} alt={block.alt ?? block.caption ?? ''} loading="lazy" className={cn('block w-full bg-[var(--ds-well)] object-cover', RADIUS_PANEL, RATIO[block.ratio])} />
          {block.caption ? <figcaption className={cn('mt-1', WIDGET_CAPTION)}>{block.caption}</figcaption> : null}
        </figure>
      );
    case 'progress':
    case 'gauge':
      return <Amount block={block} />;
    case 'metric':
      return <Figures blocks={[block]} />;
    case 'sparkline':
      return <div aria-hidden="true"><Sparkline values={block.values} color="var(--ds-hue-1)" height={40} fill={false} endDot /></div>;
    case 'timeline': {
      const timed = block.items.some((it) => it.time);
      return (
        <ol className={cn('m-0 list-none p-0', timed ? 'data-times' : 'grid')}>
          {block.items.map((it, i) => (
            <li key={i} className={timed ? undefined : 'flex gap-2'}>
              {timed ? <span className={cn('text-end leading-5', WIDGET_LABEL)}><bdi>{it.time}</bdi></span> : null}
              <span aria-hidden="true" className="relative w-4 shrink-0">
                {i < block.items.length - 1 ? <span className="absolute inset-y-0 left-1/2 top-2.5 h-full w-px bg-[var(--ds-hairline)]" /> : null}
                <span className="absolute left-1/2 top-1.5 size-2 -translate-x-1/2 rounded-full bg-[var(--ds-hue-1)] ring-2 ring-[var(--ds-canvas)]" />
              </span>
              <div className={cn('min-w-0', i < block.items.length - 1 && 'pb-3')}>
                {it.title ? <p className={cn('m-0 font-semibold', WIDGET_BODY, WRAP_TEXT)}>{it.title}</p> : null}
                {it.text ? <p className={cn('m-0 whitespace-pre-wrap', WIDGET_LABEL, WIDGET_MEASURE, WRAP_TEXT)}>{it.text}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      );
    }
    case 'bars': {
      const values = block.items.map((b) => b.value);
      return <BarRows label="Side by side" low={Math.min(0, ...values)} high={Math.max(block.max ?? 0, ...values, 0) || 1} thick={10} rows={block.items.map((b, i) => ({ id: `bar:${i}`, name: b.label, value: b.value, text: formatDatum(b.value), color: 'var(--ds-hue-1)' }))} />;
    }
    case 'steps':
      return (
        <ol className="m-0 grid list-none gap-2.5 p-0">
          {block.items.map((it, i) => (
            <li key={i} className="flex gap-3">
              <span aria-hidden="true" className={cn('w-4 shrink-0 text-end', WIDGET_LABEL)}>{i + 1}</span>
              <div className="min-w-0">
                {it.title ? <p className={cn('m-0 font-semibold', WIDGET_BODY, WRAP_TEXT)}>{it.title}</p> : null}
                {it.text ? <p className={cn('m-0 whitespace-pre-wrap', WIDGET_LABEL, WIDGET_MEASURE, WRAP_TEXT)}>{it.text}</p> : null}
              </div>
            </li>
          ))}
        </ol>
      );
    case 'quote':
      return (
        <blockquote className="m-0 border-0 border-s-2 border-solid border-[var(--ds-ink)] ps-3">
          <p className={cn('m-0 whitespace-pre-wrap', WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT)}>{block.text}</p>
          {block.author ? <footer className={cn('mt-0.5', WIDGET_CAPTION)}>{block.author}</footer> : null}
        </blockquote>
      );
    case 'map':
      return (
        <div className={cn('overflow-hidden', RADIUS_PANEL)}>
          <InlineMap data={{ markers: block.markers, route: block.connect && block.markers.length > 1 ? block.markers.map((m) => ({ lat: m.lat, lng: m.lng })) : undefined }} height={220} />
        </div>
      );
    case 'chart':
      return <div className="min-w-0"><ChartCard data={block.chart} /></div>;
    case 'table':
      return <div className="min-w-0"><DataTableCard data={block.table} /></div>;
    default:
      return null;
  }
};

const Side: React.FC<{ blocks: readonly NormBlock[] }> = ({ blocks }) => {
  const compared = compareOf(blocks)!;
  return <Compare data={compared} label={compared.names.join(' and ')} head={(i) => (compared.heads[i].length ? <div className="mt-1 flex flex-col gap-1 font-normal"><Kids blocks={compared.heads[i]} /></div> : null)} />;
};

// ── The card ────────────────────────────────────────────────────────────────

/** The one picture of a glance, when there are no figures to stand under the sentence. */
const GlancePicture: React.FC<{ ui: NormalizedGenerativeUI; blocks: readonly NormBlock[] }> = ({ ui, blocks }) => {
  const chart = blocks.find(is('chart'));
  const model = chart ? readChart(chart.chart, INKS) : null;
  if (chart && model) return <ChartGlance data={{ ...chart.chart, title: chart.chart.title || ui.title }} chart={model} palette={INKS} bare />;
  const bars = blocks.find(is('bars'));
  if (bars) return <Block block={{ ...bars, items: [...bars.items].sort((a, b) => b.value - a.value).slice(0, 4) }} />;
  const list = blocks.find((b): b is Of<'steps'> | Of<'timeline'> => b.kind === 'steps' || b.kind === 'timeline');
  if (list) {
    return (
      <ol className="m-0 grid list-none gap-0.5 p-0">
        {list.items.slice(0, 4).map((it, i) => (
          <li key={i} className={cn('flex gap-2', WIDGET_BODY)}>
            <span className={cn('shrink-0', MUTED)}><bdi>{('time' in it && (it.time as string | undefined)) || `${i + 1}.`}</bdi></span>
            <span className={cn('min-w-0 truncate', INK)}>{it.title || it.text || ''}</span>
          </li>
        ))}
        {list.items.length > 4 ? <li className={WIDGET_CAPTION}>{`and ${list.items.length - 4} more`}</li> : null}
      </ol>
    );
  }
  const map = blocks.find(is('map'));
  if (map) return <p className={cn('m-0', WIDGET_BODY)}>{map.markers.slice(0, 4).map((m) => m.label).filter(Boolean).join(', ')}{map.markers.length > 4 ? ` and ${map.markers.length - 4} more places` : ''}</p>;
  return null;
};

/** Blocks that carry figures somebody measured: their source is named, or its absence is said. */
const MEASURED = new Set<NormBlock['kind']>(['metric', 'gauge', 'bars', 'rating', 'sparkline', 'chart', 'table']);

export const GenerativeUICard: React.FC<{ data: GenerativeUIArtifact }> = ({ data }) => {
  const compact = useCompact();
  const ui = useMemo(() => normalizeGenerativeUI(data), [data]);
  const blocks = useMemo(() => (ui ? flatten(ui.root) : []), [ui]);
  if (!ui) return null;
  const measured = blocks.some((b) => MEASURED.has(b.kind));
  const origin = measured || ui.source ? <OriginLine className={compact ? 'mt-1.5' : 'mt-4'} origin={ui.source} /> : null;
  const say = sayOf(ui);

  if (compact) {
    const compared = findCompared(ui.root);
    const facts = compared ? [] : blocks.flatMap(factOf);
    const shown = facts.slice(0, 6).map((f, i) => ({ ...f, id: `fact:${i}` }));
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          {ui.title ? <SurfaceTitle>{ui.title}</SurfaceTitle> : null}
          {say ? <p className={cn(ui.title ? cn('m-0', WIDGET_BODY) : WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT)}>{say}</p> : null}
          {compared ? <Compare className="mt-3" data={compared} label={ui.title || compared.names.join(' and ')} most={3} /> : shown.length ? <GlanceGrid className="mt-2" facts={shown} most={3} /> : <LinkGroup className="mt-1.5"><GlancePicture ui={ui} blocks={blocks} /></LinkGroup>}
          {origin}
        </SurfaceBody>
      </Surface>
    );
  }
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        {ui.title ? <SurfaceTitle>{ui.title}</SurfaceTitle> : null}
        {ui.subtitle ? <p className={cn('m-0', WIDGET_LABEL)}>{ui.subtitle}</p> : null}
        <div className={ui.title || ui.subtitle ? 'mt-3' : undefined}><Block block={ui.root} /></div>
        {origin}
      </SurfaceBody>
    </Surface>
  );
};
