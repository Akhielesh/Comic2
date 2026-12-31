// The sky in plain words: where to look, how high with a hand held out, until when. The card and the chat's own tool say
// the same thing, because both ask here. Every figure in a sentence comes from judge.ts and night.ts.
import { bodySpot, HOUR_MS, type Spot, sunSpot, wrap360 } from './frame.js';
import { type Best, darkHours, type Hour, type Light, lightsAt, type Lights, lightsOf, nightCloud, type View, viewOf } from './judge.js';
import { showerNamed } from './showers.js';
import type { BodyId, MoonPhaseName, SkyAhead, SkyBody, SkyDisc, SkyLook, SkyNight, SkyPass, SkyPlace, SkySource, SkyTonightData } from './types.js';
import { plusDays } from './when.js';

export type Clock = (ms: number) => string;

const WAYS = ['north', 'north east', 'east', 'south east', 'south', 'south west', 'west', 'north west'] as const;
export const wayName = (az: number): string => WAYS[Math.round(wrap360(az) / 45) % 8];

/** How high, measured with a fist at arm's length, which covers about ten degrees. */
export const heightWords = (alt: number): string => {
  if (alt < 2) return 'right on the horizon';
  if (alt < 7) return 'about three fingers above the horizon';
  if (alt < 14.5) return 'about a fist above the horizon';
  if (alt < 24) return 'about two fists above the horizon';
  if (alt < 34) return 'about three fists above the horizon';
  if (alt < 57) return 'about halfway up the sky';
  if (alt < 76) return 'high up';
  return 'almost straight overhead';
};

/** "low in the south west, about a fist above the horizon" */
export const lookWords = (s: Spot): string => {
  if (s.alt < 0) return 'below the horizon';
  if (s.alt >= 76) return heightWords(s.alt);
  if (s.alt < 2) return `${heightWords(s.alt)} in the ${wayName(s.az)}`;
  if (s.alt >= 57) return `high up in the ${wayName(s.az)}`;
  return `${s.alt < 14.5 ? 'low ' : ''}in the ${wayName(s.az)}, ${heightWords(s.alt)}`;
};
/** Shorter, for a row: "low in the south west". */
export const lookShort = (s: Spot): string => (s.alt < 0 ? 'below the horizon' : s.alt >= 76 ? 'almost overhead' : `${s.alt < 14.5 ? 'low in the ' : s.alt >= 57 ? 'high in the ' : ''}${wayName(s.az)}`);

export const PHASE_WORDS: Readonly<Record<MoonPhaseName, string>> = {
  new: 'New Moon', waxing_crescent: 'Growing crescent', first_quarter: 'First quarter', waxing_gibbous: 'Growing, more than half',
  full: 'Full Moon', waning_gibbous: 'Shrinking, more than half', last_quarter: 'Last quarter', waning_crescent: 'Shrinking crescent'
};
const MOON_SHORT: Readonly<Record<MoonPhaseName, string>> = { new: 'new', waxing_crescent: 'growing', first_quarter: 'first quarter', waxing_gibbous: 'growing', full: 'full', waning_gibbous: 'shrinking', last_quarter: 'last quarter', waning_crescent: 'shrinking' };
/** "46% lit, last quarter" */
export const moonShort = (m: Pick<SkyNight['moon'], 'lit' | 'phase'>): string => `${percent(m.lit * 100)} lit, ${MOON_SHORT[m.phase]}`;
const BODY_NAMES: Readonly<Record<BodyId, string>> = { moon: 'the Moon', mercury: 'Mercury', venus: 'Venus', mars: 'Mars', jupiter: 'Jupiter', saturn: 'Saturn', uranus: 'Uranus', neptune: 'Neptune' };
export const bodyName = (id: BodyId): string => BODY_NAMES[id];
export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
export const listed = (names: readonly string[], and = 'and'): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${and} ${names[names.length - 1]}`);
export const percent = (n: number): string => `${Math.round(n)}%`;

/** How bright, against what people know. */
export const brightWords = (mag: number): string => {
  if (mag < -8) return 'by far the brightest thing at night';
  if (mag < -3) return 'brighter than any star';
  if (mag < -1.5) return 'as bright as the brightest stars, or brighter';
  if (mag < 0.6) return 'as bright as the brightest stars';
  if (mag < 2) return 'one of the brighter lights in the sky';
  if (mag < 4) return 'fainter than most stars people know';
  if (mag < 6) return 'at the edge of what the eye finds';
  return 'too faint for the eye';
};
export const TELLING: Readonly<Record<BodyId, string>> = {
  moon: 'The Moon', mercury: 'A small steady light, never far from where the Sun is', venus: 'Steady and white, the brightest light after the Moon', mars: 'Steady, with a colour between orange and red',
  jupiter: 'Steady and cream white', saturn: 'Steady and pale yellow', uranus: 'A faint blue green point. Binoculars and a chart find it', neptune: 'Too faint for the eye. It takes a telescope and a chart'
};

/** What help shows of it, short. The close drawing says more (discWords). */
export const HELPED: Readonly<Partial<Record<BodyId, string>>> = { jupiter: 'Binoculars show up to four of its moons.', saturn: 'A small telescope shows the rings.' };

/** Where the moons of Jupiter stand at an hour of the night, counted from its start. */
export const moonsAt = (disc: SkyDisc, hour: number): { name: string; east: number }[] =>
  (disc.moons ?? []).flatMap((m) => {
    const i = Math.min(m.east.length - 1, Math.max(0, Math.floor(hour)));
    const j = Math.min(m.east.length - 1, i + 1);
    return m.east.length ? [{ name: m.name, east: m.east[i] + (m.east[j] - m.east[i]) * Math.min(1, Math.max(0, hour - i)) }] : [];
  });

const shapeWords = (lit: number): string => (lit < 0.4 ? 'a thin crescent, like a young Moon' : lit < 0.6 ? 'a small half Moon' : lit < 0.93 ? 'a small Moon that is more than half lit' : 'almost a full disc');
/** What binoculars or a small telescope make of a planet. */
export const discWords = (id: BodyId, disc: SkyDisc, hour: number): string => {
  if (id === 'jupiter') {
    const hidden = moonsAt(disc, hour).filter((m) => Math.abs(m.east) < 1).map((m) => m.name);
    return `Binoculars held still show its large moons as dots in a line.${hidden.length ? ` ${listed(hidden)} ${hidden.length > 1 ? 'are' : 'is'} in front of it or behind it now.` : ' They move from hour to hour.'}`;
  }
  if (id === 'saturn') {
    const open = Math.abs(disc.ring ?? 0);
    return `${open < 2 ? 'The rings are seen edge on now, as a thin line or not at all' : open < 10 ? 'The rings are open only a little now' : open < 20 ? 'The rings are half open now' : 'The rings are wide open now'}. It takes a telescope to see them.`;
  }
  if (id === 'mars') return 'A telescope shows a small orange disc, and dark marks on it when the air is steady.';
  return `A small telescope shows ${shapeWords(disc.lit)}.`;
};
/** The enlargement that makes it as wide as the Moon, which is some 1,865 seconds of arc across on the average. */
export const enlargeWords = (disc: SkyDisc): string => {
  const times = 1865 / disc.size;
  return `Enlarged about ${times < 95 ? Math.round(times / 5) * 5 : Math.round(times / 10) * 10} times the planet looks as wide as the Moon does to the bare eye.`;
};

/** "until it sets at 19:40", "until dawn". */
const ENDS: Readonly<Record<View['ends'], (at: string) => string>> = {
  sets: (at) => `until it sets at ${at}`,
  dawn: (at) => `until dawn, around ${at}`,
  low: (at) => `until ${at}, when it gets too low`,
  moon: (at) => `until ${at}, when moonlight hides it`
};
const endWords = (v: View, clock: Clock): string => ENDS[v.ends](clock(v.to));

/** Where to look for one body at the hour on the slider, or when to come back for it. */
export const bodyLine = (night: SkyNight, place: SkyPlace, body: SkyBody, at: number, clock: Clock, view: View | null = viewOf(night, place, body)): string => {
  const s = bodySpot(night, place, body, at);
  if (!view) {
    if (night.kind === 'sun_up') return s.alt > 0 ? `${capital(lookWords(s))}, but lost in daylight.` : 'Below the horizon.';
    if (body.id === 'moon' && night.moon.lit <= 0.01) return 'New Moon: it stands beside the Sun and cannot be seen.';
    return body.need !== 'eye' ? 'Not high enough in a dark sky tonight.' : body.rise === undefined && s.alt < 0 ? 'Stays below the horizon tonight.' : 'Too close to the Sun to be seen tonight.';
  }
  if (at >= view.from && at <= view.to) return `${capital(lookWords(s))}, ${endWords(view, clock)}.`;
  if (at < view.from) return `${view.starts === 'rises' ? 'Rises in' : 'Comes out with the dark in'} the ${wayName(bodySpot(night, place, body, view.from).az)} at ${clock(view.from)}.`;
  return view.ends === 'sets' ? `Set at ${clock(view.to)}.` : view.ends === 'dawn' ? `Lost in the dawn since ${clock(view.to)}.` : `Too ${view.ends === 'low' ? 'low' : 'faint'} since ${clock(view.to)}.`;
};
/** The hours it can be seen, short: "18:10 to 23:50". */
export const viewHours = (v: View, clock: Clock): string => `${clock(v.from)} to ${clock(v.to)}`;

export const darkLine = (night: SkyNight, clock: Clock): string => {
  if (night.kind === 'sun_up') return 'The Sun does not set tonight, so no stars come out.';
  if (night.kind === 'never_dark') return night.lowest.alt > -6 ? `It stays bright all night. The darkest moment is ${clock(night.lowest.at)}.` : `It never gets fully dark tonight. The sky is darkest around ${clock(night.lowest.at)}.`;
  const [a, b] = [night.darkFrom, night.darkTo];
  if (a === undefined || b === undefined) return `The Sun does not rise, but it never gets fully dark. The sky is darkest around ${clock(night.lowest.at)}.`;
  return `${night.kind === 'sun_down' ? 'The Sun does not rise here. ' : ''}Really dark from ${clock(a)} to ${clock(b)}.`;
};

/** The planets a person can see without help, brightest part of the evening first. */
export const planetsUp = (night: SkyNight, place: SkyPlace): { body: SkyBody; view: View }[] =>
  night.bodies.filter((b) => b.need === 'eye').flatMap((body) => {
    const view = viewOf(night, place, body);
    return view && view.to - view.from >= HOUR_MS / 3 ? [{ body, view }] : [];
  }).sort((a, b) => a.view.from - b.view.from || a.body.mag - b.body.mag);

export const cloudWords = (cover: number | null): string => (cover === null ? 'no cloud forecast' : cover < 20 ? 'clear' : cover < 45 ? 'mostly clear' : cover < 75 ? 'broken cloud' : 'cloudy');

/** The one sentence that matters: when to go out, and for what. */
export const leadWords = (night: SkyNight, place: SkyPlace, best: Best | null, hours: readonly Hour[], clock: Clock): string => {
  if (night.kind === 'sun_up') return darkLine(night, clock);
  const up = planetsUp(night, place);
  const during = best ? up.filter((p) => p.view.from <= best.at + HOUR_MS * 0.75 && p.view.to >= best.at + HOUR_MS / 4) : [];
  const shower = night.showers.find((s) => s.best);
  const cover = nightCloud(hours);
  if (!best) return cover !== null && cover > 85 ? 'Cloud covers the whole night, so there is little to see.' : darkLine(night, clock);
  const what = [...during.map((p) => p.body.name), ...(shower ? [`the ${showerNamed(shower.id)?.name ?? 'meteor shower'}`] : [])];
  const see = what.length ? `, with ${listed(what)} up` : '';
  if (best.spoiled === 'cloud') return `Mostly cloudy tonight. The best chance is around ${clock(best.at)}${see}.`;
  const start = `The best hour is ${clock(best.at)} to ${clock(best.at + HOUR_MS)}${see}`;
  if (best.spoiled === 'twilight') return `${start}. It never gets fully dark.`;
  if (best.spoiled === 'moon') return `${start}. Moonlight hides the faint stars.`;
  return `${start}.`;
};

/** What the Moon does to the night. */
export const moonLine = (night: SkyNight, hours: readonly Hour[], clock: Clock): string => {
  const dark = darkHours(hours);
  const up = dark.filter((h) => h.moon > 0);
  const lit = percent(night.moon.lit * 100);
  if (night.moon.lit < 0.02) return 'New Moon, so no moonlight at all.';
  if (!dark.length) return `${lit} lit.`;
  if (!up.length) return `${lit} lit, but it is not up while it is dark.`;
  if (up.length === dark.length) return night.moon.lit < 0.25 ? `${lit} lit and up all night. Too thin to spoil much.` : `${lit} lit and up all night, so only the brighter stars show.`;
  const first = up[0].at === dark[0].at;
  return first ? `${lit} lit. It sets at ${clock(night.moon.set ?? up[up.length - 1].at)}, and the sky is darkest after that.` : `${lit} lit. It rises at ${clock(night.moon.rise ?? up[0].at)}, so the hours before are the darkest.`;
};

export const cloudLine = (hours: readonly Hour[], clock: Clock): string => {
  const cover = nightCloud(hours);
  if (cover === null) return 'No cloud forecast for this night.';
  const dark = darkHours(hours).filter((h) => h.cloud !== null);
  const [low, high] = [Math.min(...dark.map((h) => h.cloud ?? 0)), Math.max(...dark.map((h) => h.cloud ?? 0))];
  if (high - low < 35) return `${capital(cloudWords(cover))} all night, about ${percent(cover)} of the sky covered.`;
  const clearest = dark.reduce((a, b) => ((b.cloud ?? 100) < (a.cloud ?? 100) ? b : a));
  return `${capital(cloudWords(cover))} on the whole. Clearest around ${clock(clearest.at)}, ${percent(clearest.cloud ?? 0)} covered.`;
};

/** What stands in the way of a good night, in one sentence. `missed`: the forecast was asked for and did not come. */
export const spoilWords = (night: SkyNight, hours: readonly Hour[], clock: Clock, missed = false): string => {
  if (night.kind === 'sun_up') return 'The Sun stays up, so nothing else shows.';
  const cover = nightCloud(hours);
  const cloud = cover === null ? (missed ? 'The cloud forecast could not be read' : 'There is no cloud forecast for this night') : cover < 20 ? 'The sky is clear' : cover < 45 ? 'Cloud is thin' : cover < 75 ? 'Cloud comes and goes' : 'Cloud hides most of the sky';
  const dark = darkHours(hours);
  const up = dark.filter((h) => h.moon > 0);
  const bright = night.moon.lit >= 0.25;
  const moon = night.kind === 'never_dark' ? 'twilight lasts all night' : !up.length || !bright ? 'moonlight is no trouble' : up.length === dark.length ? 'moonlight hides the faint stars all night' : up[0].at === dark[0].at ? `the Moon is gone after ${clock(night.moon.set ?? up[up.length - 1].at)}` : `the Moon stays down until ${clock(night.moon.rise ?? up[0].at)}`;
  return `${cloud}, and ${moon}.`;
};
/** The lights in two or three words, for a list. */
export const lightsShort = (l: Lights): string => ({ good: 'Good chance', chance: 'A chance', unlikely: 'Not likely', too_far: 'Too far away', not_dark: 'Nights too bright', no_forecast: 'No forecast' })[l.verdict];

export const lightsName = (lat: number): string => (lat < 0 ? 'southern lights' : 'northern lights');
const STORM = (kp: number): string => (kp < 5 ? 'quiet to unsettled' : kp < 6 ? 'a minor storm' : kp < 7 ? 'a moderate storm' : kp < 8 ? 'a strong storm' : kp < 9 ? 'a severe storm' : 'an extreme storm');
export const lightsLine = (l: Lights, lat: number, clock: Clock): string => {
  const kp = (n: number) => (Math.round(n * 10) / 10).toString();
  // Three hours share one figure, so the minutes would say more than is known.
  const about = l.at === undefined ? '' : clock(Math.round(l.at / (HOUR_MS / 2)) * (HOUR_MS / 2));
  if (l.verdict === 'too_far' || l.need === null) return `Too far from the pole for the ${lightsName(lat)}.`;
  if (l.verdict === 'not_dark') return `The nights are too bright now to see the ${lightsName(lat)}.`;
  const need = l.need < 5 ? `Kp ${l.need} of 9` : `${STORM(l.need)} (Kp ${l.need} of 9)`;
  if (l.verdict === 'no_forecast' || l.most === undefined || l.at === undefined) return `No forecast for this night. From here it takes ${need}.`;
  if (l.verdict === 'good') return `Good chance in the ${lat < 0 ? 'south' : 'north'} if the sky is clear. The forecast peaks at Kp ${kp(l.most)} of 9 around ${about}, and ${l.need === 0 ? 'here any activity can show' : `Kp ${l.need} is enough here`}.`;
  if (l.verdict === 'chance') return `A chance, low in the ${lat < 0 ? 'south' : 'north'}. The forecast peaks at Kp ${kp(l.most)} of 9 around ${about}, just about what it takes here.`;
  return `Not likely. From here it takes ${need}, and the forecast peaks at Kp ${kp(l.most)}.`;
};

export const passLine = (p: SkyPass, clock: Clock): string => {
  const [a, b] = [p.path[0], p.path[p.path.length - 1]];
  const gone = `${p.fades ? 'then it fades out' : 'gone'} in the ${wayName(b.az)} at ${clock(b.at)}.`;
  // Out of the Earth's shadow it can appear at its highest already.
  if (p.top.at - a.at < 25_000) return `Appears ${lookWords(p.top)}, at ${clock(a.at)}, ${gone}`;
  return `Appears in the ${wayName(a.az)} at ${clock(a.at)}, ${lookWords(p.top)} at ${clock(p.top.at)}, ${gone}`;
};
export const minutesOf = (p: SkyPass): number => Math.max(1, Math.round((p.path[p.path.length - 1].at - p.path[0].at) / 60_000));

export const aheadTitle = (a: SkyAhead): string => {
  switch (a.kind) {
    case 'new_moon': return 'New Moon, the darkest nights';
    case 'full_moon': return 'Full Moon';
    case 'lunar_eclipse': return a.how === 'total' ? 'Total eclipse of the Moon' : 'Partial eclipse of the Moon';
    case 'solar_eclipse': return a.how === 'total' ? 'Total eclipse of the Sun' : a.how === 'annular' ? 'Ring eclipse of the Sun' : 'Partial eclipse of the Sun';
    case 'shower': return `${showerNamed(a.shower ?? '')?.name ?? 'Meteor shower'}`;
    case 'pair': return a.pair ? `${capital(bodyName(a.pair[0]))} beside ${bodyName(a.pair[1])}` : 'Two planets close together';
  }
};
export const aheadLine = (a: SkyAhead, clock: Clock): string => {
  const covered = a.covered === undefined ? '' : a.covered >= 0.995 ? 'all of it' : `${percent(a.covered * 100)} of it`;
  switch (a.kind) {
    case 'new_moon': return 'No moonlight for a few nights around it.';
    case 'full_moon': return 'Bright all night, and the faint stars are gone.';
    case 'lunar_eclipse': return `In the Earth's shadow from ${clock(a.from ?? a.at)} to ${clock(a.to ?? a.at)}, ${covered} at ${clock(a.at)}.${(a.alt ?? 0) < 0 ? ' The Moon is down here at the middle of it.' : ''}`;
    case 'solar_eclipse': return `${capital(covered)} is covered at ${clock(a.at)}${(a.alt ?? 1) < 0 ? ', when the Sun is down here' : ''}. Never look without eclipse glasses.`;
    case 'shower': return `Up to ${a.rate} meteors an hour from a really dark place.${(a.moonLit ?? 0) > 0.6 ? ' Moonlight will hide most of them.' : (a.moonLit ?? 1) < 0.25 ? ' Hardly any moonlight.' : ''}`;
    case 'pair': return `${(a.apart ?? 0) < 1 ? 'Less than a finger apart' : (a.apart ?? 0) < 2.6 ? 'About a finger apart' : 'About three fingers apart'} at ${clock(a.at)}.`;
  }
};

/** A night by its name. `tonight` is the night the clock there is in: after midnight that is still yesterday's date. */
export const nightName = (date: string, tonight: string, day: (ms: number) => string): string =>
  date === tonight ? 'Tonight' : date === plusDays(tonight, 1) ? 'Tomorrow night' : date === plusDays(tonight, -1) ? 'Last night' : day(Date.parse(`${date}T12:00:00Z`));

/** How the sky is at one hour: "Really dark, no Moon, 35% cloud". */
export const hourWords = (h: Pick<Hour, 'sun' | 'moon' | 'cloud'>, lit: number): string => {
  const light = h.sun > -0.8 ? 'Daylight' : h.sun > -6 ? 'Dusk or dawn, only the brightest lights show' : h.sun > -12 ? 'Twilight, the bright stars are out' : h.sun > -18 ? 'Nearly dark' : 'Really dark';
  const moon = h.sun > -6 ? '' : h.moon > 0 && lit > 0.02 ? (lit > 0.35 ? ', moonlight' : ', a thin Moon') : ', no moonlight';
  return `${light}${moon}${h.cloud === null ? '' : `, ${percent(h.cloud)} cloud`}`;
};

// --- "What is that bright thing in the west?" -----------------------------------------------------------------------

const nameOf = (l: Light): string => (l.kind === 'star' ? `the star ${l.name}` : l.name);
/** One answer in one or two sentences, with the runner up when it is nearly as bright. */
export const brightAnswer = (night: SkyNight, place: SkyPlace, az: number, at: number, clock: Clock, passes: readonly SkyPass[] = []): { words: string; lights: Light[] } => {
  const all = lightsAt(night, place, az, at, passes);
  // Nobody asks what the Moon is, so it comes last: it is named in case the light is not a point.
  const moon = all.find((l) => l.kind === 'moon');
  const points = all.filter((l) => l.kind !== 'moon');
  const lights = moon ? [...points, moon] : points;
  const [first, second] = points;
  const way = wayName(az);
  if (!first && moon) return { words: `At ${clock(at)} the only bright thing there is the Moon, ${lookWords(moon.spot)}.`, lights };
  if (!first && sunSpot(night, place, at).alt > -4) return { words: `At ${clock(at)} it is too light in ${place.label} for stars, and no bright planet stands in the ${way}. A light there is most likely a plane.`, lights };
  if (!first) return { words: `At ${clock(at)} no planet or bright star stands in the ${way} from ${place.label}. A light that moves or blinks is most likely a plane.`, lights };
  const more = first.kind === 'station' ? ' It crosses the sky in a few minutes, without blinking.' : second && second.mag < 1 && second.mag - first.mag < 2.5 ? ` ${capital(nameOf(second))} is there too, ${lookWords(second.spot)}.` : moon ? ` If it is more than a point of light, it is the Moon, ${lookWords(moon.spot)}.` : '';
  return { words: `At ${clock(at)} that is most likely ${nameOf(first)}, ${lookWords(first.spot)}.${more}`, lights };
};

// --- The first sentence of the card ---------------------------------------------------------------------------------

type Told = Pick<SkyTonightData, 'place' | 'ahead' | 'aurora' | 'station' | 'checks' | 'focus'>;
/** The answer to what was asked, or the best hour when nothing in particular was. */
export const answerWords = (d: Told, night: SkyNight, hours: readonly Hour[], best: Best | null, at: number, clock: Clock, day: Clock, look?: SkyLook): string => {
  const { place, focus } = d;
  if (look) return brightAnswer(night, place, look.az, look.at, clock, d.station?.passes).words;
  const missed = (source: SkySource): boolean => d.checks.some((c) => c.source === source && c.state === 'missed');
  if (focus === 'eclipse') {
    const next = d.ahead.find((a) => a.kind === 'lunar_eclipse' || a.kind === 'solar_eclipse');
    if (!next) return `No eclipse can be seen from ${place.label} in the next six years.`;
    const title = aheadTitle(next);
    return `Next from ${place.label}: ${title.charAt(0).toLowerCase()}${title.slice(1)} on ${day(next.at)}. ${aheadLine(next, clock)}`;
  }
  if (focus === 'aurora') {
    const words = lightsLine(lightsOf(d.aurora, night, place), place.lat, clock);
    return missed('aurora') ? words.replace('No forecast for this night.', 'The forecast could not be read just now.') : words;
  }
  if (focus === 'station') {
    if (missed('station')) return 'The orbit of the space station could not be read just now, so its crossings are not known.';
    if (!d.station) return d.checks.find((c) => c.source === 'station')?.why ?? 'Crossings of the space station are not known for this night.';
    const tonight = d.station.passes.find((p) => p.top.at >= night.from && p.top.at < night.to);
    const next = tonight ?? d.station.passes.find((p) => p.top.at >= night.to);
    return next ? `${tonight ? 'The space station crosses tonight. ' : `No crossing to see this night. The next one is on ${day(next.top.at)}. `}${passLine(next, clock)}` : `The space station does not cross in the dark here before ${day(d.station.until)}.`;
  }
  if (focus === 'meteors') {
    const on = night.showers[0];
    const next = d.ahead.find((a) => a.kind === 'shower' && a.at > night.from);
    if (on) return `The ${showerNamed(on.id)?.name ?? 'meteors'} are ${on.best ? 'at their best this night' : `active, with the peak on ${day(on.peak)}`}. ${best ? `Best looked for from ${clock(best.at)}.` : ''}`.trim();
    return next ? `No large shower is active. Next: the ${aheadTitle(next)} on ${day(next.at)}. ${aheadLine(next, clock)}` : 'No large meteor shower is active.';
  }
  const body = focus === 'moon' ? night.moon : night.bodies.find((b) => b.id === focus);
  return body ? `${capital(bodyName(body.id))}: ${bodyLine(night, place, body, at, clock).replace(/^[A-Z]/, (c) => c.toLowerCase())}` : leadWords(night, place, best, hours, clock);
};
