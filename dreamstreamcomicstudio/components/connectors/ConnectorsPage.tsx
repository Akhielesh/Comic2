// ============================================================================
// Connectors — managed in Chat Studio → Settings → Connectors
// ============================================================================
//
// macOS-settings-style grouped rows (not a marketing card grid) so it sits cleanly
// inside the settings modal. Catalog + live-connection management (status, force
// re-sync, reconnect, disconnect). Built on the calm-studio --ds-* tokens via the
// shadcn-pattern primitives in ./ui. OAuth uses a consent popup (services/connectorSignIn.ts);
// API-key connectors connect inline. GitHub connects through the flow the chat cards use too
// (useGithubConnect), inside its dialog, and lists the repositories the agent may work in.
// ============================================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plug,
  RefreshCw,
  Trash2,
  RotateCw,
  Loader2,
  Plus,
  AlertTriangle,
  CheckCircle2,
  Settings2,
  X
} from 'lucide-react';
import { Skeleton } from '../studio/kit/Shimmer';
import { ConnectorIcon, statusVisual } from './connectorIcons';
import { Button, Group, IconTile, Section } from './ui';
import { ConnectDialog } from './ConnectDialog';
import { GithubRepositories } from './GithubRepositories';
import { GoogleConnectDialog } from './GoogleConnectDialog';
import { isGithubEntry, signInReady } from './useGithubConnect';
import {
  fetchCatalog,
  fetchConnections,
  connectConnector,
  connectGoogleServices,
  syncConnection,
  disconnectConnection,
  type CatalogEntry,
  type ConnectionSummary
} from '../../services/connectorsApi';
import { appStatus } from '../../services/appStatus';
import { GITHUB_CONNECTOR_ID } from '../../shared/github';
import { FINISHED_ELSEWHERE, connectedName, mayBeLinked, onSignInReturned, openSignIn, signInProblem, stillOpen, type SignInAttempt } from '../../services/connectorSignIn';

/** `stays`: until it is dismissed, or the next sign-in comes to something. */
type Toast = { id: number; tone: 'success' | 'error' | 'info'; message: string; stays?: boolean };

const works = (c: ConnectionSummary): boolean => c.status === 'connected' || c.status === 'syncing';

export const ConnectorsPage: React.FC<{ onBack?: () => void; embedded?: boolean }> = ({ onBack, embedded }) => {
  const [catalog, setCatalog] = useState<CatalogEntry[] | null>(null);
  const [connections, setConnections] = useState<ConnectionSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dialogEntry, setDialogEntry] = useState<CatalogEntry | null>(null);
  const [googleDialogOpen, setGoogleDialogOpen] = useState(false);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [busyConn, setBusyConn] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);
  const signIn = useRef<SignInAttempt | null>(null);

  const pushToast = useCallback((tone: Toast['tone'], message: string, stays = false) => {
    const id = ++toastSeq.current;
    setToasts((t) => [...t, { id, tone, message, stays }]);
    if (!stays) setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  const refreshConnections = useCallback(async (): Promise<ConnectionSummary[] | null> => {
    try {
      const now = await fetchConnections();
      setConnections(now);
      return now;
    } catch (err) {
      pushToast('error', (err as Error)?.message || 'Could not load connections');
      return null;
    }
  }, [pushToast]);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [cat, conns] = await Promise.all([fetchCatalog(), fetchConnections()]);
      setCatalog(cat);
      setConnections(conns);
    } catch (err) {
      setLoadError((err as Error)?.message || 'Could not load connectors');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A sign-in this page no longer waits for (it was reloaded, the window was blocked, looked closed or took long) is finished by
  // App.tsx, which also says how it went.
  useEffect(
    () =>
      onSignInReturned(({ provider, linked }) => {
        if (provider === 'google') setToasts((t) => t.filter((x) => !x.stays)); // they are about Google's window
        else if (linked) setDialogEntry((open) => (open && isGithubEntry(open) ? null : open));
        void refreshConnections();
      }),
    [refreshConnections]
  );

  // One click beside the settings leaves this page: the person may still be at work in the window.
  useEffect(() => () => signIn.current?.leave(), []);

  /** Wait for the consent window and say how it ended. */
  const awaitSignIn = useCallback(
    async (attempt: SignInAttempt) => {
      const before = new Set((connections ?? []).filter(works).map((c) => c.id));
      setToasts((t) => t.filter((x) => !x.stays));
      const end = await attempt.result;
      if (signIn.current === attempt) signIn.current = null;
      setConnecting(null);
      if (end.kind === 'cancelled') return;
      if (end.kind === 'timed_out') pushToast('info', stillOpen('google'), true);
      // Also after a closed window: the services switched off before it opened are gone.
      const now = await refreshConnections();
      if (end.kind === 'elsewhere') pushToast('info', FINISHED_ELSEWHERE);
      if (end.kind !== 'answered') return;
      // When nobody said how it ended, what works now and did not before was connected by it.
      const added = mayBeLinked(end.error) ? (now ?? []).filter((c) => works(c) && !before.has(c.id)).map((c) => c.connectorId) : [];
      if (end.error && !added.length) {
        const detail = signInProblem(end.error, 'google');
        pushToast('error', `Couldn't connect: ${detail}`);
        appStatus.report('error', 'Connection failed', { detail, source: 'connectors' });
      } else if (end.connected || added.length) {
        pushToast('success', `${connectedName(end.connected || added.join(','))} connected`);
      }
    },
    [connections, pushToast, refreshConnections]
  );

  // Mirror the connect lifecycle into the global status bar, so "Connecting Gmail…" shows
  // there (and clears) without anyone watching the per-button spinner.
  useEffect(() => {
    if (!connecting) return;
    const name = connecting === 'google' ? 'Google' : catalog?.find((c) => c.id === connecting)?.displayName || connecting;
    const aid = appStatus.begin(`Connecting ${name}…`);
    return () => appStatus.end(aid);
  }, [connecting, catalog]);

  const handleConnect = useCallback(
    async (entry: CatalogEntry, apiKey?: string) => {
      if (connecting) return;
      setConnecting(entry.id);
      // Reserve the window inside the click; browsers can block window.open after the API request.
      const attempt = entry.authType === 'user_oauth' && !apiKey ? openSignIn('google') : null;
      signIn.current = attempt;
      try {
        const result = await connectConnector(entry.id, attempt ? await attempt.start() : { apiKey: apiKey || '' });
        if (result.mode === 'completed') {
          attempt?.cancel();
          setDialogEntry(null);
          setConnecting(null);
          pushToast('success', `${entry.displayName} connected`);
          await refreshConnections();
          return;
        }
        if (!attempt) throw new Error('Connection failed');
        attempt.go(result.authorizationUrl);
        setDialogEntry(null);
        await awaitSignIn(attempt);
      } catch (err) {
        attempt?.cancel();
        const msg = (err as Error)?.message || 'Connection failed';
        setConnecting(null);
        pushToast('error', msg);
        appStatus.report('error', `Couldn't connect ${entry.displayName}`, { detail: msg, source: 'connectors' });
      }
    },
    [awaitSignIn, connecting, pushToast, refreshConnections]
  );

  // Seamless multi-service Google flow: disconnect any removed services, then (if new
  // services were added) run ONE consent covering the full selection.
  const handleGoogleSubmit = useCallback(
    async (selected: string[], toDisconnect: string[]) => {
      if (connecting) return;
      const connectedSet = new Set((connections || []).map((c) => c.connectorId));
      const needConsent = selected.some((id) => !connectedSet.has(id));
      setConnecting('google');
      const attempt = needConsent ? openSignIn('google') : null;
      signIn.current = attempt;
      try {
        for (const id of toDisconnect) {
          const conns = (connections || []).filter((c) => c.connectorId === id);
          for (const c of conns) await disconnectConnection(c.id);
        }
        if (attempt) {
          const { authorizationUrl } = await connectGoogleServices(selected, await attempt.start());
          attempt.go(authorizationUrl);
          setGoogleDialogOpen(false);
          await awaitSignIn(attempt);
        } else {
          setGoogleDialogOpen(false);
          setConnecting(null);
          if (toDisconnect.length) pushToast('success', 'Google services updated');
          await refreshConnections();
        }
      } catch (err) {
        attempt?.cancel();
        const msg = (err as Error)?.message || 'Could not update Google services';
        setConnecting(null);
        pushToast('error', msg);
        appStatus.report('error', "Couldn't update Google services", { detail: msg, source: 'connectors' });
      }
    },
    [awaitSignIn, connecting, connections, pushToast, refreshConnections]
  );

  const handleSync = useCallback(
    async (conn: ConnectionSummary) => {
      setBusyConn(conn.id);
      const label = conn.accountLabel || conn.accountIdentifier || conn.connectorId;
      const aid = appStatus.begin(`Syncing ${label}…`);
      try {
        await syncConnection(conn.id);
        pushToast('info', 'Sync started');
        await refreshConnections();
        setTimeout(() => void refreshConnections(), 4000);
      } catch (err) {
        const msg = (err as Error)?.message || 'Sync failed to start';
        pushToast('error', msg);
        appStatus.report('error', `Sync failed: ${label}`, { detail: msg, source: 'connectors' });
      } finally {
        appStatus.end(aid);
        setBusyConn(null);
      }
    },
    [pushToast, refreshConnections]
  );

  const handleDisconnect = useCallback(
    async (conn: ConnectionSummary) => {
      const entry = catalog?.find((c) => c.id === conn.connectorId);
      const after =
        entry && isGithubEntry(entry)
          ? ' DreamStream forgets this sign-in and the repositories you allowed. Nothing on GitHub changes.'
          : entry && !entry.capabilities.syncable
            ? ''
            : ' This removes its synced data.';
      if (!window.confirm(`Disconnect ${conn.accountLabel || conn.accountIdentifier}?${after}`)) return;
      setBusyConn(conn.id);
      try {
        await disconnectConnection(conn.id);
        pushToast('success', 'Disconnected');
        await refreshConnections();
      } catch (err) {
        pushToast('error', (err as Error)?.message || 'Disconnect failed');
      } finally {
        setBusyConn(null);
      }
    },
    [catalog, pushToast, refreshConnections]
  );

  const handleReconnect = useCallback(
    (conn: ConnectionSummary) => {
      const entry = catalog?.find((c) => c.id === conn.connectorId);
      if (!entry) return;
      if (entry.authType === 'api_key' || isGithubEntry(entry)) setDialogEntry(entry);
      else void handleConnect(entry);
    },
    [catalog, handleConnect]
  );

  const connectionsByConnector = useMemo(() => {
    const map = new Map<string, ConnectionSummary[]>();
    for (const c of connections || []) {
      const arr = map.get(c.connectorId) || [];
      arr.push(c);
      map.set(c.connectorId, arr);
    }
    return map;
  }, [connections]);

  // Google OAuth services group into ONE row + one consent; everything else stays a
  // standalone row.
  const googleServices = useMemo(() => (catalog || []).filter((c) => c.providerGroup === 'google'), [catalog]);
  const otherCatalog = useMemo(() => (catalog || []).filter((c) => c.providerGroup !== 'google'), [catalog]);
  const googleConnectedIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of connections || []) if (googleServices.some((g) => g.id === c.connectorId)) ids.add(c.connectorId);
    return ids;
  }, [connections, googleServices]);
  const googleConfigured = googleServices.some((g) => g.configured);

  const isLoading = catalog === null || connections === null;
  const hasConnections = (connections?.length ?? 0) > 0;

  return (
    <div className={embedded ? 'text-[var(--ds-ink)]' : 'min-h-screen bg-[var(--ds-canvas)] text-[var(--ds-ink)]'}>
      <div className={embedded ? '' : 'mx-auto max-w-2xl px-4 py-8 sm:px-6 md:py-10'}>
        {!embedded && (
          <header className="mb-6 flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Plug className="h-6 w-6 text-[var(--ds-accent)]" aria-hidden />
                <h1 className="text-2xl font-semibold tracking-tight">Connectors</h1>
              </div>
              <p className="mt-1 max-w-xl text-sm text-[var(--ds-muted)]">
                Connect your accounts so the assistant can use that data in chat, analysis and dashboards.
              </p>
            </div>
            {onBack && (
              <Button variant="outline" size="sm" onClick={onBack}>
                Back
              </Button>
            )}
          </header>
        )}

        {loadError && (
          <div className="mb-5 flex items-center gap-2 rounded-xl border border-[color:color-mix(in_srgb,var(--ds-danger-mark)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ds-danger-mark)_10%,transparent)] px-4 py-3 text-sm text-[var(--ds-danger-text)]">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {loadError}
            <button onClick={() => void load()} className="ml-auto font-medium underline">
              Retry
            </button>
          </div>
        )}

        {isLoading && loadError ? null : isLoading ? (
          <Group>
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-3 p-4">
                <Skeleton className="h-9 w-9" />
                <div className="flex-1">
                  <Skeleton className="h-3.5 w-1/3" />
                  <Skeleton className="mt-2 h-3 w-2/3" />
                </div>
                <Skeleton className="h-8 w-20" pill />
              </div>
            ))}
          </Group>
        ) : (
          <>
            {hasConnections && (
              <Section
                title="Your connections"
                subtitle="Review permissions, sync data, or reconnect an account."
              >
                <Group>
                  {connections!.map((conn) => (
                    <ConnectionRow
                      key={conn.id}
                      conn={conn}
                      entry={catalog?.find((c) => c.id === conn.connectorId)}
                      busy={busyConn === conn.id || connecting === conn.connectorId}
                      onSync={() => handleSync(conn)}
                      onDisconnect={() => handleDisconnect(conn)}
                      onReconnect={() => handleReconnect(conn)}
                    />
                  ))}
                </Group>
              </Section>
            )}

            <Section
              title="Add a connection"
              subtitle="Choose which services to connect. You can disconnect them anytime."
            >
              {catalog && catalog.length > 0 ? (
                <Group>
                  {googleServices.length > 0 && (
                    <GoogleRow
                      services={googleServices}
                      connectedIds={googleConnectedIds}
                      configured={googleConfigured}
                      connecting={connecting === 'google'}
                      onManage={() => setGoogleDialogOpen(true)}
                    />
                  )}
                  {otherCatalog.map((entry) => (
                    <ProviderRow
                      key={entry.id}
                      entry={entry}
                      connectionCount={connectionsByConnector.get(entry.id)?.length ?? 0}
                      connecting={connecting === entry.id}
                      onConnect={() => setDialogEntry(entry)}
                    />
                  ))}
                </Group>
              ) : (
                <Group>
                  <div className="p-8 text-center">
                    <Plug className="mx-auto h-7 w-7 text-[var(--ds-faint)]" aria-hidden />
                    <p className="mt-2 text-sm text-[var(--ds-muted)]">No connectors are available yet.</p>
                  </div>
                </Group>
              )}
            </Section>
          </>
        )}
      </div>

      {dialogEntry && (
        <ConnectDialog
          entry={dialogEntry}
          submitting={connecting === dialogEntry.id}
          connections={connections ?? []}
          onSubmit={(apiKey) => void handleConnect(dialogEntry, apiKey)}
          onConnected={() => {
            setDialogEntry(null);
            pushToast('success', `${dialogEntry.displayName} connected`);
            void refreshConnections();
          }}
          onClose={() => setDialogEntry(null)}
        />
      )}

      {googleDialogOpen && (
        <GoogleConnectDialog
          services={googleServices}
          connectedIds={googleConnectedIds}
          configured={googleConfigured}
          submitting={connecting === 'google'}
          onSubmit={(selected, toDisconnect) => void handleGoogleSubmit(selected, toDisconnect)}
          onClose={() => setGoogleDialogOpen(false)}
        />
      )}

      {/* Toasts */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[120] flex w-full max-w-sm flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2 rounded-xl border px-4 py-3 text-sm shadow-lg backdrop-blur-md ${
              t.tone === 'success'
                ? 'border-[color:color-mix(in_srgb,var(--ds-success)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ds-success)_10%,transparent)] text-[var(--ds-success-text)]'
                : t.tone === 'error'
                  ? 'border-[color:color-mix(in_srgb,var(--ds-danger-mark)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ds-danger-mark)_10%,transparent)] text-[var(--ds-danger-text)]'
                  : 'border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] text-[var(--ds-ink)]'
            }`}
          >
            {t.tone === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : t.tone === 'error' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            ) : null}
            <span className="flex-1">{t.message}</span>
            <button
              onClick={() => setToasts((arr) => arr.filter((x) => x.id !== t.id))}
              aria-label="Dismiss"
              className="opacity-60 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

// ---- small inline bits ------------------------------------------------------

const ConnectedBadge: React.FC<{ count?: number }> = ({ count = 1 }) => (
  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[color:color-mix(in_srgb,var(--ds-success)_10%,transparent)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ds-success-text)]">
    <CheckCircle2 className="h-3 w-3" /> Connected{count > 1 ? ` · ${count}` : ''}
  </span>
);

const NotConfiguredBadge: React.FC<{ name: string }> = ({ name }) => (
  <span
    title={`${name} is not set up on this server yet.`}
    className="shrink-0 rounded-full bg-[color:color-mix(in_srgb,var(--ds-warning)_10%,transparent)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ds-warning-text)]"
  >
    Unavailable
  </span>
);

// ---- Google group row (one row, one consent for the whole suite) ------------

const GoogleRow: React.FC<{
  services: CatalogEntry[];
  connectedIds: Set<string>;
  configured: boolean;
  connecting: boolean;
  onManage: () => void;
}> = ({ services, connectedIds, configured, connecting, onManage }) => {
  const connected = connectedIds.size > 0;
  return (
    <div className="flex items-start gap-3 p-3 sm:p-4">
      <IconTile className="h-10 w-10">
        <Plug className="h-5 w-5" aria-hidden />
      </IconTile>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">Google</span>
          {connected ? <ConnectedBadge count={connectedIds.size} /> : !configured && <NotConfiguredBadge name="Google" />}
        </div>
        <p className="mt-0.5 text-xs text-[var(--ds-muted)]">
          Gmail, Drive, Calendar, Sheets &amp; YouTube — one sign-in for the services you pick.
        </p>
        <div className="mt-2 flex flex-wrap gap-1">
          {services.map((s) => {
            const on = connectedIds.has(s.id);
            return (
              <span
                key={s.id}
                title={`${s.displayName}${on ? ' (connected)' : ''}`}
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] ${
                  on ? 'bg-[color:color-mix(in_srgb,var(--ds-success)_10%,transparent)] text-[var(--ds-success-text)]' : 'bg-[var(--ds-well)] text-[var(--ds-muted)]'
                }`}
              >
                <ConnectorIcon name={s.icon} className="h-3 w-3" />
                {s.displayName.replace(/^Google /, '')}
              </span>
            );
          })}
        </div>
      </div>
      <Button
        size="sm"
        variant={connected ? 'outline' : 'primary'}
        onClick={onManage}
        disabled={connecting}
        className="mt-0.5 shrink-0"
      >
        {connecting ? <Loader2 className="animate-spin" /> : connected ? <Settings2 /> : <Plug />}
        {connected ? 'Manage' : 'Connect'}
      </Button>
    </div>
  );
};

// ---- Standalone provider row (Maps, …) --------------------------------------

const ProviderRow: React.FC<{
  entry: CatalogEntry;
  connectionCount: number;
  connecting: boolean;
  onConnect: () => void;
}> = ({ entry, connectionCount, connecting, onConnect }) => {
  const connected = connectionCount > 0;
  return (
    <div className="flex items-center gap-3 p-3 sm:p-4">
      <IconTile className="h-10 w-10">
        <ConnectorIcon name={entry.icon} className="h-5 w-5" />
      </IconTile>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{entry.displayName}</span>
          {connected ? <ConnectedBadge count={connectionCount} /> : !entry.configured && <NotConfiguredBadge name={entry.displayName} />}
          <span className="rounded bg-[var(--ds-well)] px-1.5 py-0.5 text-[10px] text-[var(--ds-muted)]">
            {entry.authType === 'api_key' ? 'API key' : isGithubEntry(entry) && !signInReady(entry) ? 'Token' : 'OAuth'}
          </span>
        </div>
        <p className="mt-0.5 line-clamp-2 text-xs text-[var(--ds-muted)]">{entry.description}</p>
      </div>
      <Button
        size="sm"
        variant={connected ? 'outline' : 'primary'}
        onClick={onConnect}
        disabled={connecting}
        className="shrink-0"
      >
        {connecting ? <Loader2 className="animate-spin" /> : connected ? <Plus /> : <Plug />}
        {connected ? 'Add' : 'Connect'}
      </Button>
    </div>
  );
};

// ---- Connection (management) row --------------------------------------------

const ConnectionRow: React.FC<{
  conn: ConnectionSummary;
  entry?: CatalogEntry;
  busy: boolean;
  onSync: () => void;
  onDisconnect: () => void;
  onReconnect: () => void;
}> = ({ conn, entry, busy, onSync, onDisconnect, onReconnect }) => {
  const vis = statusVisual(conn.status);
  const StatusIcon = vis.Icon;
  const syncable = entry?.capabilities.syncable ?? false;
  const scopeSummary = conn.grantedScopes.map((s) => s.split('/').pop()).filter(Boolean).join(', ');
  const meta = [
    entry?.displayName || conn.connectorId,
    conn.sync?.itemsSynced ? `${conn.sync.itemsSynced.toLocaleString()} items` : null,
    // A connector with nothing to sync says nothing about syncing.
    !syncable ? null : conn.lastSyncAt ? `synced ${new Date(conn.lastSyncAt).toLocaleDateString()}` : 'not synced yet'
  ]
    .filter(Boolean)
    .join(' · ');

  const repositories = conn.connectorId === GITHUB_CONNECTOR_ID && conn.status === 'connected';

  return (
    <div className="p-3 sm:p-4">
      <div className="flex items-center gap-3">
        <IconTile className="h-10 w-10">
          <ConnectorIcon name={entry?.icon || 'Plug'} className="h-5 w-5" />
        </IconTile>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium" title={scopeSummary ? `Access: ${scopeSummary}` : undefined}>
              {conn.accountLabel || conn.accountIdentifier}
            </span>
            <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${vis.tint}`}>
              <StatusIcon className={`h-3 w-3 ${conn.status === 'syncing' ? 'animate-spin' : ''}`} /> {vis.label}
            </span>
          </div>
          <p className="truncate text-xs text-[var(--ds-muted)]">{meta}</p>
          {conn.lastError && (conn.status === 'error' || vis.needsReconnect) && (
            <p
              className={`mt-0.5 line-clamp-2 text-[11px] ${conn.status === 'error' ? 'text-[var(--ds-danger-text)]' : 'text-[var(--ds-warning-text)]'}`}
              title={conn.lastError}
            >
              {conn.lastError}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {vis.needsReconnect ? (
            <Button size="sm" variant="primary" onClick={onReconnect} disabled={busy}>
              <RotateCw /> Reconnect
            </Button>
          ) : (
            syncable && (
              <Button
                size="icon"
                variant="ghost"
                title="Sync now"
                aria-label="Sync now"
                onClick={onSync}
                disabled={busy || conn.status === 'syncing'}
              >
                <RefreshCw className={busy ? 'animate-spin' : ''} />
              </Button>
            )
          )}
          <Button
            size="icon"
            variant="destructive"
            title="Disconnect"
            aria-label="Disconnect"
            onClick={onDisconnect}
            disabled={busy}
          >
            <Trash2 />
          </Button>
        </div>
      </div>
      {repositories && (
        <div className="mt-3 border-t border-[var(--ds-hairline-soft)] pt-3 sm:ml-[52px]">
          <GithubRepositories connectionId={conn.id} />
        </div>
      )}
    </div>
  );
};
