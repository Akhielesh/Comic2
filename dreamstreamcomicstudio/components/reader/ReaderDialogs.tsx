// The three small windows of the reader: what is known about the file, the keys, and where a link goes before it is
// followed.
import React from 'react';
import { cn } from '../../lib/utils';
import { sizeWords } from '../../shared/library/words';
import type { LibraryDoc } from '../../shared/library/types';
import type { OpenFile, ReaderCapabilities, ReaderPosition } from '../../services/reader/types';
import { INK, MUTED, WIDGET_LABEL, WRAP_TEXT } from '../chat/studioDesign';
import { Button, buttonClasses } from '../ds/Button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ds/Dialog';
import { toast } from '../ds/Toast';
import { copyWords } from './marks';
import { kindWords, nameOf, pageOf, safeLink } from './words';

const FROM: Record<OpenFile['source']['from'], string> = {
  attachment: 'A message in your chat',
  made: 'Made in an answer',
  library: 'Your library',
  email: 'Your mail',
  link: 'The web',
  zip: 'Inside a zip folder',
  bytes: 'This device'
};

export const DetailsDialog: React.FC<{ file: OpenFile; doc: LibraryDoc | null; position: ReaderPosition | null; capabilities: ReaderCapabilities | null; onClose: () => void }> = ({ file, doc, position, capabilities, onClose }) => {
  const { about } = file.request;
  const steps = capabilities?.steps;
  const page = pageOf(file.request);
  const licence = about?.licence ?? doc?.licence;
  const rows: [string, React.ReactNode][] = [
    ['Name', file.name],
    ...(about?.title && about.title !== file.name ? [['Title', about.title] as [string, string]] : []),
    ...((about?.author ?? doc?.author) ? [['Author', about?.author ?? doc?.author] as [string, string]] : []),
    ['Kind', kindWords(file)],
    ['Size', sizeWords(file.size)],
    ...(steps ? [[steps.many[0].toUpperCase() + steps.many.slice(1), steps.count.toLocaleString()] as [string, string]] : []),
    ...(position ? [['Read', `${Math.round(position.percent)}%`] as [string, string]] : []),
    ['From', page ? (safeLink(page)?.to ?? FROM[file.source.from]) : FROM[file.source.from]],
    ['Library', doc ? (doc.kept === 'link' ? 'Only its link' : 'Kept') : 'Not kept'],
    ...(licence ? [['Rights', licence.words] as [string, string]] : [])
  ];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader><DialogTitle>Details</DialogTitle></DialogHeader>
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5">
          {rows.map(([name, value]) => (
            <React.Fragment key={name}>
              <dt className={WIDGET_LABEL}>{name}</dt>
              <dd className={cn('m-0 text-[length:var(--ds-text-base)] leading-5', INK, WRAP_TEXT)}>{value}</dd>
            </React.Fragment>
          ))}
        </dl>
        {file.odd ? <p className={cn('m-0 text-[length:var(--ds-text-sm)] leading-5', MUTED)}>{file.odd}</p> : null}
      </DialogContent>
    </Dialog>
  );
};

/** Each key with what it does, only the ones this file has a use for. */
export const keyRows = (c: ReaderCapabilities | null, canAsk: boolean): readonly (readonly [string, string])[] => {
  const mac = typeof navigator !== 'undefined' && /Mac|iP(hone|ad|od)/.test(navigator.platform);
  return [
    ...(c?.find ? [[mac ? '⌘ F' : 'Ctrl F', 'Find'] as const] : []),
    ...(c?.steps ? [['G', `Go to a ${c.steps.one}`] as const, ['← →', `${c.steps.one[0].toUpperCase()}${c.steps.one.slice(1)} before, next ${c.steps.one}`] as const] : []),
    ['Page Up, Page Down', 'A screen up or down'],
    ['Home, End', 'The start, the end'],
    ...(c?.zoom || c?.type ? [['+ −', c.zoom ? 'Larger, smaller' : 'Larger text, smaller text'] as const, ['0', 'The usual size'] as const] : []),
    ...(c?.highlight ? [['H', 'Highlight what is marked'] as const] : []),
    ...(canAsk ? [['A', 'Ask about what is marked, or this page'] as const] : []),
    ...(c?.present ? [['P', 'Present the slides'] as const] : []),
    ['B', 'Contents and highlights'],
    ['F', 'Full screen'],
    ['Esc', 'Close what is open'],
    ['?', 'This list']
  ];
};

export const KeysDialog: React.FC<{ rows: readonly (readonly [string, string])[]; onClose: () => void }> = ({ rows, onClose }) => (
  <Dialog open onOpenChange={(open) => !open && onClose()}>
    <DialogContent size="sm" aria-describedby={undefined}>
      <DialogHeader><DialogTitle>Keys</DialogTitle></DialogHeader>
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-5 gap-y-2.5">
        {rows.map(([key, does]) => (
          <React.Fragment key={key}>
            <dt><kbd className={cn('rounded-[var(--ds-radius-sm)] border border-[var(--ds-hairline)] bg-[var(--ds-well)] px-1.5 py-0.5 font-sans text-xs', INK)}>{key}</kbd></dt>
            <dd className={cn('m-0 text-[length:var(--ds-text-base)] leading-5', INK)}>{does}</dd>
          </React.Fragment>
        ))}
      </dl>
    </DialogContent>
  </Dialog>
);

export const LinkDialog: React.FC<{ url: string; onClose: () => void }> = ({ url, onClose }) => {
  const link = safeLink(url);
  const copy = async () => {
    toast((await copyWords(link?.mail ? link.to : (link?.url ?? url))) ? { title: 'Address copied' } : { title: 'Not copied', message: 'Your browser did not allow it.', tone: 'attention' });
    onClose();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{link ? (link.mail ? 'Write to this address?' : `Open ${link.to}?`) : 'This link was not opened'}</DialogTitle>
          <DialogDescription>{link ? (link.mail ? `Your mail app opens with a new message.${link.less ? ' The link also filled in other receivers or words. They are left out.' : ''}` : 'The link is in this file. It opens in a new tab.') : 'It does not lead to a web page or a mail address.'}</DialogDescription>
        </DialogHeader>
        <p className={cn('m-0 max-h-32 overflow-y-auto rounded-[var(--ds-radius-control)] bg-[var(--ds-well)] px-3 py-2 text-[length:var(--ds-text-sm)] leading-5', INK, WRAP_TEXT)}>{link?.mail ? link.to : (link?.url ?? url)}{link?.subject ? <span className="mt-1 block">Subject: {link.subject}</span> : null}</p>
        <DialogFooter>
          <Button variant="outline" onClick={() => void copy()}>Copy address</Button>
          {link ? (
            <a href={link.url} target="_blank" rel="noopener noreferrer" onClick={onClose} className={buttonClasses({})}>{link.mail ? 'Write a mail' : 'Open in a new tab'}</a>
          ) : (
            <Button onClick={onClose}>Close</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
