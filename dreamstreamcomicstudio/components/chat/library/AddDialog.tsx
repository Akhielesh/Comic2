// Add a book or a document: a file from this device, or the address of one that is free to keep.
import React, { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { LIBRARY_ACCEPT } from '../../../shared/library/fileKinds';
import { FREE_SOURCE_NAMES, httpsAddress } from '../../../shared/library/licence';
import type { LibraryShelf } from '../../../shared/library/types';
import { library, saidWhy, type LibraryState } from '../../../services/library/store';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../ds/Dialog';
import { Field } from '../../ds/Field';
import { Input } from '../../ds/Input';
import { INK, MUTED } from '../studioDesign';
import { addFilesToLibrary, keptWords, savedWords } from './addFiles';

const nameFrom = (address: string): string => {
  const url = new URL(address);
  let last = url.pathname.split('/').filter(Boolean).pop() ?? '';
  try {
    last = decodeURIComponent(last);
  } catch {
    /* a stray percent sign: the name as it is written */
  }
  last = last.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[-_+]+/g, ' ').trim();
  return last || url.hostname.replace(/^www\./, '');
};

export const AddDialog: React.FC<{ state: LibraryState; shelf?: LibraryShelf; onClose: () => void }> = ({ state, shelf, onClose }) => {
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState<'file' | 'address' | null>(null);
  const [note, setNote] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const run = async (what: 'file' | 'address', work: () => Promise<string>) => {
    setBusy(what);
    setNote('');
    try {
      setNote(await work());
    } catch (err) {
      setNote(saidWhy(err, 'This could not be saved right now. Try again in a moment.'));
    }
    setBusy(null);
  };
  const addAddress = (e: React.FormEvent) => {
    e.preventDefault();
    const url = address.trim();
    if (!httpsAddress(url)) return setNote('Give an address that starts with https.');
    void run('address', async () => {
      const out = await library.save({ url, title: nameFrom(url), ...(shelf ? { shelf } : {}) }, { addedBy: 'address' });
      setAddress('');
      return savedWords(out);
    });
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add to your library</DialogTitle>
          <DialogDescription>{keptWords(state)}</DialogDescription>
        </DialogHeader>
        <input ref={picker} type="file" multiple accept={LIBRARY_ACCEPT} className="hidden" aria-label="Choose files to keep" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void run('file', () => addFilesToLibrary(files, shelf)); }} />
        <Button variant="outline" loading={busy === 'file'} disabled={busy !== null} onClick={() => picker.current?.click()}><Upload /> Choose files</Button>
        <form onSubmit={addAddress} className="flex flex-col gap-2">
          <Field label="Or from an address" description={state.where === 'account' ? `Files from ${FREE_SOURCE_NAMES} are kept. For other sites the link is saved.` : 'The link is saved. Sign in to keep files from the web.'}>
            <Input type="url" inputMode="url" placeholder="https://" value={address} onChange={(e) => setAddress(e.target.value)} disabled={busy !== null} />
          </Field>
          <Button type="submit" className="self-start" loading={busy === 'address'} disabled={busy !== null || !address.trim()}>Save</Button>
        </form>
        {busy ? <p role="status" className={cn('m-0 text-sm', MUTED)}>Saving</p> : note ? <p role="status" className={cn('m-0 whitespace-pre-line text-sm leading-5', INK)}>{note}</p> : null}
      </DialogContent>
    </Dialog>
  );
};
