import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { getPlatformBalances, refreshPlatformBalance, type PlatformBalanceHistory } from '../../../services/adminProviderBalances';
import { PROVIDER_BALANCE_CAPABILITIES, type BalanceProvider, type ProviderBalanceReport } from '../../../shared/providerBalances';
import { providerShortLabel } from '../../../shared/providers';
import { DENSITY, FOCUS_RING, RADIUS_CONTROL } from '../../chat/studioDesign';
import { Button } from '../../ds';
import { ProviderReading } from '../../usage/ProviderReading';

const SOURCES = (Object.keys(PROVIDER_BALANCE_CAPABILITIES) as BalanceProvider[])
  .filter(provider => PROVIDER_BALANCE_CAPABILITIES[provider] !== 'dashboard');
const control = `rounded-lg border border-[var(--ds-hairline)] px-3 py-1.5 text-sm font-medium ${DENSITY.coarse} ${FOCUS_RING}`;
interface Check { report?: ProviderBalanceReport; notice?: string; }
/** What the last Check again found: still refreshing, or saved readings that are current. */
type Recheck = 'idle' | 'still' | 'current';

function Readings({ ownerId }: { ownerId: string }) {
  const [provider, setProvider] = useState<BalanceProvider>('openrouter');
  const [history, setHistory] = useState<PlatformBalanceHistory | null>(null);
  const [checks, setChecks] = useState<Partial<Record<BalanceProvider, Check>>>({});
  const [pending, setPending] = useState<BalanceProvider | null>(null);
  const [rechecking, setRechecking] = useState(false);
  const [recheck, setRecheck] = useState<Recheck>('idle');
  const [rechecked, setRechecked] = useState(0);
  const request = useRef<AbortController | null>(null);
  const reading = useRef<AbortController | null>(null);
  const region = useRef<HTMLDivElement>(null);
  // Saved readings load on opening and on "Check again". Keep it sleepable (CLAUDE.md): when the server says it is
  // refreshing them in the background, the panel says so and offers Check again; nothing re-reads on a clock.
  // Resolves with what the read found (null when another read was in flight or this one was dropped).
  const load = useCallback(async (): Promise<{ available: boolean; refreshing: boolean } | null> => {
    if (reading.current) return null;
    const controller = new AbortController();
    reading.current = controller;
    setRechecking(true);
    try {
      const response = await getPlatformBalances(ownerId, controller.signal);
      if (controller.signal.aborted) return null;
      setHistory(response);
      return { available: response.available, refreshing: !!response.balancesRefreshing };
    } catch {
      if (controller.signal.aborted) return null;
      setHistory(prev => ({ available: false, balanceReports: prev?.balanceReports ?? [] }));
      return { available: false, refreshing: false };
    } finally {
      if (reading.current === controller) { reading.current = null; setRechecking(false); }
    }
  }, [ownerId]);
  const checkAgain = async () => {
    const found = await load();
    if (!found) return;
    setRecheck(!found.available ? 'idle' : found.refreshing ? 'still' : 'current');
    setRechecked(n => n + 1);
  };
  // Once the readings are current (or could not load) the notice and its Check again button go. A keyboard or screen
  // reader user who pressed it keeps their place in the panel instead of falling back to the top of the page; focus
  // that has moved on elsewhere is left alone.
  useEffect(() => {
    if (!rechecked) return;
    const active = document.activeElement;
    if (!active || active === document.body) region.current?.focus();
  }, [rechecked]);
  useEffect(() => {
    void load();
    return () => { reading.current?.abort(); reading.current = null; request.current?.abort(); };
  }, [load]);

  const check = checks[provider];
  const saved = history?.balanceReports.find(item => item.provider === provider);
  const current = check?.report?.status === 'missing' ? undefined
    : check?.report?.status === 'reported' && (!saved || check.report.checkedAt >= saved.checkedAt) ? check.report : saved;

  const refresh = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(provider);
    try {
      const { report, saved: persisted } = await refreshPlatformBalance(ownerId, provider, controller.signal);
      if (controller.signal.aborted) return;
      const notice = report.status === 'missing' ? 'No platform credential configured for this provider.'
        : report.status === 'unsupported' ? 'This provider offers no platform balance reading here.'
        : report.status === 'unavailable' ? 'This provider did not return a current reading.'
        : persisted ? undefined : 'This reading could not be saved to history.';
      setChecks(prev => ({ ...prev, [provider]: {
        report: report.status === 'unavailable' ? prev[provider]?.report : report,
        notice
      } }));
    } catch {
      if (!controller.signal.aborted) setChecks(prev => ({ ...prev, [provider]: { ...prev[provider], notice: 'Could not refresh this platform reading.' } }));
    } finally {
      if (!controller.signal.aborted) { request.current = null; setPending(null); }
    }
  };

  return (
    <div className="space-y-3 border-t border-[var(--ds-hairline)] p-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs font-medium">Platform provider
          <select className={control} value={provider} onChange={e => setProvider(e.target.value as BalanceProvider)}>
            {SOURCES.map(source => <option key={source} value={source}>{providerShortLabel(source)}</option>)}
          </select>
        </label>
        <button className={control} type="button" disabled={pending !== null} onClick={refresh}>
          {pending === provider ? 'Checking provider…' : 'Check provider'}
        </button>
      </div>
      <div ref={region} tabIndex={-1} role="group" aria-label="Saved platform readings" aria-live="polite"
        aria-busy={pending === provider} className={`space-y-2 text-xs text-[var(--ds-muted)] ${RADIUS_CONTROL} ${FOCUS_RING}`}>
        {!history && !check && <p>Loading saved readings…</p>}
        {history?.balancesRefreshing && (
          <p className="flex flex-wrap items-center gap-2">
            <span>{recheck === 'still' ? 'Still refreshing saved readings in the background.' : 'Refreshing saved readings in the background.'}</span>
            {/* The ds Button: `loading` keeps focus on it and says it is busy while it reads. */}
            <Button variant="outline" size="sm" loading={rechecking} onClick={() => void checkAgain()}>
              Check again
            </Button>
          </p>
        )}
        {recheck === 'current' && history?.available && !history.balancesRefreshing && <p>Saved readings are up to date.</p>}
        {history && !history.available && <p>Saved readings could not be loaded.</p>}
        {check?.notice && <p>{check.notice}</p>}
        {current && <ProviderReading report={current} />}
        {!current && history?.available && !check?.notice && <p>No saved platform reading for {providerShortLabel(provider)}.</p>}
      </div>
    </div>
  );
}

export function PlatformBalances() {
  const { user } = useAuth();
  const [expanded, setExpanded] = useState(false);
  return (
    <section className="rounded-2xl border border-[var(--ds-hairline)] bg-[var(--ds-surface)]">
      <h2>
        <button type="button" aria-expanded={expanded} aria-controls="platform-provider-readings"
          className={`flex w-full items-center justify-between gap-3 rounded-2xl p-3 text-left text-sm font-semibold ${DENSITY.coarse} ${FOCUS_RING}`}
          onClick={() => setExpanded(open => !open)}>
          Platform provider balances and quotas
          <ChevronDown aria-hidden className={`h-4 w-4 ${expanded ? 'rotate-180' : ''}`} />
        </button>
      </h2>
      <div id="platform-provider-readings" hidden={!expanded}>
        {expanded && user && <Readings key={user.id} ownerId={user.id} />}
      </div>
    </section>
  );
}
