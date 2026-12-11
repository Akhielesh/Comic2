import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { ORIGINAL_SLUGS, isPublishableOriginal, originalStoryPages, type OriginalKey } from '../../../../shared/comic/originals.js';
import { applyOps } from '../../../../shared/comic/ops.js';
import type { AssetRef, ComicDoc } from '../../../../shared/comic/doc.js';
import { logger } from '../../lib/logger.js';
import { getSupabaseAdmin } from '../../services/supabase.js';
import { newAssetKey } from '../publication/ids.js';
import { renderOgCard } from '../publication/ogImage.js';
import { buildShareCard, buildSnapshot, kindLabelOf, OG_PATH_RE, ogPath, planSnapshot, snapshotPaths } from '../publication/snapshot.js';
import { publicObjectUrl } from '../publication/publication.js';
import { PUBLIC_BUCKET } from '../storagePaths.js';
import { claimReviewedEdition, editorialReview } from './review.js';
import { runPublishGateImpl } from '../safety/publishGate.js';
import { withSharpSlot } from '../imageMeasure.js';
import { IMPRINT, inspectOriginal, originalDocument, originalPath, sha256, type OriginalBook, type OriginalImage } from './book.js';

async function verifiedBytes(image: OriginalImage): Promise<Buffer> {
  const bytes = await readFile(image.file);
  if (bytes.length !== image.bytes || sha256(bytes) !== image.sha256) throw new Error('Bundled editorial artwork changed.');
  return bytes;
}
function assetsFor(book: OriginalBook): AssetRef[] {
  return book.images.map((image) => ({
    path: originalPath(book, image),
    source: 'generated',
    at: 0,
    w: image.width,
    h: image.height,
    variants: [480, 1080]
      .filter((w) => w < image.width)
      .map((w) => ({
        path: originalPath(book, image).replace(/\.webp$/, '_w' + w + '.webp'),
        w,
        h: Math.round((image.height * w) / image.width)
      }))
  }));
}
const sourceUrl = (bytes: Buffer) => 'data:image/webp;base64,' + bytes.toString('base64');
/** A downscale exactly as the publisher stores it. */
const variantBytes = (bytes: Buffer, width: number) =>
  withSharpSlot(() => sharp(bytes).resize({ width }).webp({ quality: 80 }).toBuffer());

/** Every pub/ path a stored share card names: its link-preview (OG) cards. */
const ogPathsOf = (card: unknown): Map<string, string> => {
  const og = (card as { og?: unknown } | null)?.og;
  const out = new Map<string, string>();
  if (og && typeof og === 'object') {
    for (const [lang, entry] of Object.entries(og as Record<string, { path?: unknown } | null>)) {
      if (typeof entry?.path === 'string') out.set(entry.path, lang);
    }
  }
  return out;
};

/** Runs `fn` over `items`, at most `limit` at a time. */
async function eachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** A publication run: the edition's slug and how many missing public files it put back (0 for a first publish). */
export interface PublishedOriginal {
  slug: string;
  restored: number;
}

/** The exact same image + complete-text publication gate as a member book, without a member identity. */
export async function reviewOriginal(book: OriginalBook, source: ComicDoc) {
  let doc = source;
  const files = new Map(book.images.map((i) => [originalPath(book, i), i]));
  async function read(path: string) {
    const item = files.get(path);
    if (!item) throw new Error('Unknown editorial asset.');
    return verifiedBytes(item);
  }
  const gate = await runPublishGateImpl(
    {
      userId: null,
      projectId: null,
      rating: book.metadata.rating,
      signal: AbortSignal.timeout(5 * 60_000),
      session: { commit: (ops) => (doc = applyOps(doc, ops)) },
      assets: {
        loadDataUrl: async (path) => sourceUrl(await read(path)),
        previewDataUrl: async (path, edge = 768) => {
          if (typeof path !== 'string') throw new Error('Editorial image data must come from the frozen bundle.');
          const source = await read(path);
          const bytes = await withSharpSlot(() =>
            sharp(source).resize(edge, edge, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer()
          );
          return sourceUrl(bytes);
        }
      }
    },
    doc,
    { pageIds: doc.pages.map((p) => p.id), includeCover: true, languages: ['en'] }
  );
  return editorialReview(gate, doc, originalStoryPages(book.key));
}

export async function publishBundledOriginal(key: OriginalKey, root: string): Promise<PublishedOriginal> {
  if (!isPublishableOriginal(key)) throw new Error('This edition is held from publication.');
  const book = await inspectOriginal(root, key);
  const db = getSupabaseAdmin();
  const bucket = await db.storage.getBucket(PUBLIC_BUCKET);
  if (bucket.error || bucket.data?.public !== true) throw new Error('Public publication storage is unavailable.');
  const token = randomUUID();
  const slug = ORIGINAL_SLUGS[key];
  const doc = originalDocument(book, assetsFor(book), Date.now());
  const claim = await claimReviewedEdition(
    db,
    {
      p_key: key,
      p_slug: slug,
      p_digest: book.digest,
      p_asset_key: newAssetKey(),
      p_token: token
    },
    book,
    doc,
    () => reviewOriginal(book, doc)
  );
  if (
    claim.error ||
    !claim.data ||
    !['staging', 'checked', 'live'].includes(claim.data.status) ||
    !/^[a-zA-Z0-9]{22}$/.test(claim.data.assetKey)
  ) {
    throw new Error('Editorial publication is busy, withdrawn, or its source changed.');
  }
  const assetKey = String(claim.data.assetKey);
  const plan = planSnapshot(doc, {
    assetKey,
    pageIds: doc.pages.map((p) => p.id),
    includeCover: true,
    languages: ['en'],
    defaultLang: 'en',
    rating: book.metadata.rating
  });
  const publicationTime = claim.data.status === 'live' ? Date.parse(claim.data.publishedAt) : Date.now();
  if (!Number.isFinite(publicationTime)) throw new Error('Invalid editorial publication date.');
  const snapshot = buildSnapshot(doc, { ...plan, publicationId: slug, publishedAt: publicationTime });
  const assertLive = async () => {
    const response = await db.rpc('comic_originals_public_payload', { p_slug: slug });
    const payload = response.data;
    // Postgres JSONB may reorder object properties. Compare the exact public reading copy,
    // including accessible descriptions, transcripts, all sizes and the unique public book ID.
    if (
      response.error ||
      payload?.publication?.assetKey !== assetKey ||
      !isDeepStrictEqual(payload?.doc, JSON.parse(JSON.stringify(snapshot)))
    ) {
      throw new Error('The full live Studio Original could not be verified.');
    }
  };
  const storage = db.storage.from(PUBLIC_BUCKET);
  // Immutable public objects: never overwritten, and every byte read back before it counts.
  const put = async (path: string, bytes: Buffer, mime: string) => {
    if (!path.startsWith('pub/' + assetKey + '/')) throw new Error('Unexpected editorial destination.');
    const result = await storage.upload(path, bytes, { contentType: mime, cacheControl: '300', upsert: false });
    if (result.error && !/already exists|duplicate/i.test(result.error.message) && String(result.error.statusCode) !== '409')
      throw new Error('Editorial artwork upload failed.');
    const reread = await storage.download(path);
    if (reread.error || !reread.data || sha256(Buffer.from(await reread.data.arrayBuffer())) !== sha256(bytes))
      throw new Error('Editorial artwork checksum mismatch.');
  };
  const renderOg = async () =>
    renderOgCard({
      title: book.metadata.title,
      subtitle: book.metadata.summary,
      kindLabel: kindLabelOf(snapshot.format.kind),
      pageCount: snapshot.pages.length,
      lang: 'en',
      languagesLabel: 'English',
      coverBuf: await verifiedBytes(book.images[0]),
      fallbackPageBuf: null,
      showMark: true,
      rating: book.metadata.rating
    });

  /**
   * A live edition whose source is unchanged: put back every public file its live snapshot and card name that storage
   * no longer has, from the same verified bundle bytes. No review, no lease, and the row (snapshot, card, publication
   * date, slug) is never written.
   */
  const restoreMissing = async (): Promise<number> => {
    const live = await db
      .from('studio_original_editions')
      .select('asset_key,status,snapshot,card,cover_path')
      .eq('book_key', key)
      .maybeSingle();
    const row = live.data as { asset_key?: unknown; status?: unknown; snapshot?: unknown; card?: unknown; cover_path?: unknown } | null;
    if (live.error || !row || row.status !== 'live' || row.asset_key !== assetKey || !row.snapshot || typeof row.snapshot !== 'object') {
      throw new Error('The full live Studio Original could not be verified.');
    }
    // What this bundle can make, at the exact paths the publisher gives this edition's images (same key, same source).
    const makers = new Map<string, () => Promise<{ bytes: Buffer; mime: string }>>();
    for (const [i, image] of book.images.entries()) {
      const target = i ? snapshot.pages[i - 1]?.render.asset : snapshot.cover.render.asset;
      if (!target) throw new Error('Incomplete editorial snapshot.');
      makers.set(target.path, async () => ({ bytes: await verifiedBytes(image), mime: 'image/webp' }));
      for (const variant of target.variants || []) {
        makers.set(variant.path, async () => ({ bytes: await variantBytes(await verifiedBytes(image), variant.w), mime: 'image/webp' }));
      }
    }
    const ogCards = ogPathsOf(row.card);
    for (const [path, lang] of ogCards) {
      // The card's own path is kept: re-rendered bytes are stored where the card already points.
      if (lang === 'en' && OG_PATH_RE.test(path) && path.startsWith('pub/' + assetKey + '/og-en-')) {
        makers.set(path, async () => ({ bytes: (await renderOg()).jpeg, mime: 'image/jpeg' }));
      }
    }
    let named: Set<string>;
    try {
      named = new Set([...snapshotPaths(row.snapshot as ComicDoc), ...ogCards.keys()]);
    } catch {
      throw new Error('The full live Studio Original could not be verified.');
    }
    if (typeof row.cover_path === 'string') named.add(row.cover_path);
    // Every file the live edition names must be one the bundle can make; otherwise write nothing.
    if ([...named].some((path) => !makers.has(path))) throw new Error('Editorial artwork cannot be restored from the bundle.');
    const missing = new Set<string>();
    await eachLimited([...named], 4, async (path) => {
      let present: boolean;
      try {
        present = (await storage.exists(path)).data === true;
      } catch {
        throw new Error('Editorial artwork could not be checked.');
      }
      if (!present) missing.add(path);
    });
    for (const path of [...named].filter((p) => missing.has(p))) {
      const file = await makers.get(path)!();
      await put(path, file.bytes, file.mime);
    }
    logger.info('studio_original_restore_checked', { slug, files: named.size, restored: missing.size });
    return missing.size;
  };

  if (claim.data.status === 'live') {
    const restored = await restoreMissing();
    await assertLive();
    return { slug, restored };
  }
  const ownedUpdate = async (values: Record<string, unknown>) => {
    const { data, error } = await db
      .from('studio_original_editions')
      .update(values)
      .eq('book_key', key)
      .eq('source_digest', book.digest)
      .eq('lease_token', token)
      .in('status', ['staging', 'checked'])
      .gt('lease_until', new Date().toISOString())
      .select('book_key')
      .maybeSingle();
    if (error || !data) throw new Error('Editorial publication lease or review state changed.');
  };
  try {
    if (claim.data.status !== 'checked') {
      const gate = await reviewOriginal(book, doc);
      const verified = gate.status === 'cleared';
      await ownedUpdate({
        status: verified ? 'checked' : gate.status === 'blocked' ? 'blocked' : 'staging',
        moderation_status: gate.status,
        review_report: gate.report,
        moderation_usd: Number(claim.data.moderationUsd ?? 0) + gate.costUsd,
        rating: gate.rating,
        checked_digest: verified ? book.digest : null,
        gate_hash: gate.checkedHash,
        checked_at: new Date().toISOString()
      });
      if (!verified) throw new Error('The complete original did not clear the publication checks.');
    }
    for (const [i, image] of book.images.entries()) {
      const bytes = await verifiedBytes(image);
      const target = i ? snapshot.pages[i - 1].render.asset : snapshot.cover.render.asset;
      if (!target) throw new Error('Incomplete editorial snapshot.');
      await put(target.path, bytes, 'image/webp');
      for (const variant of target.variants || []) {
        await put(variant.path, await variantBytes(bytes, variant.w), 'image/webp');
      }
    }
    const og = await renderOg();
    const ogFile = ogPath(assetKey, 'en', sha256(og.jpeg).slice(0, 12));
    await put(ogFile, og.jpeg, 'image/jpeg');
    const card = buildShareCard({
      doc,
      snapshot,
      languages: ['en'],
      publicUrl: publicObjectUrl,
      og: { en: { path: ogFile, w: 1200, h: 630, alt: book.metadata.coverAlt.slice(0, 200) } },
      themeColor: og.themeColor,
      creator: IMPRINT
    });
    const cover = snapshot.cover.render.asset!;
    await ownedUpdate({
      status: 'live',
      snapshot,
      card,
      cover_path: cover.variants?.find((v) => v.w === 1080)?.path ?? cover.path,
      published_at: new Date(publicationTime).toISOString(),
      lease_token: null,
      lease_until: null
    });
    await assertLive();
    return { slug, restored: 0 };
  } finally {
    // On transport failures release only this attempt. A crashed process loses its lease after one hour.
    await db.from('studio_original_editions').update({ lease_token: null, lease_until: null }).eq('book_key', key).eq('lease_token', token);
  }
}
