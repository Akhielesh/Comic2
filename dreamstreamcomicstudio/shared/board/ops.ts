// Applying, undoing and describing board changes. Pure: no storage, no clock, no ids of its own making
// (the caller passes `now` and `newId`), so the app, the server and the tests share one behaviour.
import { PERSONAL_TILE_KINDS, viewOf } from './tileKinds.js';
import { BOARD_LIMITS, isTileSize, type Board, type BoardOp, type BoardSection, type BoardTile, type By, type RejectReason } from './types.js';

export interface ApplyOptions {
  /** ISO time of the change. */
  now: string;
  newId: (prefix: string) => string;
  by?: By;
  /** An undo: a tile that comes back is never refused for want of room, and keeps the record it had. */
  restoring?: boolean;
  /** Done without being asked just now. The time of the last edit stays, so an edit somebody made elsewhere still counts as newer. */
  auto?: boolean;
}

export interface ApplyResult {
  board: Board;
  /** The ops that took effect, normalised: an applied 'add' always carries its tile id and index. */
  applied: BoardOp[];
  rejected: { op: BoardOp; reason: RejectReason }[];
  /** Tiles whose content must be read again: added, re-argued or asked to refresh. */
  changedTileIds: string[];
  /** Tiles the change was about, moved and resized ones too: where to look for what happened. */
  touchedTileIds: string[];
}

const touchedBy = (op: BoardOp): string[] =>
  op.op === 'add' ? (op.tile.id ? [op.tile.id] : []) : 'tileId' in op ? [op.tileId] : op.op === 'refresh' ? op.tileIds : [];

const stable = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
};

/** The person's own tiles keep their view in `view`. Older boards and the picker's form put it in the arguments. */
const settleView = <T extends Pick<BoardTile, 'tool' | 'args' | 'view'>>(t: T): T => {
  if (!PERSONAL_TILE_KINDS[t.tool]) return t;
  const { view: _asked, ...args } = t.args ?? {};
  return { ...t, args, view: viewOf(t) };
};

/** Two tiles with the same identity show the same thing. */
export const tileIdentityOf = (tile: Pick<BoardTile, 'tool' | 'args' | 'datasetId' | 'view'>): string => {
  const t = settleView(tile);
  return [t.tool, stable(t.args ?? {}), t.datasetId ?? '', t.view ?? ''].join('|');
};

const clip = (s: string, max: number) => s.trim().slice(0, max);

const compact = <T extends object>(o: T): T => {
  const out = { ...o };
  for (const k of Object.keys(out) as (keyof T)[]) if (out[k] === undefined) delete out[k];
  return out;
};

const tileOf = (board: Board, id: string) => board.tiles.find((t) => t.id === id);

interface Step {
  board: Board;
  applied: BoardOp;
  changed?: string[];
}

/** One op against one board: the next board and the normalised op, or why it was refused. */
const step = (board: Board, op: BoardOp, opts: ApplyOptions, room: number = BOARD_LIMITS.tiles): Step | RejectReason => {
  const sections = board.sections ?? [];
  const withTiles = (tiles: BoardTile[]): Board => ({ ...board, tiles });
  const withSections = (next: BoardSection[], tiles = board.tiles): Board => compact({ ...board, sections: next.length ? next : undefined, tiles });

  switch (op.op) {
    case 'add': {
      if (!opts.restoring && board.tiles.length >= room) return 'limit';
      const { id, ...given } = op.tile;
      const rest = settleView({ ...given, args: given.args ?? {} });
      if (id && tileOf(board, id)) return 'duplicate';
      const frozen = rest.tool === 'pinned_artifact';
      if (!op.allowDuplicate && !frozen && board.tiles.some((t) => tileIdentityOf(t) === tileIdentityOf(rest))) return 'duplicate';
      const sectionId = op.sectionId && sections.some((s) => s.id === op.sectionId) ? op.sectionId : undefined;
      const tile: BoardTile = compact({
        ...rest,
        args: { ...rest.args },
        label: rest.label ? clip(rest.label, BOARD_LIMITS.label) : undefined,
        id: id || opts.newId('tile'),
        by: rest.by ?? (opts.restoring ? undefined : opts.by),
        addedAt: rest.addedAt ?? (opts.restoring ? undefined : opts.now),
        sectionId
      });
      const index = Math.max(0, Math.min(board.tiles.length, op.index ?? board.tiles.length));
      const tiles = [...board.tiles];
      tiles.splice(index, 0, tile);
      return { board: withTiles(tiles), applied: compact({ op: 'add', tile, index, sectionId, allowDuplicate: true }) as BoardOp, changed: [tile.id] };
    }
    case 'remove': {
      if (!tileOf(board, op.tileId)) return 'no_such_tile';
      return { board: withTiles(board.tiles.filter((t) => t.id !== op.tileId)), applied: op };
    }
    case 'update': {
      const tile = tileOf(board, op.tileId);
      if (!tile) return 'no_such_tile';
      const next: BoardTile = compact({
        ...tile,
        ...(op.args ? { args: { ...op.args } } : {}),
        ...(op.label !== undefined ? { label: op.label ? clip(op.label, BOARD_LIMITS.label) : undefined } : {}),
        ...(op.datasetId !== undefined ? { datasetId: op.datasetId || undefined } : {}),
        ...(op.view !== undefined ? { view: op.view || undefined } : {}),
        ...(op.by !== undefined ? { by: op.by ?? undefined } : {})
      });
      if (stable(compact({ ...next, by: tile.by })) === stable(tile)) return 'no_change';
      const turned = tileIdentityOf(next) !== tileIdentityOf(tile);
      // Pointed at something else by a person, the tile is theirs from then on.
      if (turned && op.by === undefined && opts.by && opts.by !== 'ai') next.by = opts.by;
      return { board: withTiles(board.tiles.map((t) => (t.id === tile.id ? next : t))), applied: op, changed: turned ? [tile.id] : [] };
    }
    case 'size': {
      const tile = tileOf(board, op.tileId);
      if (!tile) return 'no_such_tile';
      const next: BoardTile = compact({
        ...tile,
        ...(op.size !== undefined ? { size: isTileSize(op.size) ? op.size : undefined } : {}),
        ...(op.density ? { density: op.density } : {}),
        // A named size replaces the older hand-dragged one, unless this op (an undo) sets both.
        ...(op.size ? { colSpan: undefined, heightPx: undefined } : {}),
        ...(op.colSpan !== undefined ? { colSpan: op.colSpan ?? undefined } : {}),
        ...(op.heightPx !== undefined ? { heightPx: op.heightPx && op.heightPx > 0 ? Math.round(op.heightPx) : undefined } : {})
      });
      if (stable(next) === stable(tile)) return 'no_change';
      return { board: withTiles(board.tiles.map((t) => (t.id === tile.id ? next : t))), applied: op };
    }
    case 'move': {
      const from = board.tiles.findIndex((t) => t.id === op.tileId);
      if (from < 0) return 'no_such_tile';
      if (op.sectionId && !sections.some((s) => s.id === op.sectionId)) return 'no_such_section';
      const to = Math.max(0, Math.min(board.tiles.length - 1, Math.round(op.toIndex)));
      const tile = board.tiles[from];
      const sectionId = op.sectionId === undefined ? tile.sectionId : op.sectionId ?? undefined;
      if (from === to && sectionId === tile.sectionId) return 'no_change';
      const tiles = board.tiles.filter((t) => t.id !== tile.id);
      tiles.splice(to, 0, compact({ ...tile, sectionId }));
      return { board: withTiles(tiles), applied: compact({ op: 'move', tileId: tile.id, toIndex: to, sectionId: op.sectionId }) as BoardOp };
    }
    case 'board': {
      const next: Board = compact({
        ...board,
        ...(op.name?.trim() ? { name: clip(op.name, BOARD_LIMITS.name) } : {}),
        ...(op.icon !== undefined ? { icon: op.icon?.trim() || undefined } : {}),
        ...(op.reason !== undefined ? { reason: op.reason ? clip(op.reason, BOARD_LIMITS.reason) || undefined : undefined } : {}),
        ...(op.purpose !== undefined ? { purpose: op.purpose ?? undefined } : {}),
        ...(op.tidy ? { tidy: op.tidy } : {})
      });
      if (stable(next) === stable(board)) return 'no_change';
      return { board: next, applied: op };
    }
    case 'section_add': {
      if (sections.length >= BOARD_LIMITS.sections) return 'limit';
      const title = clip(op.title, BOARD_LIMITS.name);
      if (!op.id || !title || sections.some((s) => s.id === op.id)) return 'duplicate';
      const next = [...sections];
      next.splice(Math.max(0, Math.min(next.length, op.index ?? next.length)), 0, compact({ id: op.id, title, collapsed: op.collapsed || undefined }));
      const own = new Set(op.tileIds ?? []);
      return { board: withSections(next, board.tiles.map((t) => (own.has(t.id) ? { ...t, sectionId: op.id } : t))), applied: op };
    }
    case 'section_update': {
      const current = sections.find((s) => s.id === op.id);
      if (!current) return 'no_such_section';
      const next = compact({
        ...current,
        ...(op.title?.trim() ? { title: clip(op.title, BOARD_LIMITS.name) } : {}),
        ...(op.collapsed !== undefined ? { collapsed: op.collapsed || undefined } : {})
      });
      if (stable(next) === stable(current)) return 'no_change';
      return { board: withSections(sections.map((s) => (s.id === op.id ? next : s))), applied: op };
    }
    case 'section_remove': {
      if (!sections.some((s) => s.id === op.id)) return 'no_such_section';
      return {
        board: withSections(
          sections.filter((s) => s.id !== op.id),
          board.tiles.map((t) => (t.sectionId === op.id ? compact({ ...t, sectionId: undefined }) : t))
        ),
        applied: op
      };
    }
    case 'refresh': {
      const ids = op.tileIds.filter((id) => tileOf(board, id));
      if (!ids.length) return 'no_such_tile';
      return { board, applied: { op: 'refresh', tileIds: ids }, changed: ids };
    }
  }
};

export const applyOps = (board: Board, ops: readonly BoardOp[], opts: ApplyOptions): ApplyResult => {
  let current = board;
  // Boards from before the limit can hold more. A change that makes one no bigger, like swapping a tile, still fits.
  const room = Math.max(BOARD_LIMITS.tiles, board.tiles.length);
  const applied: BoardOp[] = [];
  const rejected: ApplyResult['rejected'] = [];
  const changed = new Set<string>();
  for (const op of ops) {
    if (board.locked && op.op !== 'refresh') {
      rejected.push({ op, reason: 'locked' });
      continue;
    }
    const out = step(current, op, opts, room);
    if (typeof out === 'string') {
      rejected.push({ op, reason: out });
      continue;
    }
    current = out.board;
    applied.push(out.applied);
    for (const id of out.changed ?? []) changed.add(id);
  }
  const structural = applied.some((o) => o.op !== 'refresh');
  if (structural) current = { ...current, rev: (board.rev ?? 0) + 1, ...(opts.auto ? {} : { editedAt: opts.now }) };
  const present = new Set(current.tiles.map((t) => t.id));
  const here = (ids: Iterable<string>) => [...new Set(ids)].filter((id) => present.has(id));
  return { board: current, applied, rejected, changedTileIds: here(changed), touchedTileIds: here(applied.flatMap(touchedBy)) };
};

const NOOP_OPTS: ApplyOptions = { now: '', newId: (p) => p, restoring: true };

/** The board before each applied op, so an inverse or a receipt can name what was there. */
const replay = (before: Board, applied: readonly BoardOp[], visit: (at: Board, op: BoardOp) => void) => {
  let current: Board = { ...before, locked: undefined };
  for (const op of applied) {
    visit(current, op);
    const out = step(current, op, NOOP_OPTS);
    if (typeof out !== 'string') current = out.board;
  }
};

/**
 * The ops that undo `applied`. Targeted: each inverse touches only what its op touched, so changes made
 * after it survive the undo.
 */
export const invertOps = (before: Board, applied: readonly BoardOp[]): BoardOp[] => {
  const inverse: BoardOp[][] = [];
  replay(before, applied, (at, op) => {
    const sections = at.sections ?? [];
    switch (op.op) {
      case 'add':
        if (op.tile.id) inverse.push([{ op: 'remove', tileId: op.tile.id }]);
        break;
      case 'remove': {
        const index = at.tiles.findIndex((t) => t.id === op.tileId);
        if (index < 0) break;
        const { sectionId, ...tile } = at.tiles[index];
        inverse.push([compact({ op: 'add', tile, index, sectionId, allowDuplicate: true }) as BoardOp]);
        break;
      }
      case 'update': {
        const t = tileOf(at, op.tileId);
        if (!t) break;
        inverse.push([
          {
            op: 'update',
            tileId: t.id,
            ...(op.args ? { args: t.args } : {}),
            ...(op.label !== undefined ? { label: t.label ?? null } : {}),
            ...(op.datasetId !== undefined ? { datasetId: t.datasetId ?? '' } : {}),
            ...(op.view !== undefined ? { view: t.view ?? '' } : {}),
            ...(op.args || op.datasetId !== undefined || op.view !== undefined || op.by !== undefined ? { by: t.by ?? null } : {})
          }
        ]);
        break;
      }
      case 'size': {
        const t = tileOf(at, op.tileId);
        if (t) inverse.push([{ op: 'size', tileId: t.id, size: t.size ?? null, density: t.density, colSpan: t.colSpan ?? null, heightPx: t.heightPx ?? null }]);
        break;
      }
      case 'move': {
        const index = at.tiles.findIndex((t) => t.id === op.tileId);
        if (index >= 0) inverse.push([{ op: 'move', tileId: op.tileId, toIndex: index, sectionId: at.tiles[index].sectionId ?? null }]);
        break;
      }
      case 'board':
        inverse.push([
          {
            op: 'board',
            ...(op.name !== undefined ? { name: at.name } : {}),
            ...(op.icon !== undefined ? { icon: at.icon ?? null } : {}),
            ...(op.reason !== undefined ? { reason: at.reason ?? null } : {}),
            ...(op.purpose !== undefined ? { purpose: at.purpose ?? null } : {}),
            ...(op.tidy ? { tidy: at.tidy ?? 'suggest' } : {})
          }
        ]);
        break;
      case 'section_add': {
        // Put each tile back where it was before removing the section it was given.
        const back: BoardOp[] = (op.tileIds ?? []).flatMap((id): BoardOp[] => {
          const index = at.tiles.findIndex((t) => t.id === id);
          const was = index >= 0 ? at.tiles[index].sectionId : undefined;
          return was ? [{ op: 'move', tileId: id, toIndex: index, sectionId: was }] : [];
        });
        inverse.push([...back, { op: 'section_remove', id: op.id }]);
        break;
      }
      case 'section_update': {
        const s = sections.find((x) => x.id === op.id);
        if (s) inverse.push([{ op: 'section_update', id: s.id, title: s.title, collapsed: s.collapsed ?? false }]);
        break;
      }
      case 'section_remove': {
        const index = sections.findIndex((x) => x.id === op.id);
        if (index < 0) break;
        const s = sections[index];
        inverse.push([
          compact({ op: 'section_add', id: s.id, title: s.title, index, collapsed: s.collapsed, tileIds: at.tiles.filter((t) => t.sectionId === s.id).map((t) => t.id) }) as BoardOp
        ]);
        break;
      }
      case 'refresh':
        break;
    }
  });
  return inverse.reverse().flat();
};

const nameOf = (t: Pick<BoardTile, 'label' | 'tool'> | undefined): string => t?.label || (t ? t.tool.replace(/^(get|show|find|my)_/, '').replace(/_/g, ' ') : 'a tile');
const list = (names: string[]): string => (names.length <= 1 ? names[0] ?? '' : names.length > 3 ? `${names.length} tiles` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/**
 * The receipt for a change: "Swapped Apple for NVIDIA", "Removed Gold and Silver". Written from the ops that
 * took effect, never from a model's own account of what it did.
 */
export const describeOps = (before: Board, applied: readonly BoardOp[]): string => {
  const added: string[] = [];
  const removed: { name: string; index: number }[] = [];
  const swapped: string[] = [];
  const changed: string[] = [];
  const sized: string[] = [];
  const moved: string[] = [];
  const refreshed: string[] = [];
  const other: string[] = [];
  replay(before, applied, (at, op) => {
    const tile = 'tileId' in op ? tileOf(at, op.tileId) : undefined;
    switch (op.op) {
      case 'add': {
        const gone = removed.findIndex((r) => r.index === op.index);
        if (gone >= 0) swapped.push(`Swapped ${removed.splice(gone, 1)[0].name} for ${nameOf(op.tile)}`);
        else added.push(nameOf(op.tile));
        break;
      }
      case 'remove':
        removed.push({ name: nameOf(tile), index: at.tiles.findIndex((t) => t.id === op.tileId) });
        break;
      case 'update': {
        const next = op.label && op.label !== tile?.label ? op.label : null;
        if (op.args && next) swapped.push(`Swapped ${nameOf(tile)} for ${next}`);
        else if (next) swapped.push(`Renamed ${nameOf(tile)} to ${next}`);
        else changed.push(nameOf(tile));
        break;
      }
      case 'size':
        sized.push(nameOf(tile));
        break;
      case 'move':
        moved.push(nameOf(tile));
        break;
      case 'board':
        if (op.name && op.name !== at.name) other.push(`Renamed the board to ${op.name.trim()}`);
        else if (op.tidy) other.push('Changed how this board tidies itself');
        else other.push('Updated the board');
        break;
      case 'section_add':
        other.push(`Grouped ${op.tileIds?.length ? list(op.tileIds.map((id) => nameOf(tileOf(at, id)))) : 'a new section'}${op.tileIds?.length ? ` into ${op.title}` : `: ${op.title}`}`);
        break;
      case 'section_update':
        if (op.title) other.push(`Renamed a section to ${op.title}`);
        break;
      case 'section_remove':
        other.push('Removed a section and kept its tiles');
        break;
      case 'refresh':
        refreshed.push(...op.tileIds.map((id) => nameOf(tileOf(at, id))));
        break;
    }
  });
  const uniq = (xs: string[]) => [...new Set(xs)];
  const parts = [
    ...swapped,
    ...(added.length ? [`Added ${list(uniq(added))}`] : []),
    ...(removed.length ? [`Removed ${list(uniq(removed.map((r) => r.name)))}`] : []),
    ...(changed.length ? [`Changed ${list(uniq(changed))}`] : []),
    ...(sized.length ? [`Resized ${list(uniq(sized))}`] : []),
    ...(moved.length ? [`Moved ${list(uniq(moved))}`] : []),
    ...other,
    ...(refreshed.length ? [`Refreshing ${list(uniq(refreshed))}`] : [])
  ];
  return parts.length ? parts.slice(0, 4).join('. ') + (parts.length > 4 ? `, and ${parts.length - 4} more` : '') : '';
};
