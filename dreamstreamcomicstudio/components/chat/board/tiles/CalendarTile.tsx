import React from 'react';
import type { CalendarAgendaArtifact } from '../../../../apiTypes';
import type { BoardTile, TileSize } from '../../../../shared/board/types';
import { fetchAgenda } from '../../../../services/calendarApi';
import { fetchConnections } from '../../../../services/connectorsApi';
import { CalendarAgenda } from '../../artifacts/CalendarAgenda';
import { TileLoading, TileNotice, TilePad } from './TileState';
import { useConnected } from './useConnected';

/** Editing is offered only when the person granted it. */
const canEdit = (scopes: string[]): boolean => (scopes || []).some((s) => /\/auth\/calendar(\.events)?$/.test(s));

const loadCalendar = async (): Promise<CalendarAgendaArtifact | null> => {
  const account = (await fetchConnections()).find((c) => c.connectorId === 'google_calendar' && (c.status === 'connected' || c.status === 'syncing'));
  if (!account) return null;
  const agenda = await fetchAgenda(account.id, { days: 45 });
  return {
    connectionId: account.id,
    account: account.accountIdentifier,
    accountLabel: account.accountLabel,
    canWrite: canEdit(account.grantedScopes),
    timezone: agenda.timezone,
    window: agenda.window,
    events: agenda.events
  };
};

export const CalendarTile: React.FC<{ tile: BoardTile; size: TileSize; round: number; onConnect: () => void; frame: (card: React.ReactNode) => React.ReactNode }> = ({ tile, size, round, onConnect, frame }) => {
  const view = tile.args.view === 'week' ? 'week' : tile.args.view === 'month' ? 'month' : 'agenda';
  const { state, reload } = useConnected(loadCalendar, String(round));
  if (state.phase === 'loading') return <TilePad><TileLoading words="Getting your calendar" size={size} since={state.since} /></TilePad>;
  if (state.phase === 'disconnected')
    return <TilePad><TileNotice title="Your calendar is not connected" text="Connect Google Calendar to see what is coming up." actions={[{ label: 'Connect', onClick: onConnect, primary: true }]} /></TilePad>;
  if (state.phase === 'failed') return <TilePad><TileNotice tone="alert" title="Could not load your calendar" text={state.failure.text} actions={[{ label: 'Retry', onClick: reload }]} /></TilePad>;
  return <>{frame(<CalendarAgenda key={`${state.data.connectionId}:${view}`} data={state.data} initialView={view} />)}</>;
};
