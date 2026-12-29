// Story shapes (docs/features/comic-studio-v4.md § Story shapes): how a kind of story is paced. One table says how many
// panels its pages hold, how often a splash comes, where a page has to pull the reader on, when the place has to be shown
// and what gives it its rhythm. The writer's PAGES section is built from it; what makes a page drawable (panel sizes, the
// lettering budget, how many characters stay on model, language, safety) is not here and is the same for every shape.
//
// The shape follows the story by itself (inferStoryShape) until the person picks one. It is written on the format by the
// plan that used it, so the page checks judge a plan by the rules it was written to. Absent = Classic = the rules every
// comic had before shapes. Pure: types from doc.ts, no I/O.

import type { ComicDoc, Format } from './doc.js';

export const STORY_SHAPE_IDS = ['classic', 'gag', 'slice', 'action', 'horror', 'manga', 'silent', 'howto', 'picturebook', 'webtoon'] as const;
export type StoryShapeId = (typeof STORY_SHAPE_IDS)[number];

export interface StoryShape {
  id: StoryShapeId;
  /** The chip and the menu. */
  label: string;
  about: string;
  /** Comics and manga only: strips, storybooks and webtoons keep their format's own counts. */
  panels: { min: number; typical: number; max: number };
  splash: { everyPages: number; allowConsecutive: boolean };
  /** Where a page has to make the reader turn it. */
  hook: 'every_page' | 'scene_end' | 'none';
  establishing: 'every_scene' | 'when_useful';
  /** Holding one framing over several panels is part of the craft here, so the camera need not keep moving. */
  steadyCamera?: true;
  /** How a story with no source is built. Absent = the writer's usual hook, escalation, climax and resolution. */
  arc?: string;
  /** The writer's extra PAGES lines. */
  rhythm: readonly string[];
}

const USUAL_SPLASH = { everyPages: 4, allowConsecutive: false } as const;

export const STORY_SHAPES: Readonly<Record<StoryShapeId, StoryShape>> = {
  classic: {
    id: 'classic', label: 'Classic', about: 'Every page ends on a turn',
    panels: { min: 2, typical: 3, max: 4 }, splash: USUAL_SPLASH, hook: 'every_page', establishing: 'every_scene', rhythm: []
  },
  gag: {
    id: 'gag', label: 'Gag strip', about: 'Set it up, land the joke',
    panels: { min: 3, typical: 4, max: 4 }, splash: USUAL_SPLASH, hook: 'none', establishing: 'when_useful', steadyCamera: true,
    arc: 'Without a source, make every page one complete gag from the brief: one situation, one turn. Characters and running jokes carry over from page to page; a plot does not have to.',
    rhythm: [
      'The last panel lands the punchline and nothing comes after it. The panel before it is a beat: a look, a pause or one plain line.',
      'Keep the set-up plain and quick, so the one thing that changes is the joke.'
    ]
  },
  slice: {
    id: 'slice', label: 'Slice of life', about: 'Small moments, room to breathe',
    panels: { min: 3, typical: 4, max: 6 }, splash: USUAL_SPLASH, hook: 'scene_end', establishing: 'when_useful',
    arc: 'Without a source, build a small, whole story from the brief: an ordinary want, what gets in its way, and something that has quietly changed by the end.',
    rhythm: [
      'Give ordinary things their time: hands at work, weather, food, an empty room. A quiet moment may have a panel of its own.',
      'Let talk breathe. A look or a pause between two lines says more than a third line.'
    ]
  },
  action: {
    id: 'action', label: 'Action', about: 'Fast pages, big hits',
    panels: { min: 2, typical: 4, max: 6 }, splash: { everyPages: 3, allowConsecutive: false }, hook: 'every_page', establishing: 'every_scene',
    rhythm: [
      'Change the tempo from page to page: two or three big panels for a hit that matters, five or six small ones for a fast exchange. Never two fast pages of the same shape in a row.',
      'Every action reads as cause, impact, consequence, and the reader always knows who is where. Fast panels have few words or none.'
    ]
  },
  horror: {
    id: 'horror', label: 'Horror', about: 'Slow dread, then the page turn',
    panels: { min: 2, typical: 3, max: 5 }, splash: USUAL_SPLASH, hook: 'every_page', establishing: 'every_scene',
    arc: 'Without a source, build the story from the brief: an ordinary place, one wrong detail, dread that grows while nobody is believed, the thing itself, and an ending that stays with the reader. Pace it',
    rhythm: [
      'Build slowly: quiet, ordinary panels, one detail that is wrong, longer silences. What is almost seen frightens more than what is shown.',
      'A reveal is always the first panel after a page turn, never the middle of a page. The page before it ends on somebody noticing.',
      'Give the reveal a large panel with few words or none, then let the next page be quiet again.'
    ]
  },
  manga: {
    id: 'manga', label: 'Manga', about: 'Stretched moments, big reactions',
    panels: { min: 3, typical: 5, max: 7 }, splash: { everyPages: 4, allowConsecutive: true }, hook: 'every_page', establishing: 'when_useful',
    rhythm: [
      'Stretch the moments that matter over several panels (an eye, a hand, the answer on a face) and pass quickly over the rest.',
      'Six or seven panels only when some of them are small and silent: an insert, an eye, a sound.'
    ]
  },
  silent: {
    id: 'silent', label: 'Silent', about: 'Told without words',
    panels: { min: 1, typical: 3, max: 4 }, splash: { everyPages: 3, allowConsecutive: false }, hook: 'scene_end', establishing: 'every_scene', steadyCamera: true,
    rhythm: [
      'This comic has no dialogue, no thoughts and no narration: lines is [] on nearly every panel. Allow a sound effect or one word on a sign only where the story cannot be followed without it.',
      'Tell it with faces, hands, eye lines and objects. Every panel has to be understood on its own: show the cause in one, what it did in the next.'
    ]
  },
  howto: {
    id: 'howto', label: 'How-to', about: 'One step in each panel',
    panels: { min: 4, typical: 5, max: 6 }, splash: USUAL_SPLASH, hook: 'none', establishing: 'when_useful', steadyCamera: true,
    arc: 'Without a source, teach what the brief asks from start to finish: what it is for, what you need, the steps in order, and the finished result. Only steps you are sure of: where an amount, a time or a safety point is not given, keep it general and never make one up.',
    rhythm: [
      'One step per panel, in the order the reader does them. A step\'s caption starts with a verb and says one thing.',
      'Open on the finished result and what is needed. Close on the result again.',
      'Keep the same view while the work goes on, and move in close when a hand or a detail has to be seen.'
    ]
  },
  picturebook: {
    id: 'picturebook', label: 'Picture book', about: 'One picture, one thought',
    panels: { min: 1, typical: 2, max: 3 }, splash: USUAL_SPLASH, hook: 'scene_end', establishing: 'when_useful',
    rhythm: [
      'One picture, one thought. It is read aloud: a line that comes back, changed a little each time, is worth more than a new one.',
      'A page may end on a small question the next page answers ("And who was behind the door?"), never on a fright.'
    ]
  },
  webtoon: {
    id: 'webtoon', label: 'Webtoon', about: 'The scroll sets the pace',
    panels: { min: 2, typical: 3, max: 5 }, splash: USUAL_SPLASH, hook: 'scene_end', establishing: 'when_useful',
    rhythm: [
      'The scroll is the timing: what comes next is out of sight, so put the look first and what is looked at below it.',
      'Segments run straight on into each other. Only the end of a scene, and the last segment, has to hold the reader back.'
    ]
  }
};

export const isStoryShapeId = (v: unknown): v is StoryShapeId => typeof v === 'string' && (STORY_SHAPE_IDS as readonly string[]).includes(v);

type ShapeSource = Pick<ComicDoc, 'format' | 'brief'>;

const SILENT_LABEL = /\b(?:silent|wordless)\b/i;
const SILENT_ASK = /\b(?:silent|wordless) (?:comic|story|manga|strip|book|webtoon)\b|\bno (?:dialogue|dialog|speech|spoken words)\b|\bwithout (?:any )?(?:words|dialogue|speech)\b/i;
const HOWTO_LABEL = /\bhow[- ]to\b|\btutorial\b|\bstep[- ]by[- ]step\b|\binstruction(?:s|al)\b|\bexplainer\b/i;
const HOWTO_ASK = /^\s*how to\b|\bhow-to\b|\b(?:tutorial|explainer)\b|\bstep[- ]by[- ]step (?:guide|comic|lesson|instructions)\b/i;
const GAG = /\bgags?\b|\bpunch ?lines?\b|\bjoke strip\b|\bfour[- ]panel\b|\b4[- ]koma\b|\byonkoma\b|\bfunny strip\b/i;
const HORROR_LABEL = /\b(?:horror|creepy|scary|spooky|haunted|haunting|eerie|macabre|dread|terrifying)\b/i;
const HORROR_ASK = /\bhorror (?:comic|story|manga)\b|\bghost story\b/i;
const ACTION_LABEL = /\b(?:action|superheroe?s?|martial arts|battle|war|fight(?:ing)?|kaiju|mecha)\b/i;
const SLICE_LABEL = /\bslice[- ]of[- ]life\b|\b(?:everyday|domestic|diary|memoir|autobiograph\w*|romance|romantic|cozy|cosy)\b/i;

/**
 * The shape a story asks for by itself: its format first (a storybook, a strip and a webtoon are paced as themselves),
 * then what its genre and tone say, then a plain ask in the premise or the notes. Unsure = Classic.
 */
export function inferStoryShape(doc: ShapeSource): StoryShapeId {
  const b = doc.brief;
  const label = [b.genre, b.tone].filter(Boolean).join(' ');
  const asked = [b.logline, b.premise, ...(b.notes ?? [])].filter(Boolean) as string[];
  const says = (re: RegExp) => asked.some((t) => re.test(t));
  const kind = doc.format.kind;
  if (kind === 'webtoon') return 'webtoon';
  if (kind === 'storybook') return 'picturebook';
  if (SILENT_LABEL.test(label) || says(SILENT_ASK)) return 'silent';
  if (kind === 'strip') return 'gag';
  if (HOWTO_LABEL.test(label) || says(HOWTO_ASK)) return 'howto';
  if (GAG.test(label) || says(GAG)) return 'gag';
  if (HORROR_LABEL.test(label) || says(HORROR_ASK)) return 'horror';
  if (kind === 'manga') return 'manga';
  if (ACTION_LABEL.test(b.genre ?? '')) return 'action';
  if (SLICE_LABEL.test(label)) return 'slice';
  return ACTION_LABEL.test(b.tone ?? '') ? 'action' : 'classic';
}

/** The shapes a person can choose for this kind of comic. Children's comics are never paced for dread. */
export const shapesOffered = (kind: Format['kind'], kids = false): StoryShape[] =>
  STORY_SHAPE_IDS.filter((id) => {
    if (id === 'webtoon') return kind === 'webtoon';
    if (id === 'picturebook') return kind === 'storybook';
    if (id === 'manga') return kind === 'manga' || kind === 'comic';
    return id !== 'horror' || !kids;
  }).map((id) => STORY_SHAPES[id]);

/** The shape this comic's next plan is written to: the one the person picked, else the one its story asks for. */
export const shapeFor = (doc: ShapeSource, kids = false): StoryShape => {
  const id = doc.format.storyShapeBy === 'person' && isStoryShapeId(doc.format.storyShape) ? doc.format.storyShape : inferStoryShape(doc);
  return STORY_SHAPES[id === 'horror' && kids ? 'classic' : id];
};

/** The shape a plan was written to (what the page checks go by); null = the rules from before shapes. */
export const plannedShapeOf = (format: Partial<Pick<Format, 'storyShape'>>): StoryShape | null =>
  isStoryShapeId(format.storyShape) && format.storyShape !== 'classic' ? STORY_SHAPES[format.storyShape] : null;

// ── How many pages ──────────────────────────────────────────────────────────

export interface PageRange {
  min: number;
  max: number;
}

/** How far a page count nobody asked for may land from its target, so the story ends where it ends. */
export const PAGE_LEEWAY = 0.2;

/** The page counts a plan may come back with around its target; null when that leaves no room (four pages or fewer). */
export const pageRangeAround = (target: number, most: number): PageRange | null => {
  const by = Math.floor(target * PAGE_LEEWAY);
  return by < 1 ? null : { min: target - by, max: Math.min(Math.max(target, most), target + by) };
};
