// Temperatures in the reader's own unit. The board keeps degrees Celsius; only what is written changes.
import { useWidgetView } from '../artifacts/kit/viewState';

export type TempUnit = 'C' | 'F';

/** The places that read weather in Fahrenheit (CLDR), by region of the reader's language. */
const FAHRENHEIT = new Set(['US', 'BS', 'BZ', 'KY', 'PR', 'PW', 'GU', 'VI', 'AS', 'MP', 'FM', 'MH', 'LR']);

export const localeUnit = (locale: string | undefined = typeof navigator === 'undefined' ? undefined : navigator.language): TempUnit => {
  try {
    return locale && FAHRENHEIT.has(new Intl.Locale(locale).maximize().region ?? '') ? 'F' : 'C';
  } catch {
    return 'C';
  }
};

/** One choice for the whole board: the slider, the comparison and the weather read the same unit. */
export const useTempUnit = (): [TempUnit, (unit: TempUnit) => void] => useWidgetView<TempUnit>('trip.temperature', localeUnit());

export const inUnit = (c: number, unit: TempUnit): number => (unit === 'F' ? c * 1.8 + 32 : c);
/** A difference between two temperatures (no 32). */
export const gapIn = (c: number, unit: TempUnit): number => (unit === 'F' ? c * 1.8 : c);

/** "21°". The unit letter is said once, by the switch beside it. */
export const degrees = (c: number, unit: TempUnit): string => `${Math.round(inUnit(c, unit))}°`;
/** "14 to 21°", or "21°" when both round to the same. */
export const degreeRange = (low: number, high: number, unit: TempUnit): string => {
  const [a, b] = [Math.round(inUnit(low, unit)), Math.round(inUnit(high, unit))];
  return a === b ? `${a}°` : `${a} to ${b}°`;
};
/** For a screen reader: "21 degrees". */
export const degreeWords = (c: number, unit: TempUnit): string => {
  const n = Math.round(inUnit(c, unit));
  return `${n} ${Math.abs(n) === 1 ? 'degree' : 'degrees'}`;
};
