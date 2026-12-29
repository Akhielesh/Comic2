// Plain words to a board change. Order: the on-device grammar, then the planner, then a plain account of what
// still works. An edit sentence never makes a board, nothing changes unless the change is understood, and a
// receipt is only ever written from the changes that took effect.
import type { Board, BoardOp, BoardTile, By, TileSummaries } from '../../shared/board/types';
import type { BoardPlanResult, DroppedChange, PlannedBoard, PlannerBoard } from '../../shared/board/plan';
import { applyOps } from '../../shared/board/ops';
import { sendsReading, shareableArgs, viewOf } from '../../shared/board/tileKinds';
import { ApiError } from '../apiClient';
import { planDashboard, type DashboardPlanResponse, type LegacyDashboardPlan } from '../chatApi';
import { createDashboard, getDashboard, listDashboards, newBoardId, updateDashboard } from '../customDashboards';
import { commitOps, undoChange } from './commit';
import { isCreateSentence, isEditSentence, parseLocal, type Note } from './commandGrammar';
import { BOARD_OWNER_CHANGED } from './owner';
import { offlinePlan, type BoardPlan } from './templates';
import { tileName } from './resolveTiles';

export interface CommandContext {
  board: Board | null;
  /** The tile the person last touched, so "make it bigger" knows which. */
  lastTouchedTileId?: string;
  summaries: TileSummaries;
  signal?: AbortSignal;
}

export interface CommandOption {
  label: string;
  ops?: BoardOp[];
  /** Run after `ops`, when there are both. */
  command?: string;
}

export type CommandResult =
  | { kind: 'applied'; receipt: string; entryId?: string; changedTileIds: string[]; touchedTileIds: string[]; dropped?: { label: string; reason: string }[] }
  | { kind: 'created'; boardId: string; receipt: string }
  | { kind: 'answer'; text: string; tileIds?: string[] }
  /** `fill` is the start of the sentence to finish, when the answer is a word only the person has. */
  | { kind: 'clarify'; question: string; options: CommandOption[]; fill?: string }
  | { kind: 'unavailable'; message: string };

export const QUICK_COMMANDS = 'remove, move, resize, swap, rename and undo';
const STORAGE_FULL = 'Not saved: this browser’s storage is full. Nothing changed.';
const LOCKED = 'This board is locked.';

const REASONS: Record<string, string> = {
  no_such_tile: 'not on this board',
  no_such_section: 'no such section',
  duplicate: 'already on this board',
  limit: 'this board is full',
  locked: 'this board is locked'
};

const nameOfOp = (board: Board, op: BoardOp): string => {
  if (op.op === 'add') return tileName({ ...op.tile } as BoardTile);
  const t = 'tileId' in op ? board.tiles.find((x) => x.id === op.tileId) : undefined;
  return t ? tileName(t) : 'title' in op && op.title ? op.title : 'a change';
};

/** "Now about Tokyo: changed 6 tiles", when the whole board was pointed somewhere else. */
const retargetReceipt = (board: Board, applied: readonly BoardOp[]): string | undefined => {
  const to = applied.find((o): o is Extract<BoardOp, { op: 'board' }> => o.op === 'board' && !!o.purpose)?.purpose?.subject;
  const n = new Set(applied.flatMap((o) => (o.op === 'update' ? [o.tileId] : []))).size;
  return to && n && to !== board.purpose?.subject ? `This board is now about ${to}. Changed ${n} ${n === 1 ? 'tile' : 'tiles'}` : undefined;
};

/** Save the ops and report what took effect. */
const commit = (boardId: string, ops: readonly BoardOp[], notes: readonly DroppedChange[], command?: string): CommandResult => {
  const board = getDashboard(boardId);
  if (!board) return { kind: 'unavailable', message: 'This board is no longer here. Nothing changed.' };
  if (board.locked && ops.some((o) => o.op !== 'refresh')) {
    return { kind: 'clarify', question: LOCKED, options: command ? [{ label: 'Unlock and do it', command: `unlock then ${command}` }] : [{ label: 'Unlock it', command: 'unlock' }] };
  }
  const preview = applyOps(board, ops, { now: new Date().toISOString(), newId: newBoardId, by: 'you' });
  const label = retargetReceipt(board, preview.applied);
  const res = commitOps(boardId, ops, { by: 'you', ...(label ? { label } : {}) });
  const dropped = [...notes, ...res.rejected.filter((r) => r.reason !== 'no_change').map((r) => ({ label: nameOfOp(board, r.op), reason: REASONS[r.reason] ?? 'not done' }))];
  if (res.ok) return { kind: 'applied', receipt: res.receipt, ...(res.entry ? { entryId: res.entry.id } : {}), changedTileIds: res.changedTileIds, touchedTileIds: res.touchedTileIds, ...(dropped.length ? { dropped } : {}) };
  if (res.reason === 'storage') return { kind: 'unavailable', message: STORAGE_FULL };
  if (dropped.length) return { kind: 'answer', text: `Nothing changed. ${dropped.slice(0, 3).map((d) => `${d.label}: ${d.reason}`).join('. ')}.` };
  return { kind: 'answer', text: 'This board already looks like that. Nothing changed.' };
};

const create = (plan: BoardPlan | PlannedBoard, by: By, notes: readonly DroppedChange[] = []): CommandResult => {
  const placed = new Map<number, string>();
  const sections = (plan.sections ?? []).map((s) => {
    const id = newBoardId('section');
    for (const i of s.tiles) placed.set(i, id);
    return { id, title: s.title };
  });
  const tiles = plan.tiles.map((t, i) => ({ ...t, by, ...(placed.has(i) ? { sectionId: placed.get(i) } : {}) }));
  const board = createDashboard(plan.name, plan.icon || '✨', tiles, {
    ...(plan.purpose ? { purpose: plan.purpose } : {}),
    ...(sections.length ? { sections } : {}),
    ...(plan.reason ? { reason: plan.reason } : {})
  });
  if (!getDashboard(board.id)) return { kind: 'unavailable', message: STORAGE_FULL };
  const n = plan.tiles.length;
  const left = notes.length ? `. Left out ${notes.slice(0, 3).map((d) => `${d.label} (${d.reason})`).join(', ')}` : '';
  return { kind: 'created', boardId: board.id, receipt: `${n ? `Built ${board.name} with ${n} ${n === 1 ? 'tile' : 'tiles'}` : `Made ${board.name}. It is empty`}${left}` };
};

// ------------------------------------------------------------------ planner ----

/** The last few sentences per board, so "and the same for Porto" means something. In memory only. */
const recentCommands = new Map<string, string[]>();
if (typeof window !== 'undefined') window.addEventListener(BOARD_OWNER_CHANGED, () => recentCommands.clear());
const remember = (boardId: string, text: string) => recentCommands.set(boardId, [...(recentCommands.get(boardId) ?? []), text.slice(0, 200)].slice(-3));

/** What the planner may see. The person's own data goes as a kind and a label, never its contents. */
export const plannerBoardOf = (board: Board, summaries: TileSummaries): { board: PlannerBoard; ids: Record<string, string> } => {
  const ids: Record<string, string> = {};
  const sections = (board.sections ?? []).map((x, i) => ({ ref: `s${i + 1}`, title: x.title, id: x.id }));
  for (const x of sections) ids[x.ref] = x.id;
  const tiles = board.tiles.map((t, i) => {
    const ref = `t${i + 1}`;
    ids[ref] = t.id;
    const sum = summaries[t.id];
    const open = sendsReading(t.tool);
    return {
      ref,
      tool: t.tool,
      args: shareableArgs(t.tool, t.args),
      label: tileName(t),
      ...(viewOf(t) ? { view: viewOf(t) } : {}),
      ...(t.size ? { size: t.size } : {}),
      ...(sections.some((x) => x.id === t.sectionId) ? { section: sections.find((x) => x.id === t.sectionId)!.ref } : {}),
      ...(open && sum && !sum.private && sum.state === 'ok' && sum.headline ? { now: sum.headline.slice(0, 120) } : {})
    };
  });
  const p = board.purpose;
  return {
    board: { name: board.name, ...(p ? { purpose: { kind: p.kind, ...(p.subject ? { subject: p.subject } : {}), ...(p.start ? { start: p.start } : {}), ...(p.end ? { end: p.end } : {}) } } : {}), ...(sections.length ? { sections: sections.map(({ ref, title }) => ({ ref, title })) } : {}), tiles },
    ids
  };
};

const isLegacy = (plan: BoardPlanResult | LegacyDashboardPlan): plan is LegacyDashboardPlan => 'action' in plan;

/** The older plan shape (tiles by position) as board changes. */
export const fromLegacyPlan = (plan: LegacyDashboardPlan, board: Board | null): BoardPlanResult => {
  if (plan.action === 'edit' && board) {
    const at = (i: number) => `t${i + 1}`;
    const ops: BoardOp[] = [
      ...(plan.name && plan.name !== board.name ? [{ op: 'board' as const, name: plan.name }] : []),
      ...(plan.update ?? []).map((u): BoardOp => ({ op: 'update', tileId: at(u.index), ...(u.args ? { args: u.args } : {}), ...(u.label ? { label: u.label } : {}) })),
      ...(plan.remove ?? []).map((i): BoardOp => ({ op: 'remove', tileId: at(i) })),
      ...(plan.add ?? []).map((t): BoardOp => ({ op: 'add', tile: t }))
    ];
    return { kind: 'ops', ops, dropped: [] };
  }
  return { kind: 'create', board: { name: plan.name || 'New board', icon: plan.icon, reason: plan.reason, tiles: plan.add ?? [] }, dropped: [] };
};

/** Refs back to the tiles they named when the plan was asked for; new tiles get real ids. */
const resolveRefs = (ops: readonly BoardOp[], ids: Record<string, string>): BoardOp[] => {
  const map = new Map(Object.entries(ids));
  const real = (ref: string) => map.get(ref) ?? ref;
  return ops.map((op): BoardOp => {
    switch (op.op) {
      case 'add': {
        const id = newBoardId('tile');
        if (op.tile.id) map.set(op.tile.id, id);
        return { ...op, tile: { ...op.tile, id }, ...(op.sectionId ? { sectionId: real(op.sectionId) } : {}) };
      }
      case 'section_add': {
        const id = newBoardId('section');
        map.set(op.id, id);
        return { ...op, id, ...(op.tileIds ? { tileIds: op.tileIds.map(real) } : {}) };
      }
      case 'refresh':
        return { ...op, tileIds: op.tileIds.map(real) };
      case 'move':
        return { ...op, tileId: real(op.tileId), ...(op.sectionId ? { sectionId: real(op.sectionId) } : {}) };
      case 'remove':
      case 'update':
      case 'size':
        return { ...op, tileId: real(op.tileId) };
      case 'section_update':
      case 'section_remove':
        return { ...op, id: real(op.id) };
      default:
        return op;
    }
  });
};

/** A tile whose private details were withheld cannot have them overwritten by a plan that never saw them. */
const keepOwnData = (ops: BoardOp[], board: Board): { ops: BoardOp[]; notes: Note[] } => {
  const notes: Note[] = [];
  const kept = ops.flatMap((op): BoardOp[] => {
    if (op.op !== 'update' || !op.args) return [op];
    const t = board.tiles.find((x) => x.id === op.tileId);
    if (!t || JSON.stringify(shareableArgs(t.tool, t.args)) === JSON.stringify(t.args ?? {})) return [op];
    notes.push({ label: tileName(t), reason: 'change this one on the tile itself' });
    const { args: _withheld, ...rest } = op;
    return rest.label !== undefined || rest.view !== undefined ? [rest] : [];
  });
  return { ops: kept, notes };
};

const causeOf = (e: unknown): string => {
  const status = e instanceof ApiError ? e.status : -1;
  if (status === 402) return 'That needs the AI, and your plan’s usage is used up for now.';
  if (status === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false)) return 'You are offline, so the AI cannot help with that.';
  if (e instanceof ApiError && e.code === 'PLAN_UNREADABLE') return 'I could not work that one out. Try saying it another way.';
  return 'The AI is not available right now.';
};

const failure = (e: unknown, detail: string, hasBoard: boolean): CommandResult => ({
  kind: 'unavailable',
  message: [detail, causeOf(e), hasBoard ? `These still work: ${QUICK_COMMANDS}.` : ''].filter(Boolean).join(' ')
});

/** A few words that name a subject, not a request about what is on screen. */
const isTopic = (raw: string): boolean => raw.split(/\s+/).length <= 5 && !/[?]$/.test(raw) && !isEditSentence(raw) && !/\b(?:this|that|it|these|those|here|up|me|my|you|please)\b/i.test(raw);

const applyPlan = (plan: BoardPlanResult, text: string, board: Board | null, ids: Record<string, string>): CommandResult => {
  switch (plan.kind) {
    case 'answer':
      return { kind: 'answer', text: plan.text, tileIds: plan.refs.map((r) => ids[r]).filter(Boolean) };
    case 'clarify':
      return { kind: 'clarify', question: plan.question, options: plan.options };
    case 'create': {
      if (!plan.board.tiles.length) return { kind: 'unavailable', message: 'I could not turn that into tiles. Name a topic, a place or a company.' };
      // A sentence about this board must not leave the person on a different one.
      if (board && isEditSentence(text)) {
        return { kind: 'clarify', question: `That would make a new board, ${plan.board.name}. Nothing here has changed.`, options: [{ label: 'Make the new board', command: `new board: ${text}` }] };
      }
      return create(plan.board, 'ai', plan.dropped);
    }
    case 'ops': {
      if (!board) return { kind: 'unavailable', message: 'Open a board first, or say what a new one is for: “a board for my Tokyo trip”.' };
      const own = keepOwnData(resolveRefs(plan.ops, ids), board);
      const notes = [...plan.dropped, ...own.notes];
      if (!own.ops.length) return { kind: 'answer', text: notes.length ? `Nothing changed. ${notes.slice(0, 3).map((d) => `${d.label}: ${d.reason}`).join('. ')}.` : 'I found nothing to change for that.' };
      return commit(board.id, own.ops, notes, text);
    }
  }
};

const cancelled = (): never => {
  throw new DOMException('Cancelled', 'AbortError');
};

// ------------------------------------------------------------------ run --------

/** Places on any of this device's boards, newest first, to offer when a tile needs one. */
const placesInUse = (): string[] => {
  const seen = new Set<string>();
  for (const b of listDashboards()) {
    for (const t of b.tiles) {
      const place = t.tool === 'get_weather' ? t.args?.location : undefined;
      if (typeof place === 'string' && place.trim()) seen.add(place.split(',')[0].trim());
    }
  }
  return [...seen];
};

/** The first tiles on a device with no board yet: "add gold" starts one. Changes to a board that is not there do not. */
const firstBoard = (ops: readonly BoardOp[]): CommandResult | null => {
  const adds = ops.filter((o): o is Extract<BoardOp, { op: 'add' }> => o.op === 'add');
  if (!adds.length || adds.length !== ops.length) return null;
  const { id: _id, ...first } = adds[0].tile;
  return create({ name: adds.length === 1 ? tileName(first as BoardTile) : 'My board', tiles: adds.map(({ tile: { id: _drop, ...t } }) => t) }, 'you');
};

/**
 * Plain words to a board change: the on-device grammar first, then the planner. Rejects with an AbortError
 * when `signal` fires; by then nothing has changed.
 */
export const runCommand = async (text: string, ctx: CommandContext): Promise<CommandResult> => {
  const raw = text.trim();
  if (!raw) return { kind: 'unavailable', message: 'Say what to add or change.' };
  // The open board as saved, not as last drawn: a tile added a moment ago counts.
  const board = ctx.board ? getDashboard(ctx.board.id) ?? ctx.board : null;

  const unlock = raw.match(/^unlock\s+then\s+(.+)$/i);
  if (unlock && board) {
    updateDashboard(board.id, { locked: false });
    if (getDashboard(board.id)?.locked) return { kind: 'unavailable', message: STORAGE_FULL };
    return runCommand(unlock[1], ctx);
  }

  const local = parseLocal(raw, board, { lastTouchedTileId: ctx.lastTouchedTileId, summaries: ctx.summaries, places: placesInUse() });
  let detail = '';
  switch (local.kind) {
    case 'undo': {
      const res = board ? undoChange(board.id) : null;
      if (!res) return { kind: 'unavailable', message: 'There is no board open to undo on.' };
      if (res.ok) return { kind: 'applied', receipt: res.receipt, changedTileIds: res.changedTileIds, touchedTileIds: res.touchedTileIds };
      if (res.reason === 'storage') return { kind: 'unavailable', message: STORAGE_FULL };
      if (res.reason === 'locked') return { kind: 'clarify', question: LOCKED, options: [{ label: 'Unlock and undo', command: 'unlock then undo' }] };
      return { kind: 'answer', text: 'There is nothing to undo on this board.' };
    }
    case 'lock': {
      if (!board) return { kind: 'unavailable', message: 'There is no board open.' };
      if (!!board.locked === local.locked) return { kind: 'answer', text: `This board is already ${local.locked ? 'locked' : 'unlocked'}.` };
      updateDashboard(board.id, { locked: local.locked });
      if (!!getDashboard(board.id)?.locked !== local.locked) return { kind: 'unavailable', message: STORAGE_FULL };
      return { kind: 'applied', receipt: local.locked ? 'Locked this board' : 'Unlocked this board', changedTileIds: [], touchedTileIds: [] };
    }
    case 'answer':
      return board || !local.tileIds ? { kind: 'answer', text: local.text, ...(local.tileIds ? { tileIds: local.tileIds } : {}) } : { kind: 'unavailable', message: 'There is no board open.' };
    case 'clarify':
      return { kind: 'clarify', question: local.question, options: local.options, ...(local.fill ? { fill: local.fill } : {}) };
    case 'ops': {
      if (!board) return firstBoard(local.ops) ?? { kind: 'unavailable', message: 'There is no board open to change. Say what a new one is for: “a board for my Tokyo trip”.' };
      const done = commit(board.id, local.ops, local.notes, raw);
      if (done.kind === 'applied') remember(board.id, raw);
      return done;
    }
    case 'create':
      if (local.plan) return create(local.plan, 'you');
      break;
    case 'miss':
      detail = local.message;
      break;
  }

  const sent = board ? plannerBoardOf(board, ctx.summaries) : null;
  let response: DashboardPlanResponse;
  try {
    response = await planDashboard(raw, sent?.board ?? null, { signal: ctx.signal, recent: board ? recentCommands.get(board.id) : undefined });
  } catch (e) {
    if (ctx.signal?.aborted) cancelled();
    if (local.kind === 'create' || isCreateSentence(raw)) {
      const plan = offlinePlan(raw, new Date());
      return plan ? create(plan, 'you') : failure(e, '', !!board);
    }
    // The part that was understood is still worth doing: "add gold and that thing".
    if (local.kind === 'miss' && local.ops?.length && board) return commit(board.id, local.ops, local.notes ?? [], raw);
    if (local.kind === 'miss' && !detail && isTopic(raw)) {
      return {
        kind: 'clarify',
        question: `${causeOf(e)} I can still do something simple with “${raw}”.`,
        options: [...(board ? [{ label: 'Add news about it', command: `add news about ${raw}` }] : []), { label: 'New board about it', command: `new board about ${raw}` }]
      };
    }
    return failure(e, detail, !!board);
  }
  if (ctx.signal?.aborted) cancelled();
  const plan = response?.plan;
  if (!plan) return failure(null, detail, !!board);
  const done = applyPlan(isLegacy(plan) ? fromLegacyPlan(plan, board) : plan, raw, board, sent?.ids ?? {});
  if (board && done.kind === 'applied') remember(board.id, raw);
  return done;
};

/** Run the answer a person picked: its changes first, then the rest of their sentence. */
export const runOption = async (option: CommandOption, ctx: CommandContext): Promise<CommandResult> => {
  if (!option.ops?.length) return runCommand(option.command ?? option.label, ctx);
  const board = ctx.board && (getDashboard(ctx.board.id) ?? ctx.board);
  if (!board) return firstBoard(option.ops) ?? { kind: 'unavailable', message: 'There is no board open to change.' };
  if (!option.command) return commit(board.id, option.ops, []);
  // The rest of the sentence joins the same change when the device understands it, so one Undo covers both.
  const after = applyOps(board, option.ops, { now: new Date().toISOString(), newId: newBoardId }).board;
  const rest = parseLocal(option.command, after, { lastTouchedTileId: ctx.lastTouchedTileId, summaries: ctx.summaries, places: placesInUse() });
  if (rest.kind === 'ops') return commit(board.id, [...option.ops, ...rest.ops], rest.notes);
  const first = commit(board.id, option.ops, []);
  return first.kind === 'applied' ? runCommand(option.command, ctx) : first;
};
