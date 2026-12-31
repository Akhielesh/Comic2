import React, { useMemo } from 'react';
import type { ChartArtifact } from '../../../../../apiTypes';
import { resolveTheme } from '../../kit';
import { readChart } from './model';
import { Plot } from './Plot';

const NONE: ReadonlySet<number> = new Set();
const INKS = resolveTheme({ palette: 'brand' }).series;
const keep = () => undefined;

/** One series drawn as a line inside another card: read by pointer, finger and keyboard like any chart, with no controls. */
export const TrailPlot: React.FC<{ chart: ChartArtifact; label: string; small?: boolean }> = ({ chart, label, small }) => {
  const model = useMemo(() => readChart(chart, INKS), [chart]);
  return model ? <Plot chart={model} view="line" hidden={NONE} onToggle={keep} label={label} small={small} /> : null;
};
