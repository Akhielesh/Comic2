// The owner's own comic, ready to read (GET /api/comic/projects/:id/reading; routes/comicReading.ts). Pure: no I/O.
//
// The shape is the public snapshot's, made by the same planSnapshot and buildSnapshot, so a reader that can open a
// published comic can open this one, and whatever the snapshot leaves out stays out here too. They run on a derived copy
// (new objects; the live doc is never changed) that differs from a publication where an owner's reading does:
//
//   - every page with a picture is there, also one that is being redrawn or whose redraw failed, under the studio's own
//     page number (gaps are normal), and every edition, drafts included;
//   - a page whose picture the owner may not be served keeps its place, without its words, picture or recordings;
//   - a handmade book shows the family's own cover, not the one made for readers;
//   - Extras, creator's notes and the link card are not part of it.
//
// Names look like a publication's (`pub/<key>/page-<hash>.webp`) but nothing is stored under them: a name only says which
// link of the answer opens the picture. It changes exactly when the picture does.

import crypto from 'node:crypto';
import { artModeOf, pageSourcePaths, type ComicDoc, type Page, type RenderState } from '../../../../shared/comic/doc.js';
import { castPlateMembers } from '../../../../shared/comic/finish.js';
import { theirPagesOf } from '../../../../shared/comic/handmade/draw.js';
import { buildSource } from '../../../../shared/comic/handmade/source.js';
import { shownAssetOf } from '../../../../shared/comic/handmade/book.js';
import { stableStringify } from '../../../../shared/comic/hash.js';
import { i18nOf } from '../../../../shared/comic/i18n.js';
import { sameLanguage } from '../../../../shared/comic/languages.js';
import { blockedAssetPaths } from '../ownerAssetVisibility.js';
import { pubPath } from '../storagePaths.js';
import type { SnapshotPlan } from './index.js';
import { buildSnapshot, cleanText, localizedText, planSnapshot, sha12, snapshotPaths } from './snapshot.js';

/** The most pages one answer carries; a longer comic is cut to the first ones and says so (`webOnly`). */
export const OWN_READING_MAX_PAGES = 500;
const MAX_AUDIO_PARAM = 20;

export interface OwnReadingComic {
  id: string;
  title: string;
  /** The logline, or '' (never a sentence made up for a share card). */
  description: string;
  aspect: ComicDoc['format']['pageAspect'];
  /** Planned pages. */
  pageCount: number;
  /** Pages with a picture to show now. */
  drawnPages: number;
  /** The comic's own language first, then every edition, drafts included. */
  languages: string[];
  defaultLang: string;
  /** This answer cannot carry something the owner's web reader shows, so only that reader has the whole comic. */
  webOnly: boolean;
}

/** The answer without its links. */
export interface OwnReadingAnswer {
  v: 1;
  version: string;
  comic: OwnReadingComic;
  doc: ComicDoc;
}

export interface OwnReading {
  answer: OwnReadingAnswer;
  /** Name in `doc` → the live path to sign for it: every picture `doc` names, and the recordings of the asked edition. */
  livePathOf: Record<string, string>;
}

/** 22 characters, stable for one comic, so an unchanged picture keeps its name from one answer to the next. */
const assetKeyOf = (projectId: string): string => `own${crypto.createHash('sha256').update(`own-reading|${projectId}`).digest('hex').slice(0, 19)}`;

const withheldRender = (): RenderState => ({ status: 'none', history: [], withheld: 'safety' });

/** A withheld page's place in the book: its number and nothing of what was on it. */
const withheldPage = (page: Page): Page => ({ id: String(page.id), n: page.n, summary: '', layout: '', panels: [], balloons: [], render: withheldRender() });

/**
 * The editions the owner can read, the comic's own language first. Their order is the one a stored doc has (jsonb: shorter
 * keys first, then by character), so a doc still in memory gives the same list, and the same version, as after a reload.
 */
const languagesOf = (doc: ComicDoc, source: string): string[] => [
  source,
  ...Object.keys(i18nOf(doc).editions)
    .filter((lang) => !sameLanguage(lang, source))
    .sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
];

/**
 * Whether the owner's web reader offers "Their page" on one of these pages: the photographed page a handmade book's words
 * came from (client theirPages.ts has the same rule). The snapshot has no place for those photographs. The child's own
 * paper needs nothing here: the studio puts it into the page's picture when it draws it.
 */
const showsTheirPages = (doc: ComicDoc, pages: readonly Page[], blocked: ReadonlySet<string>): boolean => {
  if (!doc.handmade) return false;
  const source = buildSource(doc.handmade);
  return pages.some((page) => theirPagesOf(doc.handmade, source, page).some((photo) => {
    const path = shownAssetOf(photo)?.path;
    return !!path && !blocked.has(path);
  }));
};

/**
 * The plan of a publication, with the pictures an owner sees and a publication may not carry (an uploaded or not yet
 * checked picture in a frame, a cast member's own drawing), and without any the owner may not be served.
 */
const planOwnReading = (doc: ComicDoc, pages: readonly Page[], opts: { assetKey: string; languages: string[]; blocked: ReadonlySet<string> }): SnapshotPlan => {
  const { assetKey, languages, blocked } = opts;
  const plan = planSnapshot(doc, { assetKey, pageIds: pages.map((p) => p.id), includeCover: true, languages, castAudio: true });
  const paths = { ...plan.paths };
  for (const page of pages) for (const path of pageSourcePaths(page, { printOnly: true })) paths[path] ??= pubPath(assetKey, 'page', sha12(path));
  for (const path of Object.keys(paths)) if (blocked.has(path)) delete paths[path];
  const { castCrops: _published, ...rest } = plan;
  if (!doc.book?.castPage) return { ...rest, paths };
  // A publication has a cut copy of each figure. Nothing is written for a reading, so the name opens the whole sheet, with
  // the sheet's own size: castCropBox (shared/comic/finish.ts) finds the figure in it, as in the owner's web reader.
  const castCrops = Object.fromEntries(
    castPlateMembers(doc)
      .filter((m) => !blocked.has(m.asset.path))
      .map((m) => [m.id, { src: m.asset.path, dst: pubPath(assetKey, 'cast', sha12(m.asset.path)), box: { ...m.crop }, w: m.asset.w, h: m.asset.h }])
  );
  return { ...rest, paths, castCrops };
};

/** What has to be signed: every picture the built doc names, and the recordings of the one edition asked for. */
const pathsToSign = (doc: ComicDoc, plan: SnapshotPlan, audioLang: string | undefined): Record<string, string> => {
  const live = new Map(Object.entries(plan.paths).map(([path, name]) => [name, path] as const));
  for (const crop of Object.values(plan.castCrops ?? {})) live.set(crop.dst, crop.src);
  const { castAudio: _recordings, ...pictures } = doc;
  const out: Record<string, string> = {};
  for (const name of snapshotPaths(pictures)) {
    const path = live.get(name);
    if (path) out[name] = path;
  }
  if (audioLang && audioLang.length <= MAX_AUDIO_PARAM) {
    const recorded = Object.keys(plan.audio ?? {});
    const edition = recorded.find((lang) => lang === audioLang) ?? recorded.find((lang) => sameLanguage(lang, audioLang));
    if (edition) for (const clip of Object.values(plan.audio![edition])) out[clip.dst] = clip.src;
  }
  return out;
};

/** The owner's comic as a reader opens it. `audioLang`: also the recordings of that edition are to be signed. */
export function buildOwnReading(doc: ComicDoc, projectId: string, audioLang?: string): OwnReading {
  const source = doc.format?.language || 'en';
  const languages = languagesOf(doc, source);
  const blocked = blockedAssetPaths(doc);
  const isWithheld = (render: RenderState | undefined): boolean => !!render && (!!render.withheld || (!!render.asset?.path && blocked.has(render.asset.path)));
  const hasPicture = (render: RenderState | undefined): boolean => !!render?.asset?.path && !isWithheld(render);

  const ordered = [...(doc.pages || [])].sort((a, b) => a.n - b.n);
  const readable = ordered.filter((p) => isWithheld(p.render) || hasPicture(p.render));
  const inAnswer = readable.slice(0, OWN_READING_MAX_PAGES).filter((p) => p.n <= OWN_READING_MAX_PAGES);
  const shown = inAnswer.filter((p) => hasPicture(p.render));
  // Shown by the web reader from its frames' own pictures alone. The snapshot's page is built around a drawing.
  const framesOnly = ordered.some((p) => !isWithheld(p.render) && !hasPicture(p.render) && artModeOf(p) === 'panels');

  // Withheld and undrawn pages stay in the derived doc, not in the plan: which recordings are current depends on the
  // whole script. The page design goes with `handmade`: such a book keeps its own pages and wears none.
  const { handmade, pageDesign, release: _release, ...kept } = doc;
  const asDrawn = <T extends { render: RenderState }>(target: T): T => (hasPicture(target.render) ? { ...target, render: { ...target.render, status: 'ready' as const } } : target);
  const coverWithheld = isWithheld(doc.cover?.render);
  const derived: ComicDoc = {
    ...kept,
    ...(pageDesign && !handmade ? { pageDesign } : {}),
    pages: ordered.map(asDrawn),
    cover: coverWithheld ? { ...doc.cover, render: withheldRender() } : asDrawn(doc.cover)
  };

  const plan = planOwnReading(derived, shown, { assetKey: assetKeyOf(projectId), languages, blocked });
  const built = buildSnapshot(derived, plan);
  const builtById = new Map(built.pages.map((p) => [p.id, p] as const));
  const sent = new Set(inAnswer);
  // A chapter that opens on a page without a picture here opens on the next page that has one: a reader names the chapter
  // it is in from the pages it was given.
  let opened = '';
  const pages = ordered.flatMap((page): Page[] => {
    if (typeof page.chapterTitle === 'string' && page.chapterTitle.trim()) opened = page.chapterTitle;
    if (!sent.has(page)) return [];
    if (isWithheld(page.render)) return [withheldPage(page)];
    const drawn = builtById.get(String(page.id));
    if (!drawn) return [];
    const chapterTitle = opened;
    opened = '';
    return [{ ...drawn, n: page.n, ...(chapterTitle ? { chapterTitle } : {}) }];
  });
  const answerDoc: ComicDoc = {
    ...built,
    format: { ...built.format, pageCount: pages.length },
    pages,
    ...(coverWithheld ? { cover: { ...built.cover, render: withheldRender() } } : {})
  };

  const comic: OwnReadingComic = {
    id: projectId,
    title: localizedText(doc, source, 0).title,
    description: cleanText(doc.brief?.logline, 200),
    aspect: doc.format.pageAspect,
    pageCount: (doc.pages || []).length,
    drawnPages: ordered.filter((p) => hasPicture(p.render)).length,
    languages,
    defaultLang: source,
    webOnly: inAnswer.length < readable.length || framesOnly || showsTheirPages(doc, inAnswer, blocked)
  };
  // Keys sorted at every depth (hash.ts): a stored doc has its keys in another order than the same doc in memory.
  const version = crypto.createHash('sha256').update(stableStringify([comic, answerDoc])).digest('hex').slice(0, 16);
  return { answer: { v: 1, version, comic, doc: answerDoc }, livePathOf: pathsToSign(answerDoc, plan, audioLang) };
}
