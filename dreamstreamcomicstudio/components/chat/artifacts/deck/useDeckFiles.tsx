// The download of a deck: which file, how it is going, and what became of it in words.
import React, { useEffect, useRef, useState } from 'react';
import type { DeckStory } from '../../../../packages/platform-core/src/models/deck';
import { downloadPlatformFile } from '../../../../services/platformExport';
import { cn } from '../../../../lib/utils';
import { friendlyExportError } from '../../../comicstudio/export/errors';
import { announce, Button, Menu, MenuContent, MenuItem, MenuTrigger, type ButtonVariant } from '../../../ds';
import { Icon } from '../../../icons';
import { MUTED, STATUS_INK, WIDGET_LABEL_SIZE } from '../../studioDesign';
import { facesOf, makeDeckFile, type DeckFileKind } from './deckFiles';

const KINDS: { kind: DeckFileKind; icon: 'file-slides' | 'file-pdf'; name: string; about: string }[] = [
  { kind: 'pptx', icon: 'file-slides', name: 'PowerPoint', about: 'Words, tables and charts you can edit' },
  { kind: 'pdf', icon: 'file-pdf', name: 'PDF', about: 'One slide a page, to send or print' },
  { kind: 'pdf-notes', icon: 'file-pdf', name: 'PDF with notes', about: 'Each slide with your notes under it' },
];

const lost = (n: number[]): string => (n.length ? ` The picture${n.length === 1 ? '' : 's'} on slide${n.length === 1 ? '' : 's'} ${n.join(', ')} did not load and ${n.length === 1 ? 'is' : 'are'} not in the file.` : '');

const said = (kind: DeckFileKind, story: DeckStory, without: number[]): string =>
  (kind === 'pptx' ? `In your downloads. A computer without ${facesOf(story).join(' and ')} shows a similar font.` : 'In your downloads.') + lost(without);

export interface DeckFiles {
  busy: DeckFileKind | null;
  note: { tone: 'done' | 'failed'; words: string } | null;
  save: (kind: DeckFileKind) => Promise<void>;
}

export const useDeckFiles = (story: DeckStory): DeckFiles => {
  const [busy, setBusy] = useState<DeckFileKind | null>(null);
  const [note, setNote] = useState<DeckFiles['note']>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const save = async (kind: DeckFileKind): Promise<void> => {
    if (stop.current) return;
    const mine = new AbortController();
    stop.current = mine;
    setBusy(kind);
    setNote(null);
    try {
      const { file, without } = await makeDeckFile(story, kind, { signal: mine.signal });
      if (mine.signal.aborted) return;
      downloadPlatformFile(file);
      const words = said(kind, story, without);
      setNote({ tone: 'done', words });
      announce(words);
    } catch (err) {
      if (!mine.signal.aborted) setNote({ tone: 'failed', words: friendlyExportError(err) });
    } finally {
      stop.current = null;
      if (!mine.signal.aborted) setBusy(null);
    }
  };
  return { busy, note, save };
};

export const DownloadMenu: React.FC<{
  files: DeckFiles;
  variant?: ButtonVariant;
  /** In a narrow card only the icon shows. */
  short?: boolean;
}> = ({ files, variant = 'outline', short }) => (
  <Menu>
    <MenuTrigger asChild>
      <Button size="sm" variant={variant} loading={!!files.busy} aria-label={files.busy ? 'Making the file' : 'Download'}>
        {files.busy ? null : <Icon name="download" size={16} />}
        <span className={short ? 'deck-only-wide' : undefined}>{files.busy ? 'Making the file' : 'Download'}</span>
      </Button>
    </MenuTrigger>
    <MenuContent align="end">
      {KINDS.map((k) => (
        <MenuItem key={k.kind} onSelect={() => void files.save(k.kind)}>
          <Icon name={k.icon} size={20} />
          <span className="min-w-0">
            <span className="block">{k.name}</span>
            <span className={cn('block', WIDGET_LABEL_SIZE, MUTED)}>{k.about}</span>
          </span>
        </MenuItem>
      ))}
    </MenuContent>
  </Menu>
);

export const FileNote: React.FC<{ files: DeckFiles; className?: string }> = ({ files, className }) =>
  files.note ? (
    <p {...(files.note.tone === 'failed' ? { role: 'alert' } : {})} className={cn('m-0', WIDGET_LABEL_SIZE, files.note.tone === 'failed' ? STATUS_INK.error : MUTED, className)}>{files.note.words}</p>
  ) : null;
