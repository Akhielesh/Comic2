// One board on screen: who is on top of it (switcher, agent bar, brief, suggestions), what it holds, and everything
// a person can do to it. Every change goes through commitOps, answers with a receipt, and can be undone.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { Board, BoardOp, BoardSuggestion, BoardTile, By, NewTile, TileSummaries } from '../../../shared/board/types';
import type { DatasetKind } from '../../../shared/board/data/types';
import { useWaitingForAccount } from '../../../services/board/accountCopy';
import { commitOps, undoChange, type CommitResult, type HistoryEntry } from '../../../services/board/commit';
import { BOARD_TILE_OPENED, tellTileOpened, type BoardTileOpened } from '../../../services/board/events';
import type { CommandResult } from '../../../services/board/runCommand';
import { datasetReader, defaultDataset, loadDatasets, useStayingRows } from '../../../services/board/datasets';
import { markRows, plantBoard } from '../../../services/board/seeds';
import { recordFailure, recordOpen, recordRefresh } from '../../../services/board/signals';
import { personalTile } from '../../../shared/board/tileKinds';
import { removeTripsOf, type PicksResult } from '../../../services/board/tripBoard';
import { changedHere, getDashboard, listDashboards, newBoardId, removeDashboard, saveBoard, updateDashboard } from '../../../services/customDashboards';
import { deriveSmartPicks, tileKey, type SmartPick } from '../../../services/smartPicks';
import { getChatMemory, listChatSessions } from '../../../services/chatStorage';
import { useAuth } from '../../../contexts/AuthContext';
import { cn } from '../../../lib/utils';
import { Button, IconButton, PRESENCE_EXIT_MS, announce, prefersReducedMotion } from '../../ds';
import { CANVAS_BG, CLIP_TEXT, DENSITY, FOCUS_RING, HEADING, MUTED, RADIUS_PANEL, RADIUS_PILL, Z } from '../studioDesign';
import { toast } from './accountToast';
import { AddPanel, AddSheet } from './AddSheet';
import { BOARD_BAR_ROOM, BoardAgentBar } from './agent/BoardAgentBar';
import { BoardCanvas, type CanvasHandle } from './BoardCanvas';
import { ConnectDialog, DeleteBoardDialog, NameDialog } from './BoardDialogs';
import type { SectionActions } from './BoardGrid';
import { BoardHero } from './BoardHero';
import { BoardMenu } from './BoardMenu';
import { useBoardSummaries } from './boardSummaries';
import { BoardSwitcher } from './BoardSwitcher';
import { canRefreshTile, isLiveTile } from './BoardTile';
import type { BoardActions } from './boardActions';
import { EmptyBoards } from './EmptyBoards';
import { FocusView } from './FocusView';
import { ImportSheet } from './import/ImportSheet';
import { nextForBoard } from './NextForBoard';
import { startSpace, type StartingSpace } from './startingSpaces';
import { SuggestionStrip } from './SuggestionStrip';
import { TileEditDialog } from './TileForm';
import { SIZE_NAMES, densityFor } from './tileSizes';
import { tileStore } from './tileStore';
import { tileName } from './tileWords';
import type { DropPlace } from './useTileDrag';
import { TILE_FOR } from './data/personalTiles';
import { clearFieldWords, fieldWordsWaiting, putFieldWords } from './data/fieldWords';
import { rememberNote, turnToNote } from './data/shownNote';
import { TripPage, isTripPage } from './tiles/TripBoardTile';

const NOT_SAVED = 'Not saved: this browser’s storage is full.';
/** Long enough for a tile's own code to arrive before the tile is opened in full instead. */
const FIELD_WAIT_MS = 700;
const LIT_MS = 2600;
const NONE: ReadonlySet<string> = new Set();
/** Pasted text this long, or in rows, is data; anything shorter is something to look up. */
const DATA_CHARS = 80;

/** Reads every tile's state, so only what is inside renders when a tile loads. */
const WithSummaries: React.FC<{ board: Board | null; children: (summaries: TileSummaries) => React.ReactNode }> = ({ board, children }) => <>{children(useBoardSummaries(board))}</>;

const isTyping = (el: EventTarget | null) => el instanceof HTMLElement && (el.matches('input, textarea, select') || el.isContentEditable);

const usePhone = (): boolean => {
  const query = '(max-width: 639px)';
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const read = () => setPhone(media.matches);
    media.addEventListener?.('change', read);
    return () => media.removeEventListener?.('change', read);
  }, []);
  return phone;
};

type Panel =
  | { kind: 'new' }
  | { kind: 'add'; text?: string }
  | { kind: 'import'; data?: DatasetKind; text?: string; file?: File }
  | { kind: 'open'; tileId: string }
  | { kind: 'edit'; tileId: string }
  | { kind: 'rename' }
  | { kind: 'section'; tileId?: string; sectionId?: string }
  | { kind: 'connect' }
  | { kind: 'delete' };

export interface BoardViewProps {
  boards: readonly Board[];
  board: Board | null;
  onSwitch: (id: string | null) => void;
  sidebarControl?: React.ReactNode;
  onAsk?: (text: string) => void;
}

export const BoardView: React.FC<BoardViewProps> = ({ boards, board, onSwitch, sidebarControl, onAsk }) => {
  const { user } = useAuth();
  const phone = usePhone();
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<CanvasHandle>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [flashed, setLit] = useState<ReadonlySet<string>>(NONE);
  const [pointed, setPointed] = useState<ReadonlySet<string>>(NONE);
  const [holding, setHolding] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [touched, setTouched] = useState<string | undefined>();
  const [dropping, setDropping] = useState(false);
  const [titles, setTitles] = useState<string[]>([]);
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  /** True while something from this page is dragged, which is not something to add. */
  const ours = useRef(false);
  const boardId = board?.id ?? null;
  const latest = useRef(board);
  latest.current = board;

  // ---------------------------------------------------------------- telling people what happened ----------

  const light = useCallback((ids: readonly string[], look = false) => {
    // An outline around most of the board points at nothing.
    if (ids.length > 4 && ids.length > (latest.current?.tiles.length ?? 0) / 2) return setLit(NONE);
    setLit(new Set(ids));
    if (!look || !ids[0]) return;
    window.requestAnimationFrame(() => {
      // A trip's page is not in the grid, so it is found by its name on the page.
      const el = canvas.current?.tileElement(ids[0]) ?? scroller.current?.querySelector<HTMLElement>(`[data-tile-id="${CSS.escape(ids[0])}"]`);
      // A tile still gliding is measured where it was, so wait until it has landed.
      void Promise.allSettled((el?.getAnimations?.() ?? []).map((a) => a.finished)).then(() => el?.scrollIntoView?.({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' }));
    });
  }, []);
  useEffect(() => {
    if (!flashed.size) return;
    const timer = window.setTimeout(() => setLit(NONE), LIT_MS);
    return () => window.clearTimeout(timer);
  }, [flashed]);
  /** Outlined for as long as the words about them are pointed at. */
  const point = useCallback((ids: readonly string[]) => setPointed((now) => (ids.length ? new Set(ids) : now.size ? NONE : now)), []);
  const lit = useMemo(() => (pointed.size ? new Set([...flashed, ...pointed]) : flashed), [flashed, pointed]);

  const setLocked = useCallback((id: string, locked: boolean) => {
    updateDashboard(id, { locked });
    if (!!getDashboard(id)?.locked !== locked) toast({ title: NOT_SAVED, tone: 'error' });
    else announce(locked ? 'Board locked' : 'Board unlocked');
  }, []);

  const refused = useCallback(
    (result: CommitResult, id: string) => {
      if (result.reason === 'locked') toast({ title: 'This board is locked', tone: 'waiting', action: { label: 'Unlock', onClick: () => setLocked(id, false) } });
      else if (result.reason === 'storage') toast({ title: NOT_SAVED, message: 'Delete a board you no longer need, then try again.', tone: 'error' });
      else if (result.reason === 'missing') toast({ title: 'That change can no longer be undone.', tone: 'waiting' });
      else if (result.rejected.some((r) => r.reason === 'duplicate')) toast({ title: 'That is already on this board', tone: 'waiting' });
      else if (result.rejected.some((r) => r.reason === 'limit')) toast({ title: 'This board is full', message: 'Remove a tile to make room.', tone: 'waiting' });
    },
    [setLocked]
  );

  const undo = useCallback(
    (id: string, entryId?: string) => {
      const result = undoChange(id, entryId);
      if (!result.ok) return refused(result, id);
      light(result.touchedTileIds);
      toast({ title: result.receipt, duration: 3000 });
    },
    [light, refused]
  );

  /** The one way this view changes a board. */
  const change = useCallback(
    (ops: BoardOp[], by: By = 'you', label?: string): CommitResult | null => {
      const id = latest.current?.id;
      if (!id) return null;
      const result = commitOps(id, ops, { by, label });
      if (!result.ok) refused(result, id);
      else if (result.entry) {
        const { id: entryId } = result.entry;
        toast({ title: result.receipt, action: { label: 'Undo', onClick: () => undo(id, entryId) } });
      }
      return result;
    },
    [refused, undo]
  );

  // ---------------------------------------------------------------- reading ----------

  const readAgain = useCallback((ids: readonly string[]) => {
    const tiles = latest.current ? getDashboard(latest.current.id)?.tiles ?? [] : [];
    for (const id of ids) {
      const tile = tiles.find((t) => t.id === id);
      if (!tile) continue;
      if (isLiveTile(tile)) {
        tileStore.aim(id, tile);
        void tileStore.read(id, tile);
      } else if (canRefreshTile(tile)) tileStore.again(id);
    }
  }, []);

  /** The person asked for this tile again. Refreshing the whole board says nothing about any one tile, so it is not noted. */
  const refresh = useCallback(
    (ids: readonly string[]) => {
      const id = latest.current?.id;
      if (id) ids.forEach((tileId) => recordRefresh(id, tileId));
      readAgain(ids);
    },
    [readAgain]
  );

  // What happened to a tile feeds the suggestions: opened ones move up, ones that keep failing are offered a way out.
  useEffect(() => {
    const opened = (event: Event) => {
      const { boardId: id, tileId } = (event as CustomEvent<BoardTileOpened>).detail;
      recordOpen(id, tileId);
    };
    window.addEventListener(BOARD_TILE_OPENED, opened);
    const failed = tileStore.onFailure((tileId) => {
      const now = latest.current;
      if (now?.tiles.some((t) => t.id === tileId)) recordFailure(now.id, tileId);
    });
    return () => {
      window.removeEventListener(BOARD_TILE_OPENED, opened);
      failed();
    };
  }, []);

  const stayingRows = useStayingRows();
  const waiting = useWaitingForAccount();
  // "Add a note: buy milk" already said what the note says: it goes into the person's notes, not into a second question.
  // On a board nobody has touched here yet, another device may have done it already, so what the account holds comes first.
  useEffect(() => {
    if (!board?.tiles.length || (waiting && !changedHere(board.id))) return;
    let wanted = true;
    void loadDatasets().then(() => {
      const now = wanted ? getDashboard(board.id) : undefined;
      // A locked board stays as it is; only the mark that says where its rows are may change.
      const marked = now?.locked ? markRows(now) : null;
      const planted = now?.locked ? marked && { board: marked, notes: {} } : now && plantBoard(now);
      if (!planted) return;
      for (const [tileId, noteId] of Object.entries(planted.notes)) rememberNote(tileId, noteId);
      saveBoard(planted.board, { auto: true });
    });
    return () => {
      wanted = false;
    };
  }, [board?.id, board?.tiles, board?.locked, stayingRows, waiting]);

  // The person's other boards show the same money, so they are marked with this one, by the same rules.
  useEffect(() => {
    let wanted = true;
    void loadDatasets().then(() => {
      if (!wanted) return;
      for (const other of listDashboards()) {
        if (other.id === latest.current?.id || (waiting && !changedHere(other.id))) continue;
        const marked = markRows(other);
        if (marked) saveBoard(marked, { auto: true });
      }
    });
    return () => {
      wanted = false;
    };
  }, [stayingRows, waiting]);

  // ---------------------------------------------------------------- what a tile can ask for ----------

  const actions = useMemo<BoardActions>(() => {
    const tileOf = (id: string): BoardTile | undefined => latest.current?.tiles.find((t) => t.id === id);
    const touch = (id: string) => setTouched(id);
    return {
      touch,
      used(id) {
        const tile = tileOf(id);
        if (!tile || !latest.current) return;
        touch(id);
        tellTileOpened({ boardId: latest.current.id, tileId: id, tool: tile.tool });
      },
      menu: setMenuOpen,
      open(id) {
        const tile = tileOf(id);
        if (!tile || !latest.current) return;
        touch(id);
        setPanel({ kind: 'open', tileId: id });
        tellTileOpened({ boardId: latest.current.id, tileId: id, tool: tile.tool });
      },
      edit: (id) => setPanel({ kind: 'edit', tileId: id }),
      refresh: (id) => refresh([id]),
      resize(id, size) {
        const tile = tileOf(id);
        if (!tile) return;
        touch(id);
        change([{ op: 'size', tileId: id, size, density: densityFor(size) }], 'you', `Made ${tileName(tile)} ${SIZE_NAMES[size].toLowerCase()}`);
      },
      remove(id) {
        const el = canvas.current?.tileElement(id);
        const go = () => {
          const done = !!change([{ op: 'remove', tileId: id }])?.ok;
          if (done) tileStore.forget(id);
          return done;
        };
        if (!el || latest.current?.locked || prefersReducedMotion() || typeof el.animate !== 'function') return void go();
        // It leaves first; the others close the gap once it is gone. It comes back if the change was not saved.
        const leaving = el.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(0.96)' }], { duration: PRESENCE_EXIT_MS, fill: 'forwards' });
        window.setTimeout(() => !go() && leaving.cancel(), PRESENCE_EXIT_MS);
      },
      group(id, sectionId) {
        const at = latest.current?.tiles.findIndex((t) => t.id === id) ?? -1;
        if (at >= 0) change([{ op: 'move', tileId: id, toIndex: at, sectionId }]);
      },
      groupInNew: (id) => setPanel({ kind: 'section', tileId: id }),
      keepPrevious(id) {
        const before = tileStore.get(id).previous;
        if (before) change([{ op: 'update', tileId: id, args: before.args, label: before.label ?? null }], 'you', `Kept ${before.label || 'the earlier one'}`);
      },
      importData: (data, text) => setPanel({ kind: 'import', data, text }),
      connect: () => setPanel({ kind: 'connect' }),
      grab: (event, id) => canvas.current?.grab(event, id),
      grabKey: (event, id) => canvas.current?.grabKey(event, id),
      stretch: (event, id, edge) => canvas.current?.stretch(event, id, edge)
    };
  }, [change, refresh]);

  const sectionActions = useMemo<SectionActions>(
    () => ({
      toggle(section) {
        const board = latest.current;
        if (!board) return;
        // Folding a section is looking, not changing: no receipt, and on a locked board it lasts for this visit.
        if (board.locked) return setFolds((now) => ({ ...now, [section.id]: !section.collapsed }));
        const result = commitOps(board.id, [{ op: 'section_update', id: section.id, collapsed: !section.collapsed }], { by: 'you' });
        if (!result.ok) refused(result, board.id);
      },
      rename: (section) => setPanel({ kind: 'section', sectionId: section.id }),
      refresh: (section) => refresh((latest.current?.tiles ?? []).filter((t) => t.sectionId === section.id).map((t) => t.id)),
      remove: (section) => void change([{ op: 'section_remove', id: section.id }])
    }),
    [change, refresh, refused]
  );

  const move = useCallback(
    (id: string, place: DropPlace) => {
      // The grid counts its own tiles; the board's list also has the trip that is drawn above it.
      const others = (latest.current?.tiles ?? []).filter((t) => t.id !== id);
      const before = others.filter((t) => !isTripPage(t))[place.index];
      change([{ op: 'move', tileId: id, toIndex: before ? others.indexOf(before) : others.length, sectionId: place.sectionId }]);
    },
    [change]
  );

  const add = useCallback(
    (tile: NewTile, by: By = 'you') => {
      setPanel(null);
      const result = change([{ op: 'add', tile }], by);
      if (result?.ok) light(result.touchedTileIds, true);
      else if (result?.rejected.some((r) => r.reason === 'duplicate')) {
        const twin = latest.current?.tiles.find((t) => tileKey({ ...t }) === tileKey(tile));
        if (twin) light([twin.id], true);
      }
    },
    [change, light]
  );

  // ---------------------------------------------------------------- what the other parts hand back ----------

  const onSuggestion = useCallback(
    (suggestion: BoardSuggestion, auto = false) => {
      const id = latest.current?.id;
      if (id && suggestion.ops.length) {
        // The strip says what it did and holds the Undo, so nothing is said here.
        const result = commitOps(id, suggestion.ops, { by: 'suggestion', auto });
        if (!result.ok) return refused(result, id);
        readAgain(result.changedTileIds);
        light(result.touchedTileIds, true);
      }
      if (suggestion.needsImport) setPanel({ kind: 'import', data: suggestion.needsImport as DatasetKind });
    },
    [light, readAgain, refused]
  );

  const finishing = useRef(0);
  useEffect(() => () => window.clearTimeout(finishing.current), []);
  /** Words the bar could not read open the tile's own field with them in it. A tile too small for a field opens in full. */
  const finishIn = useCallback((tileId: string, words: string) => {
    putFieldWords(tileId, words);
    finishing.current = window.setTimeout(() => {
      if (fieldWordsWaiting(tileId) && latest.current?.tiles.some((t) => t.id === tileId)) setPanel({ kind: 'open', tileId });
    }, FIELD_WAIT_MS);
  }, []);
  const onCommand = useCallback(
    (result: CommandResult) => {
      window.clearTimeout(finishing.current);
      clearFieldWords();
      if (result.kind === 'created' || result.kind === 'applied' || result.kind === 'answer') {
        for (const [tileId, noteId] of Object.entries(result.notes ?? {})) turnToNote(tileId, noteId);
        if (result.open) finishIn(result.open.tileId, result.open.words);
      }
      if (result.kind === 'created') {
        setPanel(null);
        return onSwitch(result.boardId);
      }
      // The field that opens brings itself into view.
      if (result.kind === 'answer' && result.open) return light([result.open.tileId]);
      if (result.kind === 'answer' && result.tileIds?.length) return light(result.tileIds, true);
      if (result.kind !== 'applied') return;
      readAgain(result.changedTileIds);
      light(result.touchedTileIds, !result.open);
    },
    [finishIn, light, onSwitch, readAgain]
  );

  const onPicksSaved = useCallback(
    (result: PicksResult) => {
      const made = result.undo;
      toast({ title: result.says, ...(result.ok ? {} : { tone: 'waiting' as const }), ...(made ? { action: { label: 'Undo', onClick: () => undo(made.boardId, made.entryId) } } : {}) });
    },
    [undo]
  );

  const onImported = useCallback(
    (datasetId: string, kind: DatasetKind) => {
      setPanel(null);
      const current = latest.current ? getDashboard(latest.current.id) : undefined;
      const tool = TILE_FOR[kind];
      if (!current) return;
      const same = current.tiles.filter((t) => t.tool === tool);
      const showing = same.filter((t) => datasetReader.forTile(kind, t.datasetId)?.id === datasetId);
      if (showing.length) return light(showing.map((t) => t.id), true);
      const waiting = same.filter((t) => !t.datasetId);
      if (waiting.length) {
        change(waiting.map((t) => ({ op: 'update', tileId: t.id, datasetId })), 'you', waiting.length === 1 ? `Filled in ${tileName(waiting[0])}` : `Filled in ${waiting.length} tiles`);
        return light(waiting.map((t) => t.id), true);
      }
      add({ ...personalTile(tool), ...(defaultDataset(kind)?.id === datasetId ? {} : { datasetId }) });
    },
    [add, change, light]
  );

  // ---------------------------------------------------------------- boards ----------

  const start = (space: StartingSpace) => {
    const id = startSpace(space);
    if (!id) return void toast({ title: NOT_SAVED, tone: 'error' });
    onSwitch(id);
    setPanel(space.startWith ? { kind: 'import', data: space.startWith } : null);
  };
  const startEmpty = () => {
    start({ id: 'blank', name: boards.length ? 'New board' : 'My board', icon: '', description: '', group: 'live', tiles: [] });
    setPanel({ kind: 'rename' });
  };
  const deleteBoard = () => {
    if (!board) return;
    const next = boards.find((b) => b.id !== board.id)?.id ?? null;
    removeDashboard(board.id);
    setPanel(null);
    if (getDashboard(board.id)) return void toast({ title: 'The board could not be deleted.', tone: 'error' });
    const bringTripsBack = removeTripsOf(board);
    onSwitch(next);
    toast({
      title: `Deleted ${board.name}`,
      action: {
        label: 'Undo',
        onClick: () => {
          if (saveBoard(board)) {
            bringTripsBack();
            onSwitch(board.id);
          } else toast({ title: NOT_SAVED, tone: 'error' });
        }
      }
    });
  };

  // ---------------------------------------------------------------- picks, paste, drop ----------

  useEffect(() => {
    let wanted = true;
    listChatSessions().then(
      (sessions) => wanted && setTitles(sessions.slice(0, 20).map((s) => s.title).filter(Boolean)),
      () => undefined
    );
    return () => {
      wanted = false;
    };
  }, []);

  const picks = useMemo<SmartPick[]>(() => {
    const tiles = board?.tiles ?? [];
    return deriveSmartPicks(getChatMemory(user?.id), titles, new Set(tiles.map((t) => tileKey({ ...t }))), {
      dashboardName: board?.name,
      tiles: tiles.map((t) => ({ tool: t.tool, label: t.label, args: t.args }))
    });
  }, [board?.name, board?.tiles, titles, user?.id]);

  const takeIn = useCallback(
    (data: DataTransfer | null): boolean => {
      const file = data?.files?.[0];
      const text = data?.getData('text/plain').trim() ?? '';
      const current = latest.current;
      if (!current || (!file && !text)) return false;
      if (current.locked) refused({ ok: false, reason: 'locked', receipt: '', applied: [], rejected: [], changedTileIds: [], touchedTileIds: [] }, current.id);
      else if (file) setPanel({ kind: 'import', file });
      else if (text.length > DATA_CHARS || /[\n\t]/.test(text)) setPanel({ kind: 'import', text });
      else setPanel({ kind: 'add', text });
      return true;
    },
    [refused]
  );
  useEffect(() => {
    if (!boardId || panel) return;
    const onPaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented || isTyping(event.target) || document.querySelector('[role="dialog"]')) return;
      if (takeIn(event.clipboardData)) event.preventDefault();
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [boardId, panel, takeIn]);

  const carriesContent = (event: React.DragEvent) => [...event.dataTransfer.types].some((t) => t === 'Files' || t === 'text/plain');

  // A panel about a tile closes with the tile.
  const panelTile = panel && 'tileId' in panel && panel.tileId ? board?.tiles.find((t) => t.id === panel.tileId) : undefined;
  const section = panel?.kind === 'section' ? board?.sections?.find((s) => s.id === panel.sectionId) : undefined;
  const close = () => setPanel(null);
  const locked = !!board?.locked;
  const bare = !!board && !locked && !board.tiles.length && !board.sections?.length;
  /** The board on show: none while a new one is being chosen. */
  const shown = useMemo(
    () => (panel?.kind === 'new' ? null : board?.locked && board.sections ? { ...board, sections: board.sections.map((s) => (s.id in folds ? { ...s, collapsed: folds[s.id] } : s)) } : board),
    [board, folds, panel?.kind]
  );
  /** A researched trip is the page, above the grid with the other tiles. */
  const pages = useMemo(() => (shown?.tiles ?? []).filter(isTripPage), [shown?.tiles]);
  const gridded = useMemo(() => (shown && pages.length ? { ...shown, tiles: shown.tiles.filter((t) => !pages.includes(t)) } : shown), [shown, pages]);
  const busy = holding || menuOpen || typing || !!panel;
  const sections = board?.sections ?? [];

  return (
    <div
      className={cn('relative flex h-full min-h-0 w-full flex-col', CANVAS_BG)}
      onFocus={(event) => setTyping(isTyping(event.target))}
      onBlur={() => setTyping(false)}
      onDragStart={() => {
        ours.current = true;
      }}
      onDragEnd={() => {
        ours.current = false;
      }}
      onDragOver={(event) => {
        if (!board || ours.current || !carriesContent(event)) return;
        // Something open over the board takes its own drops. Beside it nothing happens, instead of the browser opening the file.
        if (panel) {
          if (!event.defaultPrevented && !isTyping(event.target)) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'none';
          }
          return;
        }
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(event) => {
        setDropping(false);
        if (!panel && !ours.current && takeIn(event.dataTransfer)) event.preventDefault();
      }}
    >
      <div className={cn('relative shrink-0 border-b border-[var(--ds-hairline-soft)]', Z.header, CANVAS_BG)}>
        <div className="flex h-12 items-center gap-1 px-2 sm:px-3">
          {sidebarControl}
          <div className="flex min-w-0 flex-1 items-center">{board ? <BoardSwitcher boards={boards} current={board} onPick={onSwitch} onNew={() => setPanel({ kind: 'new' })} /> : <span className={cn('px-1.5 text-sm leading-5', HEADING)}>Dashboards</span>}</div>
          {shown && (
            <>
              {!locked &&
                (phone ? (
                  <IconButton size="lg" label="Add to this board" onClick={() => setPanel({ kind: 'add' })}>
                    <Plus />
                  </IconButton>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => setPanel({ kind: 'add' })}>
                    <Plus /> Add
                  </Button>
                ))}
              <BoardMenu
                board={shown}
                canRefresh={shown.tiles.some(canRefreshTile)}
                onRename={() => setPanel({ kind: 'rename' })}
                onRefresh={() => readAgain(shown.tiles.map((t) => t.id))}
                onNewSection={() => setPanel({ kind: 'section' })}
                onLock={(next) => setLocked(shown.id, next)}
                onUndo={(entry: HistoryEntry) => undo(shown.id, entry.id)}
                onDelete={() => setPanel({ kind: 'delete' })}
              />
            </>
          )}
        </div>
      </div>

      <div ref={scroller} data-board-scroller="" className={cn('min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain', BOARD_BAR_ROOM)}>
        {/* First in the scroller: on a desk it stays at the top while the board moves under it; on a phone it sits at the bottom of the screen. */}
        <WithSummaries board={shown}>
          {(summaries) => <BoardAgentBar board={shown} summaries={summaries} lastTouchedTileId={touched} onAsk={onAsk} onResult={onCommand} />}
        </WithSummaries>
        <div className="relative">
          {!shown ? (
            <EmptyBoards onStart={start} onBlank={startEmpty} onCancel={board ? close : undefined} />
          ) : (
            <div className="relative mx-auto w-full max-w-[110rem] px-4 pb-10 sm:px-6">
              <WithSummaries board={shown}>
                {(summaries) => (
                  <>
                    <BoardHero board={shown} summaries={summaries} named={pages.some((p) => tileName(p) === shown.name)} onFocusTile={(id) => light([id], true)} onRetry={refresh} onHighlight={point} />
                    <SuggestionStrip board={shown} summaries={summaries} busy={busy} onApply={onSuggestion} onHighlight={point} />
                  </>
                )}
              </WithSummaries>
              {sections.length > 1 && (
                <nav aria-label="Sections" className={cn('sticky top-0 -mx-4 mb-2 flex gap-1.5 overflow-x-auto px-4 py-1.5 [scrollbar-width:none] sm:hidden', Z.chrome, CANVAS_BG)}>
                  {sections.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => document.getElementById(`board-section-${s.id}`)?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })}
                      className={cn('flex h-9 max-w-48 shrink-0 items-center border border-[var(--ds-hairline)] bg-[var(--ds-surface)] px-3 text-[13px] font-medium text-[var(--ds-ink)]', DENSITY.coarse, RADIUS_PILL, FOCUS_RING)}
                    >
                      <span className={CLIP_TEXT}>{s.title}</span>
                    </button>
                  ))}
                </nav>
              )}
              {pages.map((tile) => (
                <TripPage key={tile.id} tile={tile} boardId={shown.id} sections={sections} locked={locked} lit={lit.has(tile.id)} actions={actions} onSaved={onPicksSaved} />
              ))}
              {pages.length > 0 && !!gridded?.tiles.length && !sections.length && <h2 className={cn('m-0 border-t border-[var(--ds-hairline)] pb-3 pt-7 text-base leading-6', HEADING)}>Also on this board</h2>}
              {bare ? (
                <div className="max-w-3xl pb-6 pt-2">
                  <h2 className={cn('m-0 mb-3 text-[15px] leading-6', HEADING)}>What should this board keep an eye on?</h2>
                  <AddPanel focus={!phone && !panel} picks={picks} onAdd={add} onImport={() => setPanel({ kind: 'import' })} />
                </div>
              ) : pages.length > 0 && !gridded?.tiles.length && !sections.length ? (
                // Only the trip so far: what could stand beside it.
                !locked && (
                  <div className="grid gap-3 border-t border-[var(--ds-hairline)] pt-7 sm:grid-cols-3">
                    {nextForBoard({ picks, onAdd: (pick) => add({ ...pick.tile, why: pick.reason }, 'suggestion'), onImport: () => setPanel({ kind: 'import' }), onMore: () => setPanel({ kind: 'add' }) }).map((offer) => (
                      <div key={offer.key} className="min-w-0">{offer.node}</div>
                    ))}
                  </div>
                )
              ) : (
                <BoardCanvas
                  key={shown.id}
                  ref={canvas}
                  board={gridded ?? shown}
                  scroller={scroller}
                  actions={actions}
                  sectionActions={sectionActions}
                  lit={lit}
                  picks={picks}
                  onMove={move}
                  onHold={setHolding}
                  onAddPick={(pick) => add({ ...pick.tile, why: pick.reason }, 'suggestion')}
                  onAddMore={() => setPanel({ kind: 'add' })}
                  onImport={() => setPanel({ kind: 'import' })}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {dropping && board && (
        <div className={cn('pointer-events-none absolute inset-2 flex items-center justify-center border-2 border-dashed border-[var(--ds-focus)] bg-[color:color-mix(in_srgb,var(--ds-canvas)_85%,transparent)]', RADIUS_PANEL, Z.scrim)}>
          <p className={cn('m-0 text-sm font-medium', locked ? MUTED : 'text-[var(--ds-ink)]')}>{locked ? 'This board is locked' : `Drop it to add it to ${board.name}`}</p>
        </div>
      )}

      {board && panel?.kind === 'add' && (
        <AddSheet key={panel.text ?? ''} phone={phone} picks={picks} initialText={panel.text} onAdd={add} onImport={() => setPanel({ kind: 'import' })} onClose={close} />
      )}
      <ImportSheet
        open={panel?.kind === 'import'}
        boardId={boardId}
        kind={panel?.kind === 'import' ? panel.data : undefined}
        initialText={panel?.kind === 'import' ? panel.text : undefined}
        initialFile={panel?.kind === 'import' ? panel.file : undefined}
        onClose={close}
        onDone={onImported}
      />
      {panel?.kind === 'open' && panelTile && <FocusView tile={panelTile} locked={locked} actions={actions} onClose={close} />}
      {panel?.kind === 'edit' && panelTile && (
        <TileEditDialog
          key={panelTile.id}
          tile={panelTile}
          onClose={close}
          onSave={(edited) => {
            close();
            setTouched(panelTile.id);
            change([{ op: 'update', tileId: panelTile.id, ...edited }]);
          }}
        />
      )}
      {board && panel?.kind === 'rename' && (
        <NameDialog
          title={board.tiles.length ? 'Rename this board' : 'Name this board'}
          label="Name"
          confirm="Save"
          initial={board.name}
          icon={board.icon ?? null}
          onClose={close}
          onSave={(name, icon) => {
            close();
            change([{ op: 'board', name, icon }]);
          }}
        />
      )}
      {panel?.kind === 'section' && (
        <NameDialog
          title={section ? 'Rename this section' : 'New section'}
          label="Name"
          confirm={section ? 'Save' : 'Create'}
          initial={section?.title}
          onClose={close}
          onSave={(title) => {
            close();
            change([section ? { op: 'section_update', id: section.id, title } : { op: 'section_add', id: newBoardId('section'), title, tileIds: panel.tileId ? [panel.tileId] : undefined }]);
          }}
        />
      )}
      {panel?.kind === 'connect' && (
        <ConnectDialog
          onClose={() => {
            close();
            readAgain((board?.tiles ?? []).filter((t) => !isLiveTile(t)).map((t) => t.id));
          }}
        />
      )}
      {board && panel?.kind === 'delete' && <DeleteBoardDialog board={board} onDelete={deleteBoard} onClose={close} />}
    </div>
  );
};
