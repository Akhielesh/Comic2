import React, { useEffect, useState } from 'react';
import { Loader2, CheckCircle2, AlertTriangle, XCircle, Activity, Plug, Gauge, RefreshCw, Info, CircleDashed } from 'lucide-react';
import type { SystemDashboard as Dash, ToolHealth } from '../../apiTypes';
import { getSystemDashboard } from '../../services/chatApi';
import { relativeTime } from './artifacts/kit/format';

const StatusDot: React.FC<{ status: 'ok' | 'degraded' | 'unavailable' }> = ({ status }) => {
  if (status === 'ok') return <CheckCircle2 className="w-4 h-4 text-[var(--ds-success-text)]" />;
  if (status === 'degraded') return <AlertTriangle className="w-4 h-4 text-[var(--ds-warning-text)]" />;
  return <XCircle className="w-4 h-4 text-[var(--ds-danger-text)]" />;
};

const Section: React.FC<{ icon: React.ReactNode; title: string; children: React.ReactNode }> = ({ icon, title, children }) => (
  <div>
    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--ds-muted)] mb-1.5">{icon} {title}</div>
    {children}
  </div>
);

/** What is known about a source, in a few words. */
export const healthWords = (t: ToolHealth): string => {
  if (t.idle) return 'Not asked yet';
  if (!t.ok) return t.error || (t.status ? `HTTP ${t.status}` : 'No answer');
  if (t.lastOkAt) return `Answered ${relativeTime(t.lastOkAt)}`;
  return t.latencyMs === undefined ? 'Answers' : `${t.latencyMs} ms`;
};

export const SystemDashboard: React.FC = () => {
  const [data, setData] = useState<Dash | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    setError(null);
    getSystemDashboard()
      .then((d) => setData(d))
      .catch((e) => setError(e?.message?.includes('403') || e?.message?.includes('401') ? 'Admin access required to view system metrics.' : (e?.message || 'Failed to load.')))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  if (loading) return <div className="flex items-center justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-[var(--ds-accent)]" /></div>;
  if (error) return <div className="text-sm text-[var(--ds-muted)] text-center py-10 border border-dashed border-[var(--ds-hairline)] rounded-xl bg-[var(--ds-well)]">{error}</div>;
  if (!data) return null;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-[var(--ds-muted)]">
          v{data.version.appVersion} · {data.version.gitSha?.slice(0, 7)} · {new Date(data.generatedAt).toLocaleTimeString()}
        </span>
        <button
          onClick={load}
          className="flex items-center gap-1 text-[11px] font-semibold text-[var(--ds-ink)] rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-2.5 py-1 transition-colors duration-200 hover:bg-[var(--ds-hover)]"
        >
          <RefreshCw className="w-3 h-3" /> Refresh
        </button>
      </div>

      <Section icon={<Activity className="w-3.5 h-3.5" />} title="Capabilities">
        <ul className="space-y-1">
          {data.capabilities.map((c) => (
            <li key={c.id} className="flex items-start gap-2 text-sm">
              <span className="mt-0.5"><StatusDot status={c.status} /></span>
              <span className="min-w-0">
                <span className="font-semibold text-[var(--ds-ink)]">{c.label}</span>
                <span className="block text-[11px] text-[var(--ds-muted)]">{c.detail}{c.envVar && c.status !== 'ok' ? ` · add ${c.envVar}` : ''}</span>
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section icon={<Plug className="w-3.5 h-3.5" />} title="Live tool-API health">
        <div className="grid sm:grid-cols-2 gap-1.5">
          {data.toolHealth.map((t) => (
            <div key={t.id} className="flex items-center gap-2 rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-raised)] px-2.5 py-1.5 text-sm">
              {t.idle ? <CircleDashed aria-hidden="true" className="size-4 shrink-0 text-[var(--ds-muted)]" /> : t.ok ? <CheckCircle2 className="w-4 h-4 text-[var(--ds-success-text)] shrink-0" /> : <XCircle className="w-4 h-4 text-[var(--ds-danger-text)] shrink-0" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-[var(--ds-ink)]">{t.label}</span>
                <span className="block text-[11px] text-[var(--ds-muted)] tabular-nums [overflow-wrap:anywhere]">{healthWords(t)}</span>
              </span>
            </div>
          ))}
        </div>
      </Section>

      <Section icon={<Gauge className="w-3.5 h-3.5" />} title="Dependencies & limits">
        <ul className="space-y-1.5">
          {data.dependencies.map((d) => (
            <li key={d.id} className="rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-raised)] px-2.5 py-1.5">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-[var(--ds-ink)] flex-1">{d.label}</span>
                <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded-md border ${d.connected ? 'border-[color:color-mix(in_srgb,var(--ds-success)_30%,transparent)] text-[var(--ds-success-text)] bg-[color:color-mix(in_srgb,var(--ds-success)_10%,transparent)]' : 'border-[var(--ds-hairline)] text-[var(--ds-muted)] bg-[var(--ds-well)]'}`}>
                  {d.connected ? 'connected' : 'not connected'}
                </span>
              </div>
              <div className="text-[11px] text-[var(--ds-muted)] mt-0.5">{d.freeTier}</div>
              {d.live ? (
                <div className="text-[11px] font-semibold text-[var(--ds-ink)] mt-0.5 tabular-nums">
                  {d.live.label}: {d.live.used ?? '—'}{d.live.limit ? ` / ${d.live.limit}` : ''} {d.live.detail || ''}
                </div>
              ) : d.envVar && !d.connected ? (
                <div className="text-[11px] text-[var(--ds-warning-text)] mt-0.5 flex items-center gap-1"><Info className="w-3 h-3" /> Add <span className="font-semibold">{d.envVar}</span> for live usage.</div>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>

      <Section icon={<Gauge className="w-3.5 h-3.5" />} title="Rate limits">
        <div className="flex flex-wrap gap-2">
          {data.rateLimits.map((r) => (
            <span key={r.scope} className="text-[11px] font-semibold text-[var(--ds-muted)] rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-2.5 py-0.5 tabular-nums">
              {r.scope}: {r.perWindow}/{Math.round(r.windowMs / 1000)}s
            </span>
          ))}
        </div>
      </Section>

      {data.recentNotices.length > 0 && (
        <Section icon={<AlertTriangle className="w-3.5 h-3.5" />} title={`Recent capability gaps (${data.recentNotices.length})`}>
          <ul className="space-y-1">
            {data.recentNotices.slice(0, 15).map((n, i) => (
              <li key={i} className="text-[11px] text-[var(--ds-muted)] flex items-start gap-1.5">
                <span className={`mt-0.5 w-1.5 h-1.5 rounded-full shrink-0 ${n.level === 'error' ? 'bg-[var(--ds-danger-mark)]' : 'bg-[var(--ds-warning)]'}`} />
                <span><span className="font-semibold text-[var(--ds-ink)]">{n.tool || 'system'}</span>: {n.message}{n.at ? ` · ${new Date(n.at).toLocaleTimeString()}` : ''}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
};
