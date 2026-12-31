import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BoardingPassArtifact, BoardingPassEndpoint, BoardingPassStatus } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { encodeQr, qrPath } from '../../../live/monitor/qr';
import { Button, announce } from '../../ds';
import { Icon } from '../../icons';
import { TONE_TEXT, WIDGET_BODY, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_MEASURE, WIDGET_VALUE } from '../studioDesign';
import { useAskChat } from '../trip/askChat';
import { FlightLine } from './flight/FlightLine';
import { cityOf, endOf, spanWords, MINUTE } from './flight/model';
import { FactList, Glance, GlanceMeta, Surface, SurfaceBody, SurfaceTitle, useCompact, type GlanceFact } from './kit';
import { useNow } from './liveWords';
import { GateView } from './pass/GateView';
import { dropPass, loadPass, preparePass, savePass } from './pass/keepPass';
import { clockIn, clockSaid, compareCode, readPassCode, timesOf, whenSaid } from './pass/model';
import { WordButton } from './road/WordButton';
import { useShareText } from './road/useShareText';

// A boarding pass (docs/design/widgets.md).
//  - A glance: when it boards, the gate, the seat and the group, large, and one press for the gate.
//  - The full card: the same, the flight on a line, the airline's own pass as a picture kept in this browser, the booking
//    code, and what else is known.
//  - At the gate: the whole screen, black on white, with the airline's code as large as it goes.
// The figures are the ones somebody wrote in the chat, not a live reading, and the card says so. A booking code as a QR
// code is only that: the scanner at the gate reads the code the airline made. Nothing on this card is sent anywhere.

const STATUS: Record<BoardingPassStatus, { words: string; ink: string }> = {
  'on-time': { words: 'on time', ink: TONE_TEXT.success },
  boarding: { words: 'boarding', ink: TONE_TEXT.success },
  delayed: { words: 'delayed', ink: TONE_TEXT.warning },
  cancelled: { words: 'cancelled', ink: TONE_TEXT.danger },
  departed: { words: 'departed', ink: TONE_TEXT.neutral }
};

/** The QR tile's side in CSS pixels (h-16 / w-16). */
const QR_TILE_PX = 64;

/**
 * Words as a QR code, encoded and drawn on this device with the same dependency-free encoder as the baby monitor's
 * share link (live/monitor/qr.ts): the code never leaves the page for an online QR service. Black on a white tile with
 * the standard 4-module quiet zone in both themes, and a whole number of pixels per module when the code fits (even,
 * sharp squares scan best from a screen). Text longer than the encoder holds draws no QR: the words are beside it anyway.
 */
export const PassQr: React.FC<{ text: string }> = ({ text }) => {
  const qr = useMemo(() => {
    try {
      return encodeQr(text);
    } catch {
      return null;
    }
  }, [text]);
  if (!qr) return null;
  const n = qr.size + 8;
  const perModule = Math.floor(QR_TILE_PX / n);
  const px = perModule >= 2 ? perModule * n : QR_TILE_PX;
  return (
    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded bg-white ring-1 ring-[var(--ds-hairline)]">
      <svg viewBox={`0 0 ${n} ${n}`} width={px} height={px} role="img" aria-label={`QR code for ${text}`} shapeRendering="crispEdges" data-version={qr.version}>
        <rect width={n} height={n} fill="#fff" />
        <path d={qrPath(qr, 4)} fill="#000" />
      </svg>
    </div>
  );
};

/** The figures somebody is asked for, across the whole width. */
const Figures: React.FC<{ facts: readonly (readonly [string, string | undefined])[] }> = ({ facts }) => {
  const known = facts.filter((f): f is readonly [string, string] => Boolean(f[1]));
  if (!known.length) return null;
  return (
    <dl className="pass-figures m-0">
      {known.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className={WIDGET_LABEL}>{label}</dt>
          {/* A time stays on one line ("9:40 PM"); longer words wrap. */}
          <dd className={cn('m-0', value.length > 7 ? WIDGET_VALUE : WIDGET_FIGURE, value.length <= 8 && 'w-max')}>{value}</dd>
        </div>
      ))}
    </dl>
  );
};

/** A place of the pass as an end of the line: its clock, and its moment when the zone is known. */
const lineEnd = (p: BoardingPassEndpoint, at: number | null) => {
  const clock = clockIn(p.time);
  return endOf({ code: p.code, ...(p.city ? { city: p.city } : {}), ...(at !== null ? { tz: p.tz, scheduled: new Date(at).toISOString() } : clock ? { scheduled: `2000-01-01T${clock}` } : {}) });
};

export const BoardingPass: React.FC<{ data: BoardingPassArtifact }> = ({ data }) => {
  const compact = useCompact();
  const now = useNow(30_000);
  const { ask, said: asked } = useAskChat();
  const { share, said: shared } = useShareText();
  const [gate, setGate] = useState(false);
  const [picture, setPicture] = useState<string | null>(null);
  const [code, setCode] = useState<string | undefined>();
  const [trouble, setTrouble] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const key = `${data.flightNumber}-${data.from?.date ?? ''}`.toLowerCase().replace(/[^a-z0-9-]/g, '');

  const show = (blob: Blob | null) => setPicture((was) => {
    if (was) URL.revokeObjectURL(was);
    return blob ? URL.createObjectURL(blob) : null;
  });
  useEffect(() => {
    let over = false;
    void loadPass(key).then((blob) => !over && blob && show(blob));
    return () => {
      over = true;
      show(null);
    };
  }, [key]);

  if (!data.from?.code && !data.to?.code && !data.flightNumber) return null;

  const from = data.from ?? { code: '' };
  const to = data.to ?? { code: '' };
  const times = timesOf(data);
  const status = data.status ? STATUS[data.status] : undefined;
  const over = data.status === 'cancelled' || data.status === 'departed';
  const when = over ? '' : whenSaid(data, times, now);
  const facts = [['Boards', data.boardingTime ? clockSaid(data.boardingTime) : undefined], ['Leaves', data.boardingTime ? undefined : from.time ? clockSaid(from.time) : undefined], ['Gate', data.gate], ['Seat', data.seat], ['Group', data.boardingGroup]] as const;
  const missing = [data.gate ? '' : 'gate', data.seat ? '' : 'seat', data.boardingTime ? '' : 'boarding time'].filter(Boolean);
  const nothing = missing.length === 3;
  const hold = over || (nothing && !picture) ? null : <Button size="sm" variant="outline" onClick={() => setGate(true)}><Icon name="boarding-pass" size={16} />Show at the gate</Button>;
  const view = <GateView d={data} picture={picture} open={gate} onOpenChange={setGate} />;
  const line = (
    <p className={cn('m-0', WIDGET_LABEL)}>
      {status ? <span className={status.ink}>{status.words.charAt(0).toUpperCase() + status.words.slice(1)}</span> : null}
      {[when.charAt(0).toUpperCase() + when.slice(1), data.statusNote].filter(Boolean).map((w, i) => `${status || i ? '. ' : ''}${w}`).join('')}
      {status || when || data.statusNote ? '.' : ''}
    </p>
  );

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <SurfaceTitle>{`${data.flightNumber} to ${cityOf(to)}`}</SurfaceTitle>
            {line}
            <div className={cn('mt-2', over && 'opacity-55')}><Figures facts={facts} /></div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <GlanceMeta items={[from.terminal ? `Terminal ${from.terminal}` : null, data.gate ? 'gates change, check the screens' : `${from.terminal ? 't' : 'T'}he airport screens show the gate`]} />
              {hold}
            </div>
            {view}
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const add = async (chosen: File | undefined) => {
    if (!chosen) return;
    setBusy(true);
    setTrouble(null);
    try {
      const kept = await preparePass(chosen);
      show(kept.picture);
      setCode(kept.code);
      await savePass(key, kept.picture);
      announce('Picture kept in this browser');
    } catch {
      setTrouble('This picture could not be opened or kept. A screenshot of the pass works best.');
    } finally {
      setBusy(false);
    }
  };
  const remove = () => {
    show(null);
    setCode(undefined);
    void dropPass(key);
    announce('Picture removed');
  };
  const read = code ? readPassCode(code) : null;
  const check = read ? compareCode(read, data) : null;
  const more: GlanceFact[] = (
    [['Passenger', data.passenger], ['Fare', data.fareClass], ['Baggage', data.baggage], ['Aircraft', data.aircraft], ['Flight time', data.durationMin ? spanWords(data.durationMin * MINUTE) : undefined], ['Terminal', from.terminal]] as const
  ).flatMap(([label, value]) => (value ? [{ label, value }] : []));
  const [dep, arr] = [lineEnd(from, times.leaves), lineEnd(to, times.lands)];
  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <div className="grid min-w-0 gap-5">
            <header className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <div className="min-w-0">
                <SurfaceTitle>{`${[data.airline, data.flightNumber].filter(Boolean).join(' ')}, ${cityOf(from)} to ${cityOf(to)}`}</SurfaceTitle>
                {line}
              </div>
              {hold}
            </header>
            {nothing ? null : <div className={cn(over && 'opacity-55')}><Figures facts={facts} /></div>}
            <FlightLine dep={dep} arr={arr} share={data.status === 'departed' ? null : 0} cancelled={data.status === 'cancelled'} />
            {missing.length && !over ? <p className={cn('m-0 -mt-3', WIDGET_LABEL)}>{`Not known yet: ${missing.join(', ')}.`}</p> : null}
            <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-x-8 gap-y-5">
              <section className="min-w-0">
                <h4 className={cn('m-0 mb-1', WIDGET_VALUE)}>Your airline's pass</h4>
                {picture ? (
                  <>
                    <button type="button" onClick={() => setGate(true)} aria-label="Show your airline's pass at the gate" className="block max-w-full rounded-[var(--ds-radius-control)] bg-white p-2 ring-1 ring-[var(--ds-hairline)]"><img src={picture} alt="" className="block max-h-40 max-w-full overflow-hidden object-contain" /></button>
                    {check ? <p role="status" className={cn('m-0 mt-1.5', WIDGET_LABEL_SIZE, check.right ? TONE_TEXT.success : TONE_TEXT.warning)}>{check.words}</p> : null}
                    <p className={cn('m-0 mt-1.5 flex flex-wrap items-center gap-x-3', WIDGET_LABEL)}>Kept in this browser only.<WordButton onClick={remove}>Remove it</WordButton></p>
                  </>
                ) : (
                  <>
                    <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)}>The scanner at the gate reads the code your airline made. Add a picture of it and it opens large from here, also without a network.</p>
                    <Button size="sm" variant="outline" className="mt-2" loading={busy} onClick={() => file.current?.click()}><Icon name="image" size={16} />Add a picture of the pass</Button>
                    <p className={cn('m-0 mt-1.5', WIDGET_LABEL)}>It stays in this browser and is not sent anywhere. Cut to the code, it shows larger.</p>
                  </>
                )}
                {trouble ? <p role="alert" className={cn('m-0 mt-1.5', WIDGET_LABEL_SIZE, TONE_TEXT.danger)}>{trouble}</p> : null}
                <input ref={file} type="file" accept="image/*" tabIndex={-1} aria-hidden="true" className="hidden" onChange={(e) => { void add(e.target.files?.[0]); e.target.value = ''; }} />
              </section>
              {data.confirmation ? (
                <section className="min-w-0">
                  <h4 className={cn('m-0 mb-1', WIDGET_VALUE)}>Booking code</h4>
                  <div className="flex min-w-0 items-center gap-3.5">
                    <PassQr text={data.confirmation} />
                    <div className="min-w-0">
                      <p className={cn('m-0 select-all break-all', WIDGET_FIGURE)}>{data.confirmation}</p>
                      <WordButton onClick={() => void share(data.confirmation!)}>Copy it</WordButton>
                    </div>
                  </div>
                  <p className={cn('m-0 mt-1.5', WIDGET_LABEL, WIDGET_MEASURE)}>For check-in and for the airline's desk. This square is the booking code, not a boarding pass.</p>
                </section>
              ) : null}
            </div>
            {more.length ? <FactList facts={more} /> : null}
            {data.notes?.length ? (
              <section className="min-w-0">
                <h4 className={cn('m-0 mb-1', WIDGET_VALUE)}>Good to know</h4>
                <ul className={cn('m-0 list-disc space-y-1 ps-5', WIDGET_BODY, WIDGET_MEASURE)}>{data.notes.slice(0, 6).map((n) => <li key={n}>{n}</li>)}</ul>
              </section>
            ) : null}
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <p className={cn('m-0', WIDGET_LABEL)}>As written in this chat, not a live reading. The airport screens have the last word on gates and times.</p>
              <Button size="sm" variant="outline" onClick={() => ask(`What is the live status of flight ${data.flightNumber}?`)}><Icon name="plane" size={16} />Check it live</Button>
            </div>
            {asked || shared ? <p role="status" className={cn('m-0 -mt-3', WIDGET_LABEL)}>{asked ?? shared}</p> : null}
          </div>
          {view}
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
