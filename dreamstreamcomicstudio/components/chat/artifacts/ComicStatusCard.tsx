// "How's my comic going?" (dr-chatlink): one of the person's own comics, from the private status mirror
// (shared/comic/chatLink.ts). The cover, the title, where it stands (the studio's stage marks and words, the same as My
// comics), pages drawn, what it waits on, and Open. The chat's own project list (ChatComicsContext) is read first, so a
// card from an older answer shows the comic as it is now; the snapshot is the fallback, and says "As of" when shown.
//
// Ink and paper only: no colour, no spark, no price. Open only opens the comic: Chat never spends, publishes or shares.
// Phones: the cover is a small thumbnail beside the title and Open is full width; from 640 px the cover sits beside the
// words. Compact: the title, the stage word and Open on one row.

import React, { useContext, useState } from 'react';
import { ArrowUpRight, BookOpen } from 'lucide-react';
import type { ComicStatusArtifact } from '../../../apiTypes';
import { Button } from '../../ds/Button';
import { MUTED } from '../studioDesign';
import { cn } from '../../../lib/utils';
import { COMIC_STAGES, stageView } from '../../../shared/comic/stage';
import { NEEDS_WORDS, readComicStatus } from '../../../shared/comic/chatLink';
import { StageMarks } from '../../comicstudio/stage/stageMarks';
import { Surface, SurfaceTitle, useCompact, relativeTime } from './kit';
import { requestComicFromChat } from '../../../services/chatComicLink';
import { ChatComicsContext } from './chatComicsContext';

const NOT_HERE = 'Open it from your chat or from My comics.';

export const ComicStatusCard: React.FC<{ data: ComicStatusArtifact }> = ({ data }) => {
  const compact = useCompact();
  const projects = useContext(ChatComicsContext);
  const [note, setNote] = useState<string | null>(null);
  const live = projects?.find((p) => p.id === data?.projectId);
  const title = (live?.name || data?.title || '').trim() || 'Untitled comic';
  const published = live ? live.isPublic === true : data?.published === true;
  // The live row's own status first; the card's snapshot is the fallback, and then it says when it was read.
  const liveStatus = published ? null : readComicStatus((live?.state as { studioStatus?: unknown } | undefined)?.studioStatus);
  const status = published ? null : liveStatus ?? readComicStatus(data?.status);
  const fromSnapshot = !liveStatus && (!!status || !live);
  const view = status ? stageView(status.stage) : null;
  const waiting = status?.needs ? NEEDS_WORDS[status.needs] : null;
  const cover = typeof live?.state?.coverImageUrl === 'string' && live.state.coverImageUrl ? live.state.coverImageUrl : null;
  const word = published ? 'Published' : view ? view.word : 'Open to see where it stands';
  const at = view ? COMIC_STAGES.indexOf(view.stage) + 1 : 0;
  const open = () => {
    const handled = !!data?.projectId && requestComicFromChat({ kind: 'open', id: data.projectId });
    setNote(handled ? null : NOT_HERE);
  };
  const openButton = (
    <Button onClick={open} className="w-full sm:w-auto coarse:min-h-11" aria-label={`Open “${title}” in Comic Studio`}>
      Open <ArrowUpRight className="h-4 w-4" aria-hidden />
    </Button>
  );
  const stageLine = (
    <p className="m-0 flex min-w-0 items-center gap-2 text-[13px] leading-5">
      {view && <StageMarks steps={view.steps} />}
      {view && <span className="sr-only">{view.complete ? 'Every stage done:' : `Stage ${at} of ${COMIC_STAGES.length}:`} </span>}
      <span className="min-w-0 truncate font-medium text-[var(--ds-ink)]">{word}</span>
    </p>
  );
  if (compact) {
    return (
      <Surface header={<SurfaceTitle>{title}</SurfaceTitle>}>
        <div className="flex flex-col gap-2 px-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">{stageLine}{waiting && <p className={cn('m-0 truncate text-[12px]', MUTED)}>{waiting}</p>}</div>
          {openButton}
        </div>
        {note && <p className={cn('m-0 px-3 pb-3 text-[12px]', MUTED)}>{note}</p>}
      </Surface>
    );
  }
  const logline = (live?.state?.overview || data?.logline || '').trim();
  return (
    <Surface>
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3 p-3 sm:grid-cols-[7rem_minmax(0,1fr)]">
        <div className="relative aspect-[3/4] w-full self-start overflow-hidden rounded-[var(--ds-radius-sm)] bg-[var(--ds-well)]">
          {cover ? (
            <img src={cover} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover object-top" />
          ) : (
            <BookOpen className={cn('absolute inset-0 m-auto h-6 w-6', MUTED)} aria-hidden />
          )}
        </div>
        <div className="min-w-0 space-y-1.5">
          <h3 className="m-0 text-[15px] font-semibold leading-5 text-[var(--ds-ink)]">{title}</h3>
          {logline && <p className={cn('m-0 line-clamp-2 text-[13px] leading-5', MUTED)}>{logline}</p>}
          {stageLine}
          {view && <p className="m-0 text-[12px] tabular-nums text-[var(--ds-ink)]">{view.progress}</p>}
          {waiting ? (
            <p className="m-0 text-[12px] font-medium text-[var(--ds-ink)]">{waiting}</p>
          ) : view && !view.complete ? (
            <p className={cn('m-0 text-[12px]', MUTED)}>Next: {view.next.label}</p>
          ) : null}
          {typeof data?.updatedAt === 'number' && fromSnapshot && <p className={cn('m-0 text-[11.5px]', MUTED)}>As of {relativeTime(new Date(data.updatedAt).toISOString())}</p>}
        </div>
        <div className="col-span-2 sm:col-span-1 sm:col-start-2">{openButton}</div>
      </div>
      {(note || (data?.others ?? 0) > 0) && (
        <p className={cn('m-0 px-3 pb-3 text-[12px]', MUTED)}>
          {note ?? `${data.others} more comic${data.others === 1 ? '' : 's'} in My comics.`}
        </p>
      )}
    </Surface>
  );
};
