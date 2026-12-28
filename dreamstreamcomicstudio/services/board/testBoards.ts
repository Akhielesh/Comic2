// Boards and summaries for the tests of the brief, the suggestions and what is remembered.
import type { Board, BoardTile, TileSummary } from '../../shared/board/types';

let n = 0;
export const tile = (tool: string, args: Record<string, unknown> = {}, more: Partial<BoardTile> = {}): BoardTile => ({ id: more.id ?? `t${++n}`, tool, args, density: 'detailed', ...more });
export const board = (tiles: BoardTile[], more: Partial<Board> = {}): Board => ({ id: 'b1', name: 'Board', tiles, createdAt: '2026-01-01T00:00:00.000Z', ...more });
export const says = (headline: string, more: Partial<TileSummary> = {}): TileSummary => ({ headline, state: 'ok', urgency: 0, ...more });
export const stock = (symbol: string, name: string, pct: number, price = 100): TileSummary =>
  says(`$${price}`, { value: price, unit: 'USD', changePct: pct, subject: name, movers: [{ name, symbol, changePct: pct }] });
