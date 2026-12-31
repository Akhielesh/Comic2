import { box, dot, ring } from '../draw';
import type { IconSet } from '../types';

// Files: one page, and on it the thing that kind of file is made of.

/** A page with its corner turned down. */
const PAGE = 'M13.4 2.8H7a2 2 0 0 0-2 2v14.4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.4z';
const FOLD = 'M13.4 2.8v3.8a1.8 1.8 0 0 0 1.8 1.8H19';
const page = (inside: string): string => PAGE + FOLD + inside;

export const FILES = {
  file: {
    line: page(''),
    fill: PAGE
  },
  'file-text': {
    line: page('M8.4 12.4h7.2M8.4 16.4h5'),
    fill: PAGE
  },
  'file-pdf': {
    line: page('M9.4 18v-6.4h2.4a2.1 2.1 0 0 1 0 4.2H9.4'),
    fill: PAGE
  },
  'file-sheet': {
    line: page('M8 11.6h8v6.8H8zM8 15h8M12 11.6v6.8'),
    fill: 'M8 11.6h8V15H8z'
  },
  'file-slides': {
    line: page('M8 11.8h8v5H8zM12 16.8v1.8'),
    fill: 'M8 11.8h8v5H8z'
  },
  'file-image': {
    line: page('M7.6 18.4l3-3.6 2 2 1.4-1.2 2.4 2.8'),
    solid: dot(9.4, 11.4, 1.2),
    fill: PAGE
  },
  'file-video': {
    line: page('M9.8 11.8v6.4l5-3.2z'),
    fill: 'M9.8 11.8v6.4l5-3.2z'
  },
  'file-audio': {
    line: page(`M11.2 16.8v-5.2l3.4-.8${ring(9.8, 16.8, 1.5)}`),
    fill: PAGE
  },
  'file-code': {
    line: page('M10 12.2 7.8 14.6 10 17M14 12.2l2.2 2.4L14 17'),
    fill: PAGE
  },
  'file-data': {
    line: page('M10.6 11.4c-1.4 0-1.6.6-1.6 1.6s-.2 1.6-1.2 1.6c1 0 1.2.6 1.2 1.6s.2 1.6 1.6 1.6M13.4 11.4c1.4 0 1.6.6 1.6 1.6s.2 1.6 1.2 1.6c-1 0-1.2.6-1.2 1.6s-.2 1.6-1.6 1.6'),
    fill: PAGE
  },
  'file-archive': {
    line: page(`${box(8.2, 14.4, 3.6, 4, 0.9)}`),
    solid: dot(10, 5.6, 0.95) + dot(10, 8.6, 0.95) + dot(10, 11.6, 0.95),
    fill: PAGE
  },
  'file-book': {
    line: page('M12 13c-1.2-.9-2.6-1.2-4.4-1.2v5.4c1.8 0 3.2.3 4.4 1.2 1.2-.9 2.6-1.2 4.4-1.2v-5.4c-1.8 0-3.2.3-4.4 1.2zM12 13v5.4'),
    fill: 'M12 13c1.2-.9 2.6-1.2 4.4-1.2v5.4c-1.8 0-3.2.3-4.4 1.2z'
  },
  'file-mail': {
    line: page('M7.8 12h8.4v6H7.8zM7.8 12.4l4.2 3 4.2-3'),
    fill: 'M7.8 12h8.4v6H7.8z'
  },
  'file-3d': {
    line: page('M12 11l3.6 2v4L12 19l-3.6-2v-4zM8.4 13l3.6 2 3.6-2M12 15v4'),
    fill: 'M12 15l3.6-2v4L12 19z'
  },
  'file-font': {
    line: page('M8.8 18.2 12 11.2l3.2 7M9.8 16h4.4'),
    fill: PAGE
  },
  'file-check': {
    line: page('M8.8 15l2.2 2.2 4.2-4.6'),
    fill: PAGE
  },
  'file-add': {
    line: page('M12 11.8v6M9 14.8h6'),
    fill: PAGE
  },
  folder: {
    line: 'M3 6.8a2 2 0 0 1 2-2h3.8a2 2 0 0 1 1.5.7l1.2 1.4H19a2 2 0 0 1 2 2v8.3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    fill: 'M3 6.8a2 2 0 0 1 2-2h3.8a2 2 0 0 1 1.5.7l1.2 1.4H19a2 2 0 0 1 2 2v8.3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'
  },
  'folder-open': {
    line: 'M3 17.4V6.8a2 2 0 0 1 2-2h3.6a2 2 0 0 1 1.5.7l1.2 1.4h6.3a2 2 0 0 1 2 2v1.7M3.2 18.2l2-6.4a2 2 0 0 1 1.9-1.3h12.6a1.6 1.6 0 0 1 1.5 2.1l-1.7 5.2a2 2 0 0 1-1.9 1.4H4.2a1 1 0 0 1-1-1z',
    fill: 'M3.2 18.2l2-6.4a2 2 0 0 1 1.9-1.3h12.6a1.6 1.6 0 0 1 1.5 2.1l-1.7 5.2a2 2 0 0 1-1.9 1.4H4.2a1 1 0 0 1-1-1z'
  },
  attachment: {
    line: 'M19.6 11.2l-7.8 7.6a4.8 4.8 0 0 1-6.7-6.8l8-7.8a3.2 3.2 0 0 1 4.5 4.5l-7.8 7.7a1.6 1.6 0 0 1-2.3-2.3l7-6.8'
  }
} satisfies IconSet;
