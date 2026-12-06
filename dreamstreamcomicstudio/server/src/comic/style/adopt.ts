// "Use what's already yours" (STY-4; docs/features/style-from-drawings.md § Reuse and refusals): adopt a picture from
// another of the person's own comics, or from their Image workspace, into this comic: as the look (a sample the
// drawings lead with), on a character or on a place. Free and instant, with Undo (the Undo is the ref_remove of what
// was added; the client's toast sends it). No model call, no spend.
//
// Rights, in order (shared/comic/style/sourceRules.ts decideSource says the words):
//  - Only the caller's own: a comic is loaded with store.load(projectId, ctx.userId) (another user's id loads nothing),
//    and an Image workspace picture is the caller's own image_assets row in their own private folder; the id names the
//    file only, so it can never point into another folder. Another member's public comic answers other_member with
//    the closest looks; a private one is simply not found.
//  - The path must be one of the source comic's adoptable pictures (sourceItemsOf: servable, not quarantined, not a
//    handmade photo), then the content check, the rating, and for the look: not a photo, big enough, not writing.
//  - The bytes are copied into THIS comic's own ref lane (u/<caller>/p/<this comic>/ref/): cropRef with the full box for
//    a comic picture (assertDerivableSource unchanged: the caller's own lane only), saveRef for an Image workspace one.
//    The source's verdict, caption, subject and photo flag ride along; a picture with no verdict is filed as an upload
//    with none, so the existing lazy check reads it once before its first use.
//  - provenance (server-only, never in a publication) says where it came from: the Look card's "From: <title>", and the
//    same picture adopted again is "already there".

import { newId, SOURCE_CODES, type ComicDoc, type RefAsset, type RefOwner, type RefProvenance, type SourceCode, type SourceNoteCard, type SourceOffer } from '../../../../shared/comic/doc.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import { adoptedIn } from '../../../../shared/comic/pickedTile.js';
import { refsOf } from '../../../../shared/comic/refs.js';
import { effectiveRating, type ContentRating } from '../../../../shared/comic/safety.js';
import { decideSource, isWebLink, itemIdOf, labelMidSentence, looksFor, parseItemId, sourceItemsOf, type LookTarget, type SourceFacts, type SourceItem, type SourceItemId } from '../../../../shared/comic/style/sourceRules.js';
import { withLeadDrafted } from '../../../../shared/comic/style/ops.js';
import { COMIC_PRIVATE_BUCKET } from '../../config.js';
import { logger } from '../../lib/logger.js';
import { logSourceAdopt, logSourceRefusal } from '../counters.js';
import { isOwnedAssetPath } from '../assets.js';
import { limitMessage, ownerName, planRefAdds, roomFor } from '../refs/addRefs.js';
import { StudioError, type StudioContext } from '../types.js';
import { measureAfter } from './measure.js';


// ── Where the pictures come from (injectable: tests use the memory store and an in-memory folder) ─────────────────

/** One of the person's other comics, newest first. */
export interface OwnComicRow {
  projectId: string;
  updatedAt?: number;
}

/** One Image workspace picture (the file name inside the caller's own private folder). */
export interface OwnImageRow {
  file: string;
  w?: number;
  h?: number;
  at?: number;
}

export interface SourcePort {
  /** Owner-scoped: null unless `userId` owns the comic. */
  loadOwn(projectId: string, userId: string): Promise<ComicDoc | null>;
  /** A live public publication of the comic (another member's): only what it shows, or null. */
  loadPublic(projectId: string): Promise<ComicDoc | null>;
  /** The caller's comics, newest first (never another user's). */
  listOwn(userId: string, limit: number): Promise<OwnComicRow[]>;
  /** The caller's Image workspace pictures, newest first. */
  listImages(userId: string, limit: number): Promise<OwnImageRow[]>;
  /** The bytes of one of the caller's own Image workspace pictures, or null when it is not theirs or not there. */
  readImage(userId: string, file: string): Promise<Buffer | null>;
}

/** Image workspace pictures live here (routes/standaloneImage.ts privateImageFolder, the same folder). */
export const imageFolderOf = (userId: string): string => `u/${userId}/standalone/`;
const IMAGE_FILE_RE = /^[a-f0-9-]{36}\.webp$/;
const READ_TIMEOUT_MS = 20_000;
/** A picture bigger than this is not read (the Image workspace saves WebP at most 4K). */
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

const supabasePort = (): SourcePort => {
  // Lazy imports: the action path rarely needs the storage client.
  const admin = async () => (await import('../../services/supabase.js')).getSupabaseAdmin();
  const docs = async () => (await import('../store.js')).createSupabaseDocStore();
  return {
    async loadOwn(projectId, userId) {
      return (await docs()).load(projectId, userId);
    },
    async loadPublic(projectId) {
      return (await docs()).loadPublic(projectId);
    },
    async listOwn(userId, limit) {
      const { data, error } = await (await admin())
        .from('comic_docs')
        .select('project_id, updated_at')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(limit)
        .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS));
      if (error) throw new Error(error.message);
      return ((Array.isArray(data) ? data : []) as { project_id?: unknown; updated_at?: unknown }[])
        .filter((r) => typeof r.project_id === 'string')
        .map((r) => ({ projectId: r.project_id as string, ...(typeof r.updated_at === 'string' ? { updatedAt: Date.parse(r.updated_at) || undefined } : {}) }));
    },
    async listImages(userId, limit) {
      const folder = imageFolderOf(userId);
      const { data, error } = await (await admin())
        .from('image_assets')
        .select('path, created_at, width, height')
        .eq('user_id', userId)
        .eq('bucket', COMIC_PRIVATE_BUCKET)
        .like('path', folder + '%')
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(limit)
        .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS));
      if (error) throw new Error(error.message);
      const out: OwnImageRow[] = [];
      for (const r of (Array.isArray(data) ? data : []) as { path?: unknown; created_at?: unknown; width?: unknown; height?: unknown }[]) {
        const file = typeof r.path === 'string' && r.path.startsWith(folder) ? r.path.slice(folder.length) : '';
        if (!IMAGE_FILE_RE.test(file)) continue;
        out.push({
          file,
          ...(typeof r.width === 'number' ? { w: r.width } : {}),
          ...(typeof r.height === 'number' ? { h: r.height } : {}),
          ...(typeof r.created_at === 'string' ? { at: Date.parse(r.created_at) || undefined } : {})
        });
      }
      return out;
    },
    async readImage(userId, file) {
      if (!IMAGE_FILE_RE.test(file)) return null;
      const db = await admin();
      const path = imageFolderOf(userId) + file;
      const row = await db
        .from('image_assets')
        .select('path')
        .eq('user_id', userId)
        .eq('bucket', COMIC_PRIVATE_BUCKET)
        .eq('path', path)
        .is('deleted_at', null)
        .abortSignal(AbortSignal.timeout(READ_TIMEOUT_MS))
        .maybeSingle();
      if (row.error) throw new Error(row.error.message);
      if (!row.data) return null;
      const got = await db.storage.from(COMIC_PRIVATE_BUCKET).download(path);
      if (got.error || !got.data) return null;
      if (got.data.size > MAX_IMAGE_BYTES) return null;
      return Buffer.from(await got.data.arrayBuffer());
    }
  };
};

let port: SourcePort | null = null;
const sourcePort = (): SourcePort => (port ??= supabasePort());

/** Test hook: replace where pictures come from (returns the previous port; null restores the default). */
export const __setSourcePort = (next: SourcePort | null): SourcePort | null => {
  const prev = port;
  port = next;
  return prev;
};

/** The port, for find_images (tools/style.ts): one place reads the caller's comics and images. */
export const sourcesOf = (): SourcePort => sourcePort();

// ── Adopting ─────────────────────────────────────────────────────────────────────────────────────────────────────

export type AdoptMiss = 'not_found' | 'no_owner' | 'full' | 'unreadable';

export interface AdoptInput {
  itemId: string;
  to?: RefOwner;
  role?: 'sample' | 'inspiration';
}

export type AdoptResult =
  | {
      ok: true;
      /** Paths added (empty when it was already there). */
      added: string[];
      already: boolean;
      from: 'comic' | 'image';
      /** The source comic's title, for "Added your dragon from *Sky Lanterns*". */
      title?: string;
      /** The picture's short words ("Page 2", "your dragon"). */
      label: string;
      /** The drawings were made to lead the look by this adoption. */
      led: boolean;
      to: RefOwner;
      message: string;
    }
  | {
      ok: false;
      code: SourceCode | AdoptMiss;
      words: string;
      /** Preset ids of the closest allowed looks (other_member, held_original, over_rating). */
      looks: string[];
      offer?: SourceOffer;
      limit?: ContentRating;
    };

/** The words of a miss that is not a rule (the studio's own). */
export const MISS_WORDS: Record<AdoptMiss, string> = {
  not_found: "I can't find that picture in your comics or images.",
  no_owner: "That character or place isn't in this comic any more, so nothing was added.",
  full: 'There is no room for another picture there.',
  unreadable: "That picture couldn't be opened, so nothing was added. Try again."
};

/** A miss is counted like a refusal (by its code only), so adoption failures show beside the rule refusals. */
const miss = (code: AdoptMiss, words = MISS_WORDS[code]): AdoptResult => {
  logSourceRefusal(code);
  return { ok: false, code, words, looks: [] };
};

/** Adoptions in flight per session (two taps on the same tile add it once). */
const inflight = new WeakMap<object, Set<string>>();

const ownerKey = (o: RefOwner): string => (o.kind === 'character' || o.kind === 'place' ? `${o.kind}:${o.id}` : o.kind);

/** "Page 2" stays; a caption's first words become "your dragon" when the picture is a drawn subject. */
const labelOf = (item: Pick<SourceItem, 'label' | 'caption' | 'kind'>): string => item.label;

const titleOf = (doc: ComicDoc): string => (doc.brief?.title || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled comic';

/** What a refusal shows: its words, and the closest allowed looks to the source when the rule shows looks. */
const refused = (ctx: StudioContext, doc: ComicDoc, decision: { code: SourceCode; words: string; offer?: SourceOffer; limit?: ContentRating }, target: LookTarget): AdoptResult => {
  const ceiling = effectiveRating(doc, ctx.caps?.ratingCeiling).rating;
  logSourceRefusal(decision.code);
  return {
    ok: false,
    code: decision.code,
    words: decision.words,
    looks: looksFor(decision.code, target, ceiling, doc),
    ...(decision.offer ? { offer: decision.offer } : {}),
    ...(decision.limit ? { limit: decision.limit } : {})
  };
};

/** The refusal for a web address or another member's comic, with no picture in hand (use_image's `from`). */
export const refuseOutright = (ctx: StudioContext, kind: 'member' | 'link', palette?: readonly string[]): AdoptResult => {
  const doc = ctx.session.doc;
  const decision = decideSource({ kind }, { to: { kind: 'style' } }, doc);
  if (decision.ok === true) return miss('not_found');
  return refused(ctx, doc, decision, palette?.length ? { palette } : {});
};

/** The print of a source picture closestLooks reads (its measured hand when its comic measured it, its palette). */
const targetOf = (source: ComicDoc, path?: string): LookTarget => {
  const ref = path ? (source.style?.refs ?? []).find((r) => r.path === path) : undefined;
  const palette = source.style?.profile?.palette?.length ? source.style.profile.palette : source.style?.palette;
  return { ...(ref?.fp ? { fp: ref.fp } : {}), ...(palette?.length ? { palette } : {}) };
};

const STRIP_ON_COPY = ['original', 'crop', 'derivedFrom', 'fp', 'best', 'hidden', 'role', 'label', 'note', 'hash', 'libraryId', 'model'] as const;

/**
 * Adopt `itemId` into `to` (default: the look). Reads only the caller's own comics and images; writes only into this
 * comic's ref lane; commits one change (the ref, and for the look the drawings' lead) with `origin`, then measures.
 */
export async function adoptItem(ctx: StudioContext, input: AdoptInput, opts: { origin?: 'user' | 'director' } = {}): Promise<AdoptResult> {
  const doc0 = ctx.session.doc;
  if (isWebLink(input.itemId)) return refuseOutright(ctx, 'link');
  const id = parseItemId(input.itemId);
  if (!id) return miss('not_found');
  const to: RefOwner = input.to ?? { kind: 'style' };
  if (!ownerName(doc0, to)) return miss('no_owner');
  const itemId = itemIdOf(id);
  if (adoptedIn(doc0, to, itemId)) {
    return { ok: true, added: [], already: true, from: id.kind, label: 'That picture', led: false, to, message: 'That picture is already there.' };
  }
  const key = `${ownerKey(to)}|${itemId}`;
  const busy = inflight.get(ctx.session) ?? new Set<string>();
  inflight.set(ctx.session, busy);
  if (busy.has(key)) return { ok: true, added: [], already: true, from: id.kind, label: 'That picture', led: false, to, message: 'That picture is already on its way.' };
  busy.add(key);
  try {
    return await adoptLocked(ctx, id, itemId, to, input.role, opts.origin ?? 'user');
  } finally {
    busy.delete(key);
  }
}

async function adoptLocked(ctx: StudioContext, id: SourceItemId, itemId: string, to: RefOwner, role: AdoptInput['role'], origin: 'user' | 'director'): Promise<AdoptResult> {
  const doc = ctx.session.doc;
  const ceiling = ctx.caps?.ratingCeiling;
  let ref: RefAsset;
  let label: string;
  let title: string | undefined;
  let provenance: RefProvenance;

  if (id.kind === 'comic') {
    const same = id.projectId === ctx.projectId;
    let source: ComicDoc | null = same ? doc : null;
    if (!same) {
      try {
        source = await sourcePort().loadOwn(id.projectId, ctx.userId);
      } catch (err) {
        logger.warn('comic_source_load_failed', { message: (err as Error)?.message });
        return miss('unreadable');
      }
    }
    if (!source) {
      // Not theirs: another member's public comic is refused with the closest looks; anything else is not found.
      let pub: ComicDoc | null = null;
      try {
        pub = await sourcePort().loadPublic(id.projectId);
      } catch {
        pub = null;
      }
      if (!pub) return miss('not_found');
      const palette = targetOf(pub).palette;
      return refuseOutright(ctx, 'member', palette);
    }
    // The path must be one of the source comic's own pictures, in the caller's own lane. A blocked or quarantined one
    // is looked up too, so it answers the content-check reason (decideSource) rather than "can't find it".
    const item = sourceItemsOf(source, { withBlocked: true }).find((it) => it.path === id.path);
    if (!item || !isOwnedAssetPath(item.path, ctx.userId)) return miss('not_found');
    // This comic's own picture already in that place (an upload, or one adopted before): nothing to copy.
    if (same && refsOf(doc, to).some((r) => r.path === item.path)) {
      return { ok: true, added: [], already: true, from: id.kind, label: labelOf(item), led: false, to, message: 'That picture is already there.' };
    }
    const facts: SourceFacts = {
      kind: 'comic',
      ...(item.safety ? { safety: item.safety } : {}),
      // Read under the caller's own ceiling, as their open comic is: a comic stored above it reads at the ceiling.
      rating: effectiveRating(source, ctx.caps?.ratingCeiling).rating,
      ...(typeof item.photo === 'boolean' ? { photo: item.photo } : {}),
      ...(item.quality ? { quality: item.quality } : {}),
      ...(item.subject ? { subject: item.subject } : {}),
      ...(item.caption ? { caption: item.caption } : {}),
      ...(item.w ? { w: item.w } : {}),
      ...(item.h ? { h: item.h } : {})
    };
    const decision = decideSource(facts, { to, ...(ceiling ? { ceiling } : {}) }, doc);
    if (decision.ok === false) return refused(ctx, doc, decision, targetOf(source, item.path));
    if (roomFor(doc, to).owner < 1 || roomFor(doc, to).project < 1) return { ...miss('full', limitMessage(doc, to, roomFor(doc, to).project < 1 ? 'project' : 'owner')) };
    let copied: RefAsset;
    try {
      copied = await ctx.assets.cropRef({ userId: ctx.userId, projectId: ctx.projectId, path: item.path, box: { x: 0, y: 0, w: 1, h: 1 } });
    } catch (err) {
      if (err instanceof StudioError && (err.code === 'NOT_FOUND' || err.code === 'FORBIDDEN')) return miss('not_found');
      logger.warn('comic_source_copy_failed', { message: (err as Error)?.message });
      return miss('unreadable');
    }
    const next: RefAsset = { ...copied, source: 'upload' };
    for (const k of STRIP_ON_COPY) delete (next as unknown as Record<string, unknown>)[k];
    if (item.safety) next.safety = item.safety;
    if (item.caption) next.caption = item.caption;
    if (item.subject) next.subject = item.subject;
    if (typeof item.photo === 'boolean') next.photo = item.photo;
    if (item.quality) next.quality = item.quality;
    ref = next;
    label = labelOf(item);
    title = same ? undefined : titleOf(source);
    // From this comic: no title (the Look card says "From:" only for another comic).
    provenance = { kind: 'comic', projectId: id.projectId, ...(title ? { title } : {}), item: itemId };
  } else {
    if (roomFor(doc, to).owner < 1 || roomFor(doc, to).project < 1) return { ...miss('full', limitMessage(doc, to, roomFor(doc, to).project < 1 ? 'project' : 'owner')) };
    let bytes: Buffer | null;
    try {
      bytes = await sourcePort().readImage(ctx.userId, id.file);
    } catch (err) {
      logger.warn('comic_source_image_read_failed', { message: (err as Error)?.message });
      return miss('unreadable');
    }
    if (!bytes) return miss('not_found');
    let encoded: Awaited<ReturnType<StudioContext['assets']['encodeUploadBuffer']>>;
    let measured: { dhash: string; quality?: RefAsset['quality'] };
    try {
      encoded = await ctx.assets.encodeUploadBuffer(bytes, 'image/webp');
      measured = await ctx.assets.measureRef(encoded.buffer);
    } catch {
      return miss('unreadable');
    }
    const facts: SourceFacts = { kind: 'image', w: encoded.w, h: encoded.h, ...(measured.quality ? { quality: measured.quality } : {}) };
    const decision = decideSource(facts, { to, ...(ceiling ? { ceiling } : {}) }, doc);
    if (decision.ok === false) return refused(ctx, doc, decision, {});
    let saved: RefAsset;
    try {
      saved = await ctx.assets.saveRef({ userId: ctx.userId, projectId: ctx.projectId, encoded });
    } catch (err) {
      logger.warn('comic_source_save_failed', { message: (err as Error)?.message });
      return miss('unreadable');
    }
    ref = { ...saved, source: 'upload', dhash: measured.dhash, ...(measured.quality ? { quality: measured.quality } : {}) };
    label = 'Your picture';
    provenance = { kind: 'image', item: itemId };
  }

  // The doc may have moved on while storage worked: the owner gone, or the same picture adopted from elsewhere.
  const live = ctx.session.doc;
  if (!ownerName(live, to)) {
    void ctx.assets.remove([ref.path]).catch(() => undefined);
    return miss('no_owner');
  }
  if (adoptedIn(live, to, itemId)) {
    void ctx.assets.remove([ref.path]).catch(() => undefined);
    return { ok: true, added: [], already: true, from: id.kind, label, ...(title ? { title } : {}), led: false, to, message: 'That picture is already there.' };
  }
  const adopted: RefAsset = {
    ...ref,
    addedBy: 'library',
    provenance,
    ...(to.kind === 'style' && role === 'inspiration' ? { role: 'inspiration' as const } : {})
  };
  const plan = planRefAdds(live, to, [adopted]);
  if (!plan.ops.length) {
    void ctx.assets.remove([ref.path]).catch(() => undefined);
    return miss('full', plan.message || limitMessage(live, to));
  }
  // "Use as the look": the drawings lead it (as set_style {drawings:true}); published art stays Inspired.
  const leadOps: DocOp[] = [];
  const leads = to.kind === 'style' && role !== 'inspiration' && live.style.lead !== 'samples';
  if (leads) leadOps.push({ op: 'style_lead', lead: 'samples', strength: live.style.profile?.published ? 'inspired' : (live.style.strength ?? 'exact') });
  const ops = withLeadDrafted(live, [...plan.ops, ...leadOps]);
  // The character's or place's own name as the person wrote it (ownerName shouts it, for the refs panel).
  const named = to.kind === 'character' ? live.cast.find((c) => c.id === to.id)?.name : to.kind === 'place' ? live.places.find((p) => p.id === to.id)?.name : undefined;
  const where = to.kind === 'style' ? 'the look' : named?.trim() || 'this comic';
  ctx.session.commit(ops, { origin, label: title ? `Added from ${title}` : 'Added a picture' });
  void ctx.publishUrls([adopted.path, ...(adopted.variants || []).map((v) => v.path)]).catch(() => undefined);
  measureAfter(ctx, ops);
  logSourceAdopt(id.kind, to.kind);
  const from = title ? ` from ${title}` : id.kind === 'image' ? ' from Images' : '';
  return {
    ok: true,
    added: [adopted.path],
    already: false,
    from: id.kind,
    ...(title ? { title } : {}),
    label,
    led: leads,
    to,
    message: `Added ${labelMidSentence(label)}${from} to ${where}.`
  };
}

/**
 * The source_note card a refusal shows (one sentence from its code, the closest looks, the one offered step), or null
 * for a miss that is not a rule (not found, no room, unreadable: those are said in words only). library_use and
 * use_image both post this one card.
 */
export const sourceNoteCardOf = (r: Extract<AdoptResult, { ok: false }>, itemId?: string): SourceNoteCard | null =>
  (SOURCE_CODES as readonly string[]).includes(r.code)
    ? {
        type: 'source_note',
        id: newId('card'),
        code: r.code as SourceCode,
        ...(r.looks.length ? { looks: r.looks } : {}),
        ...(r.offer ? { offer: r.offer } : {}),
        ...(r.limit ? { limit: r.limit } : {}),
        ...(itemId && itemId.length <= 600 ? { itemId } : {})
      }
    : null;
