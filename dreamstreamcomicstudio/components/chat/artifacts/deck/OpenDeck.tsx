// "Open" on a deck: the PowerPoint file it can be downloaded as, in the reader every other file opens in, to page
// through, search, mark, ask about and present. The file is made on the press; nothing is saved on the way.
import React, { useEffect, useRef, useState } from 'react';
import type { DeckStory } from '../../../../packages/platform-core/src/models/deck';
import { downloadPlatformFile } from '../../../../services/platformExport';
import { deckPath } from '../../../../services/reader/madeDeck';
import { friendlyExportError } from '../../../comicstudio/export/errors';
import { Button, toast } from '../../../ds';
import { Icon } from '../../../icons';
import { useOpenMadeFile } from '../../files/turnFiles';
import { makeDeckFile } from './deckFiles';

export const OpenDeck: React.FC<{ story: DeckStory; draftId: string }> = ({ story, draftId }) => {
  const openFile = useOpenMadeFile();
  const [busy, setBusy] = useState(false);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const open = async (): Promise<void> => {
    if (stop.current) return;
    const mine = new AbortController();
    stop.current = mine;
    setBusy(true);
    try {
      const { file } = await makeDeckFile(story, 'pptx', { signal: mine.signal });
      if (mine.signal.aborted) return;
      // With no reader on the page the file itself is the way on.
      if (!(await openFile({ name: deckPath(draftId, file.fileName), blob: file.blob, mime: file.mime }))) downloadPlatformFile(file);
    } catch (error) {
      if (!mine.signal.aborted) toast({ title: 'This deck did not open', message: friendlyExportError(error), tone: 'error' });
    } finally {
      stop.current = null;
      if (!mine.signal.aborted) setBusy(false);
    }
  };
  return (
    <Button size="sm" variant="outline" loading={busy} aria-label={busy ? 'Opening the deck' : 'Open in the reader'} onClick={() => void open()}>
      {busy ? null : <Icon name="book-open" size={16} />}
      <span className="deck-only-wide">Open</span>
    </Button>
  );
};
