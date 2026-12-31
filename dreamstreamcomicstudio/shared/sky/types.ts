// What the sky card is made of. Angles are degrees, moments are milliseconds since 1970, places among the stars are of
// the date itself. Everything here is worked out by night.ts and ahead.ts from the place and the date; only cloud, the
// northern lights and the space station come from somewhere else.

export interface SkyPlace {
  label: string;
  lat: number;
  lng: number;
  /** IANA name. Every time on the card is said in it. */
  tz: string;
}

export type PlanetId = 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn' | 'uranus' | 'neptune';
export type BodyId = 'moon' | PlanetId;

/** Where a body is among the stars, at even steps from the start of the night. Right ascension runs on past 360. */
export interface SkyTrack {
  /** Hours between two places. */
  step: number;
  ra: number[];
  dec: number[];
}

/** What a small telescope makes of a planet. */
export interface SkyDisc {
  /** How wide it looks, in seconds of arc. The Moon is some 1,850 wide. */
  size: number;
  lit: number;
  /** It stands east of the Sun, so it is an evening light, lit from the west. */
  east: boolean;
  /** Saturn: how far the rings are open, in degrees; below zero their south side is turned to us. */
  ring?: number;
  /** Jupiter: its four large moons, hour by hour from the start of the night, as distances east of its middle in half widths of its disc. */
  moons?: { name: string; east: number[] }[];
}

export interface SkyBody {
  id: BodyId;
  name: string;
  /** Brightness: smaller is brighter. */
  mag: number;
  /** What it takes to see it from a dark place. */
  need: 'eye' | 'binoculars' | 'telescope';
  /** The constellation it stands in. */
  con: string;
  track: SkyTrack;
  /** The planets the eye finds. A card from before it was worked out has none. */
  disc?: SkyDisc;
  /** The first rise and the first set between the start and the end of the night. */
  rise?: number;
  set?: number;
}

export type MoonPhaseName = 'new' | 'waxing_crescent' | 'first_quarter' | 'waxing_gibbous' | 'full' | 'waning_gibbous' | 'last_quarter' | 'waning_crescent';

export interface SkyMoon extends SkyBody {
  id: 'moon';
  /** The lit part of the disc, 0 to 1. */
  lit: number;
  phase: MoonPhaseName;
  waxing: boolean;
  /** How far the Moon drops for somebody on the ground, against the middle of the Earth. */
  parallax: number;
}

/** dark: it gets fully dark. never_dark: the Sun sets but dusk meets dawn. sun_up: it never sets. sun_down: it never rises. */
export type NightKind = 'dark' | 'never_dark' | 'sun_up' | 'sun_down';

export interface SkyShowerTonight {
  id: string;
  /** Where the trails seem to come from. */
  ra: number;
  dec: number;
  peak: number;
  /** This is the night of the peak. */
  best: boolean;
}

export interface SkyNight {
  /** The day whose evening begins this night, in the place's own calendar. */
  date: string;
  /** From the Sun's highest point on that day to its highest point on the next. */
  from: number;
  to: number;
  kind: NightKind;
  sun: SkyTrack;
  sunset?: number;
  sunrise?: number;
  /** Bright planets and the brightest stars come out: the Sun is 6 degrees down. */
  dusk?: number;
  dawn?: number;
  /** No sunlight left at all: the Sun is 18 degrees down. */
  darkFrom?: number;
  darkTo?: number;
  /** The deepest moment of the night. */
  lowest: { at: number; alt: number };
  moon: SkyMoon;
  bodies: SkyBody[];
  showers: SkyShowerTonight[];
}

export type AheadKind = 'new_moon' | 'full_moon' | 'lunar_eclipse' | 'solar_eclipse' | 'shower' | 'pair';

export interface SkyAhead {
  id: string;
  kind: AheadKind;
  at: number;
  /** The night to turn the card to. Not there for something that happens by day. */
  night?: string;
  /** How much of the disc is covered at most, 0 to 1. */
  covered?: number;
  how?: 'total' | 'partial' | 'annular';
  from?: number;
  to?: number;
  /** How high the Moon or the Sun stands at the middle of it. */
  alt?: number;
  shower?: string;
  /** Meteors an hour at best from this place, under a perfectly dark sky. */
  rate?: number;
  /** The lit part of the Moon on that night, which decides how many are seen. */
  moonLit?: number;
  pair?: [BodyId, BodyId];
  apart?: number;
}

/** Cloud over the place, as the weather service has it: the moment and the part of the sky covered, 0 to 100. */
export interface SkyCloud {
  points: [at: number, cover: number][];
  checkedAt: string;
}

/** The scale of storms around the Earth, 0 to 9, for spans of three hours. */
export interface SkyAurora {
  points: [at: number, kp: number][];
  /** What the lights model gives for this very place now, 0 to 100, when it was asked. */
  now?: { chance: number; at: number };
  checkedAt: string;
}

export interface SkyPassPoint {
  at: number;
  alt: number;
  az: number;
}
/** One visible crossing of the space station: it is lit by the Sun and the sky below it is dark enough. */
export interface SkyPass {
  path: SkyPassPoint[];
  top: SkyPassPoint;
  /** It goes out before it sets, because it flies into the Earth's shadow. */
  fades?: boolean;
}
export interface SkyStation {
  passes: SkyPass[];
  /** The orbit these passes are worked out from was measured then. */
  orbitAt: string;
  /** Passes are only given up to here: an old orbit drifts. */
  until: number;
  checkedAt: string;
}

export type SkySource = 'cloud' | 'aurora' | 'station';
/** ok: it answered. missed: it did not. off: not asked, for the reason given. */
export interface SkyCheck {
  source: SkySource;
  state: 'ok' | 'missed' | 'off';
  why?: string;
}

export interface SkyLook {
  /** The way the person is facing, degrees from north through east. */
  az: number;
  at: number;
}

export interface SkyTonightData {
  place: SkyPlace;
  /** The first night, worked out already so the card draws at once. */
  night: SkyNight;
  ahead: SkyAhead[];
  cloud?: SkyCloud;
  aurora?: SkyAurora;
  station?: SkyStation;
  checks: SkyCheck[];
  /** The person asked about something in one direction. */
  look?: SkyLook;
  /** The body the question was about. */
  focus?: string;
  checkedAt: string;
  density?: 'compact' | 'detailed';
}
