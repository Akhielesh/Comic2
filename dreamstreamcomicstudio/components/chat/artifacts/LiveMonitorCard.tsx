import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { ChatArtifact, LiveMonitorArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Skeleton, isStale, useRefreshWhenStale } from '../../ds';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, RADIUS_PANEL, TRANSITION } from '../studioDesign';
import { LiveDataContext, relativeTime, useCompact } from './kit';

// Live monitor — the /loop skill's widget. Wraps ONE refresh-whitelisted tool call
// (stock, weather, news, crypto, sentiment…) and reads it again when someone comes
// back to it, with no model round-trip.
//
//  • Keep it sleepable (CLAUDE.md): nothing here calls /api on a timer. The card reads
//    again on a Refresh tap, and — through useRefreshWhenStale — when it first comes on
//    screen, or the window regains focus or the tab becomes visible, once its snapshot is
//    older than the cadence (intervalSec), and only while it is on screen. A monitor in an
//    old chat, a card scrolled away and a background tab ask for nothing.
//  • The only clock is visual: a 30 s re-render keeps "Updated 3m ago" honest.
//  • The embedded card renders through the shared registry (injected as a prop by
//    ChatArtifacts to avoid an import cycle) and INHERITS this card's density —
//    a compact monitor shows the wrapped card's glance layout automatically.
//  • The monitor provides its own LiveDataContext, so the wrapped card's controls
//    (news topic chips, etc.) refresh through it; arg patches stick for later reads.
//  • A failed read keeps the last good snapshot and says so.

interface LiveMonitorCardProps {
  data: LiveMonitorArtifact;
  /** Renders the wrapped artifact via the shared renderer registry. */
  renderEmbedded: (artifact: ChatArtifact) => React.ReactNode;
  /** Read again on view / focus / visibility once stale (default true). The Gallery demo passes false: Refresh only. */
  refreshOnReturn?: boolean;
}

/** The cadence in words: "30 sec", "5 min", "1 hr". */
export const cadenceLabel = (sec: number): string =>
  sec % 3600 === 0 ? `${sec / 3600} hr` : sec % 60 === 0 ? `${sec / 60} min` : `${sec} sec`;

/** How often the "Updated …" line re-renders. Visual only: it never reads anything. */
const LABEL_TICK_MS = 30_000;

export const LiveMonitorCard: React.FC<LiveMonitorCardProps> = ({ data, renderEmbedded, refreshOnReturn = true }) => {
  const compact = useCompact();
  const intervalSec = Math.max(30, Math.min(3600, data.intervalSec || 300));
  const staleAfterMs = intervalSec * 1000;
  const [artifact, setArtifact] = useState<ChatArtifact | undefined>(data.artifact);
  const [asOf, setAsOf] = useState<string | undefined>(data.asOf);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [, setLabelTick] = useState(0);
  // Arg patches from the embedded card (e.g. a news topic chip) persist across reads.
  const argsRef = useRef<Record<string, unknown>>(data.args ?? {});
  const refreshingRef = useRef(false);
  const artifactRef = useRef(artifact);
  artifactRef.current = artifact;
  const rootRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(
    async (argsPatch?: Record<string, unknown>) => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      setRefreshing(true);
      try {
        if (argsPatch) argsRef.current = { ...argsRef.current, ...argsPatch };
        const { refreshArtifact } = await import('../../../services/chatApi');
        const result = await refreshArtifact(data.tool, argsRef.current);
        const shown = artifactRef.current;
        const next = (shown && result.artifacts.find((a) => a.type === shown.type)) ?? result.artifacts[0];
        if (!next) throw new Error('no snapshot');
        setArtifact(next);
        setAsOf(result.asOf ?? new Date().toISOString());
        setFailed(false);
      } catch {
        // Keep showing the last good snapshot; the strip says the read failed.
        setFailed(true);
      } finally {
        refreshingRef.current = false;
        setRefreshing(false);
      }
    },
    [data.tool]
  );

  useRefreshWhenStale(rootRef, {
    lastAt: asOf,
    staleAfterMs,
    refresh: () => void refresh(),
    enabled: refreshOnReturn
  });

  // Visual only: re-render so "Updated 3m ago" keeps up. It reads nothing.
  useEffect(() => {
    const timer = setInterval(() => setLabelTick((t) => t + 1), LABEL_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const label = data.label || `${data.tool} monitor`;
  const fresh = !!asOf && !failed && !isStale(asOf, staleAfterMs);
  const age = relativeTime(asOf);
  const cadence = cadenceLabel(intervalSec);
  const how = refreshOnReturn ? `Refreshes when you come back to it after ${cadence}.` : 'Refreshes when you tap Refresh.';
  const status = refreshing
    ? 'Updating…'
    : failed
      ? 'Couldn’t refresh'
      : age
        ? compact
          ? age
          : `Updated ${age}`
        : 'Not loaded yet';

  return (
    <div ref={rootRef} data-testid="live-monitor">
      {/* Monitor strip — quiet chrome above the embedded widget. */}
      <div className="mt-2 -mb-1 flex min-w-0 items-center justify-between gap-2 px-1">
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium">
          <span
            aria-hidden="true"
            className={cn('size-1.5 shrink-0 rounded-full', fresh ? 'bg-[var(--ds-success)]' : 'bg-[var(--ds-hairline)]')}
          />
          <span className={cn('truncate', INK)}>{label}</span>
        </span>
        <span className={cn('flex shrink-0 items-center gap-1 text-[10px] tabular-nums', MUTED)}>
          <span title={asOf && !refreshing ? `${how} Last read ${new Date(asOf).toLocaleString()}.` : how}>{status}</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={refreshing}
            aria-label={failed ? `Try again: ${label}` : `Refresh ${label}`}
            className={cn(
              'inline-flex min-h-6 items-center gap-1 px-1 font-semibold disabled:opacity-60 [@media(pointer:coarse)]:min-h-8',
              RADIUS_CONTROL,
              TRANSITION,
              FOCUS_RING,
              INK,
              'hover:bg-[var(--ds-hover)]'
            )}
          >
            <RefreshCw aria-hidden="true" className={cn('size-3', refreshing && 'animate-spin')} />
            {failed ? 'Try again' : 'Refresh'}
          </button>
        </span>
      </div>
      <p className="sr-only">{how}</p>
      {/* Says a failed read once, not every tick of the "Updated" line. */}
      <p className="sr-only" aria-live="polite">
        {failed && !refreshing ? 'Couldn’t refresh. Showing the last snapshot.' : ''}
      </p>

      {/* The wrapped widget. Inherits this card's density. */}
      <LiveDataContext.Provider value={{ canRefresh: true, refreshing, asOf, refresh }}>
        {artifact ? (
          <div className={cn(TRANSITION, refreshing && 'opacity-60')} aria-busy={refreshing}>
            {renderEmbedded(artifact)}
          </div>
        ) : (
          <div
            aria-busy={refreshing}
            className={cn('my-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-4', RADIUS_PANEL)}
          >
            <Skeleton shape="text" className="w-40" />
            <p className={cn('mt-2 text-[11px]', MUTED)}>
              {failed ? 'The first snapshot didn’t load. Try again.' : 'Waiting for the first snapshot…'}
            </p>
          </div>
        )}
      </LiveDataContext.Provider>
    </div>
  );
};
