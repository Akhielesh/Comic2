import React, { useCallback, useMemo, useRef, useState } from 'react';
import type { NewsItem } from '../../../apiTypes';
import { queueChatSeed } from '../../../services/chatStorage';
import { Dialog, DialogContent, DialogTitle } from '../../ds/Dialog';
import { ArticleRoom } from './NewsReader';

// Opens a story over the page it is on: the reading room (NewsReader.tsx) in the app's dialog, which brings the layer,
// the focus, Esc and the back gesture. Other stories open in the same room, and Back returns to the one before.

/** Hands the message box a draft; on a page without one (a board) a new chat opens with it. The person finishes and sends it. */
const compose = (text: string): void => {
  if (document.querySelector('[data-composer-row]')) window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail: { text } }));
  else queueChatSeed(text);
};

export interface ArticleReaderProps {
  item: NewsItem;
  onClose: () => void;
  /** The list the story is from: the one after it is offered at the end. */
  stories?: readonly NewsItem[];
  /** Where a question about the article goes. The message box by default. */
  onAsk?: (text: string) => void;
}

export const ArticleReader: React.FC<ArticleReaderProps> = ({ item, onClose, stories, onAsk = compose }) => {
  const [trail, setTrail] = useState<NewsItem[]>([item]);
  const now = trail[trail.length - 1];
  const next = useMemo(() => {
    if (!stories?.length) return undefined;
    const read = new Set(trail.map((t) => t.url));
    // Counted from the last story of the list that was open, however many versions of it were looked at since.
    const from = [...trail].reverse().map((t) => stories.findIndex((s) => s.url === t.url)).find((i) => i >= 0) ?? -1;
    return stories.slice(from + 1).find((s) => !read.has(s.url));
  }, [stories, trail]);
  const escape = useRef<(() => boolean) | null>(null);
  const asked = useRef(false);
  const read = useCallback((story: NewsItem) => setTrail((t) => [...t, story]), []);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        hideClose
        scrimClassName="p-0 sm:p-6"
        className="flex h-[var(--app-h,100dvh)] max-h-none max-w-5xl flex-col gap-0 overflow-hidden rounded-none border-0 p-0 pt-[env(safe-area-inset-top)] sm:h-[calc(var(--app-h,100dvh)-3rem)] sm:rounded-[var(--ds-radius-panel)] sm:border sm:pt-0"
        onEscapeKeyDown={(e) => {
          if (escape.current?.()) e.preventDefault();
        }}
        // The page itself, so the arrow keys and Space scroll it at once.
        onOpenAutoFocus={(e) => {
          const page = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[data-reader-page]');
          if (!page) return;
          e.preventDefault();
          page.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
        }}
        // The words go to the message box, and so does the focus.
        onCloseAutoFocus={(e) => {
          if (asked.current) e.preventDefault();
        }}
      >
        <DialogTitle asChild><span className="sr-only">{now.title}</span></DialogTitle>
        <ArticleRoom
          item={now}
          next={next}
          onRead={read}
          onClose={onClose}
          onBack={trail.length > 1 ? () => setTrail((t) => t.slice(0, -1)) : undefined}
          onAsk={(text) => {
            asked.current = true;
            onClose();
            onAsk(text);
          }}
          escape={escape}
        />
      </DialogContent>
    </Dialog>
  );
};
