// What takes the room, and what to do about it. Nothing is ever removed unless somebody presses it here.
import React, { useState } from 'react';
import { autoSaveOn, setAutoSave } from '../../../services/library/autoSave';
import { library, type LibraryState } from '../../../services/library/store';
import type { LibraryDoc } from '../../../shared/library/types';
import { sizeWords } from '../../../shared/library/words';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../ds/Dialog';
import { InlineMeta } from '../../ds/InlineMeta';
import { Progress } from '../../ds/Progress';
import { Switch } from '../../ds/Switch';
import { HAIRLINE, INK, MUTED, RADIUS_CONTROL, RADIUS_PANEL } from '../studioDesign';
import { ItemCover } from './ItemCover';
import type { ItemDoings } from './ItemDialog';
import { kindWords, onShelf, progressWords } from './shelfModel';

export const usedWords = (s: Pick<LibraryState, 'usage'>): string => `${sizeWords(s.usage.usedBytes)} of ${sizeWords(s.usage.limitBytes)} used`;
const SHOWN = 8;

export const StorageDialog: React.FC<{ state: LibraryState; doings: Pick<ItemDoings, 'remove' | 'keepLink'>; busy: boolean; note: string; onClose: () => void }> = ({ state, doings, busy, note, onClose }) => {
  const [on, setOn] = useState(() => autoSaveOn(state.owner));
  const [all, setAll] = useState(false);
  const files = onShelf(state.docs, { sort: 'size' }).filter((d) => d.kept !== 'link');
  const { usedBytes, limitBytes, maxFileBytes } = state.usage;
  const full = usedBytes >= limitBytes * 0.95;
  const [problem, setProblem] = useState('');
  const saveList = async () => {
    setProblem('');
    try {
      const url = URL.createObjectURL(await library.exportList());
      Object.assign(document.createElement('a'), { href: url, download: 'My library.json' }).click();
      // The browser has taken the file by the time this page is asked to do anything else.
      window.addEventListener('pointerdown', () => URL.revokeObjectURL(url), { once: true });
    } catch {
      setProblem('Your list could not be put together. Close this window and try again.');
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-5 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Library storage</DialogTitle>
          <DialogDescription>
            {full ? 'Your library is full. Remove something, or keep only its link, to make room.' : `Nothing is removed on its own. One file can be up to ${sizeWords(maxFileBytes)}.`}
            {state.where === 'device' ? ' These files are kept on this device only.' : ''}
          </DialogDescription>
        </DialogHeader>
        <div>
          <Progress value={usedBytes} max={limitBytes} label="Storage" valueText={usedWords(state)} />
          <p className={cn('m-0 mt-2 text-sm tabular-nums', INK)}>{usedWords(state)}</p>
        </div>
        {problem || note ? <p role="status" className={cn('m-0 text-sm leading-5', INK)}>{problem || note}</p> : null}
        {files.length ? (
          <section aria-label="Largest files">
            <h3 className={cn('m-0 mb-2 text-sm font-semibold', INK)}>What takes the room</h3>
            <ul className={cn('m-0 list-none divide-y divide-[var(--ds-hairline)] overflow-hidden p-0', HAIRLINE, RADIUS_PANEL)}>
              {(all ? files : files.slice(0, SHOWN)).map((d: LibraryDoc) => (
                <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                  <span aria-hidden className={cn('relative block h-10 w-7 shrink-0 overflow-hidden', RADIUS_CONTROL)}><ItemCover doc={d} size="mark" /></span>
                  <span className="min-w-0 flex-1 basis-32">
                    <span className={cn('block truncate text-sm font-medium leading-5', INK)}>{d.title}</span>
                    <InlineMeta as="span" className="block" items={[sizeWords(d.storedBytes ?? 0), kindWords(d), progressWords(d)].filter(Boolean)} />
                  </span>
                  <span className="ms-auto flex shrink-0">
                    {library.canBeLink(d) ? <Button size="sm" variant="ghost" disabled={busy} aria-label={`Keep only the link to ${d.title}`} onClick={() => doings.keepLink(d)}>Keep link</Button> : null}
                    <Button size="sm" variant="ghost" disabled={busy} aria-label={`Remove ${d.title}`} onClick={() => doings.remove(d)}>Remove</Button>
                  </span>
                </li>
              ))}
            </ul>
            {!all && files.length > SHOWN ? <Button size="sm" variant="link" className="mt-1 px-0" onClick={() => setAll(true)}>Show all {files.length}</Button> : null}
          </section>
        ) : null}
        {state.where === 'account' ? (
          <label className="flex cursor-pointer items-start justify-between gap-4">
            <span className="min-w-0">
              <span className={cn('block text-sm font-medium leading-5', INK)}>Save free books and papers for me</span>
              <span className={cn('mt-0.5 block text-pretty text-[13px] leading-5', MUTED)}>When an answer finds one you are free to keep, it is saved here. Large files always ask first.</span>
            </span>
            <Switch checked={on} onCheckedChange={(next) => { setOn(next); setAutoSave(state.owner, next); }} aria-label="Save free books and papers for me" />
          </label>
        ) : null}
        {state.docs.length ? (
          <Button variant="outline" size="sm" className="self-start" onClick={() => void saveList()}>Download my list and highlights</Button>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};
