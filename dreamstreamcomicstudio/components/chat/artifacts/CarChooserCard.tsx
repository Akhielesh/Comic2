import React, { useId, useState } from 'react';
import type { CarChooserArtifact, CarItem } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { FUEL_NAMES, paysBack } from '../../../shared/cars/cost';
import { carName } from '../../../shared/cars/names';
import { dollars, fuelPriceWords, percent, shownFuel, unitPrice } from '../../../shared/cars/units';
import { checkOf, crashWords, fuelsOf, fullName, missedShort, missedWords, nothingCame, unevenWords, ownYear, recallWords, reportWords, useDetail, useWords } from '../../../shared/cars/words';
import { isCounted, verdictWords } from '../../../shared/cars/years';
import { dayWords, listOf } from '../../../shared/recalls/words';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_VALUE } from '../studioDesign';
import { GlanceMeta, LinkGroup, NumberRoll, PeekLine, relativeTime, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCompact, useMeasure, usePeek, useWidgetView } from './kit';
import { QuietLink } from './MarketParts';
import { AddCar } from './cars/AddCar';
import { anyPhoto, CarPhoto, CarTable, RecallNote } from './cars/CarTable';
import { CarDetail, CarVersion } from './cars/CarDetail';
import { CostLines } from './cars/CostLines';
import { LeverRow, useAnchor } from './cars/DrivingSliders';
import { keepLever, leversOf, type LeverId, type LeverView } from './cars/levers';
import { useDriving, type Drive } from './cars/useDriving';
import { YearStrip } from './cars/YearReports';
import './cars/cars.css';

// Two to four real cars side by side, or one car looked at closely.
//  - compact: which costs least to run in a sentence, a bar for each car's year, and the miles to slide. For one car,
//    which model years stand out, as bars.
//  - detailed: the sliders and the lines they move, the cars side by side, and everything known about the one pressed.
// Every sum is made on the page (shared/cars), so a slider answers at once and nothing about the person's driving is sent.

const TABLE_FROM = 560;

export const CarChooserCard: React.FC<{ data: CarChooserArtifact }> = ({ data: d }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const drive = useDriving(d);
  const panelId = useId();
  const [picked, setPicked] = useWidgetView<string>(`car-${d.id}`, '');
  const [lever, setLever] = useWidgetView<LeverId | ''>(`lever-${d.id}`, '');
  const [own, setOwn] = useState(false);
  const [measure, { width }] = useMeasure<HTMLDivElement>();
  const { setup, u } = drive;
  const fuelNow = setup.lead ? setup.driving.fuel[setup.lead] : undefined;
  const levers = leversOf(drive, { fuel: useAnchor(fuelNow === undefined ? undefined : shownFuel(fuelNow, u)), power: useAnchor(setup.driving.power) });

  const [first] = d.cars;
  if (!first) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <SurfaceTitle>Car chooser</SurfaceTitle>
          <p className={cn(WIDGET_LEAD, 'mt-1')}>{d.note || 'No car was found by that name. Give the make, the model and the year.'}</p>
          <div className="mt-3"><AddCar cars={[]} /></div>
        </SurfaceBody>
      </Surface>
    );
  }

  const one = d.cars.length === 1;
  const wide = width === 0 || width >= TABLE_FROM;
  const chosen = d.cars.find((c) => c.id === picked) ?? d.cars.find((c) => c.id === drive.lead.first) ?? first;
  const title = one ? carName(first) : `${listOf(d.cars.map((c) => drive.names[c.id]))}${d.cars.every((c) => c.year === first.year) && !drive.names[first.id].includes(String(first.year)) ? `, ${first.year}` : ''}`;
  const missed = missedWords(d);
  const uneven = unevenWords(d.cars, drive.typed);
  const abroad = d.outside ? `These are US figures, for cars sold there. The same model can differ in ${d.outside}, and its ratings and recalls there are not here.` : '';
  const when = relativeTime(d.checkedAt);
  const open = (id: string) => {
    setPicked(id);
    showAll?.();
  };

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <LinkGroup>
            {one ? <GlanceOne d={d} car={first} drive={drive} title={title} /> : <GlanceSeveral d={d} drive={drive} title={title} levers={levers} onOpen={showAll && open} />}
          </LinkGroup>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <GlanceMeta className="min-w-0" items={[nothingCame(d) ? null : d.outside ? 'Figures for cars sold in the US' : 'Official US figures', when ? `Checked ${when}` : null, one && anyPhoto(d.cars) ? 'Photo: NHTSA' : null, missedShort(d, one ? [] : ['use', 'crash', 'recalls'])]} />
            {showAll ? <Button size="sm" variant="ghost" className="-mx-3" onClick={() => showAll()}>{one ? 'Years, recalls and cost' : `Compare ${d.cars.length === 2 ? 'both' : `all ${d.cars.length}`}`}</Button> : null}
          </div>
        </SurfaceBody>
      </Surface>
    );
  }

  const shownLevers = d.cars.some((c) => drive.typed[c.id]?.price) ? [...levers, keepLever(drive)] : levers;
  const lines = levers.filter((l) => l.id !== 'plug' && l.value !== undefined);
  // Until one is chosen, the one that can change the order.
  const chart = lines.find((l) => l.id === lever) ?? lines.find((l) => l.marks.length) ?? levers[0];
  const back = drive.runners.length === 2 ? paysBack(drive.runners[0], drive.runners[1], setup.driving) : null;
  const typedMoney = own || d.cars.some((c) => drive.typed[c.id]?.price || drive.typed[c.id]?.yearly);

  const table = (
    <section aria-label={one ? 'The figures' : 'The cars side by side'} className="min-w-0">
      <CarTable cars={d.cars} drive={drive} selected={chosen.id} onSelect={setPicked} panelId={panelId} wide={wide && !one} own={typedMoney} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <p className={cn('m-0 min-w-0 grow basis-60', WIDGET_CAPTION)}>
          {back ? `At this driving the ${drive.names[back.dearer]} makes up its higher price in about ${back.years < 1 ? 'a year' : `${back.years < 10 ? Math.round(back.years * 2) / 2 : Math.round(back.years)} years`}. ` : ''}
          Fuel and power only{typedMoney ? ', and what you type here' : ''}. No open source has car prices, insurance or what a car sells for later.
        </p>
        {typedMoney ? null : <Button size="sm" variant="outline" onClick={() => setOwn(true)}>Add a price or insurance</Button>}
      </div>
    </section>
  );
  const driving = (
    <section aria-label="Your driving" className="car-driving">
      <div className="car-levers">
        {shownLevers.map((l) => <LeverRow key={l.id} lever={l} words={!one} onMove={drive.move} onHold={() => { if (l.id !== 'plug' && l.id !== 'keep') setLever(l.id); }} note={l.id === 'fuel' || l.id === 'power' ? <PriceNote d={d} drive={drive} of={l.id} /> : undefined} />)}
      </div>
      {drive.costs.size > 1 ? (
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <h4 className={cn('m-0', WIDGET_VALUE)}>What a year costs by</h4>
            <Segmented size="sm" label="What a year costs by" value={chart.id} onChange={(id) => setLever(id as LeverId)} options={lines.map((l) => ({ value: l.id, label: SHORT[l.id] }))} />
          </div>
          <CostLines drive={drive} lever={chart} onMove={(n) => drive.move(chart.change(n))} />
          <p className={cn('m-0 mt-1', WIDGET_CAPTION)} aria-live="polite">{chart.marks.length ? chart.marks.map((m) => m.words).join(' ') : `The ${drive.names[drive.lead.first ?? '']} is cheapest ${ALL_ALONG[chart.id]}.`}</p>
        </div>
      ) : null}
      {one ? table : null}
    </section>
  );
  const detail = <section id={panelId} aria-label={fullName(chosen)}><CarDetail key={chosen.id} car={chosen} cars={d.cars} drive={drive} wide={wide} choose={one ? undefined : setPicked} /></section>;

  return (
    <Surface>
      <div ref={measure}>
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <LinkGroup>
            <div className="glance flex flex-col gap-6">
              <header className={one && anyPhoto(d.cars) ? 'car-one-head' : undefined}>
                {one && anyPhoto(d.cars) ? <CarPhoto car={first} className="h-24 w-36" /> : null}
                <div className="min-w-0">
                  <SurfaceTitle>{title}</SurfaceTitle>
                  <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-1')} aria-live="polite">{drive.lead.say}</p>
                  {uneven ? <p className={cn('m-0 mt-1', WIDGET_LABEL_SIZE, MUTED)}>{uneven}</p> : null}
                  {one ? <RecallNote car={first} className="mt-1" /> : null}
                  {d.note ? <p className={cn('m-0 mt-1', WIDGET_LABEL_SIZE, MUTED)}>{d.note}</p> : null}
                  {abroad ? <p className={cn('m-0 mt-1', WIDGET_LABEL_SIZE, MUTED)}>{abroad}</p> : null}
                </div>
                {one ? <CarVersion car={first} cars={d.cars} now={drive.now} alone className={anyPhoto(d.cars) ? undefined : 'mt-1.5'} /> : null}
              </header>
              {one ? <>{detail}{driving}</> : <>{driving}{table}{detail}</>}
              <AddCar cars={d.cars} />
              <div className="flex flex-col gap-1">
                {missed.length ? <p className={cn('m-0', WIDGET_CAPTION)}>{missed.join(' ')} {nothingCame(d) ? 'Try again in a few minutes. With a fuel use and a price that you type, the yearly cost works without them.' : 'What is shown did come.'}</p> : null}
                {drive.unsaved ? <p className={cn('m-0', WIDGET_CAPTION)}>This browser did not keep your last change.</p> : null}
                <GlanceMeta
                  items={[
                    when ? `Checked ${when}` : null,
                    <React.Fragment key="use">Fuel use: <QuietLink href="https://www.fueleconomy.gov/">EPA, FuelEconomy.gov</QuietLink></React.Fragment>,
                    <React.Fragment key="safe">Tests, recalls and reports: <QuietLink href="https://www.nhtsa.gov/">NHTSA</QuietLink></React.Fragment>,
                    anyPhoto(d.cars) ? 'Photos: NHTSA' : null
                  ]}
                />
              </div>
            </div>
          </LinkGroup>
        </SurfaceBody>
      </div>
    </Surface>
  );
};

const ALL_ALONG: Record<LeverId, string> = { miles: 'at any of these distances', city: 'in any mix of town and highway', fuel: 'at any of these fuel prices', power: 'at any of these prices for power', plug: '', keep: '' };
const SHORT: Record<LeverId, string> = { miles: 'Distance', city: 'In town', fuel: 'Fuel', power: 'Power', plug: 'Plug-in', keep: 'Years' };

/** Whose price it is, and the way back to the published one. */
const PriceNote: React.FC<{ d: CarChooserArtifact; drive: Drive; of: 'fuel' | 'power' }> = ({ d, drive, of }) => {
  const { setup, u } = drive;
  const from = of === 'fuel' ? d.prices.fuelFrom : d.prices.powerFrom;
  const official = of === 'fuel' ? (setup.lead ? d.prices.fuel[setup.lead] : undefined) : d.prices.power;
  const others = of === 'fuel' ? fuelsOf(d.cars).filter((f) => f !== setup.lead && setup.driving.fuel[f] !== undefined) : [];
  const follow = !others.length ? '' : Object.keys(d.prices.fuel).length ? `${listOf(others.map((f) => `${FUEL_NAMES[f]} ${unitWords(setup.driving.fuel[f]!, drive)}`)).replace(/^./, (c) => c.toUpperCase())}, moving with it.` : 'One price stands for every fuel.';
  return (
    <>
      {setup.mine[of] ? (
        <>
          {'Your price. '}
          {official !== undefined && from ? <Button size="sm" variant="link" className="h-auto p-0 text-xs coarse:min-h-11" onClick={() => drive.move({ [of]: null })}>{`Use the ${from.place} again`}</Button> : null}
        </>
      ) : from ? (
        <><QuietLink href={from.url}>{from.place.replace(/^./, (c) => c.toUpperCase())}</QuietLink>{from.month ? `, ${dayWords(from.month)}` : from.read ? `, read ${dayWords(from.read)}` : ''}.</>
      ) : `Type what ${u.litres && of === 'fuel' ? 'a litre costs you' : 'you pay'}.`}
      {follow ? ` ${follow}` : ''}
    </>
  );
};
const unitWords = (perGallon: number, drive: Drive): string => shownFuel(perGallon, drive.u).toLocaleString('en-US', { style: 'currency', currency: drive.u.money });

/** What the figures were counted with, when nothing about the order needs saying. */
const basisWords = ({ setup: { driving, lead }, u, costs, runners }: Drive): string => {
  const price = lead ? driving.fuel[lead] : undefined;
  const parts = [`${percent(driving.city)} in town`, price !== undefined ? `${FUEL_NAMES[lead!]} at ${fuelPriceWords(price, u)}` : '', driving.power !== undefined && runners.some((r) => r.use.kwh) ? `electricity at ${unitPrice(driving.power, u)} a kWh` : ''].filter(Boolean);
  return costs.size ? `Counted with ${listOf(parts)}.` : u.litres && lead ? 'Type what a litre costs you, and the bars fill in.' : 'Type what you pay, and the bars fill in.';
};

// ── The glance ───────────────────────────────────────────────────────────────

/** One car's official facts. `gaps` also says what was not checked, where the row is the place to say so. */
const factsOf = (c: CarItem, drive: Drive, gaps = true): string => {
  const missed = (s: 'use' | 'crash' | 'recalls') => checkOf(c, s)?.state === 'missed';
  if (missed('use') && missed('crash') && missed('recalls') && !c.use && !c.crash && !c.recalls) return gaps ? 'Nothing could be checked just now' : '';
  const gap = (words: string) => (gaps ? words : '');
  return [
    useWords(c.use, drive.u) ?? (missed('use') ? gap('fuel use not checked') : 'no fuel use listed'),
    c.crash?.overall ? crashWords(c) : missed('crash') ? gap('crash tests not checked') : 'not crash rated',
    c.recalls?.length ? recallWords(c) : missed('recalls') ? gap('recalls not checked') : checkOf(c, 'recalls')?.state === 'part' ? 'recalls only checked in part' : checkOf(c, 'recalls')?.state === 'none' ? 'name not on the recall list' : 'no recalls listed'
  ].filter(Boolean).join(', ').replace(/^./, (x) => x.toUpperCase());
};

const GlanceSeveral: React.FC<{ d: CarChooserArtifact; drive: Drive; title: string; levers: LeverView[]; onOpen?: (id: string) => void }> = ({ d, drive, title, levers, onOpen }) => {
  // The miles, or first a price that nobody publishes here.
  const ask = (drive.costs.size ? undefined : levers.find((l) => l.value === undefined)) ?? levers[0];
  // The one fact worth knowing about the order: what would have to change for another car to lead.
  const change = levers.flatMap((l) => l.marks)[0];
  const order = [...d.cars].sort((a, b) => (drive.costs.get(a.id) ?? Infinity) - (drive.costs.get(b.id) ?? Infinity));
  const most = Math.max(1, ...drive.costs.values());
  return (
    <>
      <SurfaceTitle>{title}</SurfaceTitle>
      <PeekLine className={cn(WIDGET_MEASURE, 'mt-0.5')}>{drive.lead.say}</PeekLine>
      <div className="glance mt-3">
        <div className="car-glance">
          <ol className="car-glance-list" aria-label="The cheapest to run first">
            {order.map((c) => <GlanceCar key={c.id} c={c} drive={drive} most={most} onOpen={onOpen} />)}
          </ol>
          <LeverRow lever={{ ...ask, marks: ask.marks.slice(0, 2) }} words={false} onMove={drive.move} note={unevenWords(d.cars, drive.typed) ?? (change ? change.words : basisWords(drive))} />
        </div>
      </div>
    </>
  );
};

const GlanceCar: React.FC<{ c: CarItem; drive: Drive; most: number; onOpen?: (id: string) => void }> = ({ c, drive, most, onOpen }) => {
  const cost = drive.costs.get(c.id);
  const urgent = c.recalls?.some((r) => r.urgent);
  const peek = usePeek(c.id, `${useDetail(c.use, drive.u) || 'No official fuel use'}. ${reportWords(c)}${ownYear(c)?.total ? ` for ${c.year}` : ''}`);
  const first = drive.lead.first === c.id;
  const words = (
    <>
      <span className={cn('car-glance-name', WIDGET_VALUE)}>{drive.names[c.id]}</span>
      <span aria-hidden="true" className="car-cost-bar">{cost !== undefined ? <span data-first={first ? '' : undefined} style={{ width: `${(cost / most) * 100}%` }} /> : null}</span>
      <span className={cn('car-glance-cost', cost === undefined ? cn(WIDGET_LABEL_SIZE, MUTED) : cn(WIDGET_VALUE, !first && 'font-normal'))}>{cost === undefined ? 'No cost yet' : <NumberRoll value={cost} format={(n) => dollars(n, drive.u)} />}</span>
      <span className={cn('car-glance-facts', WIDGET_CAPTION)}>{factsOf(c, drive)}</span>
      {urgent ? <span className="car-glance-facts"><RecallNote car={c} /></span> : null}
    </>
  );
  return (
    <li data-on={peek.on ? '' : undefined} {...peek.bind}>
      {onOpen ? <button type="button" onClick={() => onOpen(c.id)} aria-label={`${fullName(c)}${cost === undefined ? '' : `, about ${dollars(cost, drive.u)} a year to run`}. ${factsOf(c, drive)}. Show everything about it`} className={cn('car-glance-row', RADIUS_CONTROL, FOCUS_RING)}>{words}</button> : <div className="car-glance-row">{words}</div>}
    </li>
  );
};

const GlanceOne: React.FC<{ d: CarChooserArtifact; car: CarItem; drive: Drive; title: string }> = ({ car, drive, title }) => {
  const cost = drive.costs.get(car.id);
  const counted = car.years.some(isCounted);
  const facts = [cost === undefined || !counted ? '' : `About ${dollars(cost, drive.u)} a year to run`, factsOf(car, drive, false)].filter(Boolean);
  return (
    <>
      <div className={anyPhoto([car]) ? 'car-glance-head' : undefined}>
        {anyPhoto([car]) ? <CarPhoto car={car} className="h-14 w-20" /> : null}
        <div className="min-w-0">
          <SurfaceTitle>{title}</SurfaceTitle>
          <PeekLine className={cn(WIDGET_MEASURE, 'mt-0.5')}>{counted ? verdictWords(car.years, drive.now) : drive.lead.say}</PeekLine>
        </div>
      </div>
      {counted ? <YearStrip car={car} now={drive.now} className="mt-3" short={car.years.length > 8} /> : null}
      {facts.length ? <p className={cn('m-0 mt-2', WIDGET_BODY)}>{facts.map((f) => `${f}.`).join(' ')}</p> : null}
      <RecallNote car={car} className="mt-1" />
    </>
  );
};
