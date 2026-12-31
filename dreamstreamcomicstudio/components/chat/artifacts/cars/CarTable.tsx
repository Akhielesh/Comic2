import React, { useState } from 'react';
import type { CarItem } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { keepCost } from '../../../../shared/cars/cost';
import { dollars, economyUnit, powerUnit, shownEconomy, shownPower, typedEconomy, typedPower } from '../../../../shared/cars/units';
import { checkOf, crashWords, ownYear, recallWords, reportWords, urgentWords, useDetail, useWords } from '../../../../shared/cars/words';
import { topParts, yearList, yearVerdict } from '../../../../shared/cars/years';
import { Icon } from '../../../icons';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TONE_TEXT, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_FIGURE, WIDGET_LABEL_SIZE, WIDGET_VALUE } from '../../studioDesign';
import { NumberRoll, useLinked } from '../kit';
import { QuietLink } from '../MarketParts';
import { NumberField } from './DrivingSliders';
import type { Drive } from './useDriving';

// The cars side by side: what each costs for this person's driving first, then the facts that do not move. A press on a
// car opens everything known about it below.

/** The agency's own photo of the car it tested, on white in both themes. An icon stands in while a neighbour has one. */
export const CarPhoto: React.FC<{ car: CarItem; className?: string; icon?: number }> = ({ car, className, icon = 28 }) => {
  const [gone, setGone] = useState('');
  const src = car.crash?.photo;
  const ok = src && src !== gone && /^(https:|data:image\/)/i.test(src);
  return (
    <span aria-hidden="true" data-empty={ok ? undefined : ''} className={cn('car-photo', RADIUS_CONTROL, className)}>
      {ok ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setGone(src)} /> : <Icon name="car" size={icon} className={MUTED} />}
    </span>
  );
};
export const anyPhoto = (cars: readonly CarItem[]): boolean => cars.some((c) => c.crash?.photo);

/** What a source did not say has no weight and no figure. */
const Unsaid: React.FC<{ children: React.ReactNode }> = ({ children }) => <span className={cn('block', WIDGET_LABEL_SIZE, MUTED, 'leading-5')}>{children}</span>;

export const RecallNote: React.FC<{ car: CarItem; className?: string }> = ({ car, className }) => {
  const urgent = urgentWords(car);
  return urgent ? (
    <span className={cn('flex items-start gap-1', WIDGET_LABEL_SIZE, TONE_TEXT.danger, className)}>
      <Icon name="warning" size={14} className="mt-0.5 shrink-0" />
      <span>{urgent}</span>
    </span>
  ) : null;
};

/** The use of a car no US agency lists, typed by the person. */
const OwnUse: React.FC<{ car: CarItem; drive: Drive }> = ({ car, drive }) => {
  const { u, typed, setCar } = drive;
  const own = typed[car.id];
  return (
    <span className="flex flex-col gap-1">
      <Unsaid>{checkOf(car, 'use')?.state === 'missed' ? 'Could not check just now. Type yours:' : 'Not listed. Type yours:'}</Unsaid>
      <NumberField label={`Fuel use of the ${drive.names[car.id]}, ${economyUnit(u)}`} value={own?.mpg ? shownEconomy(own.mpg, u) : undefined} before="Fuel" after={economyUnit(u)} min={0.1} max={300} canClear onCommit={(n) => setCar(car, { mpg: n === undefined ? undefined : typedEconomy(n, u) })} />
      <NumberField label={`Electricity use of the ${drive.names[car.id]}, ${powerUnit(u)}`} value={own?.kwh ? shownPower(own.kwh, u) : undefined} before="Power" after={powerUnit(u)} min={0.1} max={300} canClear onCommit={(n) => setCar(car, { kwh: n === undefined ? undefined : typedPower(n, u) })} />
    </span>
  );
};

const CostCell: React.FC<{ car: CarItem; drive: Drive }> = ({ car, drive }) => {
  const cost = drive.costs.get(car.id);
  if (cost === undefined) return <Unsaid>{car.use || drive.typed[car.id]?.mpg || drive.typed[car.id]?.kwh ? 'Type a price for its fuel or power' : 'No fuel use to count with'}</Unsaid>;
  const all = [...drive.costs.values()];
  const [least, most] = [Math.min(...all), Math.max(...all, 1)];
  const first = cost === least;
  const more = Math.round(cost) - Math.round(least);
  return (
    <span className="flex flex-col">
      <NumberRoll value={cost} format={(n) => dollars(n, drive.u)} className={cn(WIDGET_FIGURE, !first && 'font-normal')} />
      {all.length > 1 ? <span aria-hidden="true" className="car-cost-bar"><span data-first={first ? '' : undefined} style={{ width: `${(cost / most) * 100}%` }} /></span> : null}
      {all.length > 1 ? <span className={WIDGET_CAPTION}>{more <= 0 ? 'The least' : `${dollars(more, drive.u)} more a year`}</span> : null}
    </span>
  );
};

type RowOf = { id: string; label: string; note?: string; cell: (c: CarItem) => React.ReactNode };

const rowsOf = (drive: Drive, cars: readonly CarItem[], own: boolean): RowOf[] => [
  { id: 'cost', label: 'A year to run', note: Object.values(drive.typed).some((t) => t.yearly) ? 'with what you typed below' : undefined, cell: (c) => <CostCell car={c} drive={drive} /> },
  {
    id: 'use', label: cars.every((c) => c.use?.kwh && !c.use.mpg) ? 'Electricity use' : 'Fuel use',
    cell: (c) => (c.use && useWords(c.use, drive.u) ? (
      <span className="flex flex-col">
        <span className={WIDGET_BODY}><QuietLink href={c.use.url}>{useWords(c.use, drive.u)}</QuietLink></span>
        <span className={WIDGET_CAPTION}>{useDetail(c.use, drive.u)}</span>
      </span>
    ) : <OwnUse car={c} drive={drive} />)
  },
  {
    id: 'crash', label: 'Crash tests',
    cell: (c) => (c.crash ? (
      <span className="flex flex-col">
        <span className={WIDGET_BODY}>{crashWords(c)}</span>
        <span className={WIDGET_CAPTION}>{[c.crash.front && `front ${c.crash.front}`, c.crash.side && `side ${c.crash.side}`, c.crash.rollover && `rollover ${c.crash.rollover}`].filter(Boolean).join(', ')}</span>
      </span>
    ) : <Unsaid>{crashWords(c)}</Unsaid>)
  },
  {
    id: 'recalls', label: 'Recalls',
    cell: (c) => (c.recalls?.length ? (
      <span className="flex flex-col">
        <span className={WIDGET_BODY}>{recallWords(c)}</span>
        <RecallNote car={c} />
      </span>
    ) : <Unsaid>{recallWords(c)}</Unsaid>)
  },
  {
    id: 'reports', label: 'Owner reports', note: 'for that model year',
    cell: (c) => {
      const y = ownYear(c);
      const top = y ? topParts([y], 1)[0] : undefined;
      return y?.total ? (
        <span className="flex flex-col">
          <span className={WIDGET_BODY}>{reportWords(c)}</span>
          {top ? <span className={WIDGET_CAPTION}>{`most about ${top.part.say}`}</span> : null}
        </span>
      ) : <Unsaid>{reportWords(c)}</Unsaid>;
    }
  },
  {
    id: 'years', label: 'Years that stand out', note: 'for owner reports',
    cell: (c) => {
      const v = yearVerdict(c.years, drive.now);
      return v.state === 'some' ? <span className={cn('block', WIDGET_BODY)}>{yearList(v.stand)}</span> : <Unsaid>{v.state === 'even' ? 'No year does' : checkOf(c, 'reports')?.state === 'missed' ? 'Could not check just now' : 'Too few reports to say'}</Unsaid>;
    }
  },
  ...(own ? [
    { id: 'price', label: 'What it costs to buy', note: 'the price you were asked', cell: (c: CarItem) => <Money car={c} drive={drive} of="price" label="Price of the" /> },
    { id: 'yearly', label: 'Insurance, tax, repairs', note: 'a year', cell: (c: CarItem) => <Money car={c} drive={drive} of="yearly" label="Insurance, tax and repairs a year for the" /> }
  ] : []),
  ...(cars.some((c) => drive.typed[c.id]?.price) ? [{
    id: 'keep', label: `${drive.setup.keep} ${drive.setup.keep === 1 ? 'year' : 'years'} with it`, note: 'before you sell it again',
    cell: (c: CarItem) => {
      const r = drive.runners.find((x) => x.id === c.id)!;
      const all = keepCost(r.use, drive.setup.driving, r.typed, drive.setup.keep);
      return r.typed?.price && all !== null ? <span className={WIDGET_VALUE}>{dollars(all, drive.u)}</span> : <Unsaid>No price typed</Unsaid>;
    }
  }] : [])
];

const Money: React.FC<{ car: CarItem; drive: Drive; of: 'price' | 'yearly'; label: string }> = ({ car, drive, of, label }) => (
  <NumberField label={`${label} ${drive.names[car.id]}`} value={drive.typed[car.id]?.[of]} before={dollars(0, drive.u).replace(/[\d.,\s]+/g, '')} placeholder="Type it" max={9_999_999} canClear onCommit={(n) => drive.setCar(car, { [of]: n })} />
);

const Cell: React.FC<{ id: string; selected: boolean; head?: boolean; children: React.ReactNode }> = ({ id, selected, head = false, children }) => {
  const link = useLinked(id);
  const all = { 'data-on': link.on ? '' : undefined, 'data-selected': selected ? '' : undefined, onPointerEnter: link.bind.onPointerEnter, onPointerLeave: link.bind.onPointerLeave };
  return head ? <th scope="col" {...all}>{children}</th> : <td {...all}>{children}</td>;
};

/** What the detail of one car already says is not said twice. */
const ALONE = new Set(['cost', 'use', 'price', 'yearly', 'keep']);

export const CarTable: React.FC<{ cars: readonly CarItem[]; drive: Drive; selected: string; onSelect: (id: string) => void; panelId: string; wide: boolean; own: boolean }> = ({ cars, drive, selected, onSelect, panelId, wide, own }) => {
  const pictures = anyPhoto(cars);
  const one = cars.length === 1;
  const rows = rowsOf(drive, cars, own).filter((r) => !one || ALONE.has(r.id));
  const scrolls = cars.length > (wide ? 4 : 3);
  return (
    <div className="car-scroll ds-fade-edge-x" tabIndex={scrolls ? 0 : undefined} role={scrolls ? 'region' : undefined} aria-label={scrolls ? 'Cars side by side' : undefined}>
      <table className="car-table" data-wide={wide ? '' : undefined} style={{ '--cars': cars.length } as React.CSSProperties}>
        <caption className="sr-only">The cars side by side</caption>
        {one ? null : (
          <thead>
            <tr>
              {wide ? <td className="car-side" /> : null}
              {cars.map((c) => (
                <Cell key={c.id} id={c.id} selected={selected === c.id} head>
                  <button type="button" aria-expanded={selected === c.id} aria-controls={panelId} onClick={() => onSelect(c.id)} className={cn('car-head', RADIUS_CONTROL, FOCUS_RING)}>
                    {pictures ? <CarPhoto car={c} className="mb-2 h-20 w-full" /> : null}
                    <span className={cn('block', WIDGET_VALUE)}>{drive.names[c.id]}</span>
                    <span className={cn('block', WIDGET_CAPTION)}>{[drive.names[c.id].includes(String(c.year)) ? '' : c.year, c.version].filter(Boolean).join(', ')}{c.yearOurs ? ' (our pick of year)' : ''}</span>
                    {drive.pick === c.id ? <span className={cn('block font-semibold text-[var(--ds-ink)]', WIDGET_CAPTION_SIZE)}>Your pick</span> : null}
                  </button>
                </Cell>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row) => {
            const name = (
              <>
                <span className={cn('block', wide ? WIDGET_BODY : cn(WIDGET_LABEL_SIZE, MUTED))}>{row.label}{!wide && row.note ? `, ${row.note}` : ''}</span>
                {wide && row.note ? <span className={cn('block', WIDGET_CAPTION)}>{row.note}</span> : null}
              </>
            );
            const cells = cars.map((c) => <Cell key={c.id} id={c.id} selected={!one && selected === c.id}>{row.cell(c)}</Cell>);
            return wide ? (
              <tr key={row.id}><th scope="row" className="car-side">{name}</th>{cells}</tr>
            ) : (
              <React.Fragment key={row.id}>
                <tr className="car-over"><th scope="rowgroup" colSpan={cars.length}>{name}</th></tr>
                <tr>{cells}</tr>
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
