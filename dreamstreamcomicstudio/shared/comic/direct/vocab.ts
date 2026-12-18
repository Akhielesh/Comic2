// The direction vocabulary (VIS-1; docs/features/direct.md): every picture tile in the Panel sheet, the words it writes
// into the panel, the plain and kid labels it shows, and the checkable words the page prompt uses for a panel the
// person directed. One source for the sheet, its pictograms, the change instruction, the Director's USER-SET line and
// the server's pick sanitizer, so a tile and a sentence always mean the same thing. Pure data and lookups.
//
// What each kind writes (one tile, one part of the panel's staleness fingerprint — shared/comic/parts.ts):
//   shot, angle          panel.shot / panel.angle                   part 's'
//   lens                 panel.direction.lens                       part 'd'
//   mood                 panel.mood (the vocabulary's own words)    part 'm'
//   face, pose, gaze,    panel.direction.cast[castId]               part 'd'
//   where, holding
//   who is in it         panel.castIds                              part 'c'
// Stored values stay what the studio already draws from: `angle` keeps the old editor words ("low angle"), `mood` is
// plain words, so a comic made before VIS-1 reads the same and a panel written by the writer still matches its tile
// when the words agree.

import type { DirectionLens, PanelCastDirection, ShotType } from '../doc.js';

// ── Shots ────────────────────────────────────────────────────────────────────

export interface ShotEntry {
  id: ShotType;
  label: string;
  /** At most two words, for the big-picture (kids) variant. */
  kid: string;
  /** The page prompt's camera words for this shot (equal to server/src/comic/prompts.ts SHOT_TEXT; a test pins it). */
  words: string;
  /** Checkable words for a panel the person directed: what must be visible for the shot to count. */
  check: string;
}

export const SHOTS: readonly ShotEntry[] = [
  { id: 'establishing', label: 'Far away', kid: 'Far away', words: 'establishing shot (the whole location)', check: 'ESTABLISHING SHOT: the whole place in view, the people small in it' },
  { id: 'wide', label: 'Wide', kid: 'Wide', words: 'wide shot', check: 'WIDE SHOT: the setting fills the panel, whole figures small in it' },
  { id: 'full', label: 'Whole body', kid: 'Whole body', words: 'full shot (figures head to toe)', check: 'FULL SHOT: whole bodies from head to toe' },
  { id: 'medium', label: 'Waist up', kid: 'Waist up', words: 'medium shot (waist up)', check: 'MEDIUM SHOT: the people from the waist up' },
  { id: 'close_up', label: 'Close-up', kid: 'Close-up', words: 'close-up (head and shoulders)', check: 'CLOSE-UP: head and shoulders fill the panel' },
  { id: 'extreme_close_up', label: 'Eyes only', kid: 'Super close', words: 'extreme close-up', check: 'EXTREME CLOSE-UP: only the eyes or one detail of the face fills the panel' },
  { id: 'over_shoulder', label: 'Over the shoulder', kid: 'Over shoulder', words: 'over-the-shoulder shot', check: "OVER THE SHOULDER: seen past one person's shoulder towards the other" },
  { id: 'insert', label: 'Detail', kid: 'Tiny thing', words: 'insert shot (close detail of an object)', check: 'DETAIL: one object, close, fills the panel' },
  { id: 'pov', label: 'Through their eyes', kid: 'Their eyes', words: 'point-of-view shot', check: 'POINT OF VIEW: what the character sees, through their own eyes' }
];

/** Far to close: the Closer ◀ ▶ Farther stepper walks this ladder. */
export const SHOT_LADDER: readonly ShotType[] = ['establishing', 'wide', 'full', 'medium', 'close_up', 'extreme_close_up'];
/** Where a shot off the ladder sits on it (over the shoulder and point of view read as waist up; a detail as eyes only). */
const LADDER_SPOT: Partial<Record<ShotType, ShotType>> = { over_shoulder: 'medium', pov: 'medium', insert: 'extreme_close_up' };

export const shotOf = (id: string | undefined): ShotEntry | undefined => SHOTS.find((s) => s.id === id);

/** One step closer (+1) or farther (-1) on the ladder; null at either end. */
export const shotStep = (from: ShotType, step: 1 | -1): ShotType | null => {
  const at = SHOT_LADDER.indexOf(LADDER_SPOT[from] ?? from);
  const next = SHOT_LADDER[(at < 0 ? SHOT_LADDER.indexOf('medium') : at) + step];
  return next ?? null;
};

// ── Angles ───────────────────────────────────────────────────────────────────

export type AngleId = 'eye' | 'low' | 'high' | 'bird' | 'worm' | 'tilt';

export interface AngleEntry {
  id: AngleId;
  /** The words stored in panel.angle (the page editor's old Camera angle values, unchanged). */
  value: string;
  label: string;
  kid: string;
  check: string;
}

export const ANGLES: readonly AngleEntry[] = [
  { id: 'eye', value: 'eye level', label: 'Eye level', kid: 'Eye level', check: "EYE LEVEL: the camera at the people's eye height" },
  { id: 'low', value: 'low angle', label: 'From below', kid: 'From below', check: 'FROM BELOW: the camera is below eye level, looking up' },
  { id: 'high', value: 'high angle', label: 'From above', kid: 'From above', check: 'FROM ABOVE: the camera is above eye level, looking down' },
  { id: 'bird', value: "bird's-eye view", label: 'Bird’s-eye', kid: 'Sky view', check: "BIRD'S-EYE: straight down from high above" },
  { id: 'worm', value: "worm's-eye view", label: 'Worm’s-eye', kid: 'Bug view', check: "WORM'S-EYE: from the ground, looking steeply up" },
  { id: 'tilt', value: 'dutch tilt', label: 'Tilted', kid: 'Tilted', check: 'TILTED: the camera leans, the horizon at a slant' }
];

export const angleOf = (id: string | undefined): AngleEntry | undefined => ANGLES.find((a) => a.id === id);
/** The tile a stored angle is (exact words, any case), or undefined for words of the writer's own. */
export const angleIdOfValue = (value: string | undefined): AngleId | undefined => {
  const v = (value ?? '').trim().toLowerCase();
  return v ? ANGLES.find((a) => a.value === v)?.id : undefined;
};

// ── Lenses ───────────────────────────────────────────────────────────────────

export const LENS_ENTRIES: readonly { id: DirectionLens; label: string }[] = [
  { id: 'wide', label: 'Wide lens' },
  { id: 'normal', label: 'Normal lens' },
  { id: 'long', label: 'Long lens' },
  { id: 'macro', label: 'Macro lens' }
];

// ── Moods (light) ────────────────────────────────────────────────────────────

export type MoodId = 'daylight' | 'golden' | 'sunrise' | 'blue_hour' | 'night' | 'moonlight' | 'lamplight' | 'neon' | 'storm' | 'fog' | 'spooky' | 'backlit';

export interface MoodEntry {
  id: MoodId;
  label: string;
  kid: string;
  /** The words stored in panel.mood. */
  mood: string;
  /** Checkable light words for a panel the person directed (the prompt's "Light:" line). */
  check: string;
}

export const MOODS: readonly MoodEntry[] = [
  { id: 'daylight', label: 'Daylight', kid: 'Sunny', mood: 'bright daylight', check: 'DAYLIGHT: clear, bright daylight with soft shadows' },
  { id: 'golden', label: 'Golden hour', kid: 'Golden', mood: 'golden hour', check: 'GOLDEN HOUR: low warm sun, long soft shadows, golden glow' },
  { id: 'sunrise', label: 'Sunrise', kid: 'Sunrise', mood: 'sunrise', check: 'SUNRISE: early pale light, a pink and gold sky, cool shadows' },
  { id: 'blue_hour', label: 'Blue hour', kid: 'Dusk', mood: 'blue hour dusk', check: 'BLUE HOUR: deep blue dusk just after sunset, the first lights on' },
  { id: 'night', label: 'Night', kid: 'Night', mood: 'night', check: 'NIGHT: dark sky, deep blue shadows, light only from lamps or windows' },
  { id: 'moonlight', label: 'Moonlight', kid: 'Moonlight', mood: 'moonlight', check: 'MOONLIGHT: night lit by a bright moon, cool silver light' },
  { id: 'lamplight', label: 'Lamplight', kid: 'Lamplight', mood: 'warm lamplight', check: 'LAMPLIGHT: warm pools of lamp or candle light in the dark' },
  { id: 'neon', label: 'Neon', kid: 'Neon', mood: 'neon light', check: 'NEON: night lit by glowing neon signs, coloured reflections' },
  { id: 'storm', label: 'Storm', kid: 'Stormy', mood: 'stormy', check: 'STORM: dark heavy clouds, flat grey light, wind and rain' },
  { id: 'fog', label: 'Fog', kid: 'Foggy', mood: 'foggy', check: 'FOG: soft grey mist, far things fade away' },
  { id: 'spooky', label: 'Spooky', kid: 'Spooky', mood: 'spooky', check: 'SPOOKY: dim eerie light, long dark shadows' },
  { id: 'backlit', label: 'Backlit', kid: 'Glowing', mood: 'backlit', check: 'BACKLIT: bright light behind the people, glowing edges, faces in soft shade' }
];

export const moodOf = (id: string | undefined): MoodEntry | undefined => MOODS.find((m) => m.id === id);
/** The tile a stored mood is (the vocabulary's own words, any case), or undefined for the writer's own words. */
export const moodIdOfValue = (value: string | undefined): MoodId | undefined => {
  const v = (value ?? '').trim().toLowerCase();
  return v ? MOODS.find((m) => m.mood === v)?.id : undefined;
};

// ── Faces, poses, gazes, places on the stage ─────────────────────────────────

export type FaceId = 'happy' | 'laughing' | 'sad' | 'crying' | 'angry' | 'scared' | 'surprised' | 'thinking' | 'sleepy' | 'shy' | 'determined' | 'cheeky';

export interface WordEntry<Id extends string> {
  id: Id;
  label: string;
  kid: string;
  /** The words stored in the direction (expression, pose). */
  words: string;
}

export const FACES: readonly WordEntry<FaceId>[] = [
  { id: 'happy', label: 'Happy', kid: 'Happy', words: 'happy, smiling' },
  { id: 'laughing', label: 'Laughing', kid: 'Laughing', words: 'laughing' },
  { id: 'sad', label: 'Sad', kid: 'Sad', words: 'sad' },
  { id: 'crying', label: 'Crying', kid: 'Crying', words: 'crying' },
  { id: 'angry', label: 'Angry', kid: 'Cross', words: 'angry' },
  { id: 'scared', label: 'Scared', kid: 'Scared', words: 'scared' },
  { id: 'surprised', label: 'Surprised', kid: 'Surprised', words: 'surprised' },
  { id: 'thinking', label: 'Thinking', kid: 'Thinking', words: 'thinking' },
  { id: 'sleepy', label: 'Sleepy', kid: 'Sleepy', words: 'sleepy' },
  { id: 'shy', label: 'Shy', kid: 'Shy', words: 'shy' },
  { id: 'determined', label: 'Determined', kid: 'Brave', words: 'determined' },
  { id: 'cheeky', label: 'Cheeky', kid: 'Cheeky', words: 'cheeky grin' }
];

export type PoseId = 'stand' | 'walk' | 'run' | 'jump' | 'sit' | 'kneel' | 'lie' | 'wave' | 'point' | 'reach' | 'hug' | 'carry' | 'hide' | 'fall' | 'fly' | 'fight';

export const POSES: readonly WordEntry<PoseId>[] = [
  { id: 'stand', label: 'Stand', kid: 'Stand', words: 'standing' },
  { id: 'walk', label: 'Walk', kid: 'Walk', words: 'walking' },
  { id: 'run', label: 'Run', kid: 'Run', words: 'running' },
  { id: 'jump', label: 'Jump', kid: 'Jump', words: 'jumping' },
  { id: 'sit', label: 'Sit', kid: 'Sit', words: 'sitting' },
  { id: 'kneel', label: 'Kneel', kid: 'Kneel', words: 'kneeling' },
  { id: 'lie', label: 'Lie down', kid: 'Lie down', words: 'lying down' },
  { id: 'wave', label: 'Wave', kid: 'Wave', words: 'waving' },
  { id: 'point', label: 'Point', kid: 'Point', words: 'pointing' },
  { id: 'reach', label: 'Reach', kid: 'Reach', words: 'reaching out' },
  { id: 'hug', label: 'Hug', kid: 'Hug', words: 'hugging' },
  { id: 'carry', label: 'Carry', kid: 'Carry', words: 'carrying something' },
  { id: 'hide', label: 'Hide', kid: 'Hide', words: 'hiding' },
  { id: 'fall', label: 'Fall', kid: 'Fall', words: 'falling' },
  { id: 'fly', label: 'Fly', kid: 'Fly', words: 'flying' },
  { id: 'fight', label: 'Ready to fight', kid: 'Ready', words: 'ready to fight' }
];

export type GazeId = 'us' | 'left' | 'right' | 'up' | 'down';

export const GAZES: readonly WordEntry<GazeId>[] = [
  { id: 'us', label: 'At us', kid: 'At us', words: 'at the reader' },
  { id: 'left', label: 'Left', kid: 'Left', words: 'to the left' },
  { id: 'right', label: 'Right', kid: 'Right', words: 'to the right' },
  { id: 'up', label: 'Up', kid: 'Up', words: 'up' },
  { id: 'down', label: 'Down', kid: 'Down', words: 'down' }
];

type Pos = NonNullable<PanelCastDirection['pos']>;
type Depth = NonNullable<PanelCastDirection['depth']>;

/** The 3 × 3 mini stage: rows back → front, columns left → right (the panel as drawn). */
export const STAGE_ROWS: readonly { depth: Depth; label: string }[] = [
  { depth: 'bg', label: 'back' },
  { depth: 'mid', label: 'middle' },
  { depth: 'fg', label: 'front' }
];
export const STAGE_COLS: readonly { pos: Pos; label: string }[] = [
  { pos: 'left', label: 'left' },
  { pos: 'center', label: 'centre' },
  { pos: 'right', label: 'right' }
];
export const stageLabel = (pos: Pos, depth: Depth): string =>
  `${STAGE_COLS.find((c) => c.pos === pos)?.label ?? pos}, ${STAGE_ROWS.find((r) => r.depth === depth)?.label ?? depth}`;

const byWords = <Id extends string>(list: readonly WordEntry<Id>[], words: string | undefined): Id | undefined => {
  const v = (words ?? '').trim().toLowerCase();
  return v ? list.find((e) => e.words === v)?.id : undefined;
};
export const faceIdOfWords = (words: string | undefined): FaceId | undefined => byWords(FACES, words);
export const poseIdOfWords = (words: string | undefined): PoseId | undefined => byWords(POSES, words);
export const gazeIdOfWords = (words: string | undefined): GazeId | undefined => byWords(GAZES, words);

// ── Picks (the ids a redraw names; the server keeps only these) ─────────────

/** Every pick id a tile can make: "shot:close_up", "angle:low", "mood:night", "face:laughing", "where:left-fg"… */
export const PICK_IDS: ReadonlySet<string> = new Set([
  ...SHOTS.map((s) => `shot:${s.id}`),
  ...ANGLES.map((a) => `angle:${a.id}`),
  ...LENS_ENTRIES.map((l) => `lens:${l.id}`),
  ...MOODS.map((m) => `mood:${m.id}`),
  ...FACES.map((f) => `face:${f.id}`),
  ...POSES.map((p) => `pose:${p.id}`),
  // VIS-4: the pose figure and the person's own pose drawing.
  'pose:figure',
  'pose:drawing',
  ...GAZES.map((g) => `gaze:${g.id}`),
  'gaze:cast',
  ...STAGE_COLS.flatMap((c) => STAGE_ROWS.map((r) => `where:${c.pos}-${r.depth}`)),
  'holding',
  'cast:add',
  'cast:remove'
]);

/** The most pick ids one redraw carries. */
export const PICKS_MAX = 16;

/** Pick ids kept from untrusted input: known ids only, each once, at most PICKS_MAX. */
export const sanitizePicks = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== 'string' || !PICK_IDS.has(v) || out.includes(v)) continue;
    out.push(v);
    if (out.length >= PICKS_MAX) break;
  }
  return out;
};
