// Under the message box's files: one plain sentence when a file could not be read or is too large to travel, and the way on.
import React from 'react';
import { draftFile, useDraftChanges } from '../../../services/chatFiles/drafts';
import { isChatFile } from '../../../services/chatFiles/hand';
import { libraryHasRoom } from '../../../services/chatFiles/keep';
import type { ChatAttachment } from '../../../services/chatStorage';
import { cn } from '../../../lib/utils';
import { COARSE_HIT_AREA } from '../../ds/layout';
import { FOCUS_RING, INK, MUTED } from '../studioDesign';
import { amountOf, CHOOSE_ONE, staysLine, troubleOf } from './fileWords';

export const FileLines: React.FC<{ attachments: readonly ChatAttachment[]; seesPictures: boolean; onChooseModel?: () => void }> = ({ attachments, seesPictures, onChooseModel }) => {
  useDraftChanges();
  const files = attachments.filter(isChatFile).map((a) => {
    const draft = draftFile(a.id);
    return { item: a, reading: draft?.reading === true, read: draft?.ref?.read ?? a.file?.read, size: draft?.file.size ?? a.file?.read?.size ?? 0 };
  });
  if (!files.length) return null;
  const large = files.filter((f) => !f.item.dataUrl && f.read && f.read.state !== 'unread').map((f) => ({ name: f.item.name, size: f.size }));
  const troubles = files.flatMap((f) => {
    return (f.read && !f.reading && troubleOf(f.item.name, f.read, seesPictures)) || [];
  });
  const line = cn('mb-1 px-2 pt-1 text-[length:var(--ds-text-sm)] leading-5 [overflow-wrap:anywhere]', MUTED);
  return (
    <>
      {/* The chips say it to the eye; this says it once to the ear. */}
      <p role="status" className="sr-only">
        {files.map((f) => (f.reading ? `Reading ${f.item.name}.` : f.read ? `${f.item.name}: ${amountOf(f.read)}.` : '')).join(' ')}
      </p>
      {troubles.slice(0, troubles.length > 3 ? 2 : 3).map(({ words, blind }) => (
        <p key={words} data-file-trouble="" className={line}>
          {words}{' '}
          {blind && onChooseModel ? (
            <button type="button" onClick={onChooseModel} className={cn('font-medium underline-offset-4 hover:underline', INK, FOCUS_RING, COARSE_HIT_AREA)}>{CHOOSE_ONE}</button>
          ) : blind ? `${CHOOSE_ONE}.` : null}
        </p>
      ))}
      {troubles.length > 3 ? <p className={line}>{troubles.length - 2} more files could not be read in full.</p> : null}
      {large.length ? <p data-file-stays="" className={line}>{staysLine(large, large.every((f) => libraryHasRoom(f.size)))}</p> : null}
    </>
  );
};
