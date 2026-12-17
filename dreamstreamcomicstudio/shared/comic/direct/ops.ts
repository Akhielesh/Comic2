// One tap in the Panel sheet → one free edit (VIS-1; docs/features/direct.md). Pure.
//
// directEdit turns a change ("close-up", "night", "Maya laughing, on the left") into the editor's EditResult (ops plus
// their exact inverse from the one undo path, editor/scene.ts editOf), with a plain label for the Undo toast ("Close-up
// on panel 2"). It writes only fields the studio already draws from (panel shot/angle/mood/castIds and the panel's
// direction, marked `by: 'user'`) and the panel's `userSet` flag for that part, which tells the Director and the writer
// to keep it. It never draws: on a drawn page the change waits for "Redraw panel N" (cost 'redraw'); on a page not
// drawn yet it is simply the plan (cost 'free').
//
// Auto clears the person's flag (the Director may choose again) and, where Auto has a value of its own, that value:
// angle and lens go back to none, the mood to none. The shot always has a value, so Auto keeps it and only lets go.
// The camera is one flag (shot, angle and lens together): the Shot row's Auto hands the whole camera back ("Camera on
// auto"); the angle's and the lens's Auto clear their value and never set the flag (a pick the person made elsewhere on
// the camera stays theirs). The light's Auto on a whole page lets go only of the panels the person lit: a mood the
// writer gave a panel stays.

import type { ComicDoc, DirectionLens, Page, Panel, PanelCastDirection, PanelDirection, PanelUserSet, PoseGuide, ShotType } from '../doc.js';
import { poseWords, unpackFigure } from './pose/skeleton.js';
import type { DocOp } from '../ops.js';
import { editOf, refuse, type EditResult } from '../editor/scene.js';
import { lightFilterOps } from './light.js';
import {
  angleOf,
  FACES,
  GAZES,
  moodOf,
  POSES,
  shotOf,
  stageLabel,
  type AngleId,
  type FaceId,
  type GazeId,
  type MoodId,
  type PoseId
} from './vocab.js';

type Pos = NonNullable<PanelCastDirection['pos']>;
type Depth = NonNullable<PanelCastDirection['depth']>;

export type DirectChange =
  | { kind: 'shot'; shot: ShotType | 'auto' }
  | { kind: 'angle'; angle: AngleId | 'auto' }
  | { kind: 'lens'; lens: DirectionLens | 'auto' }
  | { kind: 'mood'; mood: MoodId | 'auto'; scope?: 'panel' | 'page' }
  | { kind: 'face'; castId: string; face: FaceId | null }
  | { kind: 'pose'; castId: string; pose: PoseId | null }
  /** VIS-4: the pose figure (or the person's own pose drawing) for one person; null clears it. Writes the pose words
   *  (poseWords of the figure as stored, so the words and the saved joints always agree). */
  | { kind: 'figure'; castId: string; guide: PoseGuide | null }
  /** `at`: a cast member's id to look at (gaze 'cast'). */
  | { kind: 'gaze'; castId: string; gaze: GazeId | 'cast' | null; at?: string }
  | { kind: 'where'; castId: string; spot: { pos: Pos; depth: Depth } | null }
  | { kind: 'holding'; castId: string; items: string[] }
  | { kind: 'cast'; castId: string; present: boolean };

export interface DirectTarget {
  pageId: string;
  panelId: string;
}

export type DirectEdit = EditResult & {
  /** The pick id this change names ("shot:close_up"), or null for Auto and clearing. */
  pick?: string | null;
  /** Free and done (a page not drawn yet), or saved to the plan and waiting for a redraw (a drawn page). */
  cost?: 'free' | 'redraw';
};

const userSetWith = (current: PanelUserSet | undefined, key: keyof PanelUserSet, on: boolean): PanelUserSet | null => {
  const next: PanelUserSet = { ...(current ?? {}) };
  if (on) next[key] = true;
  else delete next[key];
  return Object.keys(next).length ? next : null;
};

const sameUserSet = (a: PanelUserSet | undefined, b: PanelUserSet | null): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b && Object.keys(b).length ? b : null);

/** A direction with only provenance (`by`) is no direction: it would read as a change in the parts. */
const contentful = (d: PanelDirection): boolean => Object.keys(d).some((k) => k !== 'by');

/** The panel's direction with one person's entry replaced (null clears that entry), marked as the person's. */
const withCast = (panel: Panel, castId: string, edit: (one: PanelCastDirection) => PanelCastDirection): PanelDirection | null => {
  const direction: PanelDirection = { ...(panel.direction ?? {}) };
  const cast = { ...(direction.cast ?? {}) };
  const next = edit({ ...(cast[castId] ?? {}) });
  for (const k of Object.keys(next) as (keyof PanelCastDirection)[]) if (next[k] === undefined) delete next[k];
  if (Object.keys(next).length) cast[castId] = next;
  else delete cast[castId];
  if (Object.keys(cast).length) direction.cast = cast;
  else delete direction.cast;
  direction.by = 'user';
  return contentful(direction) ? direction : null;
};

const findTarget = (doc: Pick<ComicDoc, 'pages'>, t: DirectTarget): { page: Page; panel: Panel } | null => {
  const page = doc.pages.find((p) => p.id === t.pageId);
  const panel = page?.panels.find((p) => p.id === t.panelId);
  return page && panel ? { page, panel } : null;
};

/** "Close-up on panel 2", "Maya laughing in panel 2". */
const label = (what: string, n: number, inWord = 'on'): string => `${what} ${inWord} panel ${n}`;

/**
 * The edit one tile makes on one panel (pure). Refused in plain words when the panel is gone, the person named is not
 * in the cast, or nothing would change.
 */
export function directEdit(doc: ComicDoc, target: DirectTarget, change: DirectChange): DirectEdit {
  const found = findTarget(doc, target);
  if (!found) return refuse('That panel is no longer on the page.');
  const { page, panel } = found;
  const cost: 'free' | 'redraw' = page.render.asset?.path ? 'redraw' : 'free';
  const op = (patch: Partial<Panel>): DocOp => ({ op: 'panel', pageId: page.id, id: panel.id, patch });
  const finish = (ops: DocOp[], text: string, pick: string | null): DirectEdit => {
    const r = editOf(doc, ops, text);
    return r.ok ? { ...r, pick, cost } : r;
  };
  const n = panel.n;
  const person = (castId: string): string | null => {
    const c = doc.cast.find((x) => x.id === castId);
    return c ? c.name?.trim() || 'Someone' : null;
  };

  switch (change.kind) {
    case 'shot': {
      if (change.shot === 'auto') {
        const userSet = userSetWith(panel.userSet, 'camera', false);
        if (sameUserSet(panel.userSet, userSet)) return refuse('The Director already chooses the camera here.');
        return finish([op({ userSet } as Partial<Panel>)], label('Camera on auto', n, 'for'), null);
      }
      const shot = shotOf(change.shot);
      if (!shot) return refuse('That shot isn’t one of the pictures.');
      const userSet = userSetWith(panel.userSet, 'camera', true);
      if (panel.shot === shot.id && sameUserSet(panel.userSet, userSet)) return refuse('It’s already that shot.');
      return finish([op({ shot: shot.id, userSet } as Partial<Panel>)], label(shot.label, n), `shot:${shot.id}`);
    }
    case 'angle': {
      if (change.angle === 'auto') {
        if (!panel.angle) return refuse('There is no camera angle to clear.');
        // Auto is not a pick: the flag stays as it was (set only if the person already chose the camera here).
        return finish([op({ angle: null } as unknown as Partial<Panel>)], label('Eye-level camera', n), null);
      }
      const userSet = userSetWith(panel.userSet, 'camera', true);
      const angle = angleOf(change.angle);
      if (!angle) return refuse('That angle isn’t one of the pictures.');
      if (panel.angle === angle.value && sameUserSet(panel.userSet, userSet)) return refuse('It’s already that angle.');
      return finish([op({ angle: angle.value, userSet } as Partial<Panel>)], label(angle.label, n), `angle:${angle.id}`);
    }
    case 'lens': {
      const direction: PanelDirection = { ...(panel.direction ?? {}), by: 'user' };
      if (change.lens === 'auto') delete direction.lens;
      else direction.lens = change.lens;
      const userSet = userSetWith(panel.userSet, 'camera', change.lens !== 'auto' || !!panel.userSet?.camera);
      if ((panel.direction?.lens ?? 'auto') === change.lens && sameUserSet(panel.userSet, userSet)) return refuse('It’s already that lens.');
      const next = contentful(direction) ? direction : null;
      return finish([op({ direction: next, userSet } as unknown as Partial<Panel>)], change.lens === 'auto' ? label('Lens on auto', n, 'for') : label(`${change.lens[0].toUpperCase()}${change.lens.slice(1)} lens`, n), change.lens === 'auto' ? null : `lens:${change.lens}`);
    }
    case 'mood': {
      const entry = change.mood === 'auto' ? null : moodOf(change.mood);
      if (change.mood !== 'auto' && !entry) return refuse('That light isn’t one of the pictures.');
      // A whole page back to Auto lets go of the panels the person lit; the writer's own moods stay as written.
      const panels = change.scope === 'page' ? (entry ? page.panels : page.panels.filter((p) => p.userSet?.mood)) : [panel];
      const ops: DocOp[] = [];
      const changed: string[] = [];
      for (const p of panels) {
        const userSet = userSetWith(p.userSet, 'mood', !!entry);
        const mood = entry ? entry.mood : null;
        if ((p.mood ?? null) === mood && sameUserSet(p.userSet, userSet)) continue;
        ops.push({ op: 'panel', pageId: page.id, id: p.id, patch: { mood, userSet } as unknown as Partial<Panel> });
        changed.push(p.id);
      }
      if (!ops.length) return refuse(entry ? 'It’s already that light.' : 'There is no light to clear.');
      // VIS-2: on a drawn page the light shows at once as a free filter over the panels this pick changed (one Undo with
      // the pick); Auto takes it away. A panel already in that light keeps its drawing as it is (its art may already be
      // that light: a second filter would darken it twice). A page not drawn yet takes none (lightFilterOps).
      ops.push(...lightFilterOps(doc, page, changed, entry ? entry.id : null));
      const what = entry ? entry.label : 'Light on auto';
      return finish(ops, change.scope === 'page' ? `${what} on page ${page.n}` : label(what, n, entry ? 'in' : 'for'), entry ? `mood:${entry.id}` : null);
    }
    case 'face':
    case 'pose':
    case 'figure':
    case 'gaze':
    case 'where':
    case 'holding': {
      const name = person(change.castId);
      if (!name) return refuse('That person isn’t in the cast.');
      if (!panel.castIds.includes(change.castId)) return refuse(`${name} isn’t in panel ${n}. Add them first.`);
      let what = '';
      let pick: string | null = null;
      const direction = withCast(panel, change.castId, (one) => {
        if (change.kind === 'face') {
          const f = FACES.find((x) => x.id === change.face);
          one.expression = f?.words;
          what = f ? `${name} ${f.label.toLowerCase()}` : `${name}’s face on auto`;
          pick = f ? `face:${f.id}` : null;
        } else if (change.kind === 'pose') {
          const p = POSES.find((x) => x.id === change.pose);
          one.pose = p?.words;
          // A pose tile is the pose: a figure or drawing for this person gives way (one pose source at a time).
          one.poseGuide = undefined;
          what = p ? `${name}: ${p.label.toLowerCase()}` : `${name}’s pose on auto`;
          pick = p ? `pose:${p.id}` : null;
        } else if (change.kind === 'figure') {
          // VIS-4: the figure writes its plain words (poseWords) at $0; a drawing leaves the words to the picture.
          const g = change.guide;
          const figure = g?.j ? unpackFigure(g) : null;
          one.poseGuide = g ?? undefined;
          one.pose = figure ? poseWords(figure) : undefined;
          what = !g ? `${name}’s pose on auto` : g.guide ? `${name}’s pose from a drawing` : `How ${name} stands`;
          pick = !g ? null : g.guide ? 'pose:drawing' : 'pose:figure';
        } else if (change.kind === 'gaze') {
          if (change.gaze === 'cast') {
            const other = change.at && change.at !== change.castId ? person(change.at) : null;
            one.gaze = other ?? undefined;
            what = other ? `${name} looking at ${other}` : `${name} looking anywhere`;
            pick = other ? 'gaze:cast' : null;
          } else {
            const g = GAZES.find((x) => x.id === change.gaze);
            one.gaze = g?.words;
            what = g ? `${name} looking ${g.label.toLowerCase()}` : `${name} looking anywhere`;
            pick = g ? `gaze:${g.id}` : null;
          }
        } else if (change.kind === 'where') {
          one.pos = change.spot?.pos;
          one.depth = change.spot?.depth;
          what = change.spot ? `${name} at ${stageLabel(change.spot.pos, change.spot.depth)}` : `${name} anywhere`;
          pick = change.spot ? `where:${change.spot.pos}-${change.spot.depth}` : null;
        } else {
          const items = [...new Set(change.items.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, 6);
          one.holding = items.length ? items : undefined;
          what = items.length ? `${name} holding ${items.join(' and ')}` : `${name} holding nothing`;
          pick = 'holding';
        }
        return one;
      });
      const userSet = userSetWith(panel.userSet, 'people', true);
      if (JSON.stringify(direction ?? null) === JSON.stringify(panel.direction ?? null) && sameUserSet(panel.userSet, userSet)) return refuse('It’s already like that.');
      return finish([op({ direction, userSet } as unknown as Partial<Panel>)], `${what} in panel ${n}`, pick);
    }
    case 'cast': {
      const name = person(change.castId);
      if (!name) return refuse('That person isn’t in the cast.');
      const has = panel.castIds.includes(change.castId);
      if (has === change.present) return refuse(change.present ? `${name} is already in panel ${n}.` : `${name} isn’t in panel ${n}.`);
      const castIds = change.present ? [...panel.castIds, change.castId] : panel.castIds.filter((id) => id !== change.castId);
      const userSet = userSetWith(panel.userSet, 'people', true);
      const patch: Partial<Panel> = { castIds, userSet } as Partial<Panel>;
      // Someone leaving takes their direction with them (nothing left to stage).
      if (!change.present && panel.direction?.cast?.[change.castId]) {
        (patch as Record<string, unknown>).direction = withCast(panel, change.castId, () => ({}));
      }
      return finish([op(patch)], change.present ? `${name} into panel ${n}` : `${name} out of panel ${n}`, change.present ? 'cast:add' : 'cast:remove');
    }
    default:
      return refuse('That change isn’t known.');
  }
}
