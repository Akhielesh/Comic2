// How the person counts. Every sum is made in miles and US gallons, as the official figures are; what is typed and what
// is shown goes through here: kilometres or miles, a litre or a gallon, and their own money.

export interface Units { km: boolean; litres: boolean; /** ISO code of the money. */ money: string }
export const US_UNITS: Units = { km: false, litres: false, money: 'USD' };

/** Miles on the road signs, litres at the pump. */
const MILES_AND_LITRES = new Set(['GB']);
const KM = 1.609344;
export const LITRES = 3.785411784;
const IMPERIAL = 1.20095;

export const unitsFor = (d: { outside?: string; place?: string; money?: string }): Units =>
  d.outside ? { km: !MILES_AND_LITRES.has(d.place ?? ''), litres: true, money: d.money ?? 'USD' } : US_UNITS;

const round = (n: number, digits = 0): number => Number(n.toFixed(digits));

// ------------------------------------------------------------- shown and typed ---

export const shownDistance = (miles: number, u: Units): number => (u.km ? miles * KM : miles);
export const typedDistance = (n: number, u: Units): number => (u.km ? n / KM : n);
/** A price for a gallon as the pump shows it here, and back. */
export const shownFuel = (perGallon: number, u: Units): number => (u.litres ? perGallon / LITRES : perGallon);
export const typedFuel = (n: number, u: Units): number => (u.litres ? n * LITRES : n);

/** What a fuel figure is called here. */
export const economyUnit = (u: Units): string => (!u.litres ? 'mpg' : u.km ? 'litres per 100 km' : 'mpg (UK gallons)');
export const powerUnit = (u: Units): string => (u.km ? 'kWh per 100 km' : 'kWh per 100 miles');
export const shownEconomy = (mpg: number, u: Units): number => (!u.litres ? mpg : u.km ? round((100 * LITRES) / (mpg * KM), 1) : round(mpg * IMPERIAL));
export const typedEconomy = (n: number, u: Units): number => (!u.litres ? n : u.km ? (100 * LITRES) / (n * KM) : n / IMPERIAL);
export const shownPower = (kwh: number, u: Units): number => (u.km ? round(kwh / KM, 1) : kwh);
export const typedPower = (n: number, u: Units): number => (u.km ? n * KM : n);

// ------------------------------------------------------------------- words ---

const formats = new Map<string, Intl.NumberFormat>();
const inMoney = (n: number, u: Units, digits: number): string => {
  const key = `${u.money} ${digits}`;
  let f = formats.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat('en-US', { style: 'currency', currency: u.money, minimumFractionDigits: digits, maximumFractionDigits: digits });
    } catch {
      f = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    }
    formats.set(key, f);
  }
  return f.format(n);
};
/** "$1,240". Whole units: the official figures are no finer than that. */
export const dollars = (n: number, u: Units = US_UNITS): string => inMoney(Math.round(n) || 0, u, 0);
/** "$3.19", "€1.72", and "¥171" where a whole unit is already small. */
export const unitPrice = (n: number, u: Units = US_UNITS): string => inMoney(n, u, n >= 20 ? 0 : 2);
export const milesWords = (miles: number, u: Units = US_UNITS): string => `${Math.round(shownDistance(miles, u)).toLocaleString('en-US')} ${u.km ? 'km' : 'miles'}`;
export const fuelPriceWords = (perGallon: number, u: Units = US_UNITS): string => `${unitPrice(shownFuel(perGallon, u), u)} a ${u.litres ? 'litre' : 'gallon'}`;
export const percent = (share: number): string => `${Math.round(share * 100)}%`;
