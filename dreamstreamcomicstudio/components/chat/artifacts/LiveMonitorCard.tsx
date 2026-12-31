import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChatArtifact, LiveMonitorArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button, Skeleton, isStale, useRefreshWhenStale } from '../../ds';
import { Input } from '../../ds/Input';
import { Icon } from '../../icons';
import { toolWords } from '../turnStage';
import { FADE_IN, STATUS_DOT, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL } from '../studioDesign';
import { Glance, GlanceStrip, LinkGroup, LiveDataContext, relativeTime, useCardFrame, useCompact, useWidgetView } from './kit';
import { WordButton } from './learn/parts';
import { clockText, dayName, midSentence } from './liveWords';
import { changeSince, loadMonitor, markPassed, monitorKey, saveMonitor, watchedOf, withReading, type MonitorEntry } from './monitorLogic';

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
//  • A failed read keeps the last good snapshot and says so, with its age ("Couldn't refresh ·
//    from 40m ago"), so an old price never passes for a current one.
//  • What was read is kept on this device (monitorLogic.ts): the card says what changed since one last looked and since
//    one asked, draws the readings, and says when a figure one named was passed. It never claims to have looked in
//    between.

interface LiveMonitorCardProps {
  data: LiveMonitorArtifact;
  /** Renders the wrapped artifact via the shared renderer registry. */
  renderEmbedded: (artifact: ChatArtifact) => React.ReactNode;
  /** Read again on view / focus / visibility once stale (default true). The Gallery demo passes false: Refresh only. */
  refreshOnReturn?: boolean;
  /** Readings to start from while this device has none of its own: the Gallery sample. */
  startFrom?: MonitorEntry;
}

/** What is being watched, when the model gave it no name: "Weather: Bergen, Norway". */
export const watchedName = (tool: string, args: Record<string, unknown> | undefined): string => {
  const about = ['location', 'symbol', 'coin', 'query', 'near'].map((k) => args?.[k]).find((v) => typeof v === 'string' && v.trim());
  return about ? `${toolWords(tool).name}: ${String(about).trim().slice(0, 60)}` : toolWords(tool).name;
};

/** The cadence in words: "30 sec", "5 min", "1 hr". */
export const cadenceLabel = (sec: number): string =>
  sec % 3600 === 0 ? `${sec / 3600} hr` : sec % 60 === 0 ? `${sec / 60} min` : `${sec} sec`;

/** How often the "Updated …" line re-renders. Visual only: it never reads anything. */
const LABEL_TICK_MS = 30_000;

export const LiveMonitorCard: React.FC<LiveMonitorCardProps> = ({ data, renderEmbedded, refreshOnReturn = true, startFrom }) => {
  const compact = useCompact();
  const { inAnswer } = useCardFrame();
  const intervalSec = Math.max(30, Math.min(3600, data.intervalSec || 300));
  const staleAfterMs = intervalSec * 1000;
  const [artifact, setArtifact] = useState<ChatArtifact | undefined>(data.artifact);
  const [asOf, setAsOf] = useState<string | undefined>(data.asOf);
  const [refreshing, setRefreshing] = useState(false);
  // What a screen reader hears when a read fails, fixed at that moment (null while the last read worked). Its age
  // is not re-computed on the 30 s label tick, so the live region speaks once per failure, not once a minute.
  const [failure, setFailure] = useState<string | null>(null);
  const failed = failure !== null;
  const [, setLabelTick] = useState(0);
  // Arg patches from the embedded card (e.g. a news topic chip) persist across reads.
  const argsRef = useRef<Record<string, unknown>>(data.args ?? {});
  const refreshingRef = useRef(false);
  const artifactRef = useRef(artifact);
  artifactRef.current = artifact;
  const asOfRef = useRef(asOf);
  asOfRef.current = asOf;
  const rootRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(
    async (argsPatch?: Record<string, unknown>, asked?: boolean) => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      setRefreshing(true);
      try {
        if (argsPatch) argsRef.current = { ...argsRef.current, ...argsPatch };
        const { refreshArtifact } = await import('../../../services/chatApi');
        const result = await (asked ? refreshArtifact(data.tool, argsRef.current, { asked: true }) : refreshArtifact(data.tool, argsRef.current));
        const shown = artifactRef.current;
        const next = (shown && result.artifacts.find((a) => a.type === shown.type)) ?? result.artifacts[0];
        if (!next) throw new Error('no snapshot');
        setArtifact(next);
        setAsOf(result.asOf ?? new Date().toISOString());
        setFailure(null);
      } catch {
        // Keep showing the last good snapshot; the strip says the read failed, and how old the snapshot is.
        const age = relativeTime(asOfRef.current);
        setFailure(
          !artifactRef.current
            ? 'There was no answer yet.'
            : age
              ? `Couldn’t refresh. Showing the snapshot read ${age}.`
              : 'Couldn’t refresh. Showing the last snapshot.'
        );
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

  const label = data.label || watchedName(data.tool, data.args);
  const fresh = !!asOf && !failed && !isStale(asOf, staleAfterMs);
  const age = relativeTime(asOf);
  const cadence = cadenceLabel(intervalSec);
  const how = refreshOnReturn ? `Refreshes when you come back to it after ${cadence}.` : 'Refreshes when you tap Refresh.';
  const status = refreshing
    ? 'Updating…'
    : failed
      ? age
        ? compact
          ? `Couldn’t refresh · ${age}`
          : `Couldn’t refresh · from ${age}`
        : 'Couldn’t refresh'
      : age
        ? compact
          ? age
          : `Updated ${age}`
        : 'Not loaded yet';

  return (
    <div ref={rootRef} data-testid="live-monitor">
      <p className="sr-only">{how}</p>
      {/* Says a failed read once (with the snapshot's age at that moment), not every tick of the "Updated" line. */}
      <p className="sr-only" aria-live="polite">
        {failure && !refreshing ? failure : ''}
      </p>

      {/* The wrapped widget. Inherits this card's density. */}
      <LiveDataContext.Provider value={{ canRefresh: true, refreshing, asOf, refresh }}>
        {artifact ? (
          <div className={cn(TRANSITION, refreshing && 'opacity-60')} aria-busy={refreshing} data-holds-card="">
            {renderEmbedded(artifact)}
          </div>
        ) : (
          <div aria-busy={refreshing} className="py-1">
            {/* Bars that pulse mean "on its way": not once the read failed. */}
            {failed && !refreshing ? null : <Skeleton shape="text" className="mb-2 w-40" />}
            <p className={cn('m-0', WIDGET_LABEL)}>
              {failed && !refreshing ? 'Nothing came back yet. Try again, or come back to it later.' : 'Reading it for the first time'}
            </p>
          </div>
        )}
      </LiveDataContext.Provider>

      <Glance>
        <div className={cn('grid gap-1.5', artifact && 'mt-2.5', !compact && !inAnswer && 'px-1')}>
          <Changed artifact={artifact} asOf={asOf} tool={data.tool} args={data.args ?? {}} compact={compact} startFrom={startFrom} />
          <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', fresh ? STATUS_DOT.healthy : 'bg-[var(--ds-faint)]')} />
            <span className={cn('flex min-w-0 flex-wrap items-center gap-x-1.5', WIDGET_CAPTION)}>
              <span className="min-w-0">{label}</span>
              <span aria-hidden="true">·</span>
              <span title={asOf && !refreshing ? `${how} Last read ${new Date(asOf).toLocaleString()}.` : how} className="tabular-nums">{status}</span>
            </span>
            {/* The ds Button: 44 px under a coarse pointer, and `loading` keeps a keyboard user's focus on it while it reads. */}
            <Button size="sm" variant="ghost" loading={refreshing} onClick={() => void refresh(undefined, failed)} aria-label={failed ? `Try again: ${label}` : `Refresh ${label}`} className="px-2 has-[>svg]:px-2">
              {refreshing ? null : <Icon name="refresh" size={16} motion="hover" />}
              {failed ? 'Try again' : 'Refresh'}
            </Button>
          </div>
        </div>
      </Glance>
    </div>
  );
};

/** What changed since one last looked, the readings so far, and the figure one wants to hear about. */
const Changed: React.FC<{ artifact?: ChatArtifact; asOf?: string; tool: string; args: Record<string, unknown>; compact: boolean; startFrom?: MonitorEntry }> = ({ artifact, asOf, tool, args, compact, startFrom }) => {
  const key = useMemo(() => monitorKey(tool, args), [tool, args]);
  const watched = useMemo(() => watchedOf(artifact), [artifact]);
  const [entry, setEntry] = useWidgetView<MonitorEntry>('readings', useMemo(() => {
    const kept = loadMonitor(key);
    return kept.log.length || !startFrom ? kept : startFrom;
  }, [key, startFrom]));
  // The last reading of an earlier visit: "since you last looked" counts from there for as long as this one lasts.
  const [visit] = useWidgetView<number>('visit', useMemo(() => entry.log.at(-1)?.at ?? 0, [])); // eslint-disable-line react-hooks/exhaustive-deps
  const [asking, setAsking] = useWidgetView<boolean>('asking', false);
  const [text, setText] = useState('');
  const at = asOf ? Date.parse(asOf) : NaN;
  useEffect(() => {
    if (!watched || !Number.isFinite(at) || entry.log.some((r) => r.at === at)) return;
    const next = { ...entry, log: withReading(entry.log, watched, at) };
    setEntry(next);
    saveMonitor(key, next);
  }, [watched, at, entry, key, setEntry]);
  if (!watched) return null;

  const now = Date.now();
  const when = (t: number) => {
    const iso = new Date(t).toISOString();
    const day = midSentence(dayName(iso, now));
    return `${day === 'today' ? '' : `${day}, `}${clockText(iso)}`;
  };
  const first = entry.log[0];
  const before = entry.log.filter((r) => r.at < at);
  const last = visit ? before.filter((r) => r.at <= visit).at(-1) : undefined;
  const looked = last ?? before.at(-1);
  const change = changeSince(watched, looked);
  const whole = first && looked && first.at !== looked.at ? changeSince(watched, first) : null;
  const passed = markPassed(watched, entry.mark);
  const figure = watched.kind === 'figure' ? watched : null;
  const points = figure ? entry.log.filter((r) => Number.isFinite(r.v)) : [];
  const keep = (mark: MonitorEntry['mark']) => {
    const next = mark ? { ...entry, mark } : { log: entry.log };
    setEntry(next);
    saveMonitor(key, next);
    setAsking(false);
    setText('');
  };
  const wanted = /\d/.test(text) ? Number(text.replace(/[^\d.,-]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.')) : NaN;
  return (
    <div className="grid gap-1.5">
      {passed && figure && entry.mark ? (
        <p role="status" className={cn('m-0 flex items-start gap-2 font-semibold', WIDGET_BODY, FADE_IN)}>
          <Icon name="bell" size={18} className="ds-pop mt-px" />
          <span>It is {entry.mark.from === 'below' ? 'at or over' : 'at or under'} {figure.text(entry.mark.at)}, the figure you wanted to hear about.</span>
        </p>
      ) : null}
      {change && looked ? (
        <p className={cn('m-0', WIDGET_BODY)}>
          {change.text} <span className="text-[var(--ds-muted)]">since {when(looked.at)}{whole && !whole.same && !compact ? `. When you first asked, ${when(first.at)}, it was ${figure ? figure.text(first.v!) : 'another list'}` : ''}.</span>
        </p>
      ) : null}
      {figure && points.length >= 3 && !compact ? (
        <LinkGroup>
          <GlanceStrip label="Each time this was read" stops={points.map((r) => ({ id: `t${r.at}`, label: clockText(new Date(r.at).toISOString()), value: r.v, detail: `${when(r.at)}: ${figure.text(r.v!)}`, strong: r.at === at }))} format={figure.text} color="var(--ds-ink)" />
        </LinkGroup>
      ) : null}
      {figure && !compact ? (
        entry.mark && !passed ? (
          <p className={cn('m-0 flex flex-wrap items-center gap-x-3', WIDGET_LABEL)}>
            <span className="inline-flex items-center gap-1.5"><Icon name="bell" size={16} />Says so when it is {entry.mark.from === 'below' ? 'at or over' : 'at or under'} {figure.text(entry.mark.at)}, whenever this card is read.</span>
            <WordButton onClick={() => keep(undefined)}>Leave it</WordButton>
          </p>
        ) : asking ? (
          <form
            className={cn('flex flex-wrap items-center gap-2', FADE_IN)}
            onSubmit={(e) => {
              e.preventDefault();
              if (Number.isFinite(wanted) && wanted !== figure.value) keep({ at: wanted, from: wanted > figure.value ? 'below' : 'above' });
            }}
          >
            <Input autoFocus inputMode="decimal" autoComplete="off" className="w-40 flex-none" aria-label="The figure to hear about" placeholder={`Now ${figure.text(figure.value)}`} value={text} onChange={(e) => setText(e.target.value)} />
            <Button type="submit" disabled={!Number.isFinite(wanted) || wanted === figure.value}>Watch for it</Button>
            <span className={cn('min-w-0 flex-1 basis-48', WIDGET_CAPTION)}>It looks when this card is read, not while the chat is closed.</span>
          </form>
        ) : (
          <span><WordButton icon="bell" onClick={() => (passed ? keep(undefined) : setAsking(true))}>{passed ? 'Stop watching for it' : 'Watch for a certain figure'}</WordButton></span>
        )
      ) : null}
    </div>
  );
};
