// The first sight of a view whose code is still downloading, when there is no older screen to keep: its own layout in
// placeholder blocks, never a blank page with a spinner. In the entry chunk: keep it small.

import React, { useEffect } from 'react';
import { cn } from '../../lib/utils';
import { prefetchView } from '../../services/viewPrefetch';
import { CANVAS_BG, FADE_IN } from '../chat/studioDesign';
import { Skeleton } from '../ds/Skeleton';

const HAIR = 'border-[var(--ds-hairline)]';
/** Views that fill the window and bring their own header. */
const FULL: ReadonlySet<string> = new Set(['chat', 'comicstudio', 'images', 'reader', 'editor', 'pagestudio']);
const LABEL: Readonly<Record<string, string>> = { dashboard: 'your comics', chat: 'Chat', comicstudio: 'your comic', settings: 'Settings', images: 'Images', gallery: 'the Library', auth: 'the sign-in page' };

const rows = (count: number, className: string) => Array.from({ length: count }, (_, n) => <Skeleton key={n} className={className} />);

const Cards = () => (
  <div className="mx-auto w-full max-w-7xl p-4 medium:p-8">
    <Skeleton className="mb-8 h-9 w-44" />
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] sm:gap-4">
      {Array.from({ length: 6 }, (_, n) => (
        <div key={n} className={cn('flex gap-3 rounded-[var(--ds-radius-panel)] border p-3 sm:block', HAIR)}>
          <Skeleton className="aspect-[3/4] w-24 shrink-0 sm:aspect-[4/3] sm:w-full" />
          <div className="flex-1 space-y-2 sm:mt-3">{rows(1, 'h-4 w-3/4')}{rows(2, 'h-3.5 w-1/2')}</div>
        </div>
      ))}
    </div>
  </div>
);

const Chat = () => (
  <div className="mx-auto flex h-full w-full max-w-3xl flex-col justify-end gap-4 p-4 pb-6">
    <Skeleton className="h-16 w-3/5 self-end" />
    {rows(3, 'h-4 w-11/12')}
    <Skeleton className="mt-6 h-24 w-full" />
  </div>
);

const Board = () => (
  <div className="grid grid-cols-2 gap-4 p-4 medium:grid-cols-4 medium:p-8">{rows(8, 'aspect-[2/3] w-full')}</div>
);

/** The same shape as the studio's own outline, which follows this one: nothing moves when it takes over. */
const Studio = () => (
  <div className="flex h-full">
    <div className="flex w-full flex-col justify-end gap-4 p-6 medium:w-2/5">
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="ml-auto h-10 w-3/5" />
      <Skeleton className="h-24 w-full" />
    </div>
    <div className={cn('hidden w-3/5 grid-cols-3 content-start gap-4 border-l bg-[var(--ds-well)] p-6 medium:grid', HAIR)}>{rows(6, 'aspect-[2/3] w-full')}</div>
  </div>
);

const Form = () => (
  <div className="mx-auto w-full max-w-5xl space-y-4 p-4 medium:p-8">
    <Skeleton className="h-9 w-40" />
    {rows(3, 'h-40 w-full')}
  </div>
);

const BODY: Readonly<Record<string, () => React.JSX.Element>> = { dashboard: Cards, chat: Chat, comicstudio: Studio, images: Board, reader: Chat, gallery: Cards };

interface ViewSkeletonProps {
  view: string;
  /** My comics in the comics workspace: its own header and side panel. */
  framed?: boolean;
  /** Nothing of the page is drawn yet, its header included. */
  header?: boolean;
}

export function ViewSkeleton({ view, framed, header }: ViewSkeletonProps) {
  const Body = BODY[view] ?? Form;
  // While the session is confirmed, the page that follows is already on its way.
  useEffect(() => void prefetchView(view), [view]);
  const full = framed || FULL.has(view);
  const studio = view === 'comicstudio';
  return (
    <div role="status" aria-busy="true" data-slot="view-skeleton" data-view={view} className={cn('flex overflow-hidden', full ? 'h-[var(--app-h,100dvh)]' : 'min-h-[70vh]', CANVAS_BG, FADE_IN)}>
      <span className="sr-only">Opening {LABEL[view] ?? 'the page'}…</span>
      {full && !studio && <div className={cn('hidden w-56 shrink-0 flex-col gap-3 border-r p-3 expanded:flex', HAIR)}>{rows(7, 'h-9 w-full')}</div>}
      <div className="flex min-w-0 flex-1 flex-col">
        {(full || header) && <div className={cn('flex shrink-0 items-center border-b px-4', full ? 'h-12' : 'h-14', HAIR)}><Skeleton className={studio ? 'ml-11 h-4 w-44 max-w-[40%]' : 'h-5 w-36'} /></div>}
        <div className="min-h-0 flex-1"><Body /></div>
      </div>
    </div>
  );
}
