// Gallery demo (Settings → Gallery → Comic Studio) for "In your book" (docs/features/comic-studio-v4.md § A book with
// all its parts): the row with its Change button opening the parts panel, before and after the pages are written, as a
// phone's sheet and a desktop's popover, and a child's panel. Synthetic only: each demo holds its own invented comic, a
// switch changes that comic alone, nothing reaches a server and nothing is spent.

import React, { useState } from 'react';
import { BOOK_AUTO_PARTS, createEmptyDoc, type ComicDoc, type Page } from '../../../shared/comic/doc';
import { applyOps } from '../../../shared/comic/ops';
import type { FormFactor } from '../mobile/formFactor';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { BookPartsPanel, BookPartsRow } from './BookParts';
import { PicturePicker } from './PicturePicker';

const PHONE_320 = formFactorFor({ w: 320, h: 640, coarse: true });
const DESKTOP = formFactorFor({ w: 1440, h: 900 });

const page = (n: number, action: string, line: string): Page => ({
  id: `pg_${n}`,
  n,
  summary: action,
  layout: '',
  panels: [{ id: `pn_${n}`, n: 1, size: 'large', shot: 'wide', action, castIds: [], lines: [{ id: `ln_${n}`, kind: 'speech', text: line }] }],
  render: { status: 'none', history: [] },
  balloons: []
});

const demoDoc = (written: boolean): ComicDoc => {
  const doc = createEmptyDoc('demo_parts', 'The Moonlight Bakery', Date.UTC(2027, 2, 9));
  return {
    ...doc,
    brief: { ...doc.brief, logline: 'Every loaf Pim bakes at midnight grants one small wish.' },
    format: { ...doc.format, pageCount: 6 },
    book: { titlePage: false, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, pageNumbers: true, auto: [...BOOK_AUTO_PARTS] },
    pages: written
      ? [
          page(1, 'Pim lights the oven at midnight.', 'One more batch.'),
          page(2, 'A loaf hums on the shelf.', 'Did you just sing?'),
          page(3, 'The whole street smells the bread.', 'What is that?'),
          page(4, 'The queue goes round the corner.', 'One each, please!'),
          page(5, 'The last loaf is very small.', 'This one is mine.'),
          page(6, 'Pim closes the shop and smiles.', 'Goodnight, oven.')
        ]
      : []
  };
};

const Demo: React.FC<{ ff: FormFactor; written: boolean; young?: boolean }> = ({ ff, written, young }) => {
  const [doc, setDoc] = useState(() => demoDoc(written));
  const [open, setOpen] = useState(false);
  return (
    <FormFactorProvider value={ff}>
      <div className="rounded-xl border border-[var(--ds-hairline)] p-3">
        <PicturePicker title="In your book" wide open={open} onOpenChange={setOpen} trigger={(p) => <BookPartsRow doc={doc} {...p} />}>
          <BookPartsPanel doc={doc} young={young} commit={(patch) => setDoc((d) => applyOps(d, [{ op: 'book', patch }]))} />
        </PicturePicker>
      </div>
    </FormFactorProvider>
  );
};

const Caption: React.FC<{ children: React.ReactNode }> = ({ children }) => <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">{children}</figcaption>;

export function BookPartsGallery() {
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-slot="book-parts-gallery">
      <figure className="m-0 space-y-1.5">
        <Caption>In your book · a phone at 320, the pages not written yet (Change opens a sheet)</Caption>
        <div className="max-w-[320px]">
          <Demo ff={PHONE_320} written={false} />
        </div>
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>In your book · a desktop, the pages written (Change opens a popover; tap a page to read it)</Caption>
        <Demo ff={DESKTOP} written />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>In your book · a child’s panel (a first name or a pen name)</Caption>
        <Demo ff={DESKTOP} written young />
      </figure>
    </div>
  );
}

export default BookPartsGallery;
