// Point and say: a few words about a spot → what kind of change they ask for (VIS-3; docs/features/direct.md § Point
// and say). Deterministic, English-first, pure and free. It decides only the ROUTE (route.ts: free, a redraw, or the
// Director), never the drawing: the person's own words always travel to the redraw as they said them.
//
// One sentence may hold several clauses ("make her smile and add a kite"); each clause is matched by one extractor,
// most specific first. `confident` is true only when every clause was understood and nothing is left over: anything
// else goes to the Director as an ordinary chat turn, and never spends without a priced tap.
//
// Lettering and the words in balloons belong to the dialogue grammar (shared/comic/dialogue/grammar.ts): a clause
// about a balloon, caption, sound word or the text is marked `lettering` and route.ts hands the whole sentence there.

import type { ShotType } from '../doc.js';
import { effectTileByWords } from '../assets/effects.js';
import type { AngleId, FaceId, MoodId, PoseId } from './vocab.js';

export type ChangeIntent =
  | { kind: 'camera'; shot?: ShotType; angle?: AngleId; step?: 1 | -1 }
  | { kind: 'light'; mood: MoodId }
  | { kind: 'expression'; face: FaceId }
  | { kind: 'pose'; pose: PoseId }
  | { kind: 'position'; side: 'left' | 'right' | 'center' }
  | { kind: 'add'; what: string }
  | { kind: 'remove'; what: string }
  | { kind: 'recolour'; what: string; colour: string }
  | { kind: 'effect'; tile: string }
  | { kind: 'lettering' }
  /** Any other change at the spot, in the person's own words ("make it bigger", "fix her hand"): a spot fix on art. */
  | { kind: 'edit'; words: string };

export type ChangeKind = ChangeIntent['kind'];

export interface ChangeParse {
  intents: ChangeIntent[];
  /** Every clause was understood and nothing is left over. */
  confident: boolean;
}

// ── Vocabulary ───────────────────────────────────────────────────────────────

const SHOT_WORDS: readonly [RegExp, ShotType][] = [
  [/\b(?:extreme close[- ]?up|eyes only|super close|really close)\b/, 'extreme_close_up'],
  [/\b(?:close[- ]?up|close shot|tight shot)\b/, 'close_up'],
  [/\bover (?:the|his|her|their) shoulder\b/, 'over_shoulder'],
  [/\b(?:point of view|pov|through (?:his|her|their|its) eyes)\b/, 'pov'],
  [/\b(?:full body|whole body|head to toe|full shot)\b/, 'full'],
  [/\b(?:waist up|medium shot|mid shot)\b/, 'medium'],
  [/\b(?:establishing shot|far away|whole place)\b/, 'establishing'],
  [/\b(?:wide shot|wide angle|long shot)\b/, 'wide'],
  [/\b(?:detail shot|insert shot)\b/, 'insert']
];
const STEP_WORDS: readonly [RegExp, 1 | -1][] = [
  [/\b(?:zoom(?:ed)? in|closer|move in|get closer)\b/, 1],
  [/\b(?:zoom(?:ed)? out|wider|farther|further away|pull back|step back)\b/, -1]
];
const ANGLE_WORDS: readonly [RegExp, AngleId][] = [
  [/\b(?:bird'?s[- ]eye|top[- ]down|overhead|from high above)\b/, 'bird'],
  [/\b(?:worm'?s[- ]eye|from the ground)\b/, 'worm'],
  [/\b(?:from below|low angle|low[- ]angle|looking up at)\b/, 'low'],
  [/\b(?:from above|high angle|high[- ]angle|looking down (?:on|at))\b/, 'high'],
  [/\b(?:tilted|dutch (?:angle|tilt)|on a slant)\b/, 'tilt'],
  [/\beye[- ]level\b/, 'eye']
];
const MOOD_WORDS: readonly [RegExp, MoodId][] = [
  [/\b(?:golden hour|golden light|sunset)\b/, 'golden'],
  [/\b(?:sunrise|dawn|early morning)\b/, 'sunrise'],
  [/\b(?:blue hour|dusk|twilight)\b/, 'blue_hour'],
  [/\b(?:moonlight|moonlit|moon light)\b/, 'moonlight'],
  [/\b(?:lamplight|lamp light|candlelight|candle light|candlelit)\b/, 'lamplight'],
  [/\bneon\b/, 'neon'],
  [/\b(?:night(?:time)?|at night)\b/, 'night'],
  [/\b(?:daylight|day ?time|sunny|bright day|in the day)\b/, 'daylight'],
  [/\b(?:stormy|thunderstorm)\b/, 'storm'],
  [/\b(?:fog|foggy|mist|misty)\b/, 'fog'],
  [/\b(?:spooky|creepy|eerie)\b/, 'spooky'],
  [/\b(?:backlit|silhouetted?)\b/, 'backlit']
];
const FACE_WORDS: readonly [RegExp, FaceId][] = [
  [/\b(?:laugh(?:s|ing)?|giggl(?:e|es|ing))\b/, 'laughing'],
  [/\b(?:cry(?:ing)?|cries|tears|tearful)\b/, 'crying'],
  [/\b(?:smil(?:e|es|ing)|happy|happier|cheerful|grin(?:ning)?)\b/, 'happy'],
  [/\b(?:sad|sadder|unhappy|frown(?:s|ing)?)\b/, 'sad'],
  [/\b(?:angry|angrier|mad|furious|cross)\b/, 'angry'],
  [/\b(?:scared|afraid|frightened|terrified)\b/, 'scared'],
  [/\b(?:surprised|shocked|amazed|astonished)\b/, 'surprised'],
  [/\b(?:thinking|thoughtful|puzzled)\b/, 'thinking'],
  [/\b(?:sleepy|tired|yawning)\b/, 'sleepy'],
  [/\b(?:shy|bashful|blush(?:ing)?)\b/, 'shy'],
  [/\b(?:determined|brave|fierce)\b/, 'determined'],
  [/\b(?:cheeky|mischievous|smirk(?:ing)?)\b/, 'cheeky']
];
const POSE_WORDS: readonly [RegExp, PoseId][] = [
  [/\b(?:lie down|lying down|lie on|lying on)\b/, 'lie'],
  [/\b(?:ready to fight|fighting stance|fight(?:ing)?)\b/, 'fight'],
  [/\b(?:run(?:s|ning)?)\b/, 'run'],
  [/\b(?:jump(?:s|ing)?|leap(?:s|ing)?)\b/, 'jump'],
  [/\b(?:sit(?:s|ting)? down|sit(?:s|ting)?)\b/, 'sit'],
  [/\b(?:kneel(?:s|ing)?)\b/, 'kneel'],
  [/\b(?:wav(?:e|es|ing))\b/, 'wave'],
  [/\b(?:point(?:s|ing)? at|point(?:s|ing)?)\b/, 'point'],
  [/\b(?:reach(?:es|ing)? (?:out|for))\b/, 'reach'],
  [/\b(?:hug(?:s|ging)?)\b/, 'hug'],
  [/\b(?:hid(?:e|es|ing))\b/, 'hide'],
  [/\b(?:fall(?:s|ing)?)\b/, 'fall'],
  [/\b(?:fly(?:ing)?|flies)\b/, 'fly'],
  [/\b(?:walk(?:s|ing)?)\b/, 'walk'],
  [/\b(?:stand(?:s|ing)? up|stand(?:s|ing)?)\b/, 'stand']
];

/** Colour words a recolour names (and the words people say for them). */
export const COLOUR_WORDS: readonly string[] = [
  'red', 'blue', 'green', 'yellow', 'orange', 'purple', 'pink', 'black', 'white', 'grey', 'gray', 'brown', 'gold', 'golden',
  'silver', 'teal', 'turquoise', 'navy', 'violet', 'crimson', 'scarlet', 'maroon', 'beige', 'cream', 'lilac', 'lavender',
  'blonde', 'blond', 'ginger', 'rainbow', 'striped', 'spotty', 'polka-dot', 'dark', 'light', 'bright', 'pale'
];
const COLOUR_RE = new RegExp(`\\b(?:${[...COLOUR_WORDS].sort((a, b) => b.length - a.length).join('|')})\\b`);

/** Words about lettering: a clause with one of these is the dialogue grammar's. */
const LETTERING_RE = /\b(?:speech bubbles?|thought bubbles?|bubbles?|balloons?|captions?|sound words?|sound effects?|sfx|lettering|dialogue|font|says?|saying|said|the (?:words?|text|line))\b/;

/** Fillers that never change the meaning ("can you", "please", "a bit"). */
const FILLER_RE = /\b(?:please|pls|can you|could you|would you|will you|i want(?: you)? to|i'd like(?: you)? to|let'?s|just|maybe|kind of|sort of|a (?:little )?bit|a little|really|so|um+|uh+|like|actually|here|this spot|this bit|this part|this one|there)\b/g;

const ADD_RE = /^(?:add|put|place|draw|give (?:him|her|them|it)|show|include|stick)\s+(?:in\s+)?(?:a|an|some|the|more|another)?\s*(.+)$/;
const REMOVE_RE = /^(?:remove|take away|take out|get rid of|delete|erase|lose|hide|no more|without)\s+(?:the|this|that|those|these|her|his|their|its)?\s*(.+)$/;
const NO_RE = /^no\s+(.+)$/;
const TAKE_AWAY_RE = /^(?:take|get|move)\s+(it|this|that|them|him|her|the [a-z' -]+)\s+(?:away|out)$/;
const RECOLOUR_RE = /^(?:make|turn|paint|colour|color|change|dye)\s+(?:the|her|his|their|its|this|that)?\s*(.+?)\s+(?:to\s+|into\s+)?(?:be\s+)?((?:[a-z-]+\s+)?[a-z-]+)$/;
const POSITION_RE = /\b(?:move|put|shift|slide|place)\b.*\b(?:to|on|at|in)\s+(?:the\s+)?(?:far\s+)?(left|right|middle|centre|center)\b/;

/** A change at the spot in the person's own words: an edit verb (or a size word) and a short object. */
const EDIT_RE =
  /^(?:make|turn|change|replace|swap|fix|repair|redraw|draw|give|put|add|remove|move|shift|raise|lower|open|close|straighten|clean up|tidy|sharpen|shorten|lengthen|widen|thicken|thin|brighten|darken|soften|bigger|smaller|taller|shorter|longer|wider|thinner|thicker|brighter|darker|less|more)\b/;
/** Words about the story or the book, not a spot on this drawing: the Director's. */
const STORY_RE = /\b(?:story|plot|chapter|the whole (?:comic|book|page)|every (?:page|panel)|all (?:the )?(?:pages|panels)|next page|previous page|page \d+|panel \d+|ending|title|cover)\b/;
/** A question about the change rather than an ask for it. */
const QUESTION_RE = /^(?:what|why|how|should|shall|which|where|who|when|is it|are they|does|do you think|would it|will it)\b/;

const clean = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[“”"]/g, '"')
    .replace(/[’`]/g, "'")
    .replace(FILLER_RE, ' ')
    .replace(/[^\p{L}\p{N}'",;\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Clauses: split on "," and ";" always, and on "and / then / also" only where a verb-like word follows (so "red and
 *  blue hat" stays whole). */
const CLAUSE_VERBS =
  'make|turn|add|put|place|draw|give|show|remove|take|get|delete|erase|change|paint|colour|color|move|shift|have|let|zoom|go|no|dye';
const clausesOf = (t: string): string[] =>
  t
    .split(/\s*[,;]\s*/)
    .flatMap((part) => part.split(new RegExp(`\\s+(?:and then|then|and|also)\\s+(?=(?:${CLAUSE_VERBS})\\b)`)))
    .map((c) => c.replace(/^(?:and|then|also)\s+/, '').trim())
    .filter(Boolean);

const first = <T>(list: readonly [RegExp, T][], t: string): T | undefined => list.find(([re]) => re.test(t))?.[1];

/** The thing a clause is about, with articles and pronoun owners dropped ("her red hat" → "red hat"). */
const thing = (s: string): string =>
  s
    .replace(/^(?:the|a|an|some|her|his|their|its|this|that|these|those)\s+/, '')
    .replace(/\s+(?:here|there|too|instead)$/, '')
    .trim()
    .slice(0, 60);

/** One clause → its intents (empty: not understood). Most specific first. */
const clauseIntents = (c: string): ChangeIntent[] => {
  if (!c) return [];
  if (LETTERING_RE.test(c)) return [{ kind: 'lettering' }];
  // Effects (fn-effects' tiles: rain, snow, sparkles, speed lines…) as a whole clause ("add rain", "make it rain"): the
  // rest of the clause must be exactly one of the tile's own words, so "zoom in" stays a camera move.
  const tile = effectTileByWords(c);
  if (tile) {
    const rest = c.replace(/^(?:add|put|make it|give it|more|some)\s+/, '').replace(/^(?:a|an|some|the|more)\s+/, '').replace(/\s+(?:here|too|please)$/, '');
    if ([tile.name.toLowerCase(), tile.id.replace(/-/g, ' '), ...tile.words].includes(rest)) return [{ kind: 'effect', tile: tile.id }];
  }
  const out: ChangeIntent[] = [];
  const shot = first(SHOT_WORDS, c);
  const angle = first(ANGLE_WORDS, c);
  const step = shot ? undefined : first(STEP_WORDS, c);
  if (shot || angle || step) out.push({ kind: 'camera', ...(shot ? { shot } : {}), ...(angle ? { angle } : {}), ...(step ? { step } : {}) });
  const mood = first(MOOD_WORDS, c);
  if (mood) out.push({ kind: 'light', mood });
  if (out.length) return out;
  const remove = REMOVE_RE.exec(c) ?? TAKE_AWAY_RE.exec(c) ?? NO_RE.exec(c);
  if (remove) {
    const what = thing(remove[1]);
    return what ? [{ kind: 'remove', what }] : [];
  }
  const recolour = RECOLOUR_RE.exec(c);
  if (recolour && COLOUR_RE.test(recolour[2]) && !FACE_WORDS.some(([re]) => re.test(recolour[2]))) {
    const what = thing(recolour[1]);
    if (what && what !== 'it') return [{ kind: 'recolour', what, colour: recolour[2].trim() }];
  }
  const position = POSITION_RE.exec(c);
  if (position) return [{ kind: 'position', side: position[1] === 'left' ? 'left' : position[1] === 'right' ? 'right' : 'center' }];
  const face = first(FACE_WORDS, c);
  if (face && /\b(?:make|have|let|look|looks|looking|be|is|get|give|turn|more|less|smile|laugh|cry|frown)\b|^[a-z'-]+$/.test(c)) return [{ kind: 'expression', face }];
  const add = ADD_RE.exec(c);
  if (add) {
    const what = thing(add[1]);
    return what ? [{ kind: 'add', what }] : [];
  }
  const pose = first(POSE_WORDS, c);
  if (pose && /\b(?:make|have|let|is|be|get|should|while|start)\b|^[a-z'-]+(?:\s[a-z'-]+)?$/.test(c)) return [{ kind: 'pose', pose }];
  if (face) return [{ kind: 'expression', face }];
  if (EDIT_RE.test(c) && c.split(' ').length <= 14) return [{ kind: 'edit', words: c.slice(0, 140) }];
  return [];
};

/**
 * A few words about a spot → the changes they ask for. Never throws; empty words give no intents and are not confident.
 */
export function parseChange(text: string): ChangeParse {
  if (typeof text !== 'string' || !text.trim()) return { intents: [], confident: false };
  const t = clean(text.slice(0, 400));
  // A question, or words about the story or the book rather than this spot: the Director's to answer.
  if (QUESTION_RE.test(t) || STORY_RE.test(t)) return { intents: [], confident: false };
  const clauses = clausesOf(t);
  const intents: ChangeIntent[] = [];
  let confident = clauses.length > 0;
  for (const c of clauses) {
    const found = clauseIntents(c);
    if (!found.length) {
      confident = false;
      continue;
    }
    intents.push(...found);
  }
  return { intents, confident: confident && intents.length > 0 };
}
