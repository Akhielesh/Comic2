// Everything about one book or document: where it came from and under which licence, how large it is as it came and as it
// is stored, its highlights with the chats they were asked in, and what can be done with it.
import React, { useState } from 'react';
import { ArrowUpRight, BookOpen, Cloud, Download, Link2, MessageSquare, Pencil, Trash2 } from 'lucide-react';
import { LIBRARY_MAX_TAGS, LIBRARY_TEXT_LIMITS } from '../../../shared/library/limits';
import type { LibraryDoc } from '../../../shared/library/types';
import { storedSizeWords } from '../../../shared/library/words';
import { formatModified } from '../../../services/chatLibrary';
import { library } from '../../../services/library/store';
import { cn } from '../../../lib/utils';
import { Button, buttonClasses } from '../../ds/Button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../ds/Dialog';
import { Field } from '../../ds/Field';
import { Input } from '../../ds/Input';
import { Progress } from '../../ds/Progress';
import { CHIP, FOCUS_RING, HAIRLINE, HUE_SOFT_BG, hueChip, INK, MUTED, RADIUS_CONTROL, WRAP_TEXT } from '../studioDesign';
import { ItemCover } from './ItemCover';
import { kindWords, progressOf, progressWords, sourceWords } from './shelfModel';

export interface ItemDoings {
  read: (doc: LibraryDoc, at?: { at: string; highlightId: string }) => void;
  use: (doc: LibraryDoc) => void;
  download: (doc: LibraryDoc) => void;
  remove: (doc: LibraryDoc) => void;
  keepLink: (doc: LibraryDoc) => void;
  toAccount: (doc: LibraryDoc) => void;
  openChat: (chatId: string) => void;
}

const Fact: React.FC<{ name: string; children: React.ReactNode }> = ({ name, children }) => (
  <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 py-1.5">
    <dt className={MUTED}>{name}</dt>
    <dd className={cn('m-0', INK, WRAP_TEXT)}>{children}</dd>
  </div>
);
const LINK = `text-[var(--ds-ink)] underline decoration-[var(--ds-hairline)] underline-offset-4 hover:decoration-[var(--ds-ink)] ${FOCUS_RING}`;
const Out: React.FC<{ href: string; children: React.ReactNode }> = ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>{children}</a>;

const Edit: React.FC<{ doc: LibraryDoc; done: () => void }> = ({ doc, done }) => {
  const [title, setTitle] = useState(doc.title);
  const [author, setAuthor] = useState(doc.author ?? '');
  const [tags, setTags] = useState(doc.tags.join(', '));
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const list = [...new Set(tags.split(',').map((t) => t.trim().slice(0, LIBRARY_TEXT_LIMITS.tag)).filter(Boolean))].slice(0, LIBRARY_MAX_TAGS);
    void library.update(doc.id, { title: title.trim() || doc.title, author: author.trim() || null, tags: list });
    done();
  };
  return (
    <form onSubmit={save} className="flex flex-col gap-3">
      <Field label="Title"><Input value={title} maxLength={LIBRARY_TEXT_LIMITS.title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Author"><Input value={author} maxLength={LIBRARY_TEXT_LIMITS.author} onChange={(e) => setAuthor(e.target.value)} /></Field>
      <Field label="Tags" description="Separate them with commas."><Input value={tags} maxLength={600} onChange={(e) => setTags(e.target.value)} /></Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm">Save</Button>
        <Button type="button" size="sm" variant="ghost" onClick={done}>Cancel</Button>
      </div>
    </form>
  );
};

export const ItemDialog: React.FC<{ doc: LibraryDoc; doings: ItemDoings; busy: boolean; note: string; accountKeeps: boolean; onClose: () => void }> = ({ doc, doings, busy, note, accountKeeps, onClose }) => {
  const [editing, setEditing] = useState(false);
  const link = doc.kept === 'link';
  const page = doc.pageUrl ?? doc.fileUrl;
  const progress = progressWords(doc);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent size="lg" className="flex max-h-[calc(100dvh-2rem)] flex-col gap-5 overflow-y-auto">
        <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-4 sm:grid-rows-[auto_1fr] sm:gap-x-5 sm:gap-y-3">
          <div aria-hidden className={cn('relative aspect-[2/3] w-20 self-start overflow-hidden sm:row-span-2 sm:w-32', RADIUS_CONTROL, HAIRLINE)}><ItemCover doc={doc} size="card" /></div>
          <div className="flex min-w-0 flex-col gap-3">
            <DialogHeader className="gap-1">
              <DialogTitle className={WRAP_TEXT}>{doc.title}</DialogTitle>
              <DialogDescription className={doc.author ? undefined : 'sr-only'}>{doc.author ?? kindWords(doc)}</DialogDescription>
            </DialogHeader>
            {progress ? (
              <div className="flex items-center gap-3">
                <Progress size="sm" value={progressOf(doc)} label="Read so far" valueText={progress} className="max-w-48 flex-1" />
                <span className={cn('min-w-0 text-xs leading-4', MUTED)}>{[progress, doc.place?.label].filter(Boolean).join(', ')}</span>
              </div>
            ) : null}
          </div>
          <div className="col-span-2 flex flex-wrap gap-2 self-start [&>*]:grow sm:col-span-1 sm:[&>*]:grow-0">
            {link ? (
              page ? <a href={page} target="_blank" rel="noopener noreferrer" className={buttonClasses()}><ArrowUpRight /> Open the page</a> : null
            ) : (
              <Button onClick={() => doings.read(doc)}><BookOpen /> {progress ? 'Continue' : 'Read'}</Button>
            )}
            <Button variant="outline" disabled={busy} onClick={() => doings.use(doc)}><MessageSquare /> Use in a new chat</Button>
          </div>
        </div>

        {note ? <p role="status" className={cn('m-0 text-sm leading-5', INK)}>{note}</p> : null}

        {editing ? (
          <Edit doc={doc} done={() => setEditing(false)} />
        ) : (
          <dl className="m-0 text-sm leading-5">
            <Fact name="Kind">{[kindWords(doc), doc.pageCount ? `${doc.pageCount} pages` : null].filter(Boolean).join(', ')}</Fact>
            {storedSizeWords(doc) ? <Fact name="Size">{link ? storedSizeWords(doc) : `${storedSizeWords(doc)}${doc.kept === 'device' ? ', on this device only' : ''}`}</Fact> : null}
            <Fact name="From">{page ? <Out href={page}>{sourceWords(doc)}</Out> : sourceWords(doc)}</Fact>
            {doc.licence ? <Fact name="Licence">{doc.licence.url ? <Out href={doc.licence.url}>{doc.licence.words}</Out> : doc.licence.words}</Fact> : null}
            <Fact name="Added">
              {formatModified(doc.createdAt)}
              {doc.chatId ? <> <button type="button" className={cn(LINK, 'cursor-pointer bg-transparent p-0')} onClick={() => doings.openChat(doc.chatId!)}>from a chat</button></> : null}
            </Fact>
            {doc.tags.length ? <Fact name="Tags"><span className="flex flex-wrap gap-1.5">{doc.tags.map((t) => <span key={t} className={cn(CHIP, 'border-transparent text-xs', hueChip(1))}>{t}</span>)}</span></Fact> : null}
          </dl>
        )}

        {doc.highlights.length ? (
          <section aria-label="Highlights">
            <h3 className={cn('m-0 mb-2 text-sm font-semibold', INK)}>Highlights <span className={cn('font-normal', MUTED)}>{doc.highlights.length}</span></h3>
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {doc.highlights.map((h) => (
                <li key={h.id} className="text-sm leading-6">
                  <p className={cn('m-0', INK, WRAP_TEXT)}><mark className={cn('box-decoration-clone px-0.5 text-[var(--ds-ink)]', RADIUS_CONTROL, HUE_SOFT_BG[h.hue - 1])}>{h.text}</mark></p>
                  {h.note ? <p className={cn('m-0 mt-1', INK, WRAP_TEXT)}>{h.note}</p> : null}
                  <p className={cn('m-0 mt-0.5 flex flex-wrap gap-x-3 text-xs leading-5', MUTED)}>
                    {link ? (h.label ? <span>{h.label}</span> : null) : <button type="button" className={cn(LINK, 'cursor-pointer bg-transparent p-0')} onClick={() => doings.read(doc, { at: h.at, highlightId: h.id })}>{h.label ?? 'Show it in the text'}</button>}
                    {h.asked.map((a, i) => (
                      <button key={`${a.chatId}:${a.turnId}`} type="button" className={cn(LINK, 'cursor-pointer bg-transparent p-0')} onClick={() => doings.openChat(a.chatId)}>
                        {h.asked.length > 1 ? `Open the chat about it (${i + 1})` : 'Open the chat about it'}
                      </button>
                    ))}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <div className="flex flex-wrap gap-2 border-t border-[var(--ds-hairline)] pt-4">
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)} disabled={editing}><Pencil /> Edit details</Button>
          {link ? null : <Button size="sm" variant="ghost" disabled={busy} onClick={() => doings.download(doc)}><Download /> Download</Button>}
          {doc.kept === 'device' && accountKeeps ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => doings.toAccount(doc)}><Cloud /> Keep it in my account</Button> : null}
          {library.canBeLink(doc) ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => doings.keepLink(doc)}><Link2 /> Keep only the link</Button> : null}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => doings.remove(doc)}><Trash2 /> Remove</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
