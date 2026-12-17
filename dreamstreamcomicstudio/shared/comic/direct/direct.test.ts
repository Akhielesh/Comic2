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
import { pageStaysStale, pageWideStale, panelRedrawMeta } from './redrawMeta';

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
    // The page is drawn, so the light also lays its free filters (VIS-2; tray.test.ts): three panel ops here.
    expect(lit.ok && lit.ops.filter((op) => op.op === 'panel')).toHaveLength(3);
    expect(lit.ok && lit.label).toBe('Night on page 1');
  });

  it('the angle’s Auto clears the angle and never makes the camera the person’s', () => {
    const writer = applyOps(drawnDoc(), [{ op: 'panel', pageId: 'pg_1', id: 'pg_1_p2', patch: { angle: 'low angle' } }]);
    expect(writer.pages[0].panels[1].userSet).toBeUndefined();
    const auto = apply(writer, { kind: 'angle', angle: 'auto' });
    expect(auto.pages[0].panels[1].angle ?? null).toBeNull();
    expect(auto.pages[0].panels[1].userSet).toBeUndefined();
    // A shot the person picked stays theirs through the angle's Auto.
    const picked = apply(apply(writer, { kind: 'shot', shot: 'wide' }), { kind: 'angle', angle: 'auto' });
    expect(picked.pages[0].panels[1].userSet).toEqual({ camera: true });
  });

  it('the light’s Auto on a whole page lets go only of the panels the person lit', () => {
    // The writer gave panel 3 "tense"; the person lit only panel 2.
    const doc = apply(drawnDoc(), { kind: 'mood', mood: 'night' }, 2);
    expect(doc.pages[0].panels[2].mood).toBe('tense');
    const r = directEdit(doc, T(), { kind: 'mood', mood: 'auto', scope: 'page' });
    expect(r.ok && r.ops.filter((op) => op.op === 'panel')).toHaveLength(1);
    const after = applyOps(doc, r.ok ? r.ops : []);
    expect(after.pages[0].panels[2].mood).toBe('tense');
    expect(after.pages[0].panels[1].mood ?? null).toBeNull();
    expect(after.pages[0].panels[1].userSet).toBeUndefined();
    // Nobody lit anything: nothing to let go of.
    expect(directEdit(drawnDoc(), T(), { kind: 'mood', mood: 'auto', scope: 'page' })).toMatchObject({ ok: false });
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

  it('a change no panel’s parts record (the style, a cast sheet drawn again) keeps the page out of date through a panel redraw', () => {
    const drawn = drawnDoc();
    // The book's style changes, then panel 2 is directed and redrawn on its own: panels 1 and 3 are still the old style.
    let restyled = applyOps(drawn, [{ op: 'style', patch: { spec: `${drawn.style.spec} Heavy ink washes.` } } as never]);
    expect(isPageStale(restyled, restyled.pages[0])).toBe(true);
    expect(staleReasons(restyled, restyled.pages[0])).toEqual([]);
    restyled = apply(restyled, { kind: 'shot', shot: 'extreme_close_up' }, 2);
    const page = restyled.pages[0];
    const meta = panelRedrawMeta(restyled, page, page.render, ['pg_1_p2'], true);
    expect(staleReasons(restyled, page, { parts: meta.parts })).toEqual([]);
    expect(meta.specHash).toBe(page.render.specHash);
    expect(isPageStale(restyled, { ...page, render: { ...page.render, ...meta } })).toBe(true);
    // The page-wide record is the parent's: the redraw drew none of it.
    expect(meta.parts?.page).toBe(drawn.pages[0].render.parts?.page);
    // A cast member's sheet drawn again (Maya is in panels 2 and 3): panel 3 still shows the old sheet.
    const maya = drawn.cast.find((c) => c.id === 'ch_maya')!;
    let resheeted = { ...drawn, cast: drawn.cast.map((c) => (c.id === maya.id ? { ...c, sheet: { ...c.sheet, status: 'ready' as const, asset: { path: 'u/x/maya-v2.webp', source: 'generated' as const, at: 2 } } } : c)) } as ComicDoc;
    resheeted = apply(resheeted, { kind: 'shot', shot: 'extreme_close_up' }, 2);
    const p2 = resheeted.pages[0];
    expect(panelRedrawMeta(resheeted, p2, p2.render, ['pg_1_p2'], true).specHash).toBe(p2.render.specHash);
  });

  it('someone added to the redrawn panel is drawn by it: the page is current again', () => {
    let doc = drawnDoc();
    const newcomer = doc.cast.find((c) => !doc.pages[0].panels.some((p) => p.castIds.includes(c.id)));
    expect(newcomer).toBeTruthy();
    doc = apply(doc, { kind: 'cast', castId: newcomer!.id, present: true }, 2);
    const page = doc.pages[0];
    const meta = panelRedrawMeta(doc, page, page.render, ['pg_1_p2'], true);
    expect(meta.specHash).toBe(pageSpecHash(doc, page));
    // A version drawn before the page-wide record existed can't say what else moved: it keeps its hash.
    const { page: _page, sheets: _sheets, ...older } = page.render.parts!;
    expect(panelRedrawMeta(doc, page, { ...page.render, parts: older }, ['pg_1_p2'], true).specHash).toBe(page.render.specHash);
  });

  it('someone added to two panels: each redraw records them, and the second makes the page current', () => {
    let doc = drawnDoc();
    const newcomer = doc.cast.find((c) => !doc.pages[0].panels.some((p) => p.castIds.includes(c.id)))!;
    doc = apply(apply(doc, { kind: 'cast', castId: newcomer.id, present: true }, 2), { kind: 'cast', castId: newcomer.id, present: true }, 3);
    const page = doc.pages[0];
    // Panel 3 still reads "who's in it": the first redraw can't make the page current, but it records the newcomer.
    const one = panelRedrawMeta(doc, page, page.render, ['pg_1_p2'], true);
    expect(one.specHash).toBe(page.render.specHash);
    expect(one.parts?.sheets?.[newcomer.id]).toMatch(/^[0-9a-f]{6}$/);
    expect(staleReasons(doc, page, { parts: one.parts }).map((r) => r.text)).toEqual(["Panel 3: who's in it"]);
    const drawn2: Page = { ...page, render: { ...page.render, ...one } };
    const two = panelRedrawMeta(doc, drawn2, drawn2.render, ['pg_1_p3'], true);
    expect(two.specHash).toBe(pageSpecHash(doc, page));
    // A fix that didn't draw the plan records nobody.
    expect(panelRedrawMeta(doc, page, page.render, ['pg_1_p2'], false).parts?.sheets?.[newcomer.id]).toBeUndefined();
  });

  it('pageWideStale: only what no panel redraw can draw sends the person to the page', () => {
    const drawn = drawnDoc();
    expect(pageWideStale(drawn, drawn.pages[0])).toBe(false);
    // A panel's own change: its redraw makes the page current.
    const shot = apply(drawn, { kind: 'shot', shot: 'extreme_close_up' }, 2);
    expect(isPageStale(shot, shot.pages[0])).toBe(true);
    expect(pageWideStale(shot, shot.pages[0])).toBe(false);
    // The style: no panel redraw draws it.
    const restyled = applyOps(shot, [{ op: 'style', patch: { spec: `${shot.style.spec} Heavy ink washes.` } } as never]);
    expect(pageWideStale(restyled, restyled.pages[0])).toBe(true);
    // Drawn before the page-wide record: the panel's own change is still its own (each panel redraw draws it), but no
    // panel redraw can certify the rest of the page, so the page stays out of date after it (said before the spend).
    const { page: _page, sheets: _sheets, ...older } = shot.pages[0].render.parts!;
    const olderPage = { ...shot.pages[0], render: { ...shot.pages[0].render, parts: older } };
    expect(pageWideStale(shot, olderPage)).toBe(false);
    expect(pageStaysStale(shot, olderPage)).toBe(true);
    expect(pageStaysStale(shot, shot.pages[0])).toBe(false);
    // Once that panel is redrawn (its entry current, the parent's hash kept), nothing per panel is left to name: the page.
    const redrawn = panelRedrawMeta(shot, olderPage, olderPage.render, ['pg_1_p2'], true);
    expect(redrawn.specHash).toBe(olderPage.render.specHash);
    const after = { ...olderPage, render: { ...olderPage.render, ...redrawn } };
    expect(staleReasons(shot, after)).toEqual([]);
    expect(pageWideStale(shot, after)).toBe(true);
    // Before parts at all: what changed can't be told.
    expect(pageWideStale(shot, { ...shot.pages[0], render: { ...shot.pages[0].render, parts: undefined } })).toBe(true);
    // The page's continuity: a page-wide reason.
    const cont = applyOps(drawn, [{ op: 'continuity', pageId: 'pg_1', patch: { notes: ['Later that night, the lantern is out.'] } }]);
    expect(staleReasons(cont, cont.pages[0]).some((r) => r.part === 'continuity')).toBe(true);
    expect(pageWideStale(cont, cont.pages[0])).toBe(true);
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
    expect(big.tabs).toEqual(['camera', 'people', 'mood', 'words']);
    const full = controlsProfile({ ratingCeiling: 'PG-13' }, doc, { widthClass: 'expanded', coarse: false });
    expect(full).toMatchObject({ variant: 'full', lens: true, keys: true });
    expect(full.tabs).toEqual(['camera', 'mood', 'people', 'words', 'fix']);
  });
});

describe('the Magic row', () => {
  it('four deterministic chips that never repeat what the panel already is', () => {
    const doc = drawnDoc();
    const page = doc.pages[0];
    const chips = nextTweaksFor(doc, page, page.panels[1]);
    expect(chips.map((c) => c.label)).toEqual(['Zoom in', 'Night time', 'Funny face', 'Golden light']);
    expect(nextTweaksFor(doc, page, page.panels[1])).toEqual(chips);
    const night = apply(apply(doc, { kind: 'mood', mood: 'night' }), { kind: 'face', castId: 'ch_maya', face: 'laughing' });
    expect(nextTweaksFor(night, night.pages[0], night.pages[0].panels[1]).map((c) => c.label)).toEqual(['Zoom in', 'Sunny day', 'Big smile', 'Golden light']);
    for (const chip of chips) expect(directEdit(doc, T(), chip.change).ok).toBe(true);
    // Nobody in panel 1: the camera and two lights.
    expect(nextTweaksFor(doc, page, page.panels[0])).toHaveLength(3);
    // Every chip the row can show is at most two words (the big-picture rule).
    const shots = (['establishing', 'wide', 'medium', 'close_up', 'extreme_close_up'] as const).map((shot) => ({ shot }));
    for (const { shot } of shots) {
      for (const mood of [null, 'night', 'golden light', 'spooky'] as const) {
        for (const laughing of [false, true]) {
          const p2 = { ...page.panels[1], shot, mood: mood ?? undefined, direction: laughing ? { cast: { ch_maya: { expression: 'laughing' } } } : undefined };
          for (const chip of nextTweaksFor(doc, page, p2)) expect(chip.label.split(/\s+/).length, chip.label).toBeLessThanOrEqual(2);
        }
      }
    }
  });
});
