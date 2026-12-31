// The sources under an answer: one quiet line that says how many and who, and opens into the list. The pages the answer
// links to come first, apart from the ones that were only found along the way: found is not the same as used.
import React, { useId, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ChatCitation } from '../../apiTypes';
import { canonicalUrl, linkedPages } from '../../shared/citations';
import { cn } from '../../lib/utils';
import { Collapse } from '../ds/Collapse';
import { SourceCard } from './SourceCard';
import { SourceLink, TileStack } from './SourceLink';
import { siteOf } from './sourceText';
import { CLIP_TEXT, DENSITY, FOCUS_RING, INK, MUTED, RADIUS_CONTROL, WRAP_TEXT } from './studioDesign';

/** What a group shows before "Show all": a long search should not push the next turn off the screen. */
const FEW = 8;

const Group: React.FC<{ title?: string; sources: readonly ChatCitation[] }> = ({ title, sources }) => {
  const [all, setAll] = useState(false);
  const shown = all ? sources : sources.slice(0, FEW);
  return (
    <section aria-label={title}>
      {title ? <h4 className={cn('m-0 px-2.5 pt-2 text-[length:var(--ds-text-sm)] font-medium leading-5', MUTED)}>{title}</h4> : null}
      <ul className="m-0 grid list-none gap-x-2 p-0 [@container(min-width:36rem)]:grid-cols-2">
        {shown.map((s) => <SourceCard key={s.url} source={s} />)}
      </ul>
      {shown.length < sources.length ? (
        <button type="button" onClick={() => setAll(true)} className={cn('mx-2.5 mb-1 inline-flex min-h-7 items-center text-[length:var(--ds-text-sm)] font-medium underline underline-offset-4', INK, RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING)}>
          Show all {sources.length}
        </button>
      ) : null}
    </section>
  );
};

export const SourcesRow: React.FC<{ citations?: readonly ChatCitation[]; answer?: string; className?: string }> = ({ citations, answer = '', className }) => {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const { used, found, sites } = useMemo(() => {
    const linked = linkedPages(answer);
    const isUsed = (c: ChatCitation): boolean => c.n !== undefined || linked.has(canonicalUrl(c.url));
    const all = citations ?? [];
    const first = all.filter(isUsed).sort((a, b) => (a.n ?? Infinity) - (b.n ?? Infinity) || 0);
    const rest = all.filter((c) => !isUsed(c));
    return { used: first, found: rest, sites: [...new Set([...first, ...rest].map(siteOf))] };
  }, [citations, answer]);
  const count = used.length + found.length;
  if (!count) return null;
  const line = cn('text-[length:var(--ds-text-sm)] leading-5', MUTED);
  if (count === 1) {
    const [only] = used.length ? used : found;
    const site = siteOf(only);
    return (
      <p data-sources-row="" className={cn('m-0 mt-2 flex items-start gap-2 py-1.5', line, WRAP_TEXT, className)}>
        <span className="mt-0.5 inline-flex"><TileStack sites={[site]} /></span>
        <span className={WRAP_TEXT}>
          Source: <SourceLink source={only} className={cn('font-medium', INK)}>{only.title?.trim() || site}</SourceLink>{only.title && only.title.trim() !== site ? `, ${site}` : null}
        </span>
      </p>
    );
  }
  return (
    <div data-sources-row="" className={cn('mt-2 w-full min-w-0 [container-type:inline-size]', className)}>
      <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((v) => !v)} className={cn('-mx-1.5 flex min-h-8 min-w-0 max-w-[calc(100%+0.75rem)] items-center gap-2 px-1.5 text-left hover:text-[var(--ds-ink)]', line, RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING)}>
        <TileStack sites={sites} max={4} />
        <span className={cn('shrink-0 font-medium tabular-nums', INK)}>{count} sources</span>
        {/* On a narrow page the marks say who; names cut in the middle would not. */}
        <span className={cn(CLIP_TEXT, 'hidden [@container(min-width:30rem)]:block')}>{sites.join(', ')}</span>
        <ChevronDown aria-hidden className={cn('size-4 shrink-0 transition-transform duration-[var(--ds-motion-fast)] ease-[var(--ds-ease)] motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      <Collapse open={open} id={listId} className="-mx-2.5">
        {used.length && found.length ? (
          <>
            <Group title="In the answer" sources={used} />
            <Group title="Also found" sources={found} />
          </>
        ) : <Group sources={used.length ? used : found} />}
      </Collapse>
    </div>
  );
};
