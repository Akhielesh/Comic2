// Under an answer that found free books or papers: what was saved, and one press for what was not. What an answer put in
// the library is known from the items themselves, so the line is there after a reload and on another device too.
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { BookmarkPlus, LibraryBig } from 'lucide-react';
import type { LibraryResource } from '../../../shared/library/types';
import { notKeptWords, sizeWords } from '../../../shared/library/words';
import { sameResource } from '../../../services/library/autoSave';
import { foundIn, saveFound, watchFound, type AnswerWhere } from '../../../services/library/fromAnswer';
import { library } from '../../../services/library/store';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { CLIP_TEXT, FOCUS_RING, INK, MUTED, WRAP_TEXT } from '../studioDesign';
import { useOpenItem } from './useOpenItem';

/** Offers shown at once; the rest wait behind one press. */
const OFFERS = 2;

const Kept: React.FC<{ words: string; items: readonly { id: string; title: string }[]; onOpen: (id: string) => void }> = ({ words, items, onOpen }) => (
  <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
    <span>{words}</span>
    {items.map((d) => (
      <button key={d.id} type="button" title={d.title} onClick={() => onOpen(d.id)} className={cn('max-w-full cursor-pointer bg-transparent p-0 text-left font-medium underline decoration-[var(--ds-hairline)] underline-offset-4 hover:decoration-[var(--ds-ink)]', CLIP_TEXT, INK, FOCUS_RING)}>{d.title}</button>
    ))}
  </span>
);

export const SavedFromAnswer: React.FC<AnswerWhere & { finds: readonly LibraryResource[] }> = ({ finds, ...where }) => {
  const live = useSyncExternalStore(watchFound, () => foundIn(where.turnId), () => foundIn(where.turnId));
  const state = useSyncExternalStore(library.subscribe, library.state, library.state);
  const [open, viewer] = useOpenItem();
  const [all, setAll] = useState(false);
  useEffect(() => {
    void library.ensure();
  }, [state.owner]);
  if (!state.ready) return null;

  const rows = finds.map((resource) => ({ resource, doc: state.docs.find((d) => sameResource(d, resource)), now: live.find((f) => f.resource.url === resource.url) }));
  // Two files of one page are one item (sameResource), named once.
  const here = [...new Set(rows.flatMap((r) => (r.doc ? [r.doc] : [])))];
  const saved = here.filter((d) => d.kept !== 'link');
  const linked = here.filter((d) => d.kept === 'link');
  const saving = rows.filter((r) => r.now?.status === 'saving').length;
  // What may be kept and is not: only offered where it can be, never as a complaint.
  const offers = state.where === 'account' && !state.behind ? rows.filter((r) => !r.doc && r.resource.licence && r.now?.status !== 'saving') : [];
  if (!saved.length && !linked.length && !saving && !offers.length) return null;

  const why = linked.length === 1 ? live.find((f) => f.docId === linked[0].id)?.why : undefined;
  const openItem = (id: string) => {
    const doc = library.get(id);
    const page = doc?.kept === 'link' ? (doc.pageUrl ?? doc.fileUrl) : undefined;
    if (page) window.open(page, '_blank', 'noopener,noreferrer');
    else open({ id, ...(doc ? { title: doc.title } : {}), chatId: where.chatId });
  };
  return (
    <div className={cn('mt-3 flex min-w-0 flex-col gap-2 text-[13px] leading-5', MUTED)}>
      {saved.length || linked.length || saving ? (
        <div role="status" className="flex items-start gap-2">
          <LibraryBig aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="flex min-w-0 flex-col gap-1">
            {saved.length ? <Kept words="In your library:" items={saved} onOpen={openItem} /> : null}
            {linked.length ? <Kept words="Link saved to your library:" items={linked} onOpen={openItem} /> : null}
            {linked.length && why ? <span className={WRAP_TEXT}>{notKeptWords(why, { sizeBytes: linked[0].originalBytes })}</span> : null}
            {saving ? <span>{saving === 1 ? 'Saving one to your library' : `Saving ${saving} to your library`}</span> : null}
          </span>
        </div>
      ) : null}
      {offers.length ? (
        <ul aria-label="Free to keep" className="m-0 flex list-none flex-wrap items-start gap-2 p-0">
          {(all ? offers : offers.slice(0, OFFERS)).map(({ resource, now }) => (
            <li key={resource.url} className="min-w-0 max-w-full">
              <Button size="sm" variant="outline" className="max-w-full font-normal" title={resource.licence?.words} onClick={() => void saveFound(resource, where)} aria-label={`Save ${resource.title} to your library`}>
                <BookmarkPlus /> <span className="min-w-0 truncate">Save {resource.title}</span>
                {resource.sizeBytes ? <span className={cn('tabular-nums', MUTED)}>{sizeWords(resource.sizeBytes)}</span> : null}
              </Button>
              {now?.message ? <p role="status" className="m-0 mt-1 text-xs leading-4">{now.message}</p> : null}
            </li>
          ))}
          {!all && offers.length > OFFERS ? <li><Button size="sm" variant="ghost" className="font-normal" onClick={() => setAll(true)}>{offers.length - OFFERS} more to save</Button></li> : null}
        </ul>
      ) : null}
      {viewer}
    </div>
  );
};
