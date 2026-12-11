// Print & keep for readers (PUB-4; owner decision 18): Print at home and the print-ready PDF of a published comic, made
// on the reader's device from the public snapshot only (pub/ images, a published language, the author's download switch,
// a handmade book's masked cover). The public reader opens it from its download menu while downloads are on.

import React, { useMemo } from 'react';
import { pagePrintFacts } from '../../../shared/comic/release/preflight';
import { bookPrintFacts } from '../export/printSources';
import { publicExportUrlFor, type PublicDownloadSource } from '../export/publicDownload';
import { PrintKeepSheet, type PrintTile } from './PrintKeepSheet';
import { readerPrintRun } from './printRun';

export interface ReaderPrintKeepProps {
  src: PublicDownloadSource;
  lang?: string;
  initial?: PrintTile;
  onClose(): void;
}

export const ReaderPrintKeep: React.FC<ReaderPrintKeepProps> = ({ src, lang, initial, onClose }) => {
  const facts = useMemo(() => bookPrintFacts(src.doc), [src.doc]);
  const run = useMemo(() => readerPrintRun(src, lang), [src, lang]);
  const urlFor = publicExportUrlFor(src.urls);
  const first = [...src.doc.pages].sort((a, b) => a.n - b.n).find((p) => p.render?.asset?.path);
  // The preview shows that page in its printed shape (on its page-design paper when it has one).
  const previewPage = useMemo(() => (first ? (pagePrintFacts(src.doc, first) ?? undefined) : undefined), [src.doc, first]);
  return (
    <PrintKeepSheet
      open
      onClose={onClose}
      mode="reader"
      title={src.doc.cover?.title || src.doc.brief?.title || 'Comic'}
      facts={facts}
      previewUrl={urlFor(first?.render.asset)}
      previewPage={previewPage}
      initial={initial}
      run={run}
    />
  );
};

export default ReaderPrintKeep;
