// The cars on a card as the question they came from, for the card's own next question: another year, another version, one
// more. A VIN is cut to the part that says what the car is before it leaves the page, and is never put in the list.
import type { CarItem } from '../../../../apiTypes';
import { carKey, readCar } from '../../../../shared/cars/names';
import { findVin, readVin } from '../../../../shared/cars/vin';

export const carArgs = (c: CarItem): Record<string, unknown> => ({
  ...(c.make ? { make: c.make } : {}),
  model: c.model,
  ...(c.yearOurs ? {} : { year: c.year }),
  ...(c.version ? { version: c.version } : {}),
  // The version was picked by hand when the car's own key was made with its number.
  ...(c.use && carKey({ ...c, version: c.use.id }) === c.id ? { version_id: c.use.id } : {}),
  ...(c.years.length > 9 ? { all_years: true } : {}),
  ...(c.fromVin ? { from_vin: true } : {})
});
export const carArgsWith = (cars: readonly CarItem[], id: string, change: Record<string, unknown>): Record<string, unknown>[] =>
  cars.map((c) => (c.id === id ? Object.fromEntries(Object.entries({ ...carArgs(c), ...change }).filter(([, v]) => v !== undefined)) : carArgs(c)));

/** What was typed to add a car: the front of a VIN, the words, or why it cannot be read. A VIN with a mistake in it goes nowhere. */
export const readAdded = (raw: string): { vin: string } | { car: string } | { why: string } | null => {
  const text = raw.trim().replace(/\s+/g, ' ');
  const meant = findVin(text);
  if (meant) {
    const read = readVin(meant.vin);
    return read.ok === false ? { why: read.why } : { vin: read.front };
  }
  if (text.length < 2) return null;
  return readCar(text) ? { car: text.slice(0, 80) } : { why: 'Give the make, the model and the year.' };
};
