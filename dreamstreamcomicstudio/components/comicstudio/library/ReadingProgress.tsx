// The Library's reading progress controls: a guest's places in this tab, and a member's synced ones. One set of words
// and buttons in two places: the small "Reading progress" menu on Continue reading, and Arrange while that row is not
// on the page (docs/features/public-library.md § Reading progress).
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { clearLibraryReads } from '../../../services/libraryDiscovery';
import { cn } from '../../../lib/utils';
import { FOCUS_RING } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { Popover, PopoverContent, PopoverTrigger } from '../../ds/Popover';
import { useComicTheme } from '../useComicTheme';
import type { useLibraryReadingProgress } from '../../useLibraryReadingProgress';

export interface ReadingProgressProps {
  /** The signed-in account, or null for a guest. */
  owner: string | null;
  progress: ReturnType<typeof useLibraryReadingProgress>;
}

export const ReadingProgressControls: React.FC<ReadingProgressProps> = ({ owner, progress }) => {
  if (!owner) {
    return (
      <div className="library-guest-progress">
        <span>Reading progress stays in this tab.</span>
        <button type="button" className={cn('library-reset', FOCUS_RING)} onClick={() => clearLibraryReads()}>Clear reading history</button>
      </div>
    );
  }
  const { current } = progress;
  const cloud = current?.data;
  return (
    <div className="library-progress">
      <p>Privately sync your place in up to 24 public comics across your DreamStream devices for 30 days.</p>
      {current?.error && <p role="status">{current.error}</p>}
      <div className="library-progress-controls" aria-busy={!!current?.working}>
        {cloud?.enabled && <>
          <span>Sync is on</span>
          <button type="button" className={cn('library-reset', FOCUS_RING)} disabled={current?.working} onClick={() => { clearLibraryReads({ owner }); void progress.run('clear', cloud.epoch); }}>Clear reading history</button>
          <button type="button" className={cn('library-reset', FOCUS_RING)} disabled={current?.working} onClick={() => { clearLibraryReads({ owner }); void progress.run('disable', cloud.epoch); }}>Turn off sync and delete progress</button>
        </>}
        {cloud && !cloud.enabled && <Button variant="outline" disabled={current?.working} onClick={() => void progress.run('enable', cloud.epoch)}>Sync my reading progress</Button>}
        {current?.error && <button type="button" className={cn('library-reset', FOCUS_RING)} onClick={() => void progress.run()}>Refresh progress</button>}
        {!cloud && !current?.error && <span role="status">Checking your sync settings…</span>}
      </div>
    </div>
  );
};

/** The menu on the Continue reading shelf. Clearing the places takes the shelf away, and the open menu with it: `onGone` says so. */
export const ReadingProgressMenu: React.FC<ReadingProgressProps & { onGone: () => void }> = ({ onGone, ...props }) => {
  const { theme } = useComicTheme();
  const [open, setOpen] = useState(false);
  const now = useRef({ open, onGone });
  now.current = { open, onGone };
  useEffect(() => () => { if (now.current.open) now.current.onGone(); }, []);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="library-progress-open" aria-label="Reading progress"><span className="library-progress-word">Reading progress</span><span className="library-progress-short">Progress</span><ChevronDown aria-hidden /></Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Reading progress" data-library-panel="" data-comic-theme={theme}>
        <ReadingProgressControls {...props} />
      </PopoverContent>
    </Popover>
  );
};
