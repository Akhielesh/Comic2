// The ways into the Page design sheet (LAY-4; docs/features/page-compositions.md § Page designs). The sheet loads on
// demand (components/comicstudio/layout/ stays out of the board's chunk); these are thin:
//
//   • PageDesignRow: "Page design: Studio · Change" in the Style tab and under the Pages tab header.
//   • PageDesignButton: "Page design" beside Layout in the page editor's page actions.
//
// Both say when the words under the art are crowded (a long line or translation set the band's type at its floor and
// ran the band past the design's room): the row names the pages and languages, the editor's button the page being
// edited, where its lines can be shortened. Picking a design with more room is the sheet the same control opens. Free.
//
// Offered for a comic that can wear a design (not handmade, not a webtoon) when composed pages are on for this person,
// or when the comic already wears one (so it can always be changed or taken off). Older comics read exactly as before.

import React, { Suspense, useRef, useState } from 'react';
import { BookOpen, TriangleAlert } from 'lucide-react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { designable, designEntry, designOf } from '../../../shared/comic/composition/designs';
import { composedPagesOn } from '../../../shared/comic/composition/family';
import { languageSpec } from '../../../shared/comic/languages';
import { cn } from '../../../lib/utils';
import { MUTED, TONE_TEXT } from '../../chat/studioDesign';
import type { StudioController } from '../types';
import { useCrowdedBands, type CrowdedBand } from './PagePlate';
import { GhostButton } from './ui';

const PageDesignSheet = React.lazy(() => import('../layout/PageDesignSheet'));

/** Whether this comic's pages can take a design here. */
export const pageDesignOffered = (doc: ComicDoc | null | undefined, caps: StudioController['caps'] | undefined): boolean =>
  !!doc && designable(doc) && (composedPagesOn(caps) || !!doc.pageDesign);

/** The design's name for the row ("Classic" when the pages are as drawn). */
export const pageDesignWords = (doc: ComicDoc): string => (designOf(doc) ?? designEntry('classic')).label;

const pagesWords = (ns: readonly number[]): string =>
  ns.length === 1 ? `page ${ns[0]}` : `pages ${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`;

/**
 * Where the words under the art are crowded, in words: the comic's own pages first, then each edition's by name. For
 * the page being edited (`thisPage`), the languages it is crowded in.
 */
export const crowdedNote = (doc: ComicDoc, list: readonly CrowdedBand[], opts: { thisPage?: boolean } = {}): string => {
  if (!list.length) return '';
  const own = doc.format?.language || 'en';
  const byLang = new Map<string, number[]>();
  for (const c of list) {
    const ns = byLang.get(c.lang) ?? [];
    ns.push(c.n);
    byLang.set(c.lang, ns);
  }
  const name = (lang: string) => languageSpec(lang)?.english ?? lang;
  const tail = ', so they are set smaller to fit. Shorten them, or pick a design with more room (free).';
  if (opts.thisPage) {
    const langs = [...byLang.keys()];
    const inWhat = langs.length === 1 && langs[0] === own ? '' : ` in ${langs.map(name).join(' and ')}`;
    return `The words under the art on this page are crowded${inWhat}${tail}`;
  }
  const where = [...byLang].map(([lang, ns]) => {
    const pages = pagesWords([...new Set(ns)].sort((a, b) => a - b));
    return lang === own ? pages : `${pages} in ${name(lang)}`;
  });
  return `The words under the art are crowded on ${where.join('; ')}${tail}`;
};

const useSheet = (openFirst = false) => {
  const [open, setOpen] = useState(openFirst);
  const anchor = useRef<HTMLSpanElement>(null);
  return { open, setOpen, anchor };
};

export const PageDesignRow: React.FC<{ studio: StudioController; doc: ComicDoc; className?: string; /** Open the sheet on mount (the QA scene). */ defaultOpen?: boolean }> = ({
  studio,
  doc,
  className,
  defaultOpen
}) => {
  const { open, setOpen, anchor } = useSheet(defaultOpen);
  const offered = pageDesignOffered(doc, studio.caps);
  const crowded = useCrowdedBands(offered ? doc : null);
  if (!offered) return null;
  const note = crowdedNote(doc, crowded);
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]', className)} data-testid="page-design-row">
      <span className={MUTED}>
        Page design: <span className="text-[var(--ds-ink)]">{pageDesignWords(doc)}</span>
      </span>
      <span ref={anchor}>
        <GhostButton size="xs" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} aria-label="Change the page design" data-testid="page-design-change">
          Change
        </GhostButton>
      </span>
      {note && (
        <p className={cn('m-0 flex w-full min-w-0 items-start gap-1 text-[12px] leading-snug', TONE_TEXT.warning)} data-testid="page-design-crowded">
          <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
          <span className="min-w-0 [overflow-wrap:anywhere]">{note}</span>
        </p>
      )}
      {open && (
        <Suspense fallback={null}>
          <PageDesignSheet open onClose={() => setOpen(false)} anchorRef={anchor} studio={studio} />
        </Suspense>
      )}
    </div>
  );
};

export const PageDesignButton: React.FC<{ studio: StudioController; doc: ComicDoc; /** The page being edited: its crowded words are named. */ pageId?: string; className?: string }> = ({
  studio,
  doc,
  pageId,
  className
}) => {
  const { open, setOpen, anchor } = useSheet();
  const offered = pageDesignOffered(doc, studio.caps);
  const crowded = useCrowdedBands(offered && pageId ? doc : null, pageId);
  if (!offered) return null;
  const note = crowdedNote(doc, crowded, { thisPage: true });
  return (
    <>
      <span ref={anchor} className={cn('inline-flex min-w-0', className)}>
        <GhostButton
          size="sm"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-description={note || undefined}
          title={note || undefined}
          onClick={() => setOpen(true)}
          className="min-w-0"
          data-testid="editor-page-design"
          data-crowded={note ? 'true' : undefined}
        >
          {note ? <TriangleAlert className={cn('h-3.5 w-3.5 shrink-0', TONE_TEXT.warning)} aria-hidden /> : <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden />}{' '}
          <span className="truncate">{note ? 'Page design · crowded words' : 'Page design'}</span>
        </GhostButton>
      </span>
      {open && (
        <Suspense fallback={null}>
          <PageDesignSheet open onClose={() => setOpen(false)} anchorRef={anchor} studio={studio} />
        </Suspense>
      )}
    </>
  );
};
