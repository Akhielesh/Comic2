import React, { useState } from 'react';
import type { CarItem, CarSourceCheck } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { carName, spokenMake } from '../../../../shared/cars/names';
import { crashWords, fullName, recallWords, sellerQuestions, SOURCES, checkOf } from '../../../../shared/cars/words';
import { dayWords, listOf } from '../../../../shared/recalls/words';
import { Button } from '../../../ds/Button';
import { Segmented } from '../../../ds/Segmented';
import { Select } from '../../../ds/Select';
import { Icon } from '../../../icons';
import { MUTED, STATUS_INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL_SIZE, WIDGET_TITLE, WIDGET_VALUE } from '../../studioDesign';
import { useLiveData } from '../kit';
import { composeInChat } from '../liveWords';
import { QuietLink } from '../MarketParts';
import { carArgs, carArgsWith } from './carArgs';
import type { Drive } from './useDriving';
import { YearReports } from './YearReports';

// Everything known about one car: the years, the crash tests seat by seat, each recall with its notice, and what to ask
// a seller. Every fact links to the agency that published it.

const HEAD = cn(WIDGET_VALUE, 'm-0 mb-1.5');
const FEW = 3;

const Stars: React.FC<{ n: number }> = ({ n }) => (
  <span className="car-stars" role="img" aria-label={`${n} of 5 stars`}>
    {[1, 2, 3, 4, 5].map((i) => <Icon key={i} name="star" size={14} tone={i <= n} data-on={i <= n ? '' : undefined} />)}
  </span>
);

const Crash: React.FC<{ car: CarItem }> = ({ car }) => {
  const c = car.crash;
  return (
    <section>
      <h4 className={HEAD}>Crash tests</h4>
      {c ? (
        <>
          <p className={cn('m-0', WIDGET_BODY)}>{`${crashWords(car)}, by the US safety agency.`}</p>
          <dl className="car-facts">
            {([['Front', c.front], ['Side', c.side], ['Rollover', c.rollover]] as const).map(([label, stars]) => {
              const seats = (c.seats ?? []).filter((s) => s.label.startsWith(`${label}, `)).map((s) => `${s.label.slice(label.length + 2)} ${s.stars}`);
              return stars === undefined && !seats.length ? null : (
                <div key={label}>
                  <dt className={WIDGET_BODY}>{label}</dt>
                  <dd className="m-0">{stars === undefined ? null : <Stars n={stars} />}{seats.length ? <span className={cn('block', WIDGET_CAPTION)}>{seats.join(', ')}</span> : null}</dd>
                </div>
              );
            })}
          </dl>
          {c.rolloverRisk ? <p className={cn('m-0 mt-1.5', WIDGET_CAPTION)}>{`In a crash with one car, its chance of rolling over is ${c.rolloverRisk}%.`}</p> : null}
          {c.aids?.length ? <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>{([['standard', 'Comes with'], ['optional', 'Can be ordered with']] as const).flatMap(([fit, say]) => { const its = c.aids!.filter((a) => a.fit === fit).map((a) => a.label.charAt(0).toLowerCase() + a.label.slice(1)); return its.length ? [`${say} ${listOf(its)}.`] : []; }).join(' ')}</p> : null}
          <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>
            {`Tested: ${c.name}. Stars compare cars of about the same weight. `}
            <QuietLink href={c.url}>Look at the ratings</QuietLink>
          </p>
        </>
      ) : <p className={cn('m-0', WIDGET_LABEL_SIZE, MUTED)}>{checkOf(car, 'crash')?.state === 'missed' ? `${SOURCES.crash.name} did not answer about crash tests just now.` : 'The US safety agency lists no rating for this car. That says nothing about how safe it is.'}</p>}
      {car.alsoTested?.length ? <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>{`Also tested: ${car.alsoTested.slice(0, 4).map((v) => `${v.name}${v.overall ? ` (${v.overall} of 5)` : ''}`).join(', ')}.`}</p> : null}
    </section>
  );
};

/** Why there is no recall to show, for each way that can be. */
const NO_RECALLS: Record<CarSourceCheck['state'], string> = {
  ok: 'The US safety agency lists none for this model year.',
  part: 'Only part of the US safety agency’s answer came. Nothing was found in it, but there may be more.',
  none: 'The agency has no car under that name and year, so nothing was looked up.',
  missed: 'The US safety agency did not answer about recalls just now.'
};

const Recalls: React.FC<{ car: CarItem }> = ({ car }) => {
  const [all, setAll] = useState(false);
  const list = car.recalls ?? [];
  const shown = all ? list : list.slice(0, FEW);
  return (
    <section>
      <h4 className={HEAD}>{list.length ? recallWords(car).replace(/^./, (c) => c.toUpperCase()) : 'Recalls'}</h4>
      {list.length ? (
        <ul className="car-list">
          {shown.map((r) => (
            <li key={r.id} className={WIDGET_BODY}>
              <QuietLink href={r.url}>{r.title}</QuietLink>
              {r.urgent ? <span className={cn('block font-semibold', WIDGET_LABEL_SIZE, STATUS_INK.error)}>{r.urgent}</span> : null}
              {r.hazard ? <span className={cn('block', WIDGET_LABEL_SIZE, MUTED)}>{r.hazard}</span> : null}
              <span className={cn('block', WIDGET_CAPTION)}>{[r.date ? dayWords(r.date) : 'No date listed', r.number ? `number ${r.number}` : ''].filter(Boolean).join(', ')}</span>
            </li>
          ))}
        </ul>
      ) : <p className={cn('m-0', WIDGET_LABEL_SIZE, MUTED)}>{NO_RECALLS[checkOf(car, 'recalls')?.state ?? 'missed']}</p>}
      {list.length > FEW ? <Button size="sm" variant="ghost" className="-mx-3 mt-1" onClick={() => setAll(!all)}>{all ? 'Fewer' : `All ${list.length}`}</Button> : null}
      <p className={cn('m-0 mt-1.5', WIDGET_CAPTION)}>A recall is for a model year. Whether it was done on one car is on <QuietLink href="https://www.nhtsa.gov/recalls">the agency’s page</QuietLink>, by its VIN.</p>
    </section>
  );
};

const Seller: React.FC<{ car: CarItem }> = ({ car }) => {
  const ask = sellerQuestions(car);
  return ask.length ? (
    <section>
      <h4 className={HEAD}>To ask a seller</h4>
      <ul className="car-list">{ask.map((q) => <li key={q} className={WIDGET_BODY}>{q}</li>)}</ul>
    </section>
  ) : null;
};

const AskAbout: React.FC<{ car: CarItem; variant?: 'ghost' | 'outline' }> = ({ car, variant = 'ghost' }) => <Button size="sm" variant={variant} onClick={() => composeInChat(`Tell me more about the ${fullName(car)}: `)}>Ask about it</Button>;

/** Which version the figures are for, and another year or version. `alone` is the only car on the card: its name is the title. */
export const CarVersion: React.FC<{ car: CarItem; cars: readonly CarItem[]; now: Date; alone?: boolean; className?: string }> = ({ car, cars, now, alone = false, className }) => {
  const live = useLiveData();
  const set = (change: Record<string, unknown>) => void live.refresh({ cars: carArgsWith(cars, car.id, change) });
  const last = now.getFullYear() + 1;
  const years = Array.from({ length: Math.max(1, last - 1995 + 1) }, (_, i) => last - i);
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-2', className)}>
      {alone && !car.use ? null : (
        <div className="min-w-0">
          {alone ? null : <h3 className={WIDGET_TITLE}>{fullName(car)}</h3>}
          {car.use ? <p className={cn('m-0', WIDGET_CAPTION)}>Figures are for the <QuietLink href={car.use.url}>{car.use.version}</QuietLink>{car.fromVin ? ', read from the VIN, which was not kept' : ''}.</p> : null}
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {live.canRefresh ? <Select size="sm" aria-label={`Model year of the ${carName(car, false)}`} wrapperClassName="w-24" disabled={live.refreshing} value={String(car.year)} onChange={(e) => set({ year: Number(e.target.value), version_id: undefined })} options={years.map((y) => ({ value: String(y), label: String(y) }))} /> : null}
        {live.canRefresh && (car.versions?.length ?? 0) > 1 ? <Select size="sm" aria-label={`Version of the ${carName(car, false)}`} wrapperClassName="w-auto max-w-56" disabled={live.refreshing} value={car.use?.id ?? ''} onChange={(e) => set({ version_id: e.target.value })} options={car.versions!.map((v) => ({ value: v.id, label: v.name }))} /> : null}
        {alone ? <AskAbout car={car} variant="outline" /> : null}
      </div>
    </div>
  );
};

export const CarDetail: React.FC<{ car: CarItem; cars: readonly CarItem[]; drive: Drive; wide: boolean; choose?: (id: string) => void }> = ({ car, cars, drive, wide, choose }) => {
  const live = useLiveData();
  const picked = drive.pick === car.id;
  const asked = live.refreshing;
  // What to ask goes under the shorter of the two columns.
  const short = (car.recalls?.length ?? 0) < 3;
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {choose ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Segmented label="Everything about" value={car.id} onChange={choose} options={cars.map((c) => ({ value: c.id, label: drive.names[c.id] }))} className="max-w-full" />
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button size="sm" variant={picked ? 'default' : 'outline'} aria-pressed={picked} onClick={() => drive.setCar(car, { pick: !picked })}>{picked ? 'Your pick' : 'Pick this one'}</Button>
            <AskAbout car={car} />
            {live.canRefresh ? <Button size="sm" variant="ghost" disabled={asked} onClick={() => void live.refresh({ cars: cars.filter((c) => c.id !== car.id).map(carArgs) })}>Take it off</Button> : null}
          </div>
        </div>
      ) : null}
      {choose ? <CarVersion car={car} cars={cars} now={drive.now} /> : null}
      <section>
        <h4 className={HEAD}>Which years to avoid</h4>
        <YearReports
          key={car.id} car={car} name={`${car.make ? `${spokenMake(car.make)} ` : ''}${carName({ model: car.model }, false)}`} now={drive.now} wide={wide}
          more={live.canRefresh && car.years.length > 0 && car.years.length < 12 ? <Button size="sm" variant="outline" loading={asked && Boolean(live.patch?.cars)} onClick={() => void live.refresh({ cars: carArgsWith(cars, car.id, { all_years: true }) })}>More years</Button> : null}
        />
      </section>
      <div className="car-detail">
        <div className="flex min-w-0 flex-col gap-5">
          <Recalls car={car} />
          {short ? <Seller car={car} /> : null}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <Crash car={car} />
          {short ? null : <Seller car={car} />}
        </div>
      </div>
    </div>
  );
};
