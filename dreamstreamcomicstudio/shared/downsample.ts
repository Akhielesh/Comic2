/**
 * Fewer points, same picture: Largest-Triangle-Three-Buckets (Steinarsson 2013). The server uses it so a quote does not
 * carry more points than a screen can show, and the charts use it so they never draw more than they have pixels for.
 *
 * Returns the indexes to keep, in order. The first and the last point are always kept, and so are the lowest and the
 * highest one: a chart that hides the day's high would be a wrong chart.
 */
export const lttb = (values: readonly number[], max: number): number[] => {
  const n = values.length;
  if (max < 3 || n <= max) return Array.from({ length: n }, (_, i) => i);
  const kept: number[] = [0];
  // Two slots are held back for the extremes.
  const buckets = Math.max(1, max - 4);
  const every = (n - 2) / buckets;
  let last = 0;
  for (let b = 0; b < buckets; b += 1) {
    const from = Math.floor(b * every) + 1;
    const to = Math.min(n - 1, Math.floor((b + 1) * every) + 1);
    const nextTo = Math.min(n, Math.floor((b + 2) * every) + 1);
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (let i = to; i < nextTo; i += 1) {
      if (!Number.isFinite(values[i])) continue;
      sumX += i;
      sumY += values[i];
      count += 1;
    }
    const avgX = count ? sumX / count : n - 1;
    const avgY = count ? sumY / count : values[n - 1];
    let best = from;
    let bestArea = -1;
    for (let i = from; i < to; i += 1) {
      const area = Math.abs((last - avgX) * (values[i] - values[last]) - (last - i) * (avgY - values[last]));
      if (area > bestArea) {
        bestArea = area;
        best = i;
      }
    }
    if (best > last) kept.push(best);
    last = best;
  }
  kept.push(n - 1);
  let low = 0;
  let high = 0;
  for (let i = 1; i < n; i += 1) {
    if (values[i] < values[low]) low = i;
    if (values[i] > values[high]) high = i;
  }
  return [...new Set([...kept, low, high])].sort((a, b) => a - b);
};
