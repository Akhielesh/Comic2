import React, { useId, useMemo, useState } from 'react';
import type { CarItem, CarReport, CarYear } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { ENOUGH_REPORTS, gridOf, isCounted, partGroup, SOLD_UNKNOWN, stepOf, verdictWords, yearList, yearVerdict } from '../../../../shared/cars/years';
import { dayWords, listOf } from '../../../../shared/recalls/words';
import { Button } from '../../../ds/Button';
import { FOCUS_RING, FOCUS_RING_FLUSH, MUTED, RADIUS_CONTROL, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_LABEL_SIZE, WIDGET_MEASURE, WIDGET_VALUE } from '../../studioDesign';
import { useLinked, usePeek } from '../kit';
import { QuietLink } from '../MarketParts';

// Which years to avoid: what owners reported to the safety agency, by model year and by part. A count is always a
// number to read as well as a shade. A year that was not read is said to be that, never drawn as none.

const plural = (n: number, one: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : `${one}s`}`;
const countOf = (y: CarYear, part?: string): number => (part ? (y.parts[part] ?? 0) : y.total);
const atLeast = (y: CarYear): string => (y.state === 'part' ? 'At least ' : '');

/** One year in words, for a peek. */
export const yearWords = (y: CarYear, part?: string): string => {
  if (y.state === 'missed') return `${y.year}: could not be read just now`;
  if (y.state === 'none') return `${y.year}: the agency lists no such model year`;
  const n = countOf(y, part);
  const most = Object.entries(y.parts).filter(([p]) => p !== 'other').sort((a, b) => b[1] - a[1])[0];
  return `${y.year}: ${atLeast(y).toLowerCase()}${plural(n, 'report')}${part ? ` about ${partGroup(part).say}` : most ? `, most about ${partGroup(most[0]).say}` : ''}`;
};

const Bar: React.FC<{ y: CarYear; part?: string; max: number; stands: boolean; own: boolean; open: boolean; onOpen?: () => void; short: boolean }> = ({ y, part, max, stands, own, open, onOpen, short }) => {
  const n = countOf(y, part);
  const peek = usePeek(`year-${y.year}`, yearWords(y, part));
  const counted = isCounted(y);
  const inner = (
    <>
      <span className="car-bar" data-state={counted ? undefined : y.state}>
        <span className={cn('car-bar-n', WIDGET_CAPTION_SIZE, stands ? 'font-semibold text-[var(--ds-ink)]' : MUTED)}>{counted ? n.toLocaleString('en-US') : y.state === 'missed' ? '?' : '\u2013'}</span>
        <span className="car-bar-fill" data-stands={stands ? '' : undefined} data-none={counted && !n ? '' : undefined} style={counted ? ({ '--share': n / max } as React.CSSProperties) : undefined} />
      </span>
      <span className={cn('car-bar-year', WIDGET_CAPTION_SIZE, own || stands ? 'font-semibold text-[var(--ds-ink)]' : MUTED)}>{short ? `\u2019${String(y.year).slice(2)}` : y.year}</span>
    </>
  );
  const label = `${yearWords(y, part)}${stands ? '. Stands out' : ''}${own ? '. The year looked at' : ''}`;
  if (onOpen && counted && n > 0) return <button type="button" {...peek.bind} onClick={onOpen} aria-label={label} aria-expanded={open} data-on={peek.on || open ? '' : undefined} className={cn('car-bar-col', RADIUS_CONTROL, FOCUS_RING_FLUSH)}>{inner}</button>;
  return peek.can ? <button {...peek.button} aria-label={label} data-on={peek.on ? '' : undefined} className={cn('car-bar-col', RADIUS_CONTROL, FOCUS_RING_FLUSH)}>{inner}</button> : <span aria-label={label} role="img" className="car-bar-col">{inner}</span>;
};

/** Reports by model year as bars. The years that stand out are in full ink, and are named in the sentence above. */
export const YearStrip: React.FC<{ car: CarItem; now: Date; part?: string; open?: number; onOpen?: (year: number) => void; className?: string; short?: boolean }> = ({ car, now, part, open, onOpen, className, short = false }) => {
  const years = useMemo(() => [...car.years].sort((a, b) => a.year - b.year), [car.years]);
  const stand = useMemo(() => new Set(yearVerdict(years, now, part).stand), [years, now, part]);
  const max = Math.max(1, ...years.filter(isCounted).map((y) => countOf(y, part)));
  if (!years.length) return null;
  return (
    <div className={cn('car-years', className)} style={{ '--years': years.length } as React.CSSProperties}>
      {years.map((y) => <Bar key={y.year} y={y} part={part} max={max} stands={stand.has(y.year)} own={y.year === car.year} open={open === y.year} onOpen={onOpen && (() => onOpen(y.year))} short={short} />)}
    </div>
  );
};

const LONG = 300;
const Report: React.FC<{ r: CarReport }> = ({ r }) => {
  const [all, setAll] = useState(false);
  const long = r.text.length > LONG + 60;
  return (
    <li>
      <p className={cn('m-0', WIDGET_BODY)}>
        {`“${all || !long ? r.text : `${r.text.slice(0, LONG).replace(/\s+\S*$/, '')}…`}”`}
        {long ? <Button size="sm" variant="link" className="ml-1 h-auto p-0 coarse:min-h-11" onClick={() => setAll(!all)}>{all ? 'Less' : 'All of it'}</Button> : null}
      </p>
      <span className={WIDGET_CAPTION}>
        {[r.crash ? 'A crash was reported' : '', r.fire ? 'A fire was reported' : '', r.date ? dayWords(r.date) : ''].filter(Boolean).join(', ')}
        {r.crash || r.fire || r.date ? ', ' : ''}
        <QuietLink href={r.url}>the report</QuietLink>
      </span>
    </li>
  );
};

interface At { year: number; part?: string }

const Cell: React.FC<{ y: CarYear; part: string; n: number | null; max: number; open: boolean; onOpen: () => void; controls: string }> = ({ y, part, n, max, open, onOpen, controls }) => {
  const link = useLinked(`year-${y.year}`);
  const say = `${partGroup(part).label}, ${y.year}: ${n === null ? 'not read' : plural(n, 'report')}`;
  if (!n) return <td><span className={cn('car-cell', WIDGET_CAPTION_SIZE, MUTED)} data-none={n === null ? '' : undefined}><span aria-hidden="true">{n === null ? '' : '0'}</span><span className="sr-only">{say}</span></span></td>;
  return (
    <td>
      <button type="button" {...link.bind} onClick={onOpen} aria-expanded={open} aria-controls={open ? controls : undefined} aria-label={say} data-step={stepOf(n, max)} className={cn('car-cell', WIDGET_CAPTION_SIZE, FOCUS_RING_FLUSH)}>{n.toLocaleString('en-US')}</button>
    </td>
  );
};

export const YearReports: React.FC<{ car: CarItem; name: string; now: Date; wide: boolean; more?: React.ReactNode }> = ({ car, name, now, wide, more }) => {
  const panel = useId();
  const [part, setPart] = useState<string | undefined>();
  const [at, setAt] = useState<At | null>(null);
  const grid = useMemo(() => gridOf(car.years), [car.years]);
  const lost = grid.years.filter((y) => y.state === 'missed').map((y) => y.year);
  const gone = grid.years.filter((y) => y.state === 'none').map((y) => y.year);
  const some = grid.years.filter((y) => y.state === 'part').map((y) => y.year);
  const open = at ? grid.years.find((y) => y.year === at.year) : undefined;
  const reports = open ? open.reports.filter((r) => !at?.part || r.parts.includes(at.part)) : [];
  const press = (next: At) => setAt((was) => (was?.year === next.year && was.part === next.part ? null : next));
  if (!grid.years.length || !grid.years.some(isCounted)) {
    const missed = lost.length > 0 || car.checks.some((c) => c.source === 'reports' && c.state === 'missed');
    return <p className={cn('m-0', WIDGET_BODY)}>{missed ? 'The agency did not answer about owner reports just now.' : `The agency has no reports under the name ${name}.`}</p>;
  }
  const total = open ? countOf(open, at?.part) : 0;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)} aria-live="polite">{verdictWords(car.years, now, part)} <span className={MUTED}>{SOLD_UNKNOWN}</span></p>
      <div className="car-grid-scroll ds-fade-edge-x">
        <table className="car-grid" data-wide={wide ? '' : undefined} style={{ '--years': grid.years.length } as React.CSSProperties}>
          <caption className="sr-only">{`Owner reports about the ${name}, by part and model year`}</caption>
          <thead>
            <tr>
              {wide ? (
                <td className="car-grid-side align-bottom">
                  <span className={cn('block', WIDGET_VALUE)}>{part ? partGroup(part).label : 'All reports'}</span>
                  {part ? <Button size="sm" variant="link" className="-ml-px h-auto p-0 coarse:min-h-11" onClick={() => setPart(undefined)}>Show all parts</Button> : <span className={WIDGET_CAPTION}>by model year</span>}
                </td>
              ) : null}
              <td colSpan={grid.years.length} className="car-grid-strip"><YearStrip car={car} now={now} part={part} open={at && !at.part ? at.year : undefined} onOpen={(year) => press({ year, ...(part ? { part } : {}) })} short={!wide && grid.years.length > 7} /></td>
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((row) => {
              const side = (
                <button type="button" aria-pressed={part === row.part.id} onClick={() => { setPart(part === row.part.id ? undefined : row.part.id); setAt(null); }} className={cn('car-part', WIDGET_LABEL_SIZE, part === row.part.id && 'font-semibold', RADIUS_CONTROL, FOCUS_RING)}>
                  {row.part.label}
                </button>
              );
              const cells = grid.years.map((y, i) => <Cell key={y.year} y={y} part={row.part.id} n={row.counts[i]} max={grid.max} open={at?.year === y.year && at.part === row.part.id} onOpen={() => press({ year: y.year, part: row.part.id })} controls={panel} />);
              return wide ? (
                <tr key={row.part.id} data-dim={part && part !== row.part.id ? '' : undefined}><th scope="row" className="car-grid-side">{side}</th>{cells}</tr>
              ) : (
                <React.Fragment key={row.part.id}>
                  <tr data-dim={part && part !== row.part.id ? '' : undefined}><th scope="rowgroup" colSpan={grid.years.length} className="car-grid-over">{side}</th></tr>
                  <tr data-dim={part && part !== row.part.id ? '' : undefined}>{cells}</tr>
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {open && total > 0 ? (
        <section id={panel} aria-label={yearWords(open, at?.part)} className="car-reports">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h5 className={cn('m-0', WIDGET_VALUE)}>{`${open.year}, ${at?.part ? partGroup(at.part).label.toLowerCase() : 'all parts'}: ${atLeast(open).toLowerCase()}${plural(total, 'report')}`}</h5>
            <Button size="sm" variant="ghost" className="-mx-3" onClick={() => setAt(null)}>Close</Button>
          </div>
          {!at?.part && (open.crashes || open.fires || open.hurt) ? <p className={cn('m-0', WIDGET_CAPTION)}>{`In them: ${listOf([open.crashes ? plural(open.crashes, 'crash').replace(/crashs$/, 'crashes') : '', open.fires ? plural(open.fires, 'fire') : '', open.hurt ? `${open.hurt === 1 ? '1 person' : `${open.hurt.toLocaleString('en-US')} people`} hurt` : ''].filter(Boolean))}, as owners reported them.`}</p> : null}
          {reports.length ? <ul className="car-report-list">{reports.slice(0, 3).map((r) => <Report key={r.id} r={r} />)}</ul> : null}
          <p className={cn('m-0', WIDGET_CAPTION)}>{reports.length ? `${reports.length < total ? `${Math.min(3, reports.length)} of ${total.toLocaleString('en-US')} are here. ` : ''}Owners wrote these, and nobody has checked them.` : 'None of these reports is on the card. The agency lists them all.'} <QuietLink href="https://www.nhtsa.gov/recalls">See them on the agency’s site</QuietLink></p>
        </section>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className={cn('m-0 min-w-0 flex-1', WIDGET_CAPTION)}>
          {[
            `A year stands out when it has at least ${ENOUGH_REPORTS} reports, and far more than the others for its time on the road.`,
            some.length ? `For ${yearList(some)} only part of the list could be read, so there are more.` : '',
            lost.length ? `${yearList(lost)} could not be read just now.` : '',
            gone.length ? `The agency lists no ${name} for ${yearList(gone)}.` : '',
            car.countedAs?.length ? `Counted under its names ${listOf(car.countedAs)}.` : ''
          ].filter(Boolean).join(' ')}
        </p>
        {more}
      </div>
    </div>
  );
};
