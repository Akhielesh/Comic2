// What is chosen on a sky card and everything that follows from it. The place's own sky is worked out in the browser: a
// step to another night asks the worker, never a server.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SkyTonightArtifact } from '../../../../apiTypes';
import { bestOf, type Best, type Hour, hoursOf, type SiteId } from '../../../../shared/sky/judge';
import type { SkyNight } from '../../../../shared/sky/types';
import { clockFor, dayFor } from '../../../../shared/sky/when';
import { answerWords, type Clock, hourWords, nightName } from '../../../../shared/sky/words';
import { useNow } from '../../board/data/parts';
import { useWidgetView } from '../kit';
import { facingFor, nightsAway, openingHour, openingPick, tonightThere, within } from './model';
import { workOut } from './workOut';

const KEY = 'ds.sky.v1';
const QUARTER = 15 * 60_000;
const SITES: readonly SiteId[] = ['city', 'suburb', 'country'];
interface Kept { site: SiteId; mode: 'whole' | 'one' }
/** How dark it is where the person looks from, and which map they like. Kept in this browser, sent nowhere. */
export const readKept = (): Kept => {
  try {
    const k = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Partial<Kept> | null;
    return { site: SITES.find((s) => s === k?.site) ?? 'suburb', mode: k?.mode === 'one' ? 'one' : 'whole' };
  } catch {
    return { site: 'suburb', mode: 'whole' };
  }
};
const keep = (k: Kept): void => {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(k));
  } catch {
    // Private windows: the choice holds while the card is open.
  }
};

export interface SkyState {
  d: SkyTonightArtifact;
  night: SkyNight;
  date: string;
  /** The night that is asked for is still being worked out. */
  busy: boolean;
  failed: boolean;
  tonight: string;
  nightTitle: string;
  /** `at`: a moment to stand at, or null for the hour the card would choose. Left out, the hour stays. */
  setDate: (date: string, at?: number | null, pick?: string | null) => void;
  hours: Hour[];
  best: Best | null;
  at: number;
  setAt: (ms: number) => void;
  hour: Hour;
  hourSay: string;
  picked: string | null;
  pick: (id: string | null) => void;
  facing: number;
  setFacing: (az: number) => void;
  site: SiteId;
  mode: 'whole' | 'one';
  setKept: (next: Partial<Kept>) => void;
  clock: Clock;
  hourText: Clock;
  day: Clock;
  lead: string;
  now: number;
}

/** `fixed` stands the clock still, for a sample that was taken on a known evening. */
export const useSky = (d: SkyTonightArtifact, fixed?: number): SkyState => {
  const ticking = useNow().getTime();
  const now = fixed ?? ticking;
  const { place } = d;
  const key = `${place.lat},${place.lng},${d.night.date}`;
  const tonight = tonightThere(d.night, place, now);
  const [date, putDate] = useWidgetView(`sky-date-${key}`, d.night.date);
  const [nights, putNights] = useWidgetView<Record<string, SkyNight>>(`sky-nights-${key}`, {});
  const [failed, setFailed] = useState<string | null>(null);
  const ready = date === d.night.date ? d.night : nights[date];
  // The night before stays in the picture until the next one is there.
  const [last, setLast] = useState(d.night);
  const night = ready ?? last;
  useEffect(() => {
    if (ready) {
      setLast(ready);
      return undefined;
    }
    let live = true;
    setFailed(null);
    workOut({ place, date }).then(
      ({ night: made }) => live && putNights((all) => ({ ...all, [date]: made })),
      () => live && setFailed(date)
    );
    return () => {
      live = false;
    };
  }, [ready, date, place, putNights]);

  const [kept, putKept] = useWidgetView('sky-kept', readKept());
  const hours = useMemo(() => hoursOf(night, place, d.cloud), [night, place, d.cloud]);
  // In the middle of the night the best hour is one that is still to come. Looked at again every quarter of an hour.
  const since = now > night.from && now < night.to ? Math.floor(now / QUARTER) * QUARTER : undefined;
  const best = useMemo(() => bestOf(night, place, hours, since), [night, place, hours, since]);
  const own = night.date === d.night.date;
  // Hours after the start of the night, so the next night opens at the same hour.
  const [offset, putOffset] = useWidgetView<number | null>(`sky-hour-${key}`, null);
  const at = offset === null ? openingHour(night, best, now, own ? d.look : undefined) : within(night, night.from + offset);
  const [chosen, putPicked] = useWidgetView<string | null | undefined>(`sky-pick-${key}`, undefined);
  const first = useMemo(() => openingPick(d, night, at), [d, night]); // eslint-disable-line react-hooks/exhaustive-deps
  const picked = chosen === undefined ? first : chosen;
  const [turned, setFacing] = useWidgetView<number | null>(`sky-facing-${key}`, null);
  // What a date ahead is about, so its night opens turned to it.
  const [aim, setAim] = useWidgetView<string | null>(`sky-aim-${key}`, null);
  const facing = turned ?? (own && d.look ? d.look.az : d.focus === 'aurora' ? (place.lat < 0 ? 180 : 0) : Math.round(facingFor(night, place, aim ?? first, at) / 5) * 5);

  const locale = typeof navigator === 'undefined' ? undefined : navigator.language;
  const clock = useMemo(() => clockFor(place.tz, locale), [place.tz, locale]);
  const hourText = useMemo<Clock>(() => {
    const f = new Intl.DateTimeFormat(locale, { timeZone: place.tz, hour: 'numeric' });
    return (ms) => f.format(ms);
  }, [place.tz, locale]);
  const far = Math.abs(Date.parse(`${night.date}T12:00:00Z`) - now) > 300 * 24 * 3_600_000;
  const day = useMemo(() => dayFor(place.tz, locale, true), [place.tz, locale]);
  const near = useMemo(() => dayFor(place.tz, locale, false), [place.tz, locale]);
  // The person stands still while the hours pass: the sky turns, they do not.
  const setAt = useCallback((ms: number) => {
    setFacing(facing);
    putOffset(ms - night.from);
  }, [putOffset, setFacing, facing, night.from]);
  const hour = hours.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a));
  const setDate = useCallback((next: string, when?: number | null, pick?: string | null) => {
    putDate(next);
    // Midday there is about where a night begins, wherever the clock stands.
    if (when !== undefined) putOffset(when === null ? null : when - (d.night.from + nightsAway(d.night.date, next) * 24 * 3_600_000));
    if (pick !== undefined) {
      putPicked(pick);
      setAim(pick);
      setFacing(null);
    }
  }, [putDate, putOffset, putPicked, setAim, setFacing, d.night]);

  return {
    d, night, date, busy: !ready && failed !== date, failed: failed === date, tonight,
    nightTitle: nightName(date, tonight, far ? day : near),
    setDate, hours, best, at, setAt, hour,
    hourSay: hourWords(hour, night.moon.lit),
    picked, pick: putPicked, facing, setFacing,
    site: kept.site, mode: kept.mode,
    setKept: (next) => putKept((k) => {
      const all = { ...k, ...next };
      keep(all);
      return all;
    }),
    clock, hourText, day,
    lead: answerWords(own ? d : { ...d, focus: undefined }, night, hours, best, at, clock, day, own ? d.look : undefined),
    now
  };
};
