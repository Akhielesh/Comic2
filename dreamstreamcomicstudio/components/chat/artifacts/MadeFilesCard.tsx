import React, { useMemo, useState } from 'react';
import { Check, Download, Eye, EyeOff, File, FileArchive, FileCode2, FileSpreadsheet, FileText, FileX2, Globe, Presentation, type LucideIcon } from 'lucide-react';
import type { MadeFile, MadeFilesArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { formatBytes } from '../../../services/chatLibrary';
import { triggerDownload } from '../../../services/chatUtils';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { CLIP_TEXT, FOCUS_RING, HUE_SOFT_BG, HUE_TEXT, RADIUS_CONTROL, STATUS_INK, WRAP_TEXT } from '../studioDesign';
import { WebsiteCard } from '../WebsiteCard';
import { Surface, SurfaceSubtitle, SurfaceTitle, useCompact } from './kit';
import { fileBytes, fileText, hasReadableStart, isPageFile, kindOf, nameParts, pageOf, readMadeFiles, type MadeKind } from './madeFiles.model';

// Files a script made for the person (run_python). The bytes are in the chat itself, so a file can be saved again from
// an old answer or another device. One line a file; a file the chat could not keep is named with the reason.
//  - compact: the lines.
//  - detailed: the first lines of a table, text or code on request, and a web page shown as the page it is.

/** A look at a file, not a reader: enough lines to know it is the right one. */
const START_BYTES = 1_800;

// Icon tiles only: the words beside them stay ink.
const LOOK: Record<MadeKind, { Icon: LucideIcon; tile: string }> = {
  table: { Icon: FileSpreadsheet, tile: cn(HUE_SOFT_BG[5], HUE_TEXT[5]) },
  page: { Icon: Globe, tile: cn(HUE_SOFT_BG[6], HUE_TEXT[6]) },
  pdf: { Icon: FileText, tile: cn(HUE_SOFT_BG[1], HUE_TEXT[1]) },
  archive: { Icon: FileArchive, tile: cn(HUE_SOFT_BG[2], HUE_TEXT[2]) },
  code: { Icon: FileCode2, tile: cn(HUE_SOFT_BG[4], HUE_TEXT[4]) },
  slides: { Icon: Presentation, tile: cn(HUE_SOFT_BG[3], HUE_TEXT[3]) },
  text: { Icon: FileText, tile: 'bg-[var(--ds-well-strong)] text-[var(--ds-ink)]' },
  file: { Icon: File, tile: 'bg-[var(--ds-well-strong)] text-[var(--ds-ink)]' }
};

const DownloadOne: React.FC<{ file: MadeFile; alone: boolean; onFail: () => void }> = ({ file, alone, onFail }) => {
  const [saved, setSaved] = useState(false);
  const { base } = nameParts(file.name);
  const save = () => {
    const bytes = fileBytes(file);
    if (!bytes) return onFail();
    triggerDownload(base, new Blob([bytes], { type: file.mimeType }));
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1500);
  };
  const Icon = saved ? Check : Download;
  // In a list the word would repeat on every line, and the list has its own Download all.
  return alone ? (
    <Button variant="outline" size="sm" aria-label={`Download ${base}`} onClick={save}>
      <Icon aria-hidden="true" className="size-3.5" /> Download
    </Button>
  ) : (
    <IconButton label={`Download ${base}`} variant="outline" onClick={save}>
      <Icon className="size-3.5" />
    </IconButton>
  );
};

const FileLine: React.FC<{ file: MadeFile; alone: boolean; open: boolean; onLook?: () => void }> = ({ file, alone, open, onLook }) => {
  const [failed, setFailed] = useState(false);
  const { kind, word } = kindOf(file.name);
  const { Icon, tile } = LOOK[kind];
  const { folder, base, stem, ext } = nameParts(file.name);
  const facts = [word, file.size ? formatBytes(file.size) : 'Empty', ...(folder ? [`in ${folder}`] : [])].join(' · ');
  const start = open && !isPageFile(file) ? fileText(file, START_BYTES) : '';
  const problem = failed ? 'This file could not be read. Ask for it again.' : !file.dataUrl ? file.note || 'This file was not kept.' : '';
  return (
    <li>
      <div className="flex items-center gap-2.5 px-3 py-2">
        <span aria-hidden="true" className={cn('flex size-8 shrink-0 items-center justify-center', RADIUS_CONTROL, file.dataUrl ? tile : 'bg-[var(--ds-well)] text-[var(--ds-muted)]')}>
          {file.dataUrl ? <Icon className="size-4" /> : <FileX2 className="size-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p title={file.name} className="m-0 flex min-w-0 text-[13px] font-medium leading-5 text-[var(--ds-ink)]">
            <span className={CLIP_TEXT}>{stem}</span>
            <span className="shrink-0">{ext}</span>
          </p>
          <p className={cn('m-0 text-[11px] leading-4 tabular-nums text-[var(--ds-muted)]', CLIP_TEXT)}>{facts}</p>
          {problem ? <p role={failed ? 'alert' : undefined} className={cn('m-0 mt-0.5 text-[11px] leading-4', STATUS_INK.attention, WRAP_TEXT)}>{problem}</p> : null}
        </div>
        {onLook ? (
          <IconButton label={open ? `Hide ${base}` : `Look inside ${base}`} aria-expanded={open} onClick={onLook}>
            {open ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          </IconButton>
        ) : null}
        {file.dataUrl ? <DownloadOne file={file} alone={alone} onFail={() => setFailed(true)} /> : null}
      </div>
      {start ? (
        <pre
          tabIndex={0}
          role="group"
          aria-label={`The start of ${base}`}
          className={cn('!my-0 max-h-44 overflow-auto !rounded-none !border-0 px-3 py-2 font-mono text-[11px] leading-4 text-[var(--ds-ink)]', FOCUS_RING, 'focus-visible:-outline-offset-2')}
          style={{ background: 'var(--ds-well)' }}
        >
          {start}
          {file.size > START_BYTES ? '\n…' : ''}
        </pre>
      ) : null}
    </li>
  );
};

/** Every file in one .zip, folders kept. The zip code loads on the first press. */
const DownloadAll: React.FC<{ files: MadeFile[] }> = ({ files }) => {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const save = async () => {
    setState('busy');
    try {
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      for (const file of files) {
        const bytes = fileBytes(file);
        if (!bytes) throw new Error('unreadable');
        zip.file(file.name, bytes);
      }
      triggerDownload('dreamstream-files.zip', await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }));
      setState('idle');
    } catch {
      setState('failed');
    }
  };
  return (
    <div className="flex flex-col items-end gap-0.5">
      <Button variant="outline" size="sm" loading={state === 'busy'} onClick={() => void save()}>
        {state === 'busy' ? null : <FileArchive aria-hidden="true" className="size-3.5" />} Download all
      </Button>
      {state === 'failed' ? <p role="alert" className={cn('m-0 text-[11px] leading-4', STATUS_INK.attention)}>That did not work. Save the files one by one.</p> : null}
    </div>
  );
};

export const MadeFilesCard: React.FC<{ data: MadeFilesArtifact }> = ({ data }) => {
  const compact = useCompact();
  const files = useMemo(() => readMadeFiles(data), [data]);
  // A site opens on its own first page.
  const firstPage = files.find((f) => isPageFile(f) && /^index\.html?$/i.test(nameParts(f.name).base)) ?? files.find(isPageFile);
  /** The file being looked at: the first page until the person chooses, then their choice (null: none). */
  const [picked, setPicked] = useState<string | null>();
  const looking = compact ? null : picked === undefined ? firstPage?.name ?? null : picked;
  const page = files.find((f) => f.name === looking && isPageFile(f));
  const html = useMemo(() => (page ? pageOf(page) : ''), [page]);

  if (!files.length) {
    return (
      <Surface>
        <p className="m-0 px-3 py-3 text-[13px] text-[var(--ds-muted)]">There are no files here.</p>
      </Surface>
    );
  }
  // A page on its own needs no line above it: its card has its name, its size on screen and its Download.
  if (files.length === 1 && page) return <WebsiteCard code={html} />;

  const kept = files.filter((f) => f.dataUrl);
  const more = typeof data.more === 'number' && data.more > 0 ? data.more : 0;
  return (
    <>
      <Surface
        header={
          files.length > 1 ? (
            <>
              <SurfaceTitle>{data.title?.trim() || `${files.length + more} files`}</SurfaceTitle>
              <SurfaceSubtitle className="tabular-nums">{kept.length ? `${formatBytes(kept.reduce((sum, f) => sum + f.size, 0))} together` : 'None of them could be kept'}</SurfaceSubtitle>
            </>
          ) : undefined
        }
        right={kept.length > 1 ? <DownloadAll files={kept} /> : undefined}
      >
        <ul className={cn('m-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0', files.length > 1 && 'border-t border-[var(--ds-hairline-soft)]')}>
          {files.map((file) => (
            <FileLine
              key={file.name}
              file={file}
              alone={files.length === 1}
              open={looking === file.name}
              onLook={!compact && (isPageFile(file) || hasReadableStart(file)) ? () => setPicked(looking === file.name ? null : file.name) : undefined}
            />
          ))}
        </ul>
        {more ? <p className="m-0 border-t border-[var(--ds-hairline-soft)] px-3 py-2 text-[11px] leading-4 text-[var(--ds-muted)]">{`${more} more ${more === 1 ? 'file was' : 'files were'} left out.`}</p> : null}
      </Surface>
      {page ? <WebsiteCard key={page.name} code={html} /> : null}
    </>
  );
};
