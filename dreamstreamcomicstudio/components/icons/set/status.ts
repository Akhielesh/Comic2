import { dot, ring } from '../draw';
import type { IconSet } from '../types';

// Status: how something is going, and how people feel about it.

const RING = ring(12, 12, 9);
const BELL = 'M12 3.4a6 6 0 0 1 6 6v3.8l1.8 3.6H4.2L6 13.2V9.4a6 6 0 0 1 6-6z';
/** A seal: ten soft points round the ring. */
const SEAL = 'M12.0 2.6L14.5 4.4L17.5 4.4L18.5 7.3L20.9 9.1L20.0 12.0L20.9 14.9L18.5 16.7L17.5 19.6L14.5 19.6L12.0 21.4L9.5 19.6L6.5 19.6L5.5 16.7L3.1 14.9L4.0 12.0L3.1 9.1L5.5 7.3L6.5 4.4L9.5 4.4z';
const OCTAGON = 'M8.2 3h7.6L21 8.2v7.6L15.8 21H8.2L3 15.8V8.2z';

export const STATUS = {
  info: {
    line: `${RING}M12 11.2v5.4`,
    solid: dot(12, 7.8, 1.2),
    fill: RING
  },
  warning: {
    line: 'M10.4 4.2 2.8 17.6a1.8 1.8 0 0 0 1.6 2.8h15.2a1.8 1.8 0 0 0 1.6-2.8L13.6 4.2a1.8 1.8 0 0 0-3.2 0zM12 9.4v4.2',
    solid: dot(12, 16.8, 1.2),
    fill: 'M10.4 4.2 2.8 17.6a1.8 1.8 0 0 0 1.6 2.8h15.2a1.8 1.8 0 0 0 1.6-2.8L13.6 4.2a1.8 1.8 0 0 0-3.2 0z'
  },
  error: {
    line: `${OCTAGON}M12 7.6v5`,
    solid: dot(12, 16.2, 1.2),
    fill: OCTAGON
  },
  success: {
    line: `${RING}M7.8 12.4l3 3 5.6-6.2`,
    fill: RING
  },
  wrong: {
    line: `${RING}M8.8 8.8l6.4 6.4M15.2 8.8l-6.4 6.4`,
    fill: RING
  },
  question: {
    line: `${RING}M9.4 9.4a2.7 2.7 0 1 1 4.4 2.2c-1 .8-1.8 1.2-1.8 2.4`,
    solid: dot(12, 16.8, 1.15),
    fill: RING
  },
  verified: {
    line: `${SEAL}M8.4 12.4l2.5 2.5 4.7-5.2`,
    fill: SEAL
  },
  blocked: {
    line: `${RING}M5.8 5.8l12.4 12.4`,
    fill: RING
  },
  loading: {
    fill: RING,
    move: { as: 'spin', whole: true, line: 'M12 3a9 9 0 1 0 9 9' }
  },
  hourglass: {
    line: 'M5.8 3.2h12.4M5.8 20.8h12.4M7.4 3.2v3.4c0 2.6 4.6 3.6 4.6 5.4s-4.6 2.8-4.6 5.4v3.4M16.6 3.2v3.4c0 2.6-4.6 3.6-4.6 5.4s4.6 2.8 4.6 5.4v3.4',
    fill: 'M7.4 20.8c0-3 2-4 4.6-4s4.6 1 4.6 4z',
    move: { as: 'flip', whole: true }
  },
  offline: {
    line: 'M4 4l16 16M7.6 18.6h9a4 4 0 0 0 1.8-.4M20.4 15.8a4.2 4.2 0 0 0-3.4-5.4 5.6 5.6 0 0 0-7-4M7.4 8.2a5.6 5.6 0 0 0-.9 2.6 4 4 0 0 0 .3 7.8'
  },
  live: {
    line: 'M6.2 6.2a8.2 8.2 0 0 0 0 11.6M17.8 6.2a8.2 8.2 0 0 1 0 11.6M9 9a4.2 4.2 0 0 0 0 6M15 9a4.2 4.2 0 0 1 0 6',
    move: { as: 'pulse', solid: dot(12, 12, 1.7) }
  },
  bell: {
    move: { as: 'swing', whole: true, at: [12, 3.4], line: `${BELL}M9.8 20a2.4 2.4 0 0 0 4.4 0` },
    fill: BELL
  },
  'bell-off': {
    line: 'M4 4l16 16M7.4 7.2a6 6 0 0 0-1.4 3.2v2.8l-1.8 3.6h12.2M9.4 4a6 6 0 0 1 8.6 5.4v3.8l.6 1.2M9.8 20a2.4 2.4 0 0 0 4.4 0'
  },
  flag: {
    line: 'M5.4 21V3.8M5.4 4.6c4.6-2.4 8 2 13.2 0v9c-5.2 2-8.6-2.4-13.2 0',
    fill: 'M5.4 4.6c4.6-2.4 8 2 13.2 0v9c-5.2 2-8.6-2.4-13.2 0z'
  },
  'thumb-up': {
    line: 'M7.6 10.6v9.6M7.6 10.6l3.6-6.8a2 2 0 0 1 2.8 2.4l-.8 3.6h5a2 2 0 0 1 2 2.4l-1.2 6.4a2 2 0 0 1-2 1.6H5.6a2 2 0 0 1-2-2v-5.6a2 2 0 0 1 2-2z',
    fill: 'M7.6 10.6l3.6-6.8a2 2 0 0 1 2.8 2.4l-.8 3.6h5a2 2 0 0 1 2 2.4l-1.2 6.4a2 2 0 0 1-2 1.6H7.6z'
  },
  'thumb-down': {
    line: 'M7.6 13.4V3.8M7.6 13.4l3.6 6.8a2 2 0 0 0 2.8-2.4l-.8-3.6h5a2 2 0 0 0 2-2.4L19 5.4a2 2 0 0 0-2-1.6H5.6a2 2 0 0 0-2 2v5.6a2 2 0 0 0 2 2z',
    fill: 'M7.6 13.4l3.6 6.8a2 2 0 0 0 2.8-2.4l-.8-3.6h5a2 2 0 0 0 2-2.4L19 5.4a2 2 0 0 0-2-1.6H7.6z'
  },
  happy: {
    line: `${RING}M8 14.2c2 2.8 6 2.8 8 0`,
    solid: dot(8.8, 9.6, 1.25) + dot(15.2, 9.6, 1.25),
    fill: RING
  },
  neutral: {
    line: `${RING}M8.4 15h7.2`,
    solid: dot(8.8, 9.6, 1.25) + dot(15.2, 9.6, 1.25),
    fill: RING
  },
  sad: {
    line: `${RING}M8 16.2c2-2.6 6-2.6 8 0`,
    solid: dot(8.8, 9.6, 1.25) + dot(15.2, 9.6, 1.25),
    fill: RING
  },
  party: {
    line: 'M7.6 8.4 3.4 20.6l12.2-4.2c.2-3.8-4.4-8.2-8-8zM12.6 7.2c1.4-1 1.6-2.4.8-3.8M16.8 11.4c1-1.4 2.6-1.8 4.2-1',
    solid: dot(17.4, 5.8, 1.2) + dot(8.2, 4.2, 1.1) + dot(19.8, 15.4, 1.1),
    fill: 'M7.6 8.4 3.4 20.6l12.2-4.2c.2-3.8-4.4-8.2-8-8z'
  }
} satisfies IconSet;
