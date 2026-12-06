// The six looks the app ships sample art for (shared/comic/sampleLooks.ts), measured once with the one fingerprint
// module (shared/comic/style/fingerprint.ts measureStyle at MEASURE_LONG) from public/assets/comic-sample/<id>-thumb.webp.
// closestLooks (sourceRules.ts) ranks them against a picture a rule keeps out; nothing measures them at run time.
// server/src/comic/style/looks.server.test.ts re-measures the files and fails when a print drifts from its picture.

import type { StyleFingerprint } from '../doc.js';
import type { SampleLook } from '../sampleLooks.js';

export const LOOK_PRINTS: Readonly<Record<SampleLook, StyleFingerprint>> = {
  'ligne-claire': {
    strokeW: 0.01, strokeVar: 1, lineDark: 0.973, textureHf: 0.336, shadingLf: 0.465, edgeDensity: 0.352, detail: 0.35,
    chroma: 0.314, satMean: 0.489, whiteSpace: 0.051, screentone: 0.454,
    palette: ['#6b89c1', '#8f4b26', '#f4b96b', '#e2999d', '#e37122', '#2e5272']
  },
  'manga-screentone': {
    strokeW: 0.01, strokeVar: 0.9, lineDark: 0.977, textureHf: 0, shadingLf: 0, edgeDensity: 0.474, detail: 0.561,
    chroma: 0, satMean: 0.02, whiteSpace: 0.166, screentone: 1,
    palette: []
  },
  'noir-ink': {
    strokeW: 0.027, strokeVar: 0.769, lineDark: 0.992, textureHf: 0, shadingLf: 0, edgeDensity: 0.434, detail: 0.37,
    chroma: 0, satMean: 0.028, whiteSpace: 0.123, screentone: 1,
    palette: []
  },
  'watercolor-storybook': {
    strokeW: 0.006, strokeVar: 1, lineDark: 0.816, textureHf: 0.291, shadingLf: 0.495, edgeDensity: 0.29, detail: 0.293,
    chroma: 0.309, satMean: 0.392, whiteSpace: 0.059, screentone: 0.232,
    palette: ['#f2ba91', '#8194c9', '#986234', '#f6a94d', '#c4b15c', '#ef7e26']
  },
  'indie-risograph': {
    strokeW: 0.002, strokeVar: 0, lineDark: 0.745, textureHf: 0.302, shadingLf: 0.279, edgeDensity: 0.395, detail: 0.307,
    chroma: 0.303, satMean: 0.51, whiteSpace: 0.092, screentone: 0.527,
    palette: ['#f691a5', '#08586c', '#fab2b2', '#d07f95', '#257184']
  },
  'retro-pop': {
    strokeW: 0.006, strokeVar: 0.833, lineDark: 0.961, textureHf: 0.609, shadingLf: 0.567, edgeDensity: 0.617, detail: 0.595,
    chroma: 0.45, satMean: 0.707, whiteSpace: 0.058, screentone: 0.566,
    palette: ['#15a4d3', '#066a8d', '#c87419', '#f3cd10', '#d77869', '#38976e']
  }
};

/** How close a re-measure must stay to its print, per measure (the test's tolerance). */
export const LOOK_PRINT_TOLERANCE = 0.02;
