import { dot, place, ring } from '../draw';
import type { IconSet } from '../types';

// Weather: the parts of a forecast. The cloud is one shape in two places: low when it is alone, high when something
// falls from it.

const CLOUD = place('M6.6 18.8a4.4 4.4 0 0 1-.6-8.7 6 6 0 0 1 11.5-.9A4.8 4.8 0 0 1 16.6 18.8z', { scale: 0.95, x: 0.1 });
const CLOUD_HIGH = 'M7.4 14.5a4 4 0 0 1-.6-7.9 5.6 5.6 0 0 1 10.7-.7 4.4 4.4 0 0 1-.7 8.6z';
/** A smaller cloud with the sky showing over its left shoulder. */
const CLOUD_FRONT = 'M9.4 19.4a3.6 3.6 0 0 1-.4-7.2 5 5 0 0 1 9.4-.6 4 4 0 0 1-.6 7.8z';
const RAYS = 'M12 2.8v1.8M12 19.4v1.8M2.8 12h1.8M19.4 12h1.8M5.5 5.5l1.3 1.3M17.2 17.2l1.3 1.3M5.5 18.5l1.3-1.3M17.2 6.8l1.3-1.3';
const MOON = 'M14.4 3.6a8.8 8.8 0 1 0 6 11.4A7.4 7.4 0 0 1 14.4 3.6z';
const TUBE = 'M9.4 13.6V5.6a2.6 2.6 0 0 1 5.2 0v8a4.4 4.4 0 1 1-5.2 0z';
const DROP = 'M12 3.2c3.6 4.2 6.4 7.4 6.4 11.2a6.4 6.4 0 0 1-12.8 0C5.6 10.6 8.4 7.4 12 3.2z';

export const WEATHER = {
  sun: {
    line: ring(12, 12, 4.4),
    fill: ring(12, 12, 4.4),
    move: { as: 'spin', line: RAYS }
  },
  moon: {
    line: MOON,
    fill: MOON
  },
  sunrise: {
    line: 'M7 17.2a5 5 0 0 1 10 0M3 20.8h18M4 17.2h.4M19.6 17.2h.4M6 11.4l.6.6M18 11.4l-.6.6M12 9V3M9.4 5.4 12 2.8l2.6 2.6',
    fill: 'M7 17.2a5 5 0 0 1 10 0z'
  },
  sunset: {
    line: 'M7 17.2a5 5 0 0 1 10 0M3 20.8h18M4 17.2h.4M19.6 17.2h.4M6 11.4l.6.6M18 11.4l-.6.6M12 2.8v6M9.4 6.4 12 9l2.6-2.6',
    fill: 'M7 17.2a5 5 0 0 1 10 0z'
  },
  cloud: {
    line: CLOUD,
    fill: CLOUD
  },
  'cloud-sun': {
    line: `${CLOUD_FRONT}M6.2 10.4a4.4 4.4 0 0 1 7-4M9.4 2.6v.8M3.6 5.6l.6.6M2.4 11h.8M14.8 3.8l-.5.6`,
    fill: CLOUD_FRONT
  },
  'cloud-moon': {
    line: `${CLOUD_FRONT}M4.8 10.8A5.4 5.4 0 0 1 9.4 3a4.6 4.6 0 0 0 4.8 4`,
    fill: CLOUD_FRONT
  },
  fog: {
    line: CLOUD_HIGH,
    fill: CLOUD_HIGH,
    move: { as: 'drift', line: 'M4.4 17.6h10M17.6 17.6h2M6.6 20.8h1.6M11.4 20.8h7.4' }
  },
  drizzle: {
    line: CLOUD_HIGH,
    fill: CLOUD_HIGH,
    move: { as: 'fall', line: 'M8.4 17.4v1M12 19.4v1M15.6 17.4v1' }
  },
  rain: {
    line: CLOUD_HIGH,
    fill: CLOUD_HIGH,
    move: { as: 'fall', line: 'M8.6 17.2l-.9 2.6M12.6 17.2l-1.2 3.6M16.6 17.2l-.9 2.6' }
  },
  downpour: {
    line: CLOUD_HIGH,
    fill: CLOUD_HIGH,
    move: { as: 'fall', line: 'M7.4 17l-1.3 3.8M10.8 17l-1.3 3.8M14.2 17l-1.3 3.8M17.6 17l-1.3 3.8' }
  },
  sleet: {
    line: CLOUD_HIGH,
    fill: CLOUD_HIGH,
    move: { as: 'fall', line: 'M8.8 17.2l-1.1 3.2M16.4 17.2l-1.1 3.2', solid: dot(12.2, 17.8, 1.1) + dot(11.4, 20.8, 1.1) }
  },
  snow: {
    line: CLOUD_HIGH,
    fill: CLOUD_HIGH,
    move: { as: 'fall', solid: dot(8.4, 17.6, 1.2) + dot(12, 20.4, 1.2) + dot(15.6, 17.6, 1.2) }
  },
  hail: {
    line: CLOUD_HIGH,
    fill: CLOUD_HIGH,
    move: { as: 'fall', line: ring(8.4, 18.8, 1.3) + ring(15.8, 18.8, 1.3), solid: dot(12.1, 17.2, 0.9) + dot(12.1, 20.8, 0.9) }
  },
  thunder: {
    line: 'M8.4 14.4h-1a4 4 0 0 1-.6-7.9 5.6 5.6 0 0 1 10.7-.7 4.4 4.4 0 0 1-.7 8.6h-.6',
    fill: CLOUD_HIGH,
    move: { as: 'flash', line: 'M13 11l-2.8 4.6h3.8L11.2 21' }
  },
  snowflake: {
    line: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.6 4.2 12 6.6l2.4-2.4M9.6 19.8l2.4-2.4 2.4 2.4M4 10.9l3.3-.9-.9-3.3M20 13.1l-3.3.9.9 3.3M4 13.1l3.3.9-.9 3.3M20 10.9l-3.3-.9.9-3.3'
  },
  wind: {
    move: { as: 'drift', line: 'M3 9h10.4a2.8 2.8 0 1 0-2.6-3.8M3 13h15a2.8 2.8 0 1 1-2.6 3.8M3 17h7.4a2 2 0 1 1-1.8 2.8' }
  },
  tornado: {
    line: 'M4 4.4h16M5.6 8.4h12.8',
    move: { as: 'drift', line: 'M8.4 12.4h8M10.6 16.4h4M11.6 20.4h1.4' }
  },
  temperature: {
    line: `${TUBE}M12 9.4v5.4`,
    solid: dot(12, 17.2, 1.9),
    fill: TUBE
  },
  hot: {
    line: 'M6.4 13.6V5.6a2.6 2.6 0 0 1 5.2 0v8a4.4 4.4 0 1 1-5.2 0zM9 9.4v5.4M15.6 5.4a3.4 3.4 0 0 1 0 6.4M16 2.8v-.2M19.8 4.6l.4-.4M21 8.6h.4M19.8 12.6l.4.4',
    solid: dot(9, 17.2, 1.9),
    fill: 'M6.4 13.6V5.6a2.6 2.6 0 0 1 5.2 0v8a4.4 4.4 0 1 1-5.2 0z'
  },
  humidity: {
    line: `${DROP}M10 13.2v.2M14 16.6v.2M14.2 12.2l-4.4 5.4`,
    fill: DROP
  },
  water: {
    line: `${DROP}M9 14.8a3 3 0 0 0 2.6 2.8`,
    fill: DROP
  },
  waves: {
    move: { as: 'drift', line: 'M3 7.4q2.25-2.6 4.5 0t4.5 0 4.5 0 4.5 0M3 12.4q2.25-2.6 4.5 0t4.5 0 4.5 0 4.5 0M3 17.4q2.25-2.6 4.5 0t4.5 0 4.5 0 4.5 0' }
  },
  umbrella: {
    line: 'M3.4 12.6a8.6 8.6 0 0 1 17.2 0zM12 4V2.8M12 12.6v6a2.2 2.2 0 0 0 4.4 0',
    fill: 'M3.4 12.6a8.6 8.6 0 0 1 17.2 0z'
  },
  uv: {
    line: `${ring(12, 10, 3.6)}M12 2.8v.8M12 16.4v.8M4.8 10h.8M18.4 10h.8M6.9 4.9l.6.6M16.5 4.9l.6-.6M6.9 15.1l.6-.6M17.1 15.1l-.6-.6M4 20.8h3.4M10.4 20.8h3.2M16.6 20.8H20`,
    fill: ring(12, 10, 3.6)
  },
  pressure: {
    line: `${ring(12, 12, 9)}M6.6 12a5.4 5.4 0 0 1 10.8 0M9.4 17h5.2`,
    solid: dot(12, 12.6, 1.3),
    fill: ring(12, 12, 9),
    move: { as: 'swing', line: 'M12 12.6l2.6-3.4', at: [12, 12.6] }
  },
  'air-quality': {
    move: { as: 'drift', line: 'M3 10.4h9.8a2.8 2.8 0 1 0-2.6-3.8M3 14.4h12.4a2.8 2.8 0 1 1-2.6 3.8' },
    solid: dot(18.2, 5.6, 1.1) + dot(20.2, 9.6, 1.1) + dot(5.6, 6, 1.1) + dot(6.4, 18.6, 1.1) + dot(20, 14.6, 1.1)
  },
  rainbow: {
    line: 'M3 17.6a9 9 0 0 1 18 0M6.6 17.6a5.4 5.4 0 0 1 10.8 0M10.2 17.6a1.8 1.8 0 0 1 3.6 0',
    fill: 'M3 17.6a9 9 0 0 1 18 0h-3.6a5.4 5.4 0 0 0-10.8 0z'
  }
} satisfies IconSet;
