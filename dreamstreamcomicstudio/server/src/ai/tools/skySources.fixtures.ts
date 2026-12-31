// Answers in the shapes the sources document. The figures are made up, except that the orbit is one a station could
// have, so that the crossings can be held to a second program.
import type { SkyNight } from '../../../../shared/sky/types.js';

export const ORBIT_ROW = {
  OBJECT_NAME: 'ISS (ZARYA)', OBJECT_ID: '1998-067A', EPOCH: '2026-12-30T12:00:00.000000', MEAN_MOTION: 15.4957, ECCENTRICITY: 0.0004, INCLINATION: 51.6331, RA_OF_ASC_NODE: 62.5,
  ARG_OF_PERICENTER: 140.2, MEAN_ANOMALY: 219.9, EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', NORAD_CAT_ID: 25544, ELEMENT_SET_NO: 999, REV_AT_EPOCH: 54321, BSTAR: 0.00021, MEAN_MOTION_DOT: 0.00012, MEAN_MOTION_DDOT: 0
};

/** Three hours each, the way the service lists them since 2026. */
export const kpRows = (night: Pick<SkyNight, 'from'>, kps: readonly number[]): unknown[] =>
  kps.map((kp, i) => ({ time_tag: new Date(night.from + i * 3 * 3_600_000).toISOString().slice(0, 19), kp, observed: i < 2 ? 'observed' : 'predicted', noaa_scale: kp >= 5 ? `G${Math.floor(kp) - 4}` : null }));

/** Lights over every place north of 65, `chance` strong. */
export const lightsMap = (chance: number, at = '2026-12-30T22:15:00Z'): unknown => ({
  'Observation Time': '2026-12-30T21:30:00Z', 'Forecast Time': at, 'Data Format': '[Longitude, Latitude, Aurora]',
  coordinates: Array.from({ length: 360 }, (_, lng) => Array.from({ length: 181 }, (_, i) => [lng, i - 90, i - 90 >= 65 && i - 90 <= 75 ? chance : 0])).flat(), type: 'MultiPoint'
});

/** The weather service's own shape, an hour apart. */
export const cloudSeries = (from: number, cover: (hour: number) => number, hours = 60): unknown => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [-74, 40.71, 10] },
  properties: { meta: { updated_at: '2026-12-30T18:00:00Z' }, timeseries: Array.from({ length: hours }, (_, i) => ({ time: new Date(from + i * 3_600_000).toISOString(), data: { instant: { details: { cloud_area_fraction: cover(i), air_temperature: 3 } } } })) }
});
