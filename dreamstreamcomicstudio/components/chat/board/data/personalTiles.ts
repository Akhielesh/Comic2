// What each personal tile is: its kind of data, its views, and the size each view is drawn for. Light on purpose,
// so the picker and the starting spaces can read it without loading the tiles.
import type { TileSize } from '../../../../shared/board/types';
import type { DatasetKind } from '../../../../shared/board/data/types';

export interface PersonalView { view: string; label: string; blurb: string; size: TileSize }
export interface PersonalTool { tool: string; label: string; /** Absent for mail, which is read from the connected account. */ kind?: DatasetKind; views: readonly PersonalView[] }

export const PERSONAL_TILES: readonly PersonalTool[] = [
  { tool: 'my_money', label: 'My money', kind: 'ledger', views: [
    { view: 'month', label: 'This month', blurb: 'Spent so far, day by day, against your limit', size: 'l' },
    { view: 'categories', label: 'Categories', blurb: 'Where it goes, with a limit for each', size: 'm' },
    { view: 'upcoming', label: 'Coming up', blurb: 'Bills expected in the next 30 days', size: 'm' },
    { view: 'recurring', label: 'Bills and subscriptions', blurb: 'What repeats, and what it adds up to a month', size: 'm' },
    { view: 'activity', label: 'All rows', blurb: 'Search every payment and change its category', size: 'l' }
  ] },
  { tool: 'my_trip', label: 'My trip', kind: 'trip', views: [
    { view: 'today', label: 'Trip today', blurb: 'What is next, and where you sleep tonight', size: 'l' },
    { view: 'timeline', label: 'Day by day', blurb: 'The whole plan, one day after another', size: 'l' },
    { view: 'bookings', label: 'Bookings', blurb: 'Flights, trains and stays with their codes', size: 'm' },
    { view: 'packing', label: 'Packing list', blurb: 'Tick things off as they go in', size: 'm' },
    { view: 'budget', label: 'Trip budget', blurb: 'Spent, booked and left for each day', size: 'm' },
    { view: 'countdown', label: 'Days to go', blurb: 'How long until you leave', size: 's' }
  ] },
  { tool: 'my_kitchen', label: 'My kitchen', kind: 'kitchen', views: [
    { view: 'week', label: 'Meals this week', blurb: 'What is for dinner each day', size: 'l' },
    { view: 'recipe', label: 'Recipe', blurb: 'Scale it, shop for it, cook it step by step with timers', size: 'l' },
    { view: 'shopping', label: 'Shopping list', blurb: 'Sorted by aisle', size: 'm' }
  ] },
  { tool: 'my_study', label: 'My study', kind: 'study', views: [
    { view: 'next', label: 'Up next', blurb: 'The one thing to do now', size: 'm' },
    { view: 'deadlines', label: 'Deadlines', blurb: 'What is due and what it is worth', size: 'm' },
    { view: 'cards', label: 'Flashcards', blurb: 'The cards due today, spaced so they stick', size: 'l' },
    { view: 'week', label: 'Study time', blurb: 'Minutes a day against your goal', size: 'm' }
  ] },
  { tool: 'my_pad', label: 'My notes', kind: 'pad', views: [
    { view: 'note', label: 'Note', blurb: 'A page to write on', size: 'm' },
    { view: 'checklist', label: 'Checklist', blurb: 'Things to do, with dates if you want them', size: 'm' },
    { view: 'countdown', label: 'Countdown', blurb: 'Days until something you name', size: 's' }
  ] },
  { tool: 'important_mail', label: 'Mail that needs you', views: [{ view: 'list', label: 'Mail that needs you', blurb: 'The few worth opening, and why', size: 'l' }] },
  { tool: 'my_habits', label: 'My habits', kind: 'habits', views: [
    { view: 'today', label: 'Habits today', blurb: 'Tick what you did', size: 'm' },
    { view: 'streaks', label: 'Streaks', blurb: 'The last two weeks at a glance', size: 'm' },
    { view: 'trend', label: 'Measure', blurb: 'Weight, sleep or anything you count', size: 'm' }
  ] },
  { tool: 'my_holdings', label: 'My holdings', kind: 'holdings', views: [
    { view: 'summary', label: 'Holdings value', blurb: 'What they add up to at the latest prices', size: 'm' },
    { view: 'lots', label: 'Holdings', blurb: 'Shares, cost and gain for each', size: 'l' }
  ] }
];

const BY_TOOL = new Map(PERSONAL_TILES.map((t) => [t.tool, t]));
export const personalTool = (tool: string): PersonalTool | undefined => BY_TOOL.get(tool);
/** The view a tile shows: its own, the one in its arguments, or the tool's first. */
export const personalView = (tile: { tool: string; view?: string; args?: Record<string, unknown> }): string => {
  const t = BY_TOOL.get(tile.tool);
  const asked = tile.view ?? (typeof tile.args?.view === 'string' ? tile.args.view : undefined);
  return t?.views.find((v) => v.view === asked)?.view ?? t?.views[0].view ?? '';
};
export const personalTileSize = (tool: string, view?: string): TileSize => {
  const t = BY_TOOL.get(tool);
  return (t?.views.find((v) => v.view === view) ?? t?.views[0])?.size ?? 'm';
};
