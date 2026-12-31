// Feature actions "library" (contract §12.1): use_preset (P1-LIBRARY, wave 1); library_use (STY-4: a picture from
// the person's own comics or Image workspace, behind COMIC_STYLE_SAMPLES); library_save and import_classic_cast stay
// honest "not yet" answers until wave 3.
//
// use_preset { presetId, withBoard? } — FREE, software only. Makes a curated preset the comic's
// (drafted) style exactly like the composer's preset grid does, keeps any "never do this" the
// user added, clears a board drawn in another look, aligns the colour mode, and marks the
// `style_presets` card that offered it as picked. Nothing is drawn and nothing is spent. A pick by the person posts no
// chat message: the card they tapped marks it, and their look is theirs from then on (style.chosen).
// withBoard ("Use this look" in the Style panel, STY-5): where COMIC_LIBRARY_PRESET_BOARD admits the person (caps
// .presetBoard: off | admins | all, admins first), the library's published preview joins the preset's words as ONE
// inspiration sample in this comic's own ref lane (never the board): the drawings' lead at Inspired, so the pages see it
// as a STYLE SOURCE while the preset's words lead the prompt. Otherwise the words only, as before.

import { isChoiceAction, newId, type AssetRef, type Card, type ComicDoc, type Msg, type RefAsset, type StyleBible } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp, type StudioAction } from '../../../../shared/comic/ops.js';
import { offeredLooksAnswered } from '../../../../shared/comic/style/ops.js';
import { LIBRARY_MANIFEST_VERSION, styleAnchorId, stylePreviewId } from '../../../../shared/comic/library.js';
import { HANDMADE_PRESET_ID, STYLE_PRESETS, getStylePreset, type StylePreset } from '../../../../shared/comic/stylePresets.js';
import { presetBoardOn, styleSamplesOn } from '../../../../shared/comic/capabilities.js';
import { isSampleLook } from '../../../../shared/comic/sampleLooks.js';
import { handSamplesOf, samplesLed, styleSamplesOf } from '../../../../shared/comic/style/sampleSet.js';
import { parseItemId } from '../../../../shared/comic/style/sourceRules.js';
import { kitKeyOfRefs, kitRefsOf, libraryLookLed } from '../../../../shared/comic/style/mix.js';
import { kitOf } from '../../../../shared/comic/originalStyles.js';
import { LOOK_RESTORE_MAX, restorePlacementOps, type LookRestore, type LookRestorePicture, type LookRestoreTrait } from '../../../../shared/comic/style/lookRestore.js';
import { looksWaiting } from '../../../../shared/comic/keptLook.js';
import { TRAIT_AXES, TRAIT_CUSTOM_MAX } from '../../../../shared/comic/style/traits.js';
import { personWords } from '../style/read.js';
import { markPictures } from '../lookPage.js';
import { logSourceAdopt } from '../counters.js';
import { planRefAdds } from '../refs/addRefs.js';
import { measureAfter } from '../style/measure.js';
import { logger } from '../../lib/logger.js';
import { notAvailableAction, type ActionHandler } from '../extensions.js';
import type { RunActionOptions, StartedAction } from '../jobs.js';
import type { StudioContext } from '../types.js';
import { sayLine } from '../voice.js';
import { adoptItem, presetArtRef, sourceNoteCardOf } from '../style/adopt.js';

/** `named`: the Director runs it for a look the person named in their message, so it counts as their choice. */
type UsePresetAction = Extract<StudioAction, { type: 'use_preset' }> & { named?: boolean };

/** The "saved by software" line (decisions-final #6). */
export const FREE_NOTE = 'Free: nothing was drawn.';

/** Source of a published library image usable as a style board (flag-gated; injectable for tests). */
export type PresetBoardLookup = (presetId: string) => Promise<AssetRef | null>;

let boardLookup: PresetBoardLookup = async (presetId) => {
  // Lazy import: the library runner pulls in storage/image clients the action path rarely needs.
  const { createSupabaseLibraryRepo } = await import('../library/repo.js');
  const repo = createSupabaseLibraryRepo();
  for (const id of [styleAnchorId(presetId), stylePreviewId(presetId)]) {
    const row = await repo.getAsset(LIBRARY_MANIFEST_VERSION, id);
    const p = row?.published;
    if (p?.path) return { path: p.path, w: p.w, h: p.h, source: 'library', libraryId: id, at: Date.now() } as AssetRef;
  }
  return null;
};

/** Test hook: replace the board lookup (returns the previous one). */
export const __setPresetBoardLookup = (fn: PresetBoardLookup): PresetBoardLookup => {
  const prev = boardLookup;
  boardLookup = fn;
  return prev;
};

/** Avoid list: the new preset's, plus anything the user added that didn't come from the old preset. */
export const mergedAvoid = (doc: ComicDoc, preset: StylePreset): string[] => {
  const previous = getStylePreset(doc.style.presetId);
  const fromOld = new Set((previous?.avoid || []).map((a) => a.toLowerCase()));
  const own = (doc.style.avoid || []).filter((a) => !fromOld.has(a.toLowerCase()));
  const seen = new Set<string>();
  return [...preset.avoid, ...own].filter((a) => {
    const k = a.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 12);
};

/** The ops that make `preset` the drafted style (same effect as the composer's preset grid). */
export function presetStyleOps(doc: ComicDoc, preset: StylePreset, board?: AssetRef | null): DocOp[] {
  const patch: Partial<Omit<StyleBible, 'options'>> & { board?: AssetRef | null } = {
    status: 'drafted',
    presetId: preset.id,
    name: preset.name,
    spec: preset.spec,
    palette: [...preset.palette],
    linework: preset.linework,
    avoid: mergedAvoid(doc, preset)
  };
  if (board) patch.board = board;
  // null (not undefined) so the clear survives JSON to the client.
  else if (doc.style.board) patch.board = null;
  const ops: DocOp[] = [{ op: 'style', patch: patch as Partial<Omit<StyleBible, 'options'>> }];
  const colorMode = preset.colorMode || 'color';
  if (doc.format.colorMode !== colorMode) ops.push({ op: 'format', patch: { colorMode } });
  return ops;
}

/** Mark the newest style_presets card that offered this preset as picked (message_patch). */
export function pickCardOps(doc: ComicDoc, presetId: string): DocOp[] {
  for (let i = doc.conversation.length - 1; i >= 0; i -= 1) {
    const m = doc.conversation[i];
    const idx = (m.cards || []).findIndex((c) => c.type === 'style_presets' && c.presetIds.includes(presetId));
    if (idx < 0) continue;
    const card = m.cards![idx] as Extract<Card, { type: 'style_presets' }>;
    if (card.picked === presetId) return [];
    const cards = m.cards!.map((c, j) => (j === idx ? { ...card, picked: presetId } : c));
    return [{ op: 'message_patch', id: m.id, patch: { cards } }];
  }
  // A look the chat did not list answers its question just the same.
  return offeredLooksAnswered(doc, presetId);
}

const drawnPages = (doc: ComicDoc) => doc.pages.filter((p) => p.render.status === 'ready' && !!p.render.asset).length;

export async function runUsePreset(ctx: StudioContext, action: UsePresetAction, opts: RunActionOptions): Promise<StartedAction> {
  const doc = ctx.session.doc;
  const say = (text: string, tone: 'success' | 'info' | 'warn') => {
    if (opts?.collectCard) {
      if (tone !== 'success') opts.collectCard({ type: 'notice', id: newId('card'), tone, text });
      return;
    }
    const card: Card = { type: 'notice', id: newId('card'), tone, text };
    const msg: Msg = { id: newId('msg'), role: 'assistant', text, at: Date.now(), cards: tone === 'success' ? [] : [card] };
    ctx.session.commit([{ op: 'message', msg }], { origin: opts?.origin ?? 'user' });
  };

  // The handmade look is measured from a child's cover (handmade_build sets it): never picked by name.
  const preset = typeof action.presetId === 'string' && action.presetId !== HANDMADE_PRESET_ID ? getStylePreset(action.presetId) : undefined;
  if (!preset) {
    const message = `There's no “${String(action.presetId ?? '').slice(0, 40)}” look. The looks are: ${STYLE_PRESETS.map((p) => p.name).join(', ')}.`;
    say(message, 'warn');
    return { outcome: { status: 'blocked', message, code: 'BAD_REQUEST' }, done: Promise.resolve() };
  }

  // Your drawings lead (style-from-drawings.md): a preset never replaces the look the drawings lead unless the person
  // asked for it (switchFrom: the studio's style controls send it on a tap; the Director only when told to). A Library
  // look that leads (a Studio Original's, a preset's picture) is named as itself, never as "your drawings".
  if (samplesLed(doc, styleSamplesOn(ctx.caps)) && action.switchFrom !== 'samples') {
    const kit = libraryLookLed(doc) ? kitOf(kitKeyOfRefs(kitRefsOf(doc))) : undefined;
    const leads = libraryLookLed(doc) ? `${kit ? `The look of ${kit.title}` : "A preset's sample picture"} leads this comic's look` : "Your drawings lead this comic's look";
    const stays = libraryLookLed(doc) ? 'it stays in Look' : 'your drawings stay in Look';
    const message = `${leads}, so “${preset.name}” wasn't set. Pick it in Look to draw in it instead (${stays}).`;
    say(message, 'warn');
    return { outcome: { status: 'blocked', message, code: 'CONFLICT' }, done: Promise.resolve() };
  }
  // Switching away from the drawings: the words lead again, the drawings are kept in Style (Undo brings the lead back).
  const unlead: DocOp[] = doc.style.lead === 'samples' ? [{ op: 'style_lead', lead: null }] : [];
  const already = doc.style.presetId === preset.id && doc.style.spec === preset.spec && doc.style.status !== 'empty' && !unlead.length;
  const cardOps = pickCardOps(doc, preset.id);
  if (already && !action.withBoard) {
    if (cardOps.length) ctx.session.commit(cardOps, { origin: opts?.origin ?? (opts?.collectCard ? 'director' : 'user') });
    if (action.named !== false && doc.style.chosen !== true && looksWaiting(doc)) ctx.session.commit([{ op: 'style', patch: { chosen: true } }], { origin: opts?.origin ?? (opts?.collectCard ? 'director' : 'user') });
    const message = `The book already uses “${preset.name}”. ${FREE_NOTE}`;
    return { outcome: { status: 'done', message }, done: Promise.resolve() };
  }

  // The preset's preview as an inspiration sample (never the board), where the flag admits the person and their own
  // drawings are not in Style (they would mix with a stranger's sample: the words lead then, as before).
  let art: RefAsset | null = null;
  let boardNote = '';
  // Its picture is in Style already (a tap before, then another preset's words): it leads again with these words.
  let hasArt = false;
  const own = handSamplesOf(doc).length > 0;
  if (action.withBoard && presetBoardOn(ctx.caps) && styleSamplesOn(ctx.caps) && isSampleLook(preset.id) && !own && !doc.handmade) {
    hasArt = styleSamplesOf(doc).some((r) => r.provenance?.kind === 'preset' && r.provenance.presetId === preset.id);
    if (!hasArt) {
      let preview: AssetRef | null = null;
      try {
        preview = await boardLookup(preset.id);
      } catch (err) {
        logger.warn('comic_use_preset_board_lookup_failed', { message: (err as Error)?.message });
      }
      art = preview ? await presetArtRef(ctx, preset.id, preview) : null;
      if (!art) boardNote = preview ? " The preview couldn't be loaded, so the written style leads." : " There's no published preview for it yet, so the written style leads.";
    }
  }
  const board: AssetRef | null = null;
  const drawn = drawnPages(doc);
  const live = ctx.session.doc;
  // Another preset's preview or a Studio Original's crops make way; this one joins as the look's only STYLE SOURCE, at
  // Inspired.
  const artOps: DocOp[] = [];
  if (art) {
    for (const r of styleSamplesOf(live)) if (r.provenance?.kind === 'preset' || r.provenance?.kind === 'original') artOps.push({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path });
    const plan = planRefAdds(artOps.length ? applyOps(live, artOps) : live, { kind: 'style' }, [art]);
    if (plan.added) {
      artOps.push(...plan.ops, { op: 'style_lead', lead: 'samples', strength: 'inspired' });
    } else {
      void ctx.assets.remove([art.path]).catch(() => undefined);
      boardNote = ' There is no room for its preview in Look, so the written style leads.';
      artOps.length = 0;
      art = null;
    }
  }
  const relead: DocOp[] = hasArt && live.style.lead !== 'samples' ? [{ op: 'style_lead', lead: 'samples', strength: 'inspired' }] : [];
  // What stays in Style once the words lead again: the person's own drawings, or the earlier Library look's pictures. A
  // preset picture that leads in their place says so itself (the earlier look's pictures made way for it).
  const kept = !unlead.length || art || hasArt ? '' : own ? ' Your drawings are kept in Look.' : " The earlier look's pictures stay in Look.";
  const commitOrigin = opts?.origin ?? (opts?.collectCard ? 'director' : 'user');
  // Their own pick, or a look they named: nothing asks about the look again. A look the Director picks for them doesn't
  // count, except over looks that wait for an answer (they asked it to choose).
  const theirs = commitOrigin === 'user' || action.named === true || looksWaiting(live);
  const choice = theirs ? [{ op: 'style', patch: { chosen: true } } satisfies DocOp] : [];
  const ops = [...(already ? [] : presetStyleOps(live, preset, board)), ...choice, ...(art || hasArt ? [] : unlead), ...cardOps, ...artOps, ...relead];
  // VIS-2: a look the person picked is theirs to undo from the toast and Ctrl+Z (sent only when it undoes exactly).
  ctx.session.commit(ops, { origin: commitOrigin, label: `Style: ${preset.name}`, ...(commitOrigin === 'user' ? { undo: true as const } : {}) });
  markPictures(ctx.session, live);
  if (art) {
    void ctx.publishUrls([art.path, ...(art.variants || []).map((v) => v.path)]).catch(() => undefined);
    measureAfter(ctx, ops);
    logSourceAdopt('preset', 'style');
  }
  const stale = !already && drawn ? ` ${drawn} drawn page${drawn === 1 ? '' : 's'} will show as out of date until redrawn in the new look.` : '';
  const withArt = art || hasArt ? ' Its sample picture is in Look as a style source.' : '';
  const message = `Your book now uses “${preset.name}”.${kept}${withArt} ${FREE_NOTE}${stale}${boardNote}`;
  // Only what the card they tapped can't show is said in the chat (a picture that couldn't come along), in their voice
  // (simple-creation.md § Studio lines); the outcome keeps the plain facts.
  if (boardNote || (opts?.collectCard && stale)) say(`${sayLine(ctx, ctx.session.doc, 'style_set', { name: preset.name }, preset.id)}${kept}${stale}${boardNote}`, stale ? 'info' : 'success');
  return { outcome: { status: 'done', message }, done: Promise.resolve() };
}

/**
 * A Library action that is not here yet. The person reads, in their voice, what the Director can do instead (the
 * library_unavailable line: the characters and the style stay in this comic and can be reused on any page; a young
 * creator's line never names the Library, owner decision #4). The refusal comes before anything runs, as every inert
 * stub's does (jobs.ts runFeatureAction reads `unavailable`); `fallback` is the plain line when no voice is known.
 */
const libraryNotYet = <A extends StudioAction>(type: A['type'], fallback: string): ActionHandler<A> => {
  const line = (ctx: StudioContext): string => sayLine(ctx, ctx.session?.doc, 'library_unavailable', {}, type) || fallback;
  return {
    ...notAvailableAction<A>(type, false, fallback),
    unavailable: (ctx) => line(ctx),
    run: (ctx, action, opts) => notAvailableAction<A>(type, false, line(ctx)).run(ctx, action, opts)
  };
};

type LibraryUseAction = Extract<StudioAction, { type: 'library_use' }>;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * An Undo's restore (shared/comic/style/lookRestore.ts) as a client sent it, checked field by field: anything else is
 * dropped, the person's own words pass the same check as a Look card edit (personWords), and a time from the future is
 * not kept. Undefined when no picture is named (the look is then adopted as any tap adopts it).
 */
export const normalizeLookRestore = (raw: unknown, now = Date.now()): LookRestore | undefined => {
  if (!isRecord(raw) || !Array.isArray(raw.pictures)) return undefined;
  const pictures: LookRestorePicture[] = [];
  for (const p of raw.pictures.slice(0, LOOK_RESTORE_MAX.pictures)) {
    if (!isRecord(p) || typeof p.at !== 'number' || !Number.isInteger(p.at) || p.at < 0 || p.at > 999) continue;
    pictures.push({
      ...(typeof p.dhash === 'string' && /^[0-9a-f]{4,64}$/i.test(p.dhash) ? { dhash: p.dhash } : {}),
      at: p.at,
      ...(p.best === true ? { best: true as const } : {}),
      ...(p.hidden === true ? { hidden: true as const } : {})
    });
  }
  if (!pictures.length) return undefined;
  const traits: LookRestoreTrait[] = [];
  for (const t of Array.isArray(raw.traits) ? raw.traits.slice(0, LOOK_RESTORE_MAX.traits) : []) {
    if (!isRecord(t) || !(TRAIT_AXES as readonly unknown[]).includes(t.axis) || traits.some((x) => x.axis === t.axis)) continue;
    const choice = typeof t.choice === 'number' && Number.isInteger(t.choice) && t.choice >= 0 && t.choice < 3 ? t.choice : undefined;
    const custom = typeof t.custom === 'string' ? personWords(t.custom, TRAIT_CUSTOM_MAX) : '';
    const off = t.off === true;
    if (choice === undefined && !custom && !off) continue;
    traits.push({ axis: t.axis as LookRestoreTrait['axis'], ...(choice !== undefined ? { choice } : {}), ...(custom ? { custom } : {}), ...(off ? { off: true as const } : {}) });
  }
  const mix: NonNullable<LookRestore['mix']> = {};
  if (isRecord(raw.mix)) for (const axis of TRAIT_AXES) if (raw.mix[axis] === 'samples' || raw.mix[axis] === 'original') mix[axis] = raw.mix[axis] as 'samples' | 'original';
  const mixedAt = typeof raw.mixedAt === 'number' && Number.isFinite(raw.mixedAt) && raw.mixedAt > 0 && raw.mixedAt <= now ? raw.mixedAt : undefined;
  return { pictures, ...(traits.length ? { traits } : {}), ...(Object.keys(mix).length ? { mix } : {}), ...(mixedAt !== undefined ? { mixedAt } : {}) };
};

/**
 * An Undo putting back a preset's picture that another look replaced (library_use with `restore`): only the picture
 * comes back, where it was in Style, starred or hidden as it was, and another Library look's pictures make way. The
 * lead, the words, the colour mode, the board and the conversation are left exactly as they are: the Undo's own patch
 * put the words and the lead back, and nothing here is said or counted as a new adoption. Free.
 */
async function restorePresetLook(ctx: StudioContext, presetId: string, restore: LookRestore, origin: 'user' | 'director'): Promise<StartedAction> {
  const blocked = (message: string, code: 'BAD_REQUEST' | 'CONFLICT' | 'LIMIT' | 'INTERNAL'): StartedAction => ({ outcome: { status: 'blocked', message, code }, done: Promise.resolve() });
  const preset = presetId !== HANDMADE_PRESET_ID ? getStylePreset(presetId) : undefined;
  if (!preset) return blocked("That look isn't one of the presets.", 'BAD_REQUEST');
  const doc = ctx.session.doc;
  const name = `the look of ${preset.name}`;
  // The same rule as a tap: the flag admits the person, the book is not handmade, and a stranger's sample never joins
  // the person's own drawings.
  if (!presetBoardOn(ctx.caps) || !styleSamplesOn(ctx.caps) || !isSampleLook(preset.id) || doc.handmade || handSamplesOf(doc).length > 0) {
    return blocked(`${name[0]!.toUpperCase()}${name.slice(1)} can't be put back here.`, 'CONFLICT');
  }
  if (styleSamplesOf(doc).some((r) => r.provenance?.kind === 'preset' && r.provenance.presetId === preset.id)) {
    return { outcome: { status: 'done', message: `${name[0]!.toUpperCase()}${name.slice(1)} is already there.` }, done: Promise.resolve() };
  }
  let preview: AssetRef | null = null;
  try {
    preview = await boardLookup(preset.id);
  } catch (err) {
    logger.warn('comic_use_preset_board_lookup_failed', { message: (err as Error)?.message });
  }
  const art = preview ? await presetArtRef(ctx, preset.id, preview) : null;
  if (!art) return blocked(`The picture of ${name} couldn't be loaded.`, 'INTERNAL');
  const live = ctx.session.doc;
  const away: DocOp[] = styleSamplesOf(live)
    .filter((r) => r.provenance?.kind === 'preset' || r.provenance?.kind === 'original')
    .map((r): DocOp => ({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path }));
  const base = away.length ? applyOps(live, away) : live;
  const plan = planRefAdds(base, { kind: 'style' }, [art]);
  if (!plan.added) {
    void ctx.assets.remove([art.path]).catch(() => undefined);
    return blocked(plan.message || 'There is no room for its picture in Look.', 'LIMIT');
  }
  const placed = restorePlacementOps(applyOps(base, plan.ops), restore, plan.refs);
  const ops = [...away, ...plan.ops, ...placed];
  ctx.session.commit(ops, { origin, label: `Put back ${name}` });
  markPictures(ctx.session, live);
  void ctx.publishUrls([art.path, ...(art.variants || []).map((v) => v.path)]).catch(() => undefined);
  measureAfter(ctx, ops);
  return { outcome: { status: 'done', message: `Put back ${name}. ${FREE_NOTE}` }, done: Promise.resolve() };
}

/**
 * library_use { itemId, to?, role? } (STY-4, style-from-drawings.md § Reuse and refusals) — FREE, software only: a
 * picture from another of the person's own comics or from their Image workspace becomes the look (a sample the drawings
 * lead with), a character's picture or a place's picture in this comic (style/adopt.ts reads only the caller's own and
 * writes only into this comic's ref lane). A tap's outcome carries the words for its Undo toast; a picture a rule
 * blocks says which rule in one sentence and offers the closest looks, as a source_note card. Off (COMIC_STYLE_SAMPLES):
 * today's "not yet" line, before anything runs.
 */
export async function runLibraryUse(ctx: StudioContext, action: LibraryUseAction, opts?: RunActionOptions): Promise<StartedAction> {
  if (!isChoiceAction(action) || action.type !== 'library_use') {
    const message = "I can't find that picture in your comics or images.";
    return { outcome: { status: 'blocked', message, code: 'BAD_REQUEST' }, done: Promise.resolve() };
  }
  const origin = opts?.origin === 'director' || (!opts?.origin && opts?.collectCard) ? 'director' : 'user';
  // A preset look (a closest-look tile, "Use this look" in Style): its words, and its preview where the flag admits the
  // person (runUsePreset). The person's tap swaps a Library look that leads (a Studio Original's, another preset's
  // picture) as adopting another Original does; their own drawings still lead until they switch in Style. A handmade
  // book keeps its own look: adoptItem refuses the tap in one sentence.
  const item = parseItemId(action.itemId);
  const doc = ctx.session.doc;
  // An Undo putting back the Library look another one replaced: its pictures where they were, nothing else touched.
  const restore = (item?.kind === 'preset' || item?.kind === 'original') && (!action.to || action.to.kind === 'style') ? normalizeLookRestore(action.restore) : undefined;
  if (item?.kind === 'preset' && !doc.handmade) {
    if (restore) return restorePresetLook(ctx, item.presetId, restore, origin);
    const swap = libraryLookLed(doc) ? { switchFrom: 'samples' as const } : {};
    return runUsePreset(ctx, { type: 'use_preset', presetId: item.presetId, withBoard: true, ...swap }, { confirmed: false, ...(opts ?? {}), origin });
  }
  const result = await adoptItem(
    ctx,
    { itemId: action.itemId, ...(action.to ? { to: action.to } : {}), ...(action.role ? { role: action.role } : {}), ...(restore ? { restore } : {}) },
    { origin }
  );
  if (result.ok === true) {
    const message = result.already ? result.message : `${result.message} ${FREE_NOTE}`;
    return { outcome: { status: 'done', message }, done: Promise.resolve() };
  }
  // A refusal: one sentence and the closest looks (or the one offered step), as a card in the conversation.
  const card = sourceNoteCardOf(result, action.itemId);
  if (opts?.collectCard) {
    if (card) opts.collectCard(card);
  } else {
    const msg: Msg = { id: newId('msg'), role: 'assistant', text: result.words, at: Date.now(), ...(card ? { cards: [card] } : {}) };
    ctx.session.commit([{ op: 'message', msg }], { origin: 'job' });
  }
  const code =
    result.code === 'not_found' || result.code === 'no_owner'
      ? 'NOT_FOUND'
      : result.code === 'full'
        ? 'LIMIT'
        : result.code === 'unreadable'
          ? 'INTERNAL'
          : result.code === 'handmade'
            ? 'CONFLICT'
            : 'CONTENT_POLICY';
  return { outcome: { status: 'blocked', message: result.words, code }, done: Promise.resolve() };
}

/** Real when the flag admits this person; otherwise the honest "not yet" line, exactly as before. */
const libraryUse = (): ActionHandler<LibraryUseAction> => {
  const notYet = libraryNotYet<LibraryUseAction>('library_use', "Your library isn't available yet.");
  return {
    type: 'library_use',
    spend: false,
    unavailable: (ctx, action) => (styleSamplesOn(ctx.caps) ? undefined : notYet.unavailable?.(ctx, action)),
    run: (ctx, action, opts) => (styleSamplesOn(ctx.caps) ? runLibraryUse(ctx, action, opts) : notYet.run(ctx, action, opts))
  };
};

export const LIBRARY_ACTIONS: ActionHandler[] = [
  { type: 'use_preset', spend: false, run: (ctx, action, opts) => runUsePreset(ctx, action as UsePresetAction, opts) } as ActionHandler,
  libraryNotYet<Extract<StudioAction, { type: 'library_save' }>>('library_save', "Saving to your library isn't available yet."),
  libraryUse() as unknown as ActionHandler,
  libraryNotYet<Extract<StudioAction, { type: 'import_classic_cast' }>>('import_classic_cast', "Importing a classic comic's cast isn't available yet.")
];
