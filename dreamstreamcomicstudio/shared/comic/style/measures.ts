// The numeric measures of a drawing's hand, in a fixed order. Kept apart from fingerprint.ts (which measures pixels) so
// the sample picker, and the page hash that reads it (doc.ts), do not carry the measuring code with them.

import type { StyleMeasure } from '../doc.js';

/** The numeric measures, in a fixed order (bands, tests, the eval). */
export const STYLE_MEASURES: readonly StyleMeasure[] = ['strokeW', 'strokeVar', 'lineDark', 'textureHf', 'shadingLf', 'edgeDensity', 'detail', 'chroma', 'satMean', 'whiteSpace', 'screentone'];
