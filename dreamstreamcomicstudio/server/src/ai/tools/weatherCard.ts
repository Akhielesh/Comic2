// The weather card of get_weather: the forecast, what stands beside it (weatherMore.ts), other places on the same card,
// and what the model needs to answer in a sentence. The words come from the same rules as the card's (shared/weather).

import type { WeatherArtifact, WeatherPlace, WeatherPlanId } from '../../../../apiTypes.js';
import { isDay } from '../../../../shared/trip/when.js';
import { againstUsual, daysInWords, decide, decideDay, feelsOf, type NameDay, type Say } from '../../../../shared/weather/reading.js';
import { bestHours, isPlan, type PlanHour } from '../../../../shared/weather/plans.js';
import { dayOf, momentOf } from '../../../../shared/weather/time.js';
import { formatClock, formatRain, formatTemp, formatWind } from '../../../../shared/weather/units.js';
import { getWeatherDetailed, type Reading } from './weather.js';
import { withMore, withWarnings } from './weatherMore.js';

/** Both units: the person reads one of them, and the model does not know which. */
const SAY: Say = { temp: (c) => `${formatTemp(c, 'C')}C (${formatTemp(c, 'F')}F)`, wind: (k) => formatWind(k, 'km/h'), rain: (m) => formatRain(m, 'mm'), hour: (h) => formatClock(h, 0, false) };
const MOST_PLACES = 4;

const dayName = (today: string): NameDay => {
  const format = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
  return (day) => (day === today ? 'today' : format.format(Date.parse(`${day}T12:00:00Z`)));
};

/** Hours with the moment each starts, for the sun and the moon. */
const withMoments = (w: Pick<WeatherArtifact, 'hourly' | 'tz' | 'coords'>): PlanHour[] => (w.hourly ?? []).map((h) => ({ ...h, ms: momentOf(h.time, w.tz, w.coords?.lng) }));

const planWords = (id: WeatherPlanId, w: WeatherArtifact, focus: string | undefined): string => {
  const all = withMoments(w);
  const onDay = focus ? all.filter((h) => dayOf(h.time) === focus) : [];
  const hours = onDay.length ? onDay : all.slice(0, 24);
  const { plan, windows, unknown, nearest } = bestHours(id, hours, w.coords);
  const limits = plan.limits.map((l) => l.words(SAY)).join(', ');
  const at = (i: number) => `${hours[i].time.slice(11, 16)} on ${dayOf(hours[i].time)}`;
  const found = windows.length
    ? `Good hours for ${plan.goal}: ${windows.slice(0, 4).map((x) => `${at(x.from)} for ${x.to - x.from} h`).join('; ')}`
    : nearest
      ? `No hour meets every limit for ${plan.goal}. The nearest is ${at(nearest.at)}: ${nearest.fails.map((l) => l.miss).join(', ')}`
      : `The forecast cannot say which hours suit ${plan.goal}`;
  return `${found}. Limits used: ${limits}.${unknown.length ? ` Not in the forecast: ${unknown.map((l) => l.words(SAY)).join(', ')}.` : ''}`;
};

const placeWords = (w: WeatherArtifact, focus: string | undefined): string[] => {
  const { current, daily, hourly = [] } = w;
  const today = hourly[0] ? dayOf(hourly[0].time) : (daily[0]?.date ?? '');
  const name = dayName(today);
  const feels = feelsOf(current);
  const said = decide(hourly, SAY);
  const asked = focus && focus !== today ? daily.find((d) => d.date === focus) : undefined;
  return [
    `${w.location} now: ${current.tempC}°C (${current.tempF}°F)${Math.abs(feels - current.tempC) >= 2 ? `, feels like ${SAY.temp(feels)}` : ''}, ${current.description}${current.windKph === undefined ? '' : `, wind ${current.windKph} km/h`}.`,
    ...(said ? [`Next 24 hours: ${[said.lead, said.advice].filter(Boolean).join(' ')}`] : []),
    ...(asked ? [`The day they asked about: ${[decideDay(asked, SAY, name).lead, decideDay(asked, SAY, name).advice].filter(Boolean).join(' ')}`] : []),
    ...(w.warnings?.length ? [`Official warnings: ${w.warnings.map((x) => `${x.title} (${x.severity}${x.until ? `, until ${x.until}` : ''}, ${x.source.name})`).join('; ')}. Say them first.`] : [])
  ];
};

export interface WeatherCard {
  artifact: WeatherArtifact;
  content: string;
  sources: { url: string; title: string }[];
}

/** Throws like getWeatherDetailed when the first place has no forecast; another place that has none is named in the words. */
export const weatherCard = async (location: string, asked: { also?: unknown; day?: unknown; plan?: unknown }, signal?: AbortSignal): Promise<WeatherCard> => {
  const names = (Array.isArray(asked.also) ? asked.also : [])
    .map((n) => String(n ?? '').trim())
    .filter((n, i, all) => n && n.toLowerCase() !== location.toLowerCase() && all.indexOf(n) === i)
    .slice(0, MOST_PLACES);
  const plan = isPlan(asked.plan) ? asked.plan : undefined;
  const [first, ...rest] = await Promise.all([getWeatherDetailed(location, signal), ...names.map((n) => getWeatherDetailed(n, signal).catch((): null => null))]);
  if (signal?.aborted) throw signal.reason ?? new Error('Stopped');

  const today = first.weather.hourly?.[0] ? dayOf(first.weather.hourly[0].time) : first.weather.daily[0]?.date;
  // A day that is over has no forecast, and a card is no archive.
  const focus = isDay(asked.day) && today && asked.day > today ? asked.day : undefined;
  const found = rest.filter((r): r is Reading => r !== null);
  const [main, ...others] = await Promise.all([withMore(first.weather, first.countryCode, focus), ...found.map((r) => withWarnings(r.weather, r.countryCode))]);
  const artifact: WeatherArtifact = {
    ...main,
    ...(others.length ? { others: others.map(({ location: name, coords, tz, current, hourly, daily, readAt, warnings }): WeatherPlace => ({ location: name, coords, tz, current, hourly, daily, readAt, warnings })) } : {}),
    ...(plan ? { plan } : {}),
    ...(focus ? { focus } : {})
  };

  const last = main.daily[main.daily.length - 1]?.date;
  const name = dayName(today ?? '');
  const { usual } = main;
  const compared = usual && !focus && main.daily[0] ? againstUsual(main.daily[1]?.maxC ?? main.daily[0].maxC, usual) : null;
  const missing = names.filter((_, i) => rest[i] === null);
  const content = [
    ...(main.readAt ? [`The weather service does not answer right now. This was read earlier, at ${main.readAt.slice(11, 16)} UTC: say so.`] : []),
    ...placeWords(main, focus),
    `Days: ${daysInWords(main.daily, SAY, name)}.`,
    ...(focus && last && focus > last
      ? [
          `${name(focus)} is past the forecast, which ends on ${name(last)}: say so.${usual ? ` Usual there in that week (${usual.years}, ${usual.source.name}): highs of ${SAY.temp(usual.highC.low)} to ${SAY.temp(usual.highC.high)}, rain on ${Math.round(usual.wet * 100)}% of days.` : ' What is usual then could not be read.'}`
        ]
      : usual
        ? [`Usual for the week (${usual.years}): high ${SAY.temp(usual.highC.mid)}${compared ? `; ${compared.way === 'same' ? 'it is close to that now' : `it is about ${Math.round(Math.abs(compared.gap))}°C ${compared.way} now`}` : ''}.`]
        : []),
    ...(plan ? [planWords(plan, main, focus)] : []),
    ...others.map((o) => placeWords(o, focus).join(' ')),
    ...(missing.length ? [`No forecast was found for ${missing.join(' and ')}: say so.`] : []),
    ...(main.warningsFrom && !main.warnings ? [main.warningsFrom.asked ? 'Official warnings could not be read just now.' : `Official warnings were not checked for this place; the card links ${main.warningsFrom.name}.`] : []),
    'A weather card with the hours, the days and the details is shown to the user. Answer what they asked in one or two sentences, in their unit, and do not list the days again.'
  ].join('\n');

  const sources = [
    { url: first.source.url, title: first.source.attribution },
    ...(usual ? [{ url: usual.source.url, title: `Past weather: ${usual.source.name}` }] : []),
    ...(main.warnings && main.warningsFrom ? [{ url: main.warningsFrom.url, title: `Warnings: ${main.warningsFrom.name}` }] : []),
    ...[first, ...found].flatMap((r) => (r.place ? [r.place] : []))
  ];
  return { artifact, content, sources: sources.filter((s, i) => sources.findIndex((x) => x.url === s.url) === i) };
};
