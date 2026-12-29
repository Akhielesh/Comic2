// A tile that shows the person's own data: one tool per kind, one view per tile, each view drawn for its size.
import React, { Suspense } from 'react';
import type { PersonalTileProps } from '../slots';
import { TileLoading } from './parts';
import { PERSONAL_TILES, personalTool, personalView } from './personalTiles';

/** Tools drawn by PersonalTile instead of a live read. */
export const PERSONAL_TOOLS: ReadonlySet<string> = new Set(PERSONAL_TILES.map((t) => t.tool));

type Drawn = PersonalTileProps & { view: string };
const TILES: Record<string, React.LazyExoticComponent<React.FC<Drawn>>> = {
  my_money: React.lazy(() => import('./MoneyTile').then((m) => ({ default: m.MoneyTile }))),
  my_trip: React.lazy(() => import('./TripTile').then((m) => ({ default: m.TripTile }))),
  my_kitchen: React.lazy(() => import('./KitchenTile').then((m) => ({ default: m.KitchenTile }))),
  my_study: React.lazy(() => import('./StudyTile').then((m) => ({ default: m.StudyTile }))),
  my_pad: React.lazy(() => import('./PadTile').then((m) => ({ default: m.PadTile }))),
  important_mail: React.lazy(() => import('./MailTile').then((m) => ({ default: m.MailTile }))),
  my_habits: React.lazy(() => import('./HabitsTile').then((m) => ({ default: m.HabitsTile }))),
  my_holdings: React.lazy(() => import('./HoldingsTile').then((m) => ({ default: m.HoldingsTile })))
};

export const PersonalTile: React.FC<PersonalTileProps> = (props) => {
  const Tile = TILES[props.tile.tool];
  if (!Tile) return null;
  return (
    <Suspense fallback={<TileLoading size={props.size} label={personalTool(props.tile.tool)?.label ?? 'Tile'} />}>
      <Tile {...props} view={personalView(props.tile)} />
    </Suspense>
  );
};
