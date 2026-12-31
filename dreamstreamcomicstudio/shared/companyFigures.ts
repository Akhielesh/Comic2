/**
 * A company's reported figures: which one to compare with, and what a share split does to the ones counted per share.
 */

interface Figure {
  /** Last day of the period (ISO date). */
  end: string;
  value: number;
}

const DAY = 86_400_000;

/**
 * The same period a year before, found by its date. Never "four back": earnings per share have no fourth quarter of
 * their own, and some companies cut their year into twelve and sixteen weeks.
 */
export const yearBefore = <T extends Figure>(points: readonly T[], at = points.length - 1): T | undefined => {
  const end = Date.parse(points[at]?.end ?? '');
  return points.slice(0, Math.max(0, at)).find((p) => {
    const days = (end - Date.parse(p.end)) / DAY;
    return days > 350 && days < 380;
  });
};

/** How far a figure moved in a year, in percent. None across zero: a loss that became a profit has no percentage. */
export const yearChange = (points: readonly Figure[], at = points.length - 1): number | undefined => {
  const [now, before] = [points[at], yearBefore(points, at)];
  return now && before && before.value > 0 && now.value > 0 ? (now.value / before.value - 1) * 100 : undefined;
};

/** One reading of a per-share figure, as filed. */
export interface Filed {
  start?: string;
  end?: string;
  val?: number;
  filed?: string;
}
export interface ShareSplit {
  /** Shares after the split for each one before: 10 for a 10-for-1 split, 0.1 for a 1-for-10 merger of shares. */
  ratio: number;
  /** Day of the first report that counts the new way. */
  from: string;
}

/** 2 to 100, three-for-two and five-for-four; the other way round for a merger of shares. */
const CLEAN = [1.25, 1.5, 2.5, ...Array.from({ length: 99 }, (_, i) => i + 2)].flatMap((n) => [n, 1 / n]);

/**
 * The share splits a list of per-share readings shows: the same periods, filed again later, all smaller by one clean
 * ratio. Two periods must agree, so one corrected figure is never taken for a split.
 */
export const splitsIn = (points: readonly Filed[]): ShareSplit[] => {
  const byPeriod = new Map<string, Filed[]>();
  for (const p of points) {
    if (!p.end || !p.filed || !p.val) continue;
    const key = `${p.start ?? ''}|${p.end}`;
    byPeriod.set(key, [...(byPeriod.get(key) ?? []), p]);
  }
  const moves: { period: string; ratio: number; room: number; from: string; size: number }[] = [];
  for (const [period, all] of byPeriod) {
    const list = all.sort((a, b) => a.filed!.localeCompare(b.filed!));
    for (let i = 1; i < list.length; i++) {
      const [before, after] = [list[i - 1].val!, list[i].val!];
      const ratio = before / after;
      if (!(ratio > 0) || (ratio > 0.85 && ratio < 1.15)) continue;
      // Both are rounded to a cent: a small figure says less about the exact ratio.
      moves.push({ period, ratio, room: 0.01 + 0.006 / Math.min(Math.abs(before), Math.abs(after)), from: list[i].filed!, size: Math.abs(after) });
    }
  }
  const splits: ShareSplit[] = [];
  let left = moves.sort((a, b) => a.room - b.room);
  while (left.length > 1) {
    const [surest] = left;
    const clean = CLEAN.map((n) => ({ n, off: Math.abs(surest.ratio / n - 1) })).sort((a, b) => a.off - b.off)[0];
    const agree = left.filter((m) => Math.abs(m.ratio / clean.n - 1) <= m.room);
    if (clean.off <= surest.room && new Set(agree.map((m) => m.period)).size >= 2) splits.push({ ratio: clean.n, from: agree.map((m) => m.from).sort()[0] });
    left = left.filter((m) => m !== surest && !agree.includes(m));
  }
  return splits.sort((a, b) => a.from.localeCompare(b.from));
};

/** What one share of the time is in today's shares, for a reading filed on that day. */
export const sharesSince = (splits: readonly ShareSplit[], filed: string | undefined): number => splits.reduce((n, s) => (filed && filed < s.from ? n * s.ratio : n), 1);

/** "a 10-for-1 share split", "a 1-for-8 merger of shares". */
export const splitWords = ({ ratio }: ShareSplit): string => {
  const whole = (n: number): string => {
    const parts = [1, 2, 4].find((k) => Math.abs(n * k - Math.round(n * k)) < 1e-6) ?? 1;
    return `${Math.round(n * parts)}-for-${parts}`;
  };
  return ratio >= 1 ? `a ${whole(ratio)} share split` : `a 1-for-${Number((1 / ratio).toFixed(2))} merger of shares`;
};
