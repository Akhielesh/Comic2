// Dashboards: the person's boards, and which one is open. The board itself is components/chat/board/BoardView.tsx.
//
// Keep it sleepable (CLAUDE.md): no tile reads on a timer. A tile reads when it first comes on screen, when it is
// refreshed or edited, and on a return (focus, the tab visible again) once its data is older than its kind goes stale.
import React, { useEffect, useMemo, useState } from 'react';
import { OPEN_DASHBOARD_EVENT, consumePendingOpenDashboard, listDashboards, pendingOpenDashboard } from '../../services/customDashboards';
import { getDataset } from '../../services/board/datasets';
import { settleTripDates, tripBoardFor, tripIdsOn } from '../../services/board/tripBoard';
import { persistUiState, resolveInitialUiState } from '../../services/viewState';
import { pickedNames, researchOf, savedView } from '../../shared/board/data/tripBoard';
import type { TripBoardSaved } from '../../shared/board/data/types';
import { BoardView } from './board/BoardView';
import { useBoardOwner } from './board/useBoardOwner';
import { useBoards } from './board/useBoards';
import { tripInWords } from './trip/boardFacts';

export { AI_CHAT_TILE, EMBED_TILE } from './widgetCatalog';

const LAST_BOARD = 'ds.dashboards.active.v1';

/** A card's "Open dashboard" wins, then the address, then the board open last time. Only reads: React may ask for a first state more than once. */
const firstBoard = (): string | null => {
  const ids = new Set(listDashboards().map((d) => d.id));
  const asked = pendingOpenDashboard();
  if (asked && ids.has(asked)) return asked;
  const remembered = resolveInitialUiState('dashboards.board', 'board', (v: string): v is string => ids.has(v), '');
  if (remembered) return remembered;
  try {
    const stored = window.localStorage.getItem(LAST_BOARD);
    if (stored && ids.has(stored)) return stored;
  } catch {
    /* storage blocked: open the first board */
  }
  return listDashboards()[0]?.id ?? null;
};

export interface DashboardsViewProps {
  sidebarControl?: React.ReactNode;
  /**
   * A question for the chat. `tripIds`: the trips on the board it was asked on, whose own chat can change them. `about`:
   * the same trips in words, for a chat that has never seen them.
   */
  onAsk?: (text: string, tripIds: string[], about: () => string) => void;
}

/** Saved trips as their pages show them: the dates of the slider and what is picked. */
const tripsInWords = (tripIds: readonly string[]): string => {
  settleTripDates();
  return tripIds.flatMap((id) => {
    const at = tripBoardFor(id);
    const dataset = at ? getDataset(at.datasetId) : null;
    const board = dataset?.kind === 'tripboard' ? researchOf(dataset.data as TripBoardSaved) : null;
    if (!board) return [];
    const { view, marks } = savedView(dataset!.data as TripBoardSaved, board);
    return [tripInWords(board, view.when, pickedNames(board, marks.picked))];
  }).join('\n\n');
};

export const DashboardsView: React.FC<DashboardsViewProps> = ({ sidebarControl, onAsk }) => {
  const boards = useBoards();
  const owner = useBoardOwner();
  const [openId, setOpenId] = useState<string | null>(firstBoard);
  const board = boards.find((b) => b.id === openId) ?? boards[0] ?? null;
  const id = board?.id ?? null;

  // It is open now, so the next visit does not go there by itself.
  useEffect(() => void consumePendingOpenDashboard(), []);

  useEffect(() => {
    persistUiState('dashboards.board', 'board', id);
    try {
      if (id) window.localStorage.setItem(LAST_BOARD, id);
      else window.localStorage.removeItem(LAST_BOARD);
    } catch {
      /* storage blocked: the address still says which board is open */
    }
  }, [id]);

  // A chat card asked for a board while this view is already open.
  useEffect(() => {
    const onOpen = (event: Event) => {
      const wanted = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (!wanted) return;
      consumePendingOpenDashboard();
      setOpenId(wanted);
    };
    window.addEventListener(OPEN_DASHBOARD_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_DASHBOARD_EVENT, onOpen);
  }, []);

  const ask = useMemo(() => {
    if (!onAsk) return undefined;
    return (text: string) => {
      const trips = board ? tripIdsOn(board) : [];
      onAsk(text, trips, () => tripsInWords(trips));
    };
  }, [onAsk, board]);

  // The next account gets a board view of its own: no half-typed command, open form or loaded inbox is carried over.
  return <BoardView key={owner} boards={boards} board={board} onSwitch={setOpenId} sidebarControl={sidebarControl} onAsk={ask} />;
};

export default DashboardsView;
