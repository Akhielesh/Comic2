// The open file in its place: beside the chat, or over the whole app. It shows the way there (opening, or why not) and
// then the reader, and keeps one reader for one file, however it was asked for.
import React, { useEffect, useRef } from 'react';
import { cn } from '../../lib/utils';
import type { AskPlace } from '../../services/reader/askAbout';
import { openInReader, type FileOpening } from '../../services/reader/openFile';
import type { OpenFile, OpenRequest } from '../../services/reader/types';
import { useSheetBehaviour } from '../comicstudio/conversation/PopSheet';
import { useBackLayer } from '../comicstudio/mobile/backStack';
import { Z } from '../ds/recipes';
import { PlainBar } from './ReaderBar';
import { ReaderShell } from './ReaderShell';
import { OpeningPage, TroublePage } from './ReaderStates';
import { readerStore, sourceKey, useOpening } from './readerStore';
import { nameOf } from './words';

export interface ReaderWindowProps {
  trail: readonly FileOpening[];
  /** beside: next to the chat; cover: over the app; away: still open, out of sight. */
  where: 'beside' | 'cover' | 'away';
  /** Full screen was asked for (over the app, where it would stand beside the chat). */
  fullOn: boolean;
  canFull: boolean;
  onFull: () => void;
  touch: boolean;
  /** A chat is open, beside the reader or behind it. */
  chatOpen: boolean;
  onOpenChat: (place?: Pick<AskPlace, 'chatId' | 'turnId'>) => void;
}

/** The phone's own Back steps back through the files, one press each, and then out of the reader. */
const BackLayer: React.FC<{ name: string; onBack: () => void }> = ({ name, onBack }) => {
  useBackLayer(true, onBack, name, 'route');
  return null;
};

const openMore = (request: OpenRequest): void => void openInReader(request);

export const ReaderWindow: React.FC<ReaderWindowProps> = ({ trail, where, fullOn, canFull, onFull, touch, chatOpen, onOpenChat }) => {
  const top = trail[trail.length - 1];
  const state = useOpening(top);
  const box = useRef<HTMLDivElement>(null);
  const cover = where === 'cover';

  // The same file asked for again keeps its reader, and its page, while the new request is on its way.
  const held = useRef<{ file: OpenFile; request: OpenRequest; id: string } | null>(null);
  const seen = useRef(new Set<string>());
  let shown = held.current;
  if (state.at === 'opened') shown = { file: shown?.file.key === state.file.key ? shown.file : state.file, request: top.request, id: top.id };
  else if (!shown || state.at === 'failed' || top.request.source.from === 'bytes' || sourceKey(shown.request.source) !== sourceKey(top.request.source)) shown = null;
  const returning = Boolean(shown && seen.current.has(shown.id));
  useEffect(() => {
    held.current = shown;
    if (shown) seen.current.add(shown.id);
  });

  // The focus comes in with the file and goes back to what opened it.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => {
      const now = document.activeElement;
      if ((!now || now === document.body) && before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  const file = shown?.file.key;
  useEffect(() => {
    if (where === 'away') return;
    // Never out of a message being written: a file that opens by itself, while somebody types, waits to be looked at.
    const now = document.activeElement;
    if (now?.closest('textarea, input, [contenteditable="true"]') && !box.current?.contains(now) && where === 'beside') return;
    (box.current?.querySelector<HTMLElement>('[data-reader-root]') ?? box.current)?.focus({ preventScroll: true });
  }, [where, file, top.id]);

  const close = () => readerStore.close();
  const back = trail.length > 1 ? () => readerStore.back() : undefined;
  const leave = () => (fullOn && canFull ? onFull() : close());
  const escape = useRef<() => boolean>(() => false);
  useSheetBehaviour(cover, () => void (escape.current() || leave()), box, undefined, { closeOnOutside: false, autoFocus: false, dismissable: false });

  const name = nameOf(top.request);
  return (
    <div
      ref={box}
      tabIndex={-1}
      role={cover ? 'dialog' : undefined}
      aria-modal={cover || undefined}
      aria-label={cover ? 'Reader' : undefined}
      inert={where === 'away' || undefined}
      data-reader-window={where}
      className={cn(
        'flex min-h-0 min-w-0 flex-col bg-[var(--ds-canvas)] text-[var(--ds-ink)] outline-none',
        where === 'beside' ? 'h-full w-full' : cn('fixed inset-x-0 top-0 h-[var(--app-h,100dvh)] pe-[var(--sa-right,0px)] ps-[var(--sa-left,0px)]', where === 'cover' ? Z.reader : 'invisible')
      )}
    >
      {cover ? fullOn && canFull ? <BackLayer name="reader-full" onBack={onFull} /> : trail.map((o, i) => <BackLayer key={o.id} name={`reader-${i}`} onBack={() => readerStore.back(o.id)} />) : null}
      {shown ? (
        <ReaderShell
          key={shown.file.key}
          file={shown.file}
          request={shown.request}
          cover={cover}
          fullOn={fullOn}
          canFull={canFull}
          onFull={onFull}
          chatBeside={where === 'beside'}
          chatOpen={chatOpen}
          returning={returning}
          touch={touch}
          onBack={back}
          onClose={close}
          onOpenChat={onOpenChat}
          onOpen={openMore}
          escapeRef={escape}
        />
      ) : (
        <div style={cover ? ({ '--reader-top': 'var(--sa-top, 0px)' } as React.CSSProperties) : undefined} className="flex min-h-0 flex-1 flex-col">
          <PlainBar name={name} onBack={back} onClose={close} />
          {state.at === 'failed' ? <TroublePage error={state.error} request={top.request} onAgain={() => top.again()} onClose={close} /> : <OpeningPage done={state.at === 'fetching' ? state.done : null} />}
        </div>
      )}
    </div>
  );
};
