// Point and say: the route a pin's words take, shown on Send while the person types (VIS-3; docs/features/direct.md §
// Point and say). Pure and free; free first.
//
//   free      a free op does it: an effect (fn-effects' tiles: rain, sparkles…; on a drawn page), a lettering sentence
//             the dialogue grammar understands, or camera, light, face and pose words on a panel not drawn yet (VIS-1's
//             directEdit). "Apply · free" applies the ops as one undoable step.
//   redraw    the drawing has to change: one redraw of the pin's panel ("Redraw panel 2 · price": fix_panel 'fix'
//             with numbered spots) or, off a checkable panel, a page edit. The person's words travel as they said them.
//             "Add to Redraw" keeps the pin waiting in the tray instead (free).
//             Camera and light words are about the whole panel, which a fix of one spot can't change: on drawn art they
//             are `staged` instead, saved to the panel's plan (free, VIS-1's directEdit, one Undo) so the panel's own
//             redraw draws them, as a pick on the Panel sheet would be. Any other clause in the same words keeps the pin,
//             whose spot rides that same redraw (`keepPin`).
//   director  the words aren't clear enough to route (or are about the whole story): an ordinary chat turn with the
//             page and panel as its focus. Nothing is ever spent from here without a priced tap.
//   empty     nothing said yet.
//
// A pin on a balloon never reaches here: the balloon's own editor opens instead.

import type { ComicDoc, Page, Panel } from '../doc.js';
import { applyOps, type DocOp } from '../ops.js';
import { castKindOf } from '../doc.js';
import { effectTileOps, effectsCanGoOn } from '../assets/effects.js';
import { panelEditBounds } from '../panelEdit.js';
import { compileDialogue, parseDialogue } from '../dialogue/index.js';
import { directEdit, type DirectChange } from './ops.js';
import { parseChange, type ChangeIntent } from './grammar.js';
import { shotStep } from './vocab.js';

export interface RouteTarget {
  pageId: string;
  /** The panel under the pin (absent: a gutter or the page as a whole). */
  panelId?: string;
}

export type RouteKind = 'free' | 'redraw' | 'director' | 'empty';

export interface ChangePlan {
  kind: RouteKind;
  /** kind 'free': the ops that make the change (one undoable step). */
  ops: DocOp[];
  /** The Undo label of `ops`. */
  opsLabel?: string;
  /** The words on Send: "Free", "Redraw panel 2", "Fix on page 3", "Ask the Director", "Say what to change". */
  label: string;
  /** kind 'redraw': one panel's redraw, or a page edit (the panel can't be redrawn alone). */
  priceKind: 'none' | 'panel' | 'page';
  /** The words were understood clause by clause. */
  confident: boolean;
  intents: ChangeIntent[];
  /** kind 'redraw' on drawn art: `ops` save camera or light words to the panel's plan first (free), for its redraw. */
  staged?: true;
  /** With `staged`: other clauses still need the spot, so the pin stays and rides the panel's redraw; else it goes. */
  keepPin?: true;
}

const plan = (kind: RouteKind, label: string, rest: Partial<ChangePlan> = {}): ChangePlan => ({
  kind,
  label,
  ops: [],
  priceKind: 'none',
  confident: false,
  intents: [],
  ...rest
});

const drawn = (page: Page): boolean => page.render.status === 'ready' && !!page.render.asset?.path;

/** The one person a face or pose is about: the panel's only person (more than one: the Director asks who). */
const onlyPerson = (doc: Pick<ComicDoc, 'cast'>, panel: Panel): string | null => {
  const people = [...new Set(panel.castIds)].filter((id) => {
    const c = doc.cast.find((x) => x.id === id);
    return !!c && castKindOf(c) !== 'object';
  });
  return people.length === 1 ? people[0] : null;
};

/** A plan change a free op can make on a panel not drawn yet (null: none can). */
const freeChange = (doc: ComicDoc, panel: Panel, intent: ChangeIntent): DirectChange[] | null => {
  switch (intent.kind) {
    case 'camera': {
      const out: DirectChange[] = [];
      const shot = intent.shot ?? (intent.step ? shotStep(panel.shot, intent.step) : null);
      if (shot) out.push({ kind: 'shot', shot });
      if (intent.angle) out.push({ kind: 'angle', angle: intent.angle });
      return out.length ? out : null;
    }
    case 'light':
      return [{ kind: 'mood', mood: intent.mood }];
    case 'expression':
    case 'pose': {
      const who = onlyPerson(doc, panel);
      if (!who) return null;
      return [intent.kind === 'expression' ? { kind: 'face', castId: who, face: intent.face } : { kind: 'pose', castId: who, pose: intent.pose }];
    }
    default:
      return null;
  }
};

/** Apply plan changes one after another on a working doc; null when any is refused. */
const applyChanges = (doc: ComicDoc, target: { pageId: string; panelId: string }, changes: DirectChange[]): { ops: DocOp[]; labels: string[] } | null => {
  let work = doc;
  const ops: DocOp[] = [];
  const labels: string[] = [];
  for (const change of changes) {
    const r = directEdit(work, target, change);
    if (!r.ok) return null;
    ops.push(...r.ops);
    labels.push(r.label);
    work = applyOps(work, r.ops);
  }
  return { ops, labels };
};

/** "Redraw panel 2" for a checkable panel, else "Fix on page 3". */
const redrawPlan = (page: Page, panel: Panel | undefined, parsed: { intents: ChangeIntent[]; confident: boolean }): ChangePlan => {
  const own = panel && panelEditBounds(page, panel.n).ok === true;
  return plan('redraw', own ? `Redraw panel ${panel!.n}` : `Fix on page ${page.n}`, { priceKind: own ? 'panel' : 'page', ...parsed });
};

/**
 * The route for these words at this pin. `opts.kid`: the same routes (the labels are already plain words; the composer
 * words the buttons for kids). Pure: the doc is never changed.
 */
export function routeChange(doc: ComicDoc, target: RouteTarget, words: string, _opts: { kid?: boolean } = {}): ChangePlan {
  const page = doc.pages.find((p) => p.id === target.pageId);
  const said = typeof words === 'string' ? words.trim() : '';
  if (!said) return plan('empty', 'Say what to change');
  const director = (parsed?: { intents: ChangeIntent[]; confident: boolean }) => plan('director', 'Ask the Director', parsed ?? {});
  if (!page) return director();
  const panel = target.panelId ? page.panels.find((p) => p.id === target.panelId) : undefined;
  const parsed = parseChange(said);

  // Lettering: the dialogue grammar's, free when it understands the whole sentence and finds the balloon.
  if (parsed.intents.some((i) => i.kind === 'lettering')) {
    const dialogue = parseDialogue(said);
    if (!dialogue.confident) return director(parsed);
    const run = compileDialogue(doc, dialogue.intents, { pageId: page.id, ...(panel ? { panelN: panel.n } : {}) });
    return run.status === 'apply' && run.ops.length ? plan('free', 'Free', { ops: run.ops, opsLabel: run.label, confident: true, intents: parsed.intents }) : director(parsed);
  }
  if (!parsed.confident) return director(parsed);

  // Only effects: free overlays on a drawn page (kept in the pin's panel, else over the page).
  if (parsed.intents.every((i) => i.kind === 'effect')) {
    if (!effectsCanGoOn(page)) return director(parsed);
    let work = doc;
    const ops: DocOp[] = [];
    const labels: string[] = [];
    for (const intent of parsed.intents) {
      if (intent.kind !== 'effect') continue;
      const livePage = work.pages.find((p) => p.id === page.id)!;
      const r = effectTileOps(work, livePage, intent.tile, panel ? { panelId: panel.id } : 'page');
      if (!r.ok) return director(parsed);
      ops.push(...r.ops);
      labels.push(r.label);
      work = applyOps(work, r.ops);
    }
    return plan('free', 'Free', { ops, opsLabel: labels.join(' · '), confident: true, intents: parsed.intents });
  }

  if (drawn(page)) {
    // Camera and light are the whole panel's: staged on its plan so its own redraw draws them (never a spot fix that
    // can't). A gutter pin has no panel to stage them on, so the Director takes those.
    const planned = parsed.intents.filter((i) => i.kind === 'camera' || i.kind === 'light');
    if (!planned.length) return redrawPlan(page, panel, parsed);
    if (!panel) return director(parsed);
    const changes: DirectChange[] = [];
    for (const intent of planned) {
      const c = freeChange(doc, panel, intent);
      if (!c) return director(parsed);
      changes.push(...c);
    }
    const applied = applyChanges(doc, { pageId: page.id, panelId: panel.id }, changes);
    if (!applied || !applied.ops.length) return director(parsed);
    const own = panelEditBounds(page, panel.n).ok === true;
    return plan('redraw', own ? `Redraw panel ${panel.n}` : `Redraw page ${page.n}`, {
      ops: applied.ops,
      opsLabel: applied.labels.join(' · '),
      priceKind: own ? 'panel' : 'page',
      staged: true,
      ...(planned.length < parsed.intents.length ? { keepPin: true as const } : {}),
      ...parsed
    });
  }

  // A page not drawn yet: camera, light, face and pose words change the plan for free; anything else is the Director's.
  if (!panel) return director(parsed);
  const changes: DirectChange[] = [];
  for (const intent of parsed.intents) {
    const c = freeChange(doc, panel, intent);
    if (!c) return director(parsed);
    changes.push(...c);
  }
  const applied = applyChanges(doc, { pageId: page.id, panelId: panel.id }, changes);
  if (!applied || !applied.ops.length) return director(parsed);
  return plan('free', 'Free', { ops: applied.ops, opsLabel: applied.labels.join(' · '), confident: true, intents: parsed.intents });
}
