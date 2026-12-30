// The book a start asked for (docs/features/simple-creation.md § Make my comic): New comic's chips travel as the lines
// under the idea ("Format: 8-page manga.", "Feel: Funny.", "Look: Retro pop.", a Library book's own Layout, Page shape and
// Design lines), and this sets the new comic up from them, free, so a chip is what the comic becomes. What the words ask
// for themselves counts the same way, below a line. A kids book keeps its own shape, lettering and calm layouts
// (bookShape.ts, kidsFamiliesFor), whichever line says otherwise. Pure: simpleStart.ts commits the ops on its one receipt.

import { applyShapeOps, type BookShape } from '../../../shared/comic/bookShape.js';
import type { StudioCaps } from '../../../shared/comic/capabilities.js';
import { layoutAudienceOf } from '../../../shared/comic/composition/audience.js';
import { familyAllowed } from '../../../shared/comic/composition/change.js';
import { designPickOps } from '../../../shared/comic/composition/designPick.js';
import { designable } from '../../../shared/comic/composition/designs.js';
import { draftDesignOf, draftLayoutOf } from '../../../shared/comic/composition/draftLines.js';
import { composedLayoutsOn, composedPagesOn, defaultLayoutFormat, hasStartingFamily } from '../../../shared/comic/composition/family.js';
import { ORIGINAL_DESIGNS, isLibraryDesign } from '../../../shared/comic/composition/originalDesigns.js';
import type { ComicDoc, Format } from '../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../shared/comic/ops.js';
import { startFeel, startKind, type StartRead } from '../../../shared/comic/startLines.js';
import { getStylePreset } from '../../../shared/comic/stylePresets.js';
import { presetStyleOps } from './actions/library.js';

/** The page a kind is drawn on: a Library line's own shape, else the kind's. */
const pageOf = (read: StartRead, kind: Format['kind']): Partial<Format> => {
  const k = startKind(kind);
  const own = read.picked.kind === kind;
  const landscape = own && (kind === 'comic' || kind === 'manga') ? read.picked.landscape : undefined;
  const rtl = own && read.picked.rtl !== undefined ? read.picked.rtl : !!k.rtl;
  return { kind, pageAspect: landscape ? '3:2' : k.aspect, readingDirection: rtl ? 'rtl' : 'ltr' };
};

/**
 * The format, the feel and the page design the start chose, as ops for a comic nothing was set up on yet. `shape` is the
 * reader's kids book, or null for a grown-up's.
 */
export const startFormatOps = (doc: ComicDoc, read: StartRead, shape: BookShape | null, caps: StudioCaps | undefined): DocOp[] => {
  const ops: DocOp[] = [];
  const fam = doc.format;
  const kidsKind = shape && read.said.kind !== 'webtoon' && read.said.kind !== 'strip' ? shape.kind : undefined;
  const kind = read.picked.kind ?? kidsKind ?? read.said.kind ?? shape?.kind;
  // The length the form's chip showed: the pick, else what the words ask for (a range's middle and a script's own pages
  // too, within the same limits), else the kids book's own.
  const pages = read.picked.pages ?? read.said.pages ?? shape?.pages;
  const wanted: Partial<Format> = { ...(kind ? pageOf(read, kind) : {}), ...(pages ? { pageCount: pages } : {}) };

  let designId = undefined as ReturnType<typeof draftDesignOf>;
  if (composedLayoutsOn(caps)) {
    const idea = Object.values(read.lines).join('\n');
    const kids = !!shape || layoutAudienceOf(doc, caps);
    const chosen = draftLayoutOf(idea);
    // A book started like an Original keeps room to vary (as directorDraft.ts does).
    Object.assign(wanted, chosen, chosen.layoutFamily ? { layoutVariety: 'varied' as const } : {});
    const bookKind = wanted.kind ?? fam.kind;
    designId = composedPagesOn(caps) ? draftDesignOf(idea) : undefined;
    if (designId && !designable({ handmade: doc.handmade, format: { ...fam, ...wanted } })) designId = undefined;
    const original = designId && isLibraryDesign(designId) ? ORIGINAL_DESIGNS[designId] : undefined;
    if (designId) wanted.lettering = 'overlay';
    if (original) {
      const family = chosen.layoutFamily ?? original.family;
      if (family === original.family) {
        wanted.layoutFamily = family;
        wanted.layoutVariety = kids && original.variety === 'bold' ? 'varied' : original.variety;
      }
      if (!chosen.pageAspect) wanted.pageAspect = original.aspect;
    }
    if (wanted.layoutFamily && !familyAllowed(wanted.layoutFamily, kids, bookKind)) {
      delete wanted.layoutFamily;
      delete wanted.layoutVariety;
    }
    // Another kind (or a kids book) lays out like one: the family the comic was created with follows it. One the person
    // chose stays, unless this reader's books don't have it.
    if (!wanted.layoutFamily && fam.layoutFamily && (kind || shape) && (hasStartingFamily(fam) || !familyAllowed(fam.layoutFamily, kids, bookKind))) Object.assign(wanted, defaultLayoutFormat(bookKind, kids));
  }

  const format = Object.fromEntries(Object.entries(wanted).filter(([k, v]) => v !== undefined && fam[k as keyof Format] !== v)) as Partial<Format>;
  if (Object.keys(format).length) ops.push({ op: 'format', patch: format });
  // The kids book's lettering and its reader, beside whatever format was picked.
  if (shape) ops.push(...applyShapeOps(applyOps(doc, ops), shape).filter((o) => o.op !== 'format'));
  if (designId) ops.push(...designPickOps(applyOps(doc, ops), designId));
  return ops;
};

/** The feel, as the brief's tone, when nobody wrote one. */
export const startFeelOps = (doc: ComicDoc, read: StartRead): DocOp[] => {
  const feel = startFeel(read.picked.feel ?? read.said.feel);
  return feel && !(doc.brief.tone || '').trim() ? [{ op: 'brief', patch: { tone: feel.tone } }] : [];
};

/** The look the start picked: one of the studio's looks, or a look in the line's own words. Empty when it picked none. */
export const startLookOps = (doc: ComicDoc, read: StartRead): { ops: DocOp[]; presetId?: string } => {
  const look = read.picked.look;
  if (!look) return { ops: [] };
  const preset = getStylePreset(look.presetId);
  // Their own pick on the start form: nothing asks about the look again (style.chosen).
  if (preset) return { ops: [...presetStyleOps(doc, preset), { op: 'style', patch: { chosen: true } }], presetId: preset.id };
  const spec = look.spec ?? look.name;
  const ops: DocOp[] = [{ op: 'style', patch: { status: 'drafted', name: look.name, spec, chosen: true } }];
  if (/\bblack[- ]and[- ]white\b/i.test(spec) && doc.format.colorMode !== 'bw') ops.push({ op: 'format', patch: { colorMode: 'bw' } });
  return { ops };
};
