// The direction vocabulary and one-tap edits (VIS-1; docs/features/direct.md). Synthetic fixtures only.
import { describe, expect, it } from 'vitest';
import { normalizeDoc, pageSpecHash, isPageStale, panelUserSetOf, planInputHashOf, type ComicDoc, type Page } from '../doc';
import { applyOps } from '../ops';
import { partsOf } from '../parts';
import { staleReasons } from '../anchors';
import { layoutAudienceOf, type LayoutCaps } from '../composition/audience';
import { historyV5Doc } from '../history/__fixtures__/books';
import { ANGLES, FACES, GAZES, MOODS, PICK_IDS, POSES, SHOTS, SHOT_LADDER, sanitizePicks, shotStep, STAGE_COLS, STAGE_ROWS } from './vocab';
import { directEdit, type DirectChange } from './ops';
import { compileChangeInstruction, redrawPicks, panelReasons } from './instruction';
import { controlsProfile, kidsControlsOf } from './profile';
import { nextTweaksFor } from './suggest';
import { panelRedrawMeta } from './redrawMeta';

/** The v5 book with page 1 drawn from its own plan (parts and spec hash stamped, as a fresh render would be). */
const drawnDoc = (): ComicDoc => {
  const doc = normalizeDoc(historyV5Doc());
  const page = doc.pages[0];
  page.render = { ...page.render, parts: partsOf(doc, page), specHash: pageSpecHash(doc, page) };
  return doc;
};
/** A cleared optional field is null in the client's doc and absent on the server's (JSON): the same panel. */
const plain = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (_k, x) => (x === null ? undefined : x)));
const T = (panel = 2) => ({ pageId: 'pg_1', panelId: `pg_1_p${panel}` });
const apply = (doc: ComicDoc, change: DirectChange, panel = 2): ComicDoc => {
  const r = directEdit(doc, T(panel), change);
  if (r.ok === false) throw new Error(r.reason);
  return applyOps(doc, r.ops);
};
const partsLetters = (before: ComicDoc, after: ComicDoc, panelId: string): string[] => {
  const a = partsOf(before, before.pages[0]).panels![panelId];
  const b = partsOf(after, after.pages[0]).panels![panelId];
  return (['c', 'a', 'p', 's', 'm', 'd'] as const).filter((k) => a[k] !== b[k]);
};

describe('the vocabulary', () => {
  it('has the nine shots, six angles, twelve lights, twelve faces and sixteen poses, each with words', () => {
    expect(SHOTS).toHaveLength(9);
    expect(ANGLES).toHaveLength(6);
    expect(MOODS).toHaveLength(12);
    expect(FACES).toHaveLength(12);
    expect(POSES).toHaveLength(16);
    for (const e of [...SHOTS, ...ANGLES, ...MOODS]) expect(e.check).toMatch(/^[A-Z'’ -]+: /);
    for (const e of [...SHOTS, ...ANGLES, ...MOODS, ...FACES, ...POSES, ...GAZES]) {
      expect(e.kid.split(/\s+/).length).toBeLessThanOrEqual(2);
      expect(e.label.length).toBeGreaterThan(0);
    }
    // Stored angle words stay the page editor's old Camera angle values.
    expect(ANGLES.map((a) => a.value)).toEqual(['eye level', 'low angle', 'high angle', "bird's-eye view", "worm's-eye view", 'dutch tilt']);
  });

  it('the stepper walks the shot ladder and stops at both ends', () => {
    expect(SHOT_LADDER[0]).toBe('establishing');
    expect(shotStep('medium', 1)).toBe('close_up');
    expect(shotStep('medium', -1)).toBe('full');
    expect(shotStep('extreme_close_up', 1)).toBeNull();
    expect(shotStep('establishing', -1)).toBeNull();
    expect(shotStep('over_shoulder', 1)).toBe('close_up');
  });

  it('sanitizePicks keeps known ids only, each once, at most sixteen', () => {
    expect(sanitizePicks(['shot:close_up', 'shot:close_up', 'mood:night', 'evil', 3, null, 'shot:nope'])).toEqual(['shot:close_up', 'mood:night']);
    expect(sanitizePicks('shot:close_up')).toEqual([]);
    expect(sanitizePicks([...PICK_IDS]).length).toBe(16);
    expect(PICK_IDS.has(`where:${STAGE_COLS[0].pos}-${STAGE_ROWS[0].depth}`)).toBe(true);
  });
});

describe('one tile, one change (the part it marks out of date)', () => {
  it('a shot or an angle is the shot, a light is the mood, a face, pose, gaze, place or holding is the direction', () => {
    const doc = drawnDoc();
    expect(partsLetters(doc, apply(doc, { kind: 'shot', shot: 'extreme_close_up' }), 'pg_1_p2')).toEqual(['s']);
    expect(partsLetters(doc, apply(doc, { kind: 'angle', angle: 'low' }), 'pg_1_p2')).toEqual(['s']);
    expect(partsLetters(doc, apply(doc, { kind: 'mood', mood: 'night' }), 'pg_1_p2')).toEqual(['m']);
    for (const change of [
      { kind: 'face', castId: 'ch_maya', face: 'laughing' },
      { kind: 'pose', castId: 'ch_maya', pose: 'run' },
      { kind: 'gaze', castId: 'ch_maya', gaze: 'us' },
      { kind: 'where', castId: 'ch_maya', spot: { pos: 'left', depth: 'fg' } },
      { kind: 'holding', castId: 'ch_maya', items: ['the tin'] },
      { kind: 'lens', lens: 'long' }
    ] as DirectChange[]) {
      expect(partsLetters(doc, apply(doc, change), 'pg_1_p2')).toEqual(['d']);
    }
    expect(partsLetters(doc, apply(doc, { kind: 'cast', castId: 'ch_arjun', present: true }), 'pg_1_p2')).toEqual(['c']);
    // Nothing else on the page moves.
    const after = apply(doc, { kind: 'shot', shot: 'extreme_close_up' });
    expect(partsOf(after, after.pages[0]).panels!.pg_1_p3).toEqual(partsOf(doc, doc.pages[0]).panels!.pg_1_p3);
  });

  it('every tile marks the person’s part (userSet), names a pick and undoes to the same doc', () => {
    const doc = drawnDoc();
    const cases: [DirectChange, keyof NonNullable<ReturnType<typeof panelUserSetOf>>, string][] = [
      [{ kind: 'shot', shot: 'close_up' }, 'camera', 'shot:close_up'],
      [{ kind: 'angle', angle: 'high' }, 'camera', 'angle:high'],
      [{ kind: 'mood', mood: 'golden' }, 'mood', 'mood:golden'],
      [{ kind: 'face', castId: 'ch_maya', face: 'scared' }, 'people', 'face:scared'],
      [{ kind: 'cast', castId: 'ch_cat', present: true }, 'people', 'cast:add']
    ];
    for (const [change, key, pick] of cases) {
      const r = directEdit(doc, T(), change);
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.pick).toBe(pick);
      expect(r.cost).toBe('redraw');
      const after = applyOps(doc, r.ops);
      expect(after.pages[0].panels[1].userSet?.[key]).toBe(true);
      const back = applyOps(after, r.undo);
      expect(plain(back.pages[0].panels[1])).toEqual(plain(doc.pages[0].panels[1]));
    }
  });

  it('labels name the change for the Undo toast; nothing to change is refused in words', () => {
    const doc = drawnDoc();
    const r = directEdit(doc, T(), { kind: 'shot', shot: 'extreme_close_up' });
    expect(r.ok && r.label).toBe('Eyes only on panel 2');
    const face = directEdit(doc, T(), { kind: 'face', castId: 'ch_maya', face: 'laughing' });
    expect(face.ok && face.label).toBe('Maya laughing in panel 2');
    const same = directEdit(apply(doc, { kind: 'shot', shot: 'close_up' }), T(), { kind: 'shot', shot: 'close_up' });
    expect(same).toEqual({ ok: false, reason: 'It’s already that shot.' });
    expect(directEdit(doc, T(1), { kind: 'face', castId: 'ch_maya', face: 'sad' })).toMatchObject({ ok: false, reason: 'Maya isn’t in panel 1. Add them first.' });
    expect(directEdit(doc, { pageId: 'pg_1', panelId: 'nope' }, { kind: 'shot', shot: 'wide' })).toMatchObject({ ok: false });
  });

  it('Auto lets go of the camera and keeps the shot; the light scope "page" sets every panel', () => {
    const doc = apply(drawnDoc(), { kind: 'shot', shot: 'wide' });
    expect(doc.pages[0].panels[1].userSet).toEqual({ camera: true });
    const auto = apply(doc, { kind: 'shot', shot: 'auto' });
    expect(auto.pages[0].panels[1].userSet).toBeUndefined();
    expect(auto.pages[0].panels[1].shot).toBe('wide');
    const lit = directEdit(drawnDoc(), T(), { kind: 'mood', mood: 'night', scope: 'page' });
    expect(lit.ok && lit.ops).toHaveLength(3);
    expect(lit.ok && lit.label).toBe('Night on page 1');
  });

  it('a page not drawn yet is free and stays out of nothing; a drawn page waits for a redraw', () => {
    const doc = drawnDoc();
    const plan = { ...doc, pages: doc.pages.map((p) => (p.id === 'pg_1' ? { ...p, render: { status: 'none' as const, history: [] } } : p)) };
    expect(directEdit(plan, T(), { kind: 'shot', shot: 'wide' })).toMatchObject({ ok: true, cost: 'free' });
  });
});

describe('userSet is the person’s and never the art’s', () => {
  it('is never hashed, never in parts, normalized to its three keys', () => {
    const doc = drawnDoc();
    const marked = applyOps(doc, [{ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { userSet: { camera: true, mood: true, people: true } } }]);
    expect(pageSpecHash(marked, marked.pages[0])).toBe(pageSpecHash(doc, doc.pages[0]));
    expect(partsOf(marked, marked.pages[0])).toEqual(partsOf(doc, doc.pages[0]));
    expect(planInputHashOf(marked)).toBe(planInputHashOf(doc));
    expect(panelUserSetOf({ camera: true, mood: 'yes', evil: true })).toEqual({ camera: true });
    expect(panelUserSetOf({})).toBeUndefined();
    const raw = historyV5Doc();
    (raw.pages[0].panels[0] as unknown as Record<string, unknown>).userSet = { camera: true, junk: 1 };
    (raw.pages[0].panels[1] as unknown as Record<string, unknown>).userSet = { nothing: true };
    const n = normalizeDoc(raw);
    expect(n.pages[0].panels[0].userSet).toEqual({ camera: true });
    expect('userSet' in n.pages[0].panels[1]).toBe(false);
    // An older panel stays exactly as it was.
    expect('userSet' in normalizeDoc(historyV5Doc()).pages[0].panels[2]).toBe(false);
    const cleared = applyOps(marked, [{ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { userSet: null } as never }]);
    expect('userSet' in cleared.pages[0].panels[1]).toBe(false);
  });
});

describe('the change instruction and its picks', () => {
  it('says only what changed, in the vocabulary’s checkable words, and ends with the keep line', () => {
    let doc = drawnDoc();
    doc = apply(doc, { kind: 'shot', shot: 'close_up' });
    doc = apply(doc, { kind: 'angle', angle: 'low' });
    doc = apply(doc, { kind: 'mood', mood: 'night' });
    doc = apply(doc, { kind: 'face', castId: 'ch_maya', face: 'laughing' });
    doc = apply(doc, { kind: 'where', castId: 'ch_maya', spot: { pos: 'left', depth: 'fg' } });
    const page = doc.pages[0];
    const panel = page.panels[1];
    const reasons = panelReasons(doc, page, panel);
    expect(reasons.map((r) => r.part).sort()).toEqual(['direction', 'mood', 'shot']);
    const text = compileChangeInstruction(doc, page, panel);
    expect(text).toContain('CLOSE-UP: head and shoulders fill the panel');
    expect(text).toContain('FROM BELOW');
    expect(text).toContain('NIGHT:');
    expect(text).toContain('MAYA (left, foreground): laughing');
    expect(text).not.toContain('Showing:');
    expect(text.endsWith('keep the line style, the colours and everything outside the panel.')).toBe(true);
    expect(redrawPicks(doc, page, panel)).toEqual(['shot:close_up', 'angle:low', 'mood:night', 'face:laughing', 'where:left-fg']);
  });

  it('a page drawn before reasons were recorded gets the whole panel', () => {
    const doc = normalizeDoc(historyV5Doc());
    const page = doc.pages[0];
    const text = compileChangeInstruction(doc, page, page.panels[2]);
    expect(text).toContain('MEDIUM SHOT');
    expect(text).toContain('Light and mood: tense');
    expect(text).toContain('Showing: Arjun catches her wrist (1)');
    expect(redrawPicks(doc, page, page.panels[2])).toEqual(['shot:medium']);
  });
});

describe('panel-scoped redraws keep every other panel’s reasons', () => {
  it('redrawing panel 2 leaves panel 3’s reason; covering every reason makes the page current again', () => {
    let doc = drawnDoc();
    doc = apply(doc, { kind: 'shot', shot: 'extreme_close_up' }, 2);
    doc = apply(doc, { kind: 'mood', mood: 'storm' }, 3);
    const page = doc.pages[0];
    expect(isPageStale(doc, page)).toBe(true);
    const one = panelRedrawMeta(doc, page, page.render, ['pg_1_p2'], true);
    expect(one.specHash).toBe(page.render.specHash);
    expect(staleReasons(doc, page, { parts: one.parts }).map((r) => r.text)).toEqual(['Panel 3: the mood']);
    // A fix that did not draw the plan keeps panel 2's reasons too.
    const fix = panelRedrawMeta(doc, page, page.render, ['pg_1_p2'], false);
    expect(staleReasons(doc, page, { parts: fix.parts }).map((r) => r.text)).toEqual(['Panel 2: the shot', 'Panel 3: the mood']);
    // Panel 3 redrawn next: nothing is left, so the page takes today's hash and is current.
    const drawn2: Page = { ...page, render: { ...page.render, parts: one.parts, specHash: one.specHash } };
    const both = panelRedrawMeta(doc, drawn2, drawn2.render, ['pg_1_p3'], true);
    expect(both.specHash).toBe(pageSpecHash(doc, page));
    expect(isPageStale(doc, { ...page, render: { ...page.render, ...both } })).toBe(false);
  });

  it('a parent without parts never certifies: no parts, the parent’s hash', () => {
    const doc = normalizeDoc(historyV5Doc());
    const page = doc.pages[0];
    expect(panelRedrawMeta(doc, page, { specHash: 'abc' }, ['pg_1_p2'], true)).toEqual({ parts: undefined, specHash: 'abc' });
  });
});

describe('who gets the big-picture controls', () => {
  it('kidsControlsOf agrees with LAY’s layoutAudienceOf everywhere', () => {
    const base = normalizeDoc(historyV5Doc());
    const docs = [
      base,
      { ...base, format: { ...base.format, kind: 'storybook' as const } },
      { ...base, brief: { ...base.brief, audience: 'kids 6-8' } },
      { ...base, settings: { ...base.settings, voice: 'simple' as const } }
    ];
    const capsList: LayoutCaps[] = [null, { ratingCeiling: 'PG' }, { ratingCeiling: 'PG-13' }, { youngCreator: true }, { simple: true }, { simple: false }];
    for (const doc of docs) for (const caps of capsList) expect(kidsControlsOf(doc, caps)).toBe(layoutAudienceOf(doc, caps));
  });

  it('big: three tabs, four a row, 56 px targets, no lens, scope or stage; full: four tabs and keys on fine pointers', () => {
    const doc = normalizeDoc(historyV5Doc());
    const big = controlsProfile({ youngCreator: true }, doc, { widthClass: 'expanded' });
    expect(big).toMatchObject({ variant: 'big', perRow: 4, target: 56, lens: false, scope: false, stage: false, keys: false });
    expect(big.tabs).toEqual(['camera', 'people', 'mood']);
    const full = controlsProfile({ ratingCeiling: 'PG-13' }, doc, { widthClass: 'expanded', coarse: false });
    expect(full).toMatchObject({ variant: 'full', lens: true, keys: true });
    expect(full.tabs).toEqual(['camera', 'mood', 'people', 'fix']);
  });
});

describe('the Magic row', () => {
  it('four deterministic chips that never repeat what the panel already is', () => {
    const doc = drawnDoc();
    const page = doc.pages[0];
    const chips = nextTweaksFor(doc, page, page.panels[1]);
    expect(chips.map((c) => c.label)).toEqual(['Zoom in', 'Night time', 'Make it funny', 'Golden light']);
    expect(nextTweaksFor(doc, page, page.panels[1])).toEqual(chips);
    const night = apply(apply(doc, { kind: 'mood', mood: 'night' }), { kind: 'face', castId: 'ch_maya', face: 'laughing' });
    expect(nextTweaksFor(night, night.pages[0], night.pages[0].panels[1]).map((c) => c.label)).toEqual(['Zoom in', 'Sunny day', 'Big smile', 'Golden light']);
    for (const chip of chips) expect(directEdit(doc, T(), chip.change).ok).toBe(true);
    // Nobody in panel 1: the camera and two lights.
    expect(nextTweaksFor(doc, page, page.panels[0])).toHaveLength(3);
  });
});
