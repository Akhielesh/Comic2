import React, { useMemo, useState } from 'react';
import type { CentralBank, CentralBankWatchArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_VALUE } from '../studioDesign';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, formatSigned, parseDate, timeLabel, useCompact, usePeek } from './kit';
import { MissingLine, QuietLink, StampLine, UnsourcedCard } from './MarketParts';
import { dayText } from './marketWords';
import { banksSentence, fromPeak, lastMove, monthText, ratePercent, ratesTogether, stepsOf } from './markets/bankWords';
import { LINE_COLORS } from './markets/model';
import { LineKey, MoveRows, NextSteps, Part } from './markets/parts';
import { TrailChart } from './markets/TrailChart';

// What central banks charge, as the Bank for International Settlements publishes it.
//  - compact: the bank that moved last in a sentence, then a row for each: its last move, its steps and its rate. All
//    steps are on one scale, so a rate that stands higher is higher.
//  - detailed: all rates over time in one picture, each bank with how far it is from its highest and its own calendar for
//    the next meeting, and how far each moved over the same time.
// Meeting dates and expected paths that older cards carried came from memory and are not drawn. A rate that rises is
// neither good nor bad, so nothing is green or red.

interface Scale {
  lo: number;
  hi: number;
  from: number;
  to: number;
}
const scaleOf = (banks: readonly CentralBank[]): Scale => {
  const all = banks.flatMap(stepsOf);
  const rates = all.map((s) => s.ratePct);
  const times = all.map((s) => parseDate(s.date).getTime());
  return { lo: Math.min(...rates), hi: Math.max(...rates), from: Math.min(...times), to: Math.max(...times) };
};

/** A rate holds until the day it changes, so its line goes in steps along real time. */
const StepPath: React.FC<{ bank: CentralBank; scale: Scale }> = ({ bank, scale }) => {
  const steps = stepsOf(bank);
  const x = (date: string) => (((parseDate(date).getTime() - scale.from) / (scale.to - scale.from || 1)) * 100).toFixed(2);
  const y = (rate: number) => (2 + (1 - (scale.hi > scale.lo ? (rate - scale.lo) / (scale.hi - scale.lo) : 0.5)) * 28).toFixed(2);
  const d = steps.map((s, i) => (i ? `H${x(s.date)}V${y(s.ratePct)}` : `M${x(s.date)} ${y(s.ratePct)}`)).join('');
  return (
    <svg aria-hidden="true" viewBox="0 0 100 32" preserveAspectRatio="none" className="block h-8 w-full overflow-visible">
      <path d={d} fill="none" stroke="var(--ds-ink)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
};

/** One bank on one line. Point at it and the sentence above says where it began. */
const BankRow: React.FC<{ bank: CentralBank; id: string; scale: Scale }> = ({ bank, id, scale }) => {
  const steps = stepsOf(bank);
  const words = steps.length > 1 ? `${bank.name}: ${ratePercent(steps[0].ratePct)} in ${monthText(steps[0].date)}, ${ratePercent(bank.ratePct)} now.` : bank.rateName ? `${bank.name}: ${bank.rateName}.` : undefined;
  const peek = usePeek(id, words);
  const inside = (
    <>
      <span className="min-w-0 text-start">
        <span className={cn('block', WIDGET_BODY)}>{bank.name}</span>
        <span className={cn('block', WIDGET_CAPTION)}>{lastMove(bank) || bank.rateName || (bank.asOf ? `rate of ${dayText(bank.asOf)}` : '')}</span>
      </span>
      <span aria-hidden="true">{steps.length > 1 ? <StepPath bank={bank} scale={scale} /> : null}</span>
      <span className={cn('text-end tabular-nums', WIDGET_VALUE)}>{ratePercent(bank.ratePct)}</span>
    </>
  );
  return peek.can ? (
    <button {...peek.button} className={cn(RADIUS_CONTROL, TRANSITION, 'can-hover:hover:bg-[var(--ds-hover)] can-hover:hover:shadow-[-6px_0_0_var(--ds-hover),6px_0_0_var(--ds-hover)]', FOCUS_RING, peek.dim && 'opacity-60')}>
      {inside}
      <span className="sr-only">. {words}</span>
    </button>
  ) : <div>{inside}</div>;
};

/** The month every line begins in, when they share one: what the lines cover. */
const linesFrom = (banks: CentralBank[]): string | null => {
  const from = new Set(banks.map(stepsOf).filter((s) => s.length > 1).map((s) => monthText(s[0].date)));
  return from.size === 1 ? `Lines since ${[...from][0]}` : null;
};
/** At the end of a line: its code, else its name while it is short. */
const shortName = (b: CentralBank): string => b.code ?? (b.name.length <= 12 ? b.name : b.name.split(/\s+/).filter((w) => /^[A-Z]/.test(w)).map((w) => w[0]).join(''));

export const CentralBankWatch: React.FC<{ data: CentralBankWatchArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [picked, setPicked] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const banks = useMemo(() => (data.banks ?? []).filter((b) => b?.name && Number.isFinite(b.ratePct)), [data.banks]);
  const together = useMemo(() => ratesTogether(banks.slice(0, 6)), [banks]);
  if (!banks.length && !data.missing?.length) return null;

  const title = data.title ?? 'Central bank rates';
  if (!data.stamp) return <UnsourcedCard title={title} about={banks.map((b) => b.name)} />;
  const missing = <MissingLine names={data.missing} what="No published rate was found for" className="mt-0.5" />;
  const say = banksSentence(banks);

  if (compact) {
    const scale = scaleOf(banks);
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <LinkGroup>
            <SurfaceTitle>{title}</SurfaceTitle>
            {say ? <PeekLine className={WIDGET_BODY}>{say}</PeekLine> : null}
            <Glance>
              <div className="mk-reads mt-1" data-wide={banks.length > 1 || undefined}>{banks.map((b, i) => <BankRow key={`${b.name}:${i}`} id={`${b.name}:${i}`} bank={b} scale={scale} />)}</div>
            </Glance>
          </LinkGroup>
          <StampLine stamp={data.stamp} more={[linesFrom(banks), linesFrom(banks) && banks.length > 1 ? 'one scale for all' : null]} className="mt-1" />
          {missing}
        </SurfaceBody>
      </Surface>
    );
  }

  const { dates, rows } = together;
  const color = (b: CentralBank): string | undefined => LINE_COLORS[rows.findIndex((r) => r.bank === b)];
  const lit = over ?? picked;
  const end = dates.length - 1;
  const reading = at !== null && at <= end ? at : null;
  const moved = rows.map((r) => ({ bank: r.bank, by: r.values[end] - r.values[0] })).sort((a, b) => b.by - a.by);
  return (
    <Surface
      header={<><SurfaceTitle>{title}</SurfaceTitle>{say ? <p className={cn('m-0 mt-0.5', WIDGET_BODY)}>{say}</p> : null}</>}
      footer={<><StampLine stamp={data.stamp} />{missing}</>}
    >
      <SurfaceBody className="flex flex-col gap-5">
        {dates.length > 2 ? (
          <TrailChart
            name={title} dates={dates} range="5Y" format={ratePercent} formatTick={(n) => `${n.toFixed(1)}%`} height={200} aspect={0.34} maxHeight={320}
            lines={rows.map((r, i) => ({ id: r.bank.name, name: shortName(r.bank), tag: ratePercent(r.values[reading ?? end]), color: LINE_COLORS[i], values: r.values, step: true, faint: Boolean(lit && lit !== r.bank.name) }))}
            words={(i, from) => (from === undefined ? timeLabel(dates[i], '1Y') : `${monthText(dates[from])} to ${monthText(dates[i])}`)}
            onRead={(s) => setAt(s.index)}
          />
        ) : null}
        <ul className="mk-banks m-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
          {banks.map((b, i) => {
            const line = color(b);
            const peak = fromPeak(b);
            const words = (
              <>
                <span className={cn('flex items-center gap-2', WIDGET_VALUE)}>{line ? <LineKey color={line} /> : null}{b.name}</span>
                <span className={cn('block', WIDGET_LABEL)}>{[lastMove(b), peak].filter(Boolean).join('. ') || b.rateName}</span>
              </>
            );
            return (
              <li key={`${b.name}-${i}`} className="py-2.5" onPointerEnter={(e) => e.pointerType !== 'touch' && line && setOver(b.name)} onPointerLeave={() => setOver(null)}>
                <div className="min-w-0">
                  {line && rows.length > 1 ? <button type="button" aria-pressed={picked === b.name} onClick={() => setPicked((p) => (p === b.name ? null : b.name))} className={cn('block w-full text-start', RADIUS_CONTROL, FOCUS_RING)}>{words}</button> : words}
                  <GlanceMeta items={[b.asOf ? `Rate of ${dayText(b.asOf)}` : null, b.calendarUrl ? <QuietLink key="calendar" href={b.calendarUrl} label={`Meeting dates of ${b.name}`}>Meeting dates</QuietLink> : null]} />
                  {b.summary ? <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>{`Assistant's note: ${b.summary}`}</p> : null}
                </div>
                <span className={cn('text-end tabular-nums', WIDGET_FIGURE)}>{ratePercent(b.ratePct)}</span>
              </li>
            );
          })}
        </ul>
        {moved.length > 1 && moved.some((m) => m.by) ? (
          <Part title={`Moved since ${monthText(dates[0])}`} aside="in points">
            <MoveRows rows={moved.map((m) => ({ id: m.bank.name, name: m.bank.name, value: m.by, plain: true, text: m.by ? formatSigned(m.by, 2) : 'none' }))} />
          </Part>
        ) : null}
        <NextSteps steps={[{ label: 'What they said last', icon: 'file-text', ask: `What did ${banks.slice(0, 3).map((b) => b.name).join(', ')} say about rates at the last meeting?` }, { label: 'US Treasury yields', icon: 'chart-line', ask: 'Show me the US Treasury yield curve' }]} />
      </SurfaceBody>
    </Surface>
  );
};
