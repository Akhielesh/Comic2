// Where the reader stands in the chat's page: beside the chat on a wide screen, over everything on a phone, in full
// screen, and when a file is opened somewhere else than in a chat. One reader in one place in the tree for all of them,
// so going from one to the other never loads the file again.
import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { cn } from '../../lib/utils';
import { isChunkLoadFailure, lazyImportWithRetry } from '../../services/lazyImportWithRetry';
import { loadPageAgain } from '../../services/newVersion';
import { showTurn, type AskPlace } from '../../services/reader/askAbout';
import { CLIP_TEXT, DENSITY, FOCUS_RING_FLUSH, MUTED } from '../chat/studioDesign';
import { Button } from '../ds/Button';
import { ErrorBoundary } from '../ds/ErrorBoundary';
import { IconButton } from '../ds/IconButton';
import { Z } from '../ds/recipes';
import { Icon, iconForFile } from '../icons';
import { refuseFileDrops } from '../chat/files/FileDrop';
import { useMediaQuery } from '../studio/kit/useMediaQuery';
import { readerStore, useReaderNow } from './readerStore';

/** How often in a row the reader itself did not load. */
let missed = 0;
const reader = () => lazyImportWithRetry(() => import('./ReaderWindow').then((m) => ((missed = 0), { default: m.ReaderWindow })));
/** One that failed to load stays failed: each try after it is a new one. */
let Reader = reader();

/** The list of chats, a chat and a file beside each other need this much. */
const ROOM_FOR_ALL = '(min-width: 1000px)';
/** With less, the list of chats steps aside while a file is open in the chat, and is back when the file is closed. */
export const useListStepsAside = (inChat: boolean): boolean => {
  const roomy = useMediaQuery(ROOM_FOR_ALL);
  const reading = useReaderNow().trail.length > 0;
  return inChat && reading && !roomy;
};

export interface ReaderPaneInput {
  /** Room for two panes. */
  wide: boolean;
  /** A chat is on the screen. */
  inChat: boolean;
  /** Another page than the chat is on the screen: a file opened from there gets a page of its own. */
  elsewhere: boolean;
  touch: boolean;
  /** Something else stands beside the chat (a map, a playground): the reader waits behind it. */
  taken: boolean;
  /** A file was opened: what stands beside the chat makes room. */
  onOpened: () => void;
  /** Bring the chat to the screen. */
  onShowChat: () => void;
}

export interface ReaderPane {
  /** What the reader draws, in the pane beside the chat. Null when no file is open. */
  node: React.ReactNode;
  /** It takes the pane beside the chat. */
  beside: boolean;
  /** It lies over the app. */
  cover: boolean;
  /** On a phone, over the chat: the way back to the file. */
  strip: React.ReactNode;
}

const canFullscreen = (): boolean => typeof document !== 'undefined' && document.fullscreenEnabled === true;

/** The browser's own full screen, for the whole page: menus and dialogs stand beside the reader and must stay in it. */
const enterFullscreen = async (): Promise<void> => {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    // Esc closes what is open in the reader first, as it does everywhere; held down, it still leaves.
    await (navigator as Navigator & { keyboard?: { lock?(keys: string[]): Promise<void> } }).keyboard?.lock?.(['Escape']);
  } catch {
    /* not allowed here: the reader fills the window */
  }
};
const leaveFullscreen = (): void => {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
};

export const useReaderPane = ({ wide, inChat, elsewhere, touch, taken, onOpened, onShowChat }: ReaderPaneInput): ReaderPane => {
  const { trail, aside } = useReaderNow();
  const open = trail.length > 0;
  const top = open ? trail[trail.length - 1] : undefined;
  /** Full screen was asked for. */
  const [full, setFull] = useState(false);
  /** Opened somewhere else than in a chat: a page of its own. */
  const [page, setPage] = useState(false);
  const [native, setNative] = useState(false);
  /** The next try is there to be drawn. */
  const [, draw] = useState(0);

  useEffect(() => readerStore.listen(), []);
  useEffect(() => refuseFileDrops(), []);

  const [shownId, setShownId] = useState<string | undefined>(undefined);
  if (top?.id !== shownId) {
    setShownId(top?.id);
    // The first file says where it was opened; the ones after it stay in the same reader, unless the page under it is
    // another one by now: there it would not be seen beside a chat.
    if (top && (elsewhere || !shownId)) setPage(elsewhere);
    if (!top) {
      setFull(false);
      setPage(false);
    }
  }
  const tell = React.useRef(onOpened);
  tell.current = onOpened;
  useEffect(() => {
    if (top?.id) tell.current();
  }, [top?.id]);

  useEffect(() => {
    const change = () => {
      const on = Boolean(document.fullscreenElement);
      setNative(on);
      // Left with the browser's own key: the reader goes back beside the chat with it.
      if (!on) setFull(false);
    };
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);
  useEffect(() => {
    if (!open) leaveFullscreen();
  }, [open]);

  const hasBeside = wide && inChat && !page;
  const cover = open && !(aside && !wide) && (full || page || !wide);
  const beside = open && !cover && hasBeside && !taken;

  const onFull = useCallback(() => {
    if (hasBeside) {
      if (full) leaveFullscreen();
      else void enterFullscreen();
      setFull(!full);
    } else if (document.fullscreenElement) leaveFullscreen();
    else void enterFullscreen();
  }, [hasBeside, full]);

  const onOpenChat = useCallback(
    (place?: Pick<AskPlace, 'chatId' | 'turnId'>) => {
      leaveFullscreen();
      setFull(false);
      setPage(false);
      if (!wide) readerStore.putAside(true);
      if (!place || !showTurn(place)) onShowChat();
    },
    [wide, onShowChat]
  );

  // More tries bring nothing new: the app may have been renewed since this page was opened.
  const stuck = missed > 1 && navigator.onLine !== false;
  const name = top?.request.about?.title || top?.request.name || 'the file';
  return {
    beside,
    cover,
    node: open ? (
      <ErrorBoundary
        resetKeys={[top?.id]}
        onError={() => {
          missed += 1;
          Reader = reader();
          draw((n) => n + 1);
        }}
        fallback={({ error, reset }) => (
          <div className={cn('flex flex-col items-start justify-center gap-3 bg-[var(--ds-canvas)] p-6 text-[var(--ds-ink)]', cover ? cn('fixed inset-x-0 top-0 h-[var(--app-h,100dvh)]', Z.reader) : 'h-full w-full')}>
            <p role="alert" className="m-0 text-[length:var(--ds-text-md)] leading-6">
              {!isChunkLoadFailure(error) ? 'The reader stopped working. Your place and your highlights are kept.' : stuck ? 'The reader did not load again. Load the page again, then open the file once more. What you are writing is kept.' : 'The reader did not load. Check your connection, then try again.'}
            </p>
            <div className="flex flex-wrap gap-2">
              {stuck ? <Button onClick={loadPageAgain}>Load the page again</Button> : <Button onClick={reset}>Try again</Button>}
              <Button variant="outline" onClick={() => readerStore.close()}>Close</Button>
            </div>
          </div>
        )}
      >
        <Suspense fallback={null}>
          <Reader trail={trail} where={cover ? 'cover' : beside ? 'beside' : 'away'} fullOn={hasBeside ? full : native} canFull={hasBeside || canFullscreen()} onFull={onFull} touch={touch} chatOpen={inChat} onOpenChat={onOpenChat} />
        </Suspense>
      </ErrorBoundary>
    ) : null,
    strip:
      open && aside && !wide && inChat ? (
        <div data-reader-strip="" className="flex shrink-0 items-center gap-1 border-b border-[var(--ds-hairline)] pe-1">
          <button type="button" onClick={() => readerStore.putAside(false)} className={cn('flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-start text-[length:var(--ds-text-sm)] leading-5', DENSITY.coarse, FOCUS_RING_FLUSH)}>
            <Icon name={iconForFile(name)} className={cn('size-4 shrink-0', MUTED)} />
            <span dir="auto" className={CLIP_TEXT}>Back to {name}</span>
          </button>
          <IconButton label="Close the file" size="sm" onClick={() => readerStore.close()}><Icon name="close" className="size-4" /></IconButton>
        </div>
      ) : null
  };
};
