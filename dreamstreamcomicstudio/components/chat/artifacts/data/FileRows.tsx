// Files someone can look into before keeping them: one row each, opened in place, copied or saved on its own or all at once.
import React, { useId, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { downloadTextFile, triggerDownload } from '../../../../services/chatUtils';
import { createZipBlob } from '../../../../services/zip';
import { Button } from '../../../ds/Button';
import { Collapse } from '../../../ds/Collapse';
import { IconButton } from '../../../ds/IconButton';
import { Icon } from '../../../icons';
import { ChatMarkdown } from '../../ChatMarkdown';
import { useOpenMadeFile } from '../../files/turnFiles';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_MEASURE, WRAP_TEXT } from '../../studioDesign';
import { TableOnly } from '../DataTableCard';
import { CopyText } from './CopyText';
import type { Kept } from './bundleModel';
import { fileStem } from './saveData';

const LINES = 40;

/** A file as it reads: words as words, rows as a table, the rest as it was written. */
export const Inside: React.FC<{ file: Kept }> = ({ file: f }) => {
  const [all, setAll] = useState(false);
  if (!f.content.trim()) return <p className={WIDGET_LABEL}>There is nothing in this file.</p>;
  if (f.look === 'table') return <TableOnly data={f.table!} />;
  if (f.look === 'words') return <div className={WIDGET_MEASURE}><ChatMarkdown text={f.content} /></div>;
  const lines = f.content.replace(/\n$/, '').split('\n');
  return (
    <>
      <pre dir="ltr" tabIndex={0} aria-label={f.name} className={cn('m-0 overflow-x-auto bg-[var(--ds-well)] px-3 py-2.5 font-mono', WIDGET_LABEL_SIZE, 'font-mono', INK, RADIUS_CONTROL)}>{(all ? lines : lines.slice(0, LINES)).join('\n')}</pre>
      {!all && lines.length > LINES ? <Button size="sm" variant="ghost" className="-ms-3 mt-1" onClick={() => setAll(true)}>{`Show all ${lines.length.toLocaleString()} lines`}</Button> : null}
    </>
  );
};

const Row: React.FC<{ file: Kept; own: boolean }> = ({ file: f, own }) => {
  const openFile = useOpenMadeFile();
  const save = () => downloadTextFile(f.name.split('/').pop()!, f.content, f.mime);
  // With no reader on the page the file itself is the way on.
  const read = () => void openFile({ name: f.name, blob: new Blob([f.content], { type: f.mime }), mime: f.mime, part: !own }).then((taken) => {
    if (!taken) save();
  });
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li className="border-0 border-t border-solid border-[var(--ds-hairline-soft)]">
      <div className="flex items-center gap-1">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={cn('flex min-w-0 flex-1 items-center gap-3 py-2 text-start can-hover:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}>
          <Icon name={f.icon} size={20} className={cn('shrink-0', MUTED)} />
          <span className="min-w-0 flex-1">
            <span className={cn('block', WIDGET_BODY, WRAP_TEXT, 'font-semibold')}><bdi>{f.label || f.name}</bdi></span>{' '}
            <span className={cn('block', WIDGET_LABEL, WRAP_TEXT)}>{f.label ? <><bdi>{f.name}</bdi>, {f.much.toLowerCase()}</> : f.much}{f.cut ? '. Only the first part was kept' : ''}</span>
          </span>
          <Icon name="chevron-down" size={16} className={cn('shrink-0', MUTED, TRANSITION, open && 'rotate-180')} />
        </button>
        <IconButton label={`Open ${f.name}`} onClick={read}><Icon name="expand" size={16} /></IconButton>
        <CopyText label={`Copy ${f.name}`} text={() => f.content} />
        <IconButton label={`Download ${f.name}`} onClick={save}><Icon name="download" size={16} /></IconButton>
      </div>
      <Collapse open={open} id={id} innerClassName="min-w-0"><div className="pb-4 pt-1"><Inside file={f} /></div></Collapse>
    </li>
  );
};

/** `own`: the files are the card's own (a `resource_bundle`), so the reader finds them again by name. */
export const FileRows: React.FC<{ files: readonly Kept[]; own?: boolean; className?: string }> = ({ files, own = false, className }) => <ul className={cn('m-0 list-none p-0', className)}>{files.map((f) => <Row key={f.id} file={f} own={own} />)}</ul>;

/** One press keeps them all: one file as it is, several in a zip file. */
export const KeepAll: React.FC<{ files: readonly Kept[]; title?: string }> = ({ files, title }) => {
  const save = () => {
    const [only] = files;
    if (files.length === 1) downloadTextFile(only.name.split('/').pop()!, only.content, only.mime);
    else triggerDownload(`${fileStem(title, 'files')}.zip`, createZipBlob(files.map((f) => ({ name: f.name, content: f.content }))));
  };
  return <Button size="sm" variant="secondary" onClick={save}><Icon name="download" size={16} />{files.length === 1 ? 'Download' : 'Download all'}</Button>;
};
