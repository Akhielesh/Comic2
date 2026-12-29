// The person's own tiles as lists, for the picker and the gallery. What each one is lives in shared/board/tileKinds.ts.
import type { TileSize } from '../../../../shared/board/types';
import type { DatasetKind } from '../../../../shared/board/data/types';
import { PERSONAL_TILE_KINDS, defaultSizeOf, viewOf } from '../../../../shared/board/tileKinds';

export interface PersonalView { view: string; label: string; blurb: string; size: TileSize }
export interface PersonalTool { tool: string; label: string; /** Absent for mail, which is read from the connected account. */ kind?: DatasetKind; views: readonly PersonalView[] }

export const PERSONAL_TILES: readonly PersonalTool[] = Object.entries(PERSONAL_TILE_KINDS).map(([tool, k]) => ({
  tool, label: k.label, ...(k.dataset ? { kind: k.dataset } : {}), views: Object.entries(k.views).map(([view, v]) => ({ view, ...v }))
}));

/** Tools that show the person's own data, drawn by PersonalTile instead of a live read. */
export const PERSONAL_TOOLS: ReadonlySet<string> = new Set(PERSONAL_TILES.map((t) => t.tool));

/** The tile that shows each kind of data. */
export const TILE_FOR = Object.fromEntries(PERSONAL_TILES.flatMap((t) => (t.kind ? [[t.kind, t.tool]] : []))) as Record<DatasetKind, string>;

export const personalTool = (tool: string): PersonalTool | undefined => PERSONAL_TILES.find((t) => t.tool === tool);
export const personalView = (tile: { tool: string; view?: string; args?: Record<string, unknown> }): string => viewOf(tile) ?? '';
export const personalTileSize = (tool: string, view?: string): TileSize => defaultSizeOf({ tool, view });
