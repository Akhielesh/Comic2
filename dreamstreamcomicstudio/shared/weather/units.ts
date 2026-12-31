// Weather in the reader's own units, from the region of their language. Data is always Celsius, km/h and mm; only what is
// written changes.

export interface WeatherUnits {
  temp: 'C' | 'F';
  wind: 'km/h' | 'mph' | 'm/s';
  rain: 'mm' | 'in';
  /** "7 pm" or "19:00". */
  hour12: boolean;
}

/** The regions that read weather in Fahrenheit (CLDR), the same list as components/chat/trip/temperature.ts. */
const FAHRENHEIT = new Set(['US', 'BS', 'BZ', 'KY', 'PR', 'PW', 'GU', 'VI', 'AS', 'MP', 'FM', 'MH', 'LR']);
/** Road signs and forecasts in miles. */
const MILES = new Set(['US', 'GB', 'PR', 'GU', 'VI', 'AS', 'MP', 'LR']);
/** Forecasts there give wind in metres a second. */
const METRES_A_SECOND = new Set(['NO', 'SE', 'DK', 'FI', 'IS']);
const INCHES = new Set(['US', 'PR', 'GU', 'VI', 'AS', 'MP']);

export const unitsOf = (locale?: string): WeatherUnits => {
  let region = '';
  let hour12 = false;
  try {
    region = locale ? new Intl.Locale(locale).maximize().region ?? '' : '';
    const cycle = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hourCycle;
    hour12 = cycle === 'h12' || cycle === 'h11';
  } catch {
    // A language tag nobody knows: metric and 24 hours.
  }
  return {
    temp: FAHRENHEIT.has(region) ? 'F' : 'C',
    wind: MILES.has(region) ? 'mph' : METRES_A_SECOND.has(region) ? 'm/s' : 'km/h',
    rain: INCHES.has(region) ? 'in' : 'mm',
    hour12
  };
};

export const tempIn = (c: number, unit: 'C' | 'F'): number => (unit === 'F' ? c * 1.8 + 32 : c);
/** "18°". Never "-0°". */
export const formatTemp = (c: number, unit: 'C' | 'F'): string => {
  const whole = Math.round(tempIn(c, unit)) || 0;
  // A real minus sign: a hyphen is short, and lines break after it.
  return `${whole < 0 ? '\u2212' : ''}${Math.abs(whole)}°`;
};
/** The distance between two temperatures, in whole degrees of the unit. */
export const tempGap = (c: number, unit: 'C' | 'F'): number => Math.round(unit === 'F' ? c * 1.8 : c);

const WIND_PER_KPH = { 'km/h': 1, mph: 0.621371, 'm/s': 1 / 3.6 } as const;
export const windIn = (kph: number, unit: WeatherUnits['wind']): number => Math.round(kph * WIND_PER_KPH[unit]);
/** "22 km/h". */
export const formatWind = (kph: number, unit: WeatherUnits['wind']): string => `${windIn(kph, unit)} ${unit}`;

/** "1.2 mm", "0.05 in". A trace is said as less than the smallest step, never as zero. */
export const formatRain = (mm: number, unit: WeatherUnits['rain']): string => {
  if (mm <= 0) return `0 ${unit}`;
  if (unit === 'in') {
    const inches = mm / 25.4;
    return inches < 0.01 ? 'under 0.01 in' : `${inches.toFixed(inches < 1 ? 2 : 1)} in`;
  }
  return mm < 0.1 ? 'under 0.1 mm' : `${mm < 10 ? Number(mm.toFixed(1)) : Math.round(mm)} mm`;
};

/** "7 pm", "7:40 pm", "19:00". */
export const formatClock = (hour: number, minute: number, hour12: boolean): string => {
  const mm = String(minute).padStart(2, '0');
  if (!hour12) return `${String(hour).padStart(2, '0')}:${mm}`;
  const h = hour % 12 || 12;
  return `${h}${minute ? `:${mm}` : ''} ${hour < 12 ? 'am' : 'pm'}`;
};

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
/** Where the wind comes from, in words. */
export const fromWords = (degrees: number): string => POINTS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];

/** How the wind feels, by the Beaufort steps for land. */
export const windWords = (kph: number): string =>
  kph < 2 ? 'Calm' : kph < 12 ? 'Light air' : kph < 20 ? 'Gentle breeze' : kph < 29 ? 'Moderate breeze' : kph < 39 ? 'Fresh wind' : kph < 62 ? 'Strong wind' : kph < 89 ? 'Gale' : kph < 118 ? 'Storm' : 'Hurricane force';
