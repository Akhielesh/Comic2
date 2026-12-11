// Print & keep from the studio (PUB-4): the owner's PrintKeepSheet. The owner's own doc and signed images (the real
// cover); "Who is it for?" writes the book's dedication (the same field fn-premiere writes); the print choices are kept
// with the comic (release.print, free, with Undo); the QR cards open the Family link when the comic has one.

import React, { useMemo } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { canServeToOwner } from '../../../shared/comic/safety';
import { pagePrintFacts } from '../../../shared/comic/release/preflight';
import { bookPrintFacts } from '../export/printSources';
import type { StudioController } from '../types';
import { PrintKeepSheet, type PrintTile } from './PrintKeepSheet';
import { ownerPrintRun } from './printRun';

export interface OwnerPrintKeepProps {
  studio: StudioController;
  doc: ComicDoc;
  open: boolean;
  onClose(): void;
  kids?: boolean;
  /** The comic's live link (a Family link when shared by link). */
  link?: string;
  initial?: PrintTile;
  /** No link yet: open the Share sheet. */
  onShareFirst?(): void;
}

export const OwnerPrintKeep: React.FC<OwnerPrintKeepProps> = ({ studio, doc, open, onClose, kids, link, initial, onShareFirst }) => {
  const urlFor = studio.urlFor;
  const cover = doc.cover?.render?.asset;
  const coverUrl = cover && canServeToOwner(cover) ? urlFor(cover, { width: 720 }) : undefined;
  // The previewed page is the first one the preflight reads (drawn, ready or stale) that the owner may see, shown in its
  // printed shape (on its page-design paper when it has one), so the preview is what prints.
  const first = [...doc.pages]
    .sort((a, b) => a.n - b.n)
    .find((p) => p.render?.asset?.path && (p.render.status === 'ready' || p.render.status === 'stale') && canServeToOwner(p.render.asset));
  const facts = useMemo(() => (open ? bookPrintFacts(doc) : []), [open, doc]);
  const previewPage = useMemo(() => {
    if (!open) return undefined;
    if (first) return pagePrintFacts(doc, first) ?? undefined;
    return cover?.w && cover.h ? { aspect: cover.w / cover.h } : undefined;
  }, [open, doc, first, cover]);
  const run = useMemo(() => ownerPrintRun(doc, (a, o) => (a && typeof a === 'object' && !canServeToOwner(a) ? undefined : urlFor(a, o)), { link, coverUrl }), [doc, urlFor, link, coverUrl]);
  if (!open) return null;
  return (
    <PrintKeepSheet
      open={open}
      onClose={onClose}
      mode="owner"
      title={doc.cover?.title || doc.brief?.title || 'Untitled comic'}
      kids={kids}
      handmade={!!doc.handmade}
      facts={facts}
      previewUrl={first?.render.asset ? urlFor(first.render.asset, { width: 720 }) : coverUrl}
      previewPage={previewPage}
      link={link}
      dedication={doc.reader?.dedication}
      remembered={doc.release?.print}
      initial={initial}
      run={run}
      onRemember={(print) => void studio.patch([{ op: 'release_print', print }], { label: 'Change the print choices', coalesce: 'release-print' })}
      onDedication={(text) => void studio.patch([{ op: 'reader', patch: { dedication: text } }], { label: 'Change who it’s for' })}
      onShareFirst={onShareFirst}
    />
  );
};

export default OwnerPrintKeep;
