// What an icon is. See docs/design/icons.md for the drawing rules.

export const ICON_CATEGORIES = [
  'Travel',
  'Stays',
  'Food',
  'Sights',
  'Weather',
  'Money',
  'Shopping',
  'Books and films',
  'Files',
  'Health',
  'Sport',
  'Work',
  'Data',
  'News',
  'Tools',
  'Learning',
  'Status',
  'Map pins'
] as const;
export type IconCategory = (typeof ICON_CATEGORIES)[number];

/**
 * How the moving part of an icon moves. Each kind is one animation in icons.css. Motion means something (rain falls, a
 * train runs over its rails); an icon that would only wiggle has none.
 */
export type IconMotion =
  | 'fall' // rain, snow, a shower, the sleepers under a train
  | 'rise' // steam
  | 'fly' // a plane climbs through its box, a message leaves
  | 'run' // rails and road marks pass underneath (give it a `dash`)
  | 'drift' // wind and water
  | 'spin' // the sun, a wheel, loading
  | 'tick' // clock hands, step by step
  | 'turn' // a gear, tooth by tooth
  | 'flip' // an hourglass turns over
  | 'swing' // a bell, a compass needle
  | 'bob' // a boat on water
  | 'pulse' // a signal goes out
  | 'orbit' // a magnifier looks around
  | 'flash' // lightning
  | 'lift' // a rocket, an upload
  | 'trace'; // a heartbeat draws itself

/** One drawing on the 24 unit grid. Every value is path data. Its search words live in words.ts. */
export interface IconDrawing {
  /** The line, drawn at the set's one stroke weight. */
  line?: string;
  /** Small solid marks: hubs, eyes, stops. */
  solid?: string;
  /** The two-tone part: the closed shapes that take a soft fill when a caller asks for `tone`. */
  fill?: string;
  /** The part that moves. It is drawn with the rest while the icon is still. */
  move?: {
    as: IconMotion;
    line?: string;
    solid?: string;
    /** Everything above moves too: a boat, a bell, a spinner. */
    whole?: true;
    /** The point it turns about, when that is not the middle of the grid. */
    at?: readonly [x: number, y: number];
    /** Dashes of the moving line, on and off, so a road can pass under a car without a jump. */
    dash?: readonly [on: number, off: number];
  };
}

export type IconSet = Record<string, IconDrawing>;
