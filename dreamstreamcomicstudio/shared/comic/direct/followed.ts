// What a directed redraw followed (owner decision 15; docs/features/direct.md § What was followed). Pure.
//
// A panel redraw that drew the person's Panel sheet picks (fix_panel mode 'redraw' with picks: a directed redraw)
// always runs the longer page check, whatever COMIC_QC_V2 says: it reads each panel's framing as drawn (a ShotType) and
// each named character's acting (expression, facing, side). followedOf compares that reading with the picks the redraw
// carried, one result per checkable pick:
//   yes     the drawing shows it
//   close   one step off (a shot one rung away on the camera ladder; a face of the same family; the centre for a side)
//   missed  something else was drawn
// VIS-4: the pose figure's facing is checked ("Maya facing right ✓"). A pick the check can't see (an angle, a light, a
// lens, a pose tile, a pose drawing, what someone holds) or a reading the check left out is
// never claimed either way: it is simply not listed. The server stores the result on the take (VersionChange.followed);
// the Change card says it in symbols and in words ("Followed: close-up ✓ · Maya on the left ✓ · Maya happy ~ close").

import type { ComicDoc, Panel, PoseFacing, ShotType, VersionChange } from '../doc.js';
import { facingWords } from './pose/skeleton.js';
import { FACES, GAZES, PICK_IDS, SHOT_LADDER, SHOTS, shotOf, type FaceId, type GazeId } from './vocab.js';

export type FollowedResult = 'yes' | 'close' | 'missed';

export interface FollowedItem {
  /** The pick id it speaks for ("shot:close_up", "face:happy", "where:left-fg"). */
  pick: string;
  /** What was asked, in words ("close-up", "Maya on the left", "Maya happy"). */
  words: string;
  result: FollowedResult;
}

/** One character's acting in the redrawn panel, as the check read it. */
export interface ActingRead {
  castId: string;
  expression?: string;
  gaze?: string;
  facing?: 'left' | 'right' | 'camera' | 'away';
  side?: 'left' | 'center' | 'right';
}

/** The check's reading of the redrawn panel: its framing and who acts how (absent parts were not read). */
export interface PanelRead {
  shot?: ShotType;
  acting: ActingRead[];
}

/** Followed items kept per take, at most. */
export const FOLLOWED_MAX = 8;

const SHOT_IDS: readonly string[] = SHOTS.map((s) => s.id);
export const isShotType = (v: unknown): v is ShotType => typeof v === 'string' && SHOT_IDS.includes(v);

/** Words that read as each face (the check answers in its own words: "grinning", "tearful", "furious"). */
const FACE_WORDS: Record<FaceId, readonly string[]> = {
  happy: ['happy', 'smil', 'joy', 'cheer', 'glad', 'delight', 'content', 'pleased'],
  laughing: ['laugh', 'giggl', 'chuckl'],
  sad: ['sad', 'sorrow', 'glum', 'unhappy', 'melanchol', 'gloom', 'downcast', 'forlorn'],
  crying: ['cry', 'tear', 'sob', 'weep'],
  angry: ['angr', 'furious', 'rage', 'scowl', 'cross', 'mad', 'glar', 'irate'],
  scared: ['scared', 'afraid', 'fear', 'frighten', 'terrif', 'panic', 'nervous', 'anxious'],
  surprised: ['surpris', 'shock', 'astonish', 'amaz', 'startl', 'wide-eyed', 'stunned'],
  thinking: ['think', 'thought', 'ponder', 'puzzl', 'curious', 'pensive', 'wonder'],
  sleepy: ['sleep', 'tired', 'drows', 'yawn', 'weary'],
  shy: ['shy', 'bashful', 'blush', 'timid', 'sheepish'],
  determined: ['determin', 'resolute', 'brave', 'fierce', 'focused', 'steely', 'set jaw'],
  cheeky: ['cheek', 'mischiev', 'smirk', 'sly', 'playful', 'impish']
};
/** Faces that read as near one another (one is "close" to the other). */
const FACE_FAMILY: Record<FaceId, string> = {
  happy: 'warm', laughing: 'warm', cheeky: 'warm',
  sad: 'down', crying: 'down',
  scared: 'startled', surprised: 'startled',
  angry: 'hard', determined: 'hard',
  thinking: 'quiet', shy: 'quiet', sleepy: 'quiet'
};

/** The face an expression reads as (the first whose words it carries), or undefined. */
export const faceOfExpression = (expression: string | undefined): FaceId | undefined => {
  const v = (expression ?? '').toLowerCase();
  if (!v.trim()) return undefined;
  // Exact tile words first ("happy, smiling"), then the stems in vocabulary order.
  for (const f of FACES) if (v === f.words || v === f.id) return f.id;
  for (const f of FACES) if (FACE_WORDS[f.id].some((w) => v.includes(w))) return f.id;
  return undefined;
};

const nameOf = (doc: Pick<ComicDoc, 'cast'>, castId: string): string => (doc.cast.find((c) => c.id === castId)?.name ?? '').trim() || 'Someone';
const SIDE_WORDS: Record<string, string> = { left: 'on the left', center: 'in the centre', right: 'on the right' };

/** The shot result: the same rung, one rung away on the camera ladder (close), else missed. */
const shotResult = (asked: ShotType, drawn: ShotType): FollowedResult => {
  if (asked === drawn) return 'yes';
  const a = SHOT_LADDER.indexOf(asked);
  const b = SHOT_LADDER.indexOf(drawn);
  return a >= 0 && b >= 0 && Math.abs(a - b) === 1 ? 'close' : 'missed';
};

/** A side result: the same side, the centre against a side (close), else missed. */
const sideResult = (asked: string, drawn: string): FollowedResult => (asked === drawn ? 'yes' : asked === 'center' || drawn === 'center' ? 'close' : 'missed');

/** A gaze result read from facing and gaze words: "at us" ↔ camera; left/right ↔ facing. Undefined: not readable. */
const gazeResult = (asked: GazeId, act: ActingRead): FollowedResult | undefined => {
  const gaze = (act.gaze ?? '').toLowerCase();
  if (asked === 'us') {
    if (act.facing === 'camera' || /\b(camera|reader|viewer|us)\b/.test(gaze)) return 'yes';
    return act.facing || gaze ? 'missed' : undefined;
  }
  if (asked === 'left' || asked === 'right') {
    if (!act.facing) return undefined;
    if (act.facing === asked) return 'yes';
    return act.facing === 'camera' ? 'close' : 'missed';
  }
  return undefined; // up / down: the check reads no vertical gaze
};

/** The check's facing for a figure's: front ↔ camera, back ↔ away; a quarter turn off is close, a half turn missed. */
const FACING_READ: Record<PoseFacing, NonNullable<ActingRead['facing']>> = { front: 'camera', back: 'away', left: 'left', right: 'right' };
const facingResult = (asked: PoseFacing, drawn: NonNullable<ActingRead['facing']>): FollowedResult => {
  const want = FACING_READ[asked];
  if (want === drawn) return 'yes';
  const opposite: Record<string, string> = { camera: 'away', away: 'camera', left: 'right', right: 'left' };
  return opposite[want] === drawn ? 'missed' : 'close';
};

/**
 * What the redraw followed, one item per checkable pick, from the check's reading of the redrawn panel. `panel` is the
 * plan the redraw drew (its direction names who each face, place and gaze pick was for). Pure; bounded.
 */
export function followedOf(doc: Pick<ComicDoc, 'cast'>, panel: Pick<Panel, 'direction' | 'shot'>, picks: readonly string[], read: PanelRead): FollowedItem[] {
  const out: FollowedItem[] = [];
  const cast = Object.entries(panel.direction?.cast ?? {});
  const actOf = (castId: string) => read.acting.find((a) => a.castId === castId);
  for (const pick of picks) {
    if (out.length >= FOLLOWED_MAX) break;
    const [kind, value] = pick.split(':') as [string, string | undefined];
    if (kind === 'shot' && value && isShotType(value) && read.shot) {
      out.push({ pick, words: (shotOf(value)?.label ?? value).toLowerCase(), result: shotResult(value, read.shot) });
      continue;
    }
    if (kind === 'face' && value) {
      for (const [castId, one] of cast) {
        if (faceOfExpression(one.expression) !== value) continue;
        const act = actOf(castId);
        if (!act?.expression) continue;
        const drawn = faceOfExpression(act.expression);
        const result: FollowedResult = drawn === value ? 'yes' : drawn && FACE_FAMILY[drawn] === FACE_FAMILY[value as FaceId] ? 'close' : 'missed';
        out.push({ pick, words: `${nameOf(doc, castId)} ${(FACES.find((f) => f.id === value)?.label ?? value).toLowerCase()}`, result });
      }
      continue;
    }
    if (kind === 'where' && value) {
      const [pos, depth] = value.split('-');
      for (const [castId, one] of cast) {
        if (one.pos !== pos || one.depth !== depth) continue;
        const act = actOf(castId);
        if (!act?.side) continue;
        out.push({ pick, words: `${nameOf(doc, castId)} ${SIDE_WORDS[pos] ?? pos}`, result: sideResult(pos, act.side) });
      }
      continue;
    }
    if (kind === 'pose' && value === 'figure') {
      // VIS-4: the figure's facing against the check's reading of how the person turns (a drawing's facing is not
      // known, so a pose drawing is never claimed either way).
      for (const [castId, one] of cast) {
        const g = one.poseGuide;
        if (!g?.j) continue;
        const act = actOf(castId);
        if (!act?.facing) continue;
        const asked = g.facing ?? 'front';
        out.push({ pick, words: `${nameOf(doc, castId)} ${facingWords(asked)}`, result: facingResult(asked, act.facing) });
      }
      continue;
    }
    if (kind === 'gaze' && value && GAZES.some((g) => g.id === value)) {
      for (const [castId, one] of cast) {
        const asked = GAZES.find((g) => g.words === (one.gaze ?? '').trim().toLowerCase())?.id;
        if (asked !== value) continue;
        const act = actOf(castId);
        const result = act ? gazeResult(value as GazeId, act) : undefined;
        if (!result) continue;
        out.push({ pick, words: `${nameOf(doc, castId)} looking ${(GAZES.find((g) => g.id === value)?.label ?? value).toLowerCase()}`, result });
      }
    }
  }
  return out.slice(0, FOLLOWED_MAX);
}

const RESULTS: readonly FollowedResult[] = ['yes', 'close', 'missed'];

/** Followed items kept from stored data (a take's VersionChange): known picks, short words, known results. */
export const followedItemsOf = (change: Pick<VersionChange, 'followed'> | undefined): FollowedItem[] => {
  const raw = (change as { followed?: unknown } | undefined)?.followed;
  if (!Array.isArray(raw)) return [];
  const out: FollowedItem[] = [];
  for (const v of raw) {
    if (!v || typeof v !== 'object') continue;
    const { pick, words, result } = v as Record<string, unknown>;
    if (typeof pick !== 'string' || !PICK_IDS.has(pick) || typeof words !== 'string' || !words.trim() || words.length > 80) continue;
    if (!RESULTS.includes(result as FollowedResult)) continue;
    out.push({ pick, words: words.trim(), result: result as FollowedResult });
    if (out.length >= FOLLOWED_MAX) break;
  }
  return out;
};

const SYMBOL: Record<FollowedResult, string> = { yes: '✓', close: '~ close', missed: '✗ missed' };
const SPOKEN: Record<FollowedResult, string> = { yes: 'yes', close: 'close', missed: 'missed' };

/** The Change card's line: in symbols ("close-up ✓ · Maya happy ~ close") and in words for a screen reader. */
export const followedLine = (items: readonly FollowedItem[]): { text: string; spoken: string } | null =>
  items.length
    ? {
        text: items.map((i) => `${i.words} ${SYMBOL[i.result]}`).join(' · '),
        spoken: `Followed: ${items.map((i) => `${i.words}, ${SPOKEN[i.result]}`).join('; ')}.`
      }
    : null;
