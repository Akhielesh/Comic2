// The yearly meteor showers worth going out for. Peak (as the Sun's longitude, year 2000), where the trails come from,
// the days they last and the rate under a perfect sky are the figures the International Meteor Organization gives in its
// yearly calendar. The date of the peak is worked out from the longitude, so it is right in any year.

export interface Shower {
  id: string;
  name: string;
  /** Where the Sun stands along its yearly path at the peak. */
  sun: number;
  ra: number;
  dec: number;
  /** Meteors an hour at the peak, with the source overhead under a perfectly dark sky. */
  zhr: number;
  /** First and last day, month and day. */
  from: string;
  to: string;
}

export const SHOWERS: readonly Shower[] = [
  { id: 'quadrantids', name: 'Quadrantids', sun: 283.15, ra: 230, dec: 49, zhr: 80, from: '12-28', to: '01-12' },
  { id: 'lyrids', name: 'Lyrids', sun: 32.32, ra: 271, dec: 34, zhr: 18, from: '04-14', to: '04-30' },
  { id: 'eta_aquariids', name: 'Eta Aquariids', sun: 45.5, ra: 338, dec: -1, zhr: 50, from: '04-19', to: '05-28' },
  { id: 'delta_aquariids', name: 'Southern Delta Aquariids', sun: 127, ra: 340, dec: -16, zhr: 25, from: '07-12', to: '08-23' },
  { id: 'perseids', name: 'Perseids', sun: 140, ra: 48, dec: 58, zhr: 100, from: '07-17', to: '08-24' },
  { id: 'orionids', name: 'Orionids', sun: 208, ra: 95, dec: 16, zhr: 20, from: '10-02', to: '11-07' },
  { id: 'leonids', name: 'Leonids', sun: 235.27, ra: 152, dec: 22, zhr: 10, from: '11-06', to: '11-30' },
  { id: 'geminids', name: 'Geminids', sun: 262.2, ra: 112, dec: 33, zhr: 150, from: '12-04', to: '12-20' },
  { id: 'ursids', name: 'Ursids', sun: 270.7, ra: 217, dec: 76, zhr: 10, from: '12-17', to: '12-26' }
];

export const showerNamed = (id: string): Shower | undefined => SHOWERS.find((s) => s.id === id);

/** Whether a day (YYYY-MM-DD) falls in its days, which may run over the new year. */
export const isOn = (s: Shower, day: string): boolean => {
  const md = day.slice(5);
  return s.from <= s.to ? md >= s.from && md <= s.to : md >= s.from || md <= s.to;
};
