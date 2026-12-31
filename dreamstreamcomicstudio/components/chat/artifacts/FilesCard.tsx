import React, { useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Download, Maximize2, MessageSquarePlus } from 'lucide-react';
import type { FilesArtifact, MadeFile, MadeFileLook } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { formatBytes } from '../../../services/chatLibrary';
import { triggerDownload } from '../../../services/chatUtils';
import { createZipBlob } from '../../../services/zip';
import { Button } from '../../ds/Button';
import { Collapse } from '../../ds/Collapse';
import { IconButton } from '../../ds/IconButton';
import { LightboxDialog } from '../../ds/Lightbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ds/Tabs';
import { Icon, iconForFile } from '../../icons';
import { PictureActions } from '../PictureActions';
import { useOpenMadeFile } from '../files/turnFiles';
import { useChatPanel } from '../panelContext';
import {
  CLIP_TEXT, FOCUS_RING, HAIRLINE, HUE_TEXT, RADIUS_CONTROL, TONE_TEXT, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_MEASURE, WIDGET_TITLE,
  WIDGET_VALUE, WRAP_TEXT
} from '../studioDesign';
import {
  blobOf, bytesOf, factsOf, figureColumns, hueOf, isPicture, isWords, leftWords, pageParts, partsOf, readFiles, wordsOf, zipName
} from './filesCard.model';
import { Surface, SurfaceSubtitle, SurfaceTitle, useCompact, useWidgetView } from './kit';

// The files a script made, to keep (server: ai/tools/runPython.ts).
//
//  - Every file says what it is, how much is in it and how big it is, and is one press from the person's device.
//  - Pressing a file opens a look inside it: the first rows of a table, sheet by sheet; how a document opens; the
//    slides; what a zip holds; the picture. The look was taken from the file itself when it was made.
//  - compact: the names, closed. Detailed: the first one open.
//  - "Open" shows the whole of it in the reader, where it can be searched, marked and asked about.
//  - A file from a script that stopped early says so, and one too big to keep in a chat is named, with what to ask for.

const ROWS_COMPACT = 3;
const ROWS_DETAILED = 8;
/** Text up to this size can be read whole on the card. */
const READABLE = 400_000;
/** The first one is open unless the person chose; -1 is all closed. */
const NOT_CHOSEN = -2;

/** A scroller a keyboard can reach. */
const scroller = (label: string) => ({ role: 'group', tabIndex: 0, 'aria-label': label }) as const;
const UNDER = cn('m-0 mt-2', WIDGET_CAPTION);

/** What kind of file it is, or the picture itself. */
const FileMark: React.FC<{ file: MadeFile }> = ({ file }) =>
  isPicture(file) ? (
    <img src={file.dataUri} alt="" className={cn('size-9 shrink-0 object-cover', HAIRLINE, RADIUS_CONTROL)} />
  ) : (
    <span aria-hidden="true" className={cn('flex w-9 shrink-0 justify-center', HUE_TEXT[hueOf(file)] ?? 'text-[var(--ds-muted)]')}>
      <Icon name={iconForFile(file.name, iconForFile(file.mimeType))} size={28} tone />
    </span>
  );

/** "charts/sales.png", with the folder quieter than the name. */
const FileName: React.FC<{ name: string }> = ({ name }) => {
  const { folder, file } = partsOf(name);
  return (
    <>
      {folder ? <span className="font-normal text-[var(--ds-muted)]">{folder}</span> : null}
      {file}
    </>
  );
};

type TableLook = Extract<MadeFileLook, { kind: 'table' }>;

const Rows: React.FC<{ columns?: readonly string[]; rows: readonly (readonly string[])[]; width: number }> = ({ columns, rows, width }) => {
  const figures = useMemo(() => figureColumns(rows, width), [rows, width]);
  const cell = 'max-w-64 truncate border-b border-[var(--ds-hairline-soft)] py-1.5 pr-4 last:pr-0';
  return (
    <table className="min-w-full border-separate border-spacing-0 text-left text-[length:var(--ds-text-sm)] leading-5">
      {columns ? (
        <thead>
          <tr>
            {columns.map((name, c) => (
              <th key={c} scope="col" title={name} className={cn(cell, 'font-semibold text-[var(--ds-ink)]', figures[c] && 'text-right')}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
      ) : null}
      <tbody>
        {rows.map((row, r) => (
          <tr key={r} className="[&:last-child>td]:border-b-0">
            {Array.from({ length: width }, (_, c) => (
              <td key={c} title={row[c] || undefined} className={cn(cell, 'text-[var(--ds-ink)]', figures[c] && 'text-right tabular-nums')}>
                {row[c] ?? ''}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
};

const Sheet: React.FC<{ sheet: TableLook['sheets'][number]; name: string }> = ({ sheet, name }) => {
  const shown = sheet.rows.length;
  const width = Math.max(sheet.columns.length, ...sheet.rows.map((r) => r.length), 0);
  if (!width) return <p className={cn('m-0', WIDGET_LABEL)}>This sheet is empty.</p>;
  const rest = [
    sheet.total !== undefined && sheet.total > shown ? `The first ${shown} of ${sheet.total.toLocaleString('en')} rows` : '',
    sheet.width > width ? `${width} of ${sheet.width} columns` : ''
  ].filter(Boolean);
  return (
    <>
      <div {...scroller(`Rows of ${name}`)} className={cn('ds-fade-edge-x overflow-x-auto overscroll-x-contain', RADIUS_CONTROL, FOCUS_RING)}>
        <Rows columns={sheet.columns} rows={sheet.rows} width={width} />
      </div>
      {rest.length ? <p className={UNDER}>{rest.join(', ')}. The file has them all.</p> : null}
    </>
  );
};

const TableInside: React.FC<{ look: TableLook; file: MadeFile }> = ({ look, file }) => {
  if (look.sheets.length < 2) return look.sheets[0] ? <Sheet sheet={look.sheets[0]} name={file.name} /> : null;
  return (
    <Tabs defaultValue="0">
      <TabsList label={`Sheets of ${file.name}`} size="sm">
        {look.sheets.map((s, i) => <TabsTrigger key={i} value={String(i)}>{s.name || `Sheet ${i + 1}`}</TabsTrigger>)}
      </TabsList>
      {look.sheets.map((s, i) => <TabsContent key={i} value={String(i)}><Sheet sheet={s} name={s.name || `sheet ${i + 1}`} /></TabsContent>)}
      {look.more ? <p className={UNDER}>{`${look.more} more ${look.more === 1 ? 'sheet is' : 'sheets are'} in the file.`}</p> : null}
    </Tabs>
  );
};

const TextInside: React.FC<{ look: Extract<MadeFileLook, { kind: 'text' }>; file: MadeFile }> = ({ look, file }) => {
  const [all, setAll] = useState(false);
  const text = useMemo(() => (all ? wordsOf(file) : look.text), [all, file, look.text]);
  const lines = look.text ? look.text.split('\n').length : 0;
  const more = look.lines > lines || file.bytes > new TextEncoder().encode(look.text).length + 3;
  return (
    <>
      <pre {...scroller(`Text of ${file.name}`)} className={cn('m-0 max-h-80 overflow-auto whitespace-pre-wrap border-l border-[var(--ds-hairline)] pl-4 font-mono text-[length:var(--ds-text-sm)] leading-5 text-[var(--ds-ink)]', WRAP_TEXT, FOCUS_RING)}>{text}</pre>
      {more && !all ? (
        <p className={cn(UNDER, 'flex flex-wrap items-center gap-x-2')}>
          {look.lines > lines ? `The first ${lines} of ${look.lines.toLocaleString('en')} lines.` : 'The start of the text.'}
          {isWords(file) && file.bytes <= READABLE ? <Button variant="link" size="sm" className="h-auto px-0 py-0 text-xs" onClick={() => setAll(true)}>Show all of it</Button> : null}
        </p>
      ) : null}
    </>
  );
};

const PageInside: React.FC<{ look: Extract<MadeFileLook, { kind: 'page' }>; file: MadeFile }> = ({ look, file }) => {
  const parts = useMemo(() => pageParts(look.blocks), [look.blocks]);
  const title = look.title && look.blocks[0]?.text !== look.title && !look.blocks.some((b) => b.as === 'title') ? look.title : '';
  const shown = look.blocks.reduce((n, b) => n + b.text.split(' ').length, 0);
  const holds = [
    look.pages ? `${look.pages} ${look.pages === 1 ? 'page' : 'pages'}` : '',
    look.tables ? `${look.tables} ${look.tables === 1 ? 'table' : 'tables'}` : '',
    look.pictures ? `${look.pictures} ${look.pictures === 1 ? 'picture' : 'pictures'}` : ''
  ].filter(Boolean);
  if (!parts.length && !title) return <p className={cn('m-0', WIDGET_LABEL)}>There is no text to show from this file. Download it to see it.</p>;
  const whole = (look.pages ?? 1) === 1 && look.words <= shown;
  return (
    <>
      <div {...scroller(`How ${file.name} opens`)} className={cn('max-h-96 overflow-auto border-l border-[var(--ds-hairline)] pl-4', FOCUS_RING)}>
        <div className={cn('flex flex-col gap-2', WIDGET_MEASURE)}>
          {title ? <p className={WIDGET_TITLE}>{title}</p> : null}
          {parts.map((part, i) => {
            if (part.as === 'table') return <div key={i} className="overflow-x-auto"><Rows rows={part.rows} width={Math.max(...part.rows.map((r) => r.length))} /></div>;
            if (part.as === 'list') return <ul key={i} className={cn('m-0 list-disc space-y-1 pl-5', WIDGET_BODY)}>{part.items.map((item, n) => <li key={n}>{item}</li>)}</ul>;
            if (part.as === 'title') return <p key={i} className={WIDGET_TITLE}>{part.text}</p>;
            return <p key={i} className={cn('m-0', part.as === 'heading' ? cn('mt-2', WIDGET_VALUE) : WIDGET_BODY)}>{part.text}</p>;
          })}
        </div>
      </div>
      <p className={UNDER}>{whole ? 'All its words, without the layout.' : `How it opens, without the layout.${holds.length ? ` The file has ${holds.join(', ')}.` : ''}`}</p>
    </>
  );
};

const SlidesInside: React.FC<{ look: Extract<MadeFileLook, { kind: 'slides' }>; file: MadeFile }> = ({ look, file }) => (
  <>
    <ol {...scroller(`Slides of ${file.name}`)} className={cn('ds-fade-edge-x m-0 flex list-none snap-x gap-3 overflow-x-auto overscroll-x-contain p-1', RADIUS_CONTROL, FOCUS_RING)}>
      {look.slides.map((slide, i) => (
        <li key={i} className={cn('flex aspect-video w-60 shrink-0 snap-start flex-col gap-1 overflow-hidden px-4 py-3', HAIRLINE, RADIUS_CONTROL)}>
          <span className={cn('line-clamp-2', WIDGET_VALUE)}>{slide.title || `Slide ${i + 1}`}</span>
          <span className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', WIDGET_CAPTION)}>
            {slide.lines.map((line, n) => <span key={n} className="truncate">{line}</span>)}
          </span>
          <span className={cn('flex justify-between gap-2', WIDGET_CAPTION)}>
            <span>{i + 1}</span>
            {slide.pictures ? <span>{slide.pictures === 1 ? '1 picture' : `${slide.pictures} pictures`}</span> : null}
          </span>
        </li>
      ))}
    </ol>
    <p className={UNDER}>{look.total > look.slides.length ? `The first ${look.slides.length} of ${look.total} slides, their words only.` : 'The words on each slide, without its design.'}</p>
  </>
);

const ListInside: React.FC<{ look: Extract<MadeFileLook, { kind: 'list' }>; file: MadeFile }> = ({ look, file }) => (
  <>
    <ul {...scroller(`Files in ${file.name}`)} className={cn('m-0 max-h-72 list-none overflow-auto p-0', RADIUS_CONTROL, FOCUS_RING)}>
      {look.items.map((item, i) => (
        <li key={i} className="flex items-center gap-2 py-1">
          <Icon name={iconForFile(item.name)} size={16} className="text-[var(--ds-muted)]" />
          <span title={item.name} className={cn('flex-1', WIDGET_BODY, CLIP_TEXT)}>{item.name}</span>
          <span className={cn('shrink-0', WIDGET_CAPTION)}>{formatBytes(item.bytes)}</span>
        </li>
      ))}
    </ul>
    {look.total > look.items.length ? <p className={UNDER}>{`The first ${look.items.length} of ${look.total.toLocaleString('en')} files.`}</p> : null}
  </>
);

const canLook = (file: MadeFile): boolean => isPicture(file) || !!file.look;

const Inside: React.FC<{ file: MadeFile; onPicture: () => void }> = ({ file, onPicture }) => {
  const { look } = file;
  if (isPicture(file)) {
    return (
      <button type="button" onClick={onPicture} aria-label={`Open the picture ${file.name}`} className={cn('block max-w-full cursor-zoom-in overflow-hidden', RADIUS_CONTROL, FOCUS_RING)}>
        <img src={file.dataUri} alt={file.name} className="block max-h-96 max-w-full overflow-hidden object-contain" />
      </button>
    );
  }
  if (!look) return null;
  if (look.kind === 'table') return <TableInside look={look} file={file} />;
  if (look.kind === 'text') return <TextInside look={look} file={file} />;
  if (look.kind === 'page') return <PageInside look={look} file={file} />;
  if (look.kind === 'slides') return <SlidesInside look={look} file={file} />;
  return <ListInside look={look} file={file} />;
};

/** What else can be done with a file, besides keeping it. */
const FileActions: React.FC<{ file: MadeFile }> = ({ file }) => {
  const openPanel = useChatPanel();
  const [said, setSaid] = useState('');
  const copy = () => {
    if (!navigator.clipboard?.writeText) return setSaid('Copying is not allowed here');
    navigator.clipboard.writeText(wordsOf(file)).then(() => setSaid('Copied'), () => setSaid('Copying is not allowed here'));
  };
  // The composer takes it from here: it says so itself when a file does not fit in the message.
  const use = () => window.dispatchEvent(new CustomEvent('dreamstream:attach', { detail: { name: partsOf(file.name).file, mimeType: file.mimeType, dataUrl: file.dataUri } }));
  if (!isWords(file) && !openPanel) return null;
  return (
    <div className="-ml-2 mt-2 flex flex-wrap items-center gap-1">
      {isWords(file) ? (
        <Button variant="ghost" size="sm" onClick={copy}>
          {said === 'Copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} <span aria-live="polite">{said || 'Copy the text'}</span>
        </Button>
      ) : null}
      {openPanel ? (
        <Button variant="ghost" size="sm" onClick={use} title="Attach it to your next message, to ask about it or change it">
          <MessageSquarePlus aria-hidden="true" /> Use in my next message
        </Button>
      ) : null}
    </div>
  );
};

const PartialNote: React.FC = () => (
  <p className={cn('m-0 mb-2', WIDGET_LABEL)}>
    <span className={TONE_TEXT.warning}>The script stopped before its end, so this file may not be complete.</span>
  </p>
);

const save = (file: MadeFile) => triggerDownload(partsOf(file.name).file, blobOf(file));
/** A spelled-out button that is only its icon on a narrow card. */
const ONLY = '[@container_(max-width:27rem)]:min-w-9 [@container_(max-width:27rem)]:px-2 coarse:min-w-11';

/** `only`: the one file on the card, so its download is spelled out. `leads`: the card has no other name than this file's. */
const FileRow: React.FC<{ file: MadeFile; open: boolean; onToggle: () => void; onPicture: () => void; only: boolean; leads: boolean }> = ({ file, open, onToggle, onPicture, only, leads }) => {
  const id = useId();
  const openFile = useOpenMadeFile();
  // With no reader on the page the file itself is the way on.
  const read = () => void openFile({ name: file.name, blob: blobOf(file), mime: file.mimeType }).then((taken) => {
    if (!taken) save(file);
  });
  const looks = canLook(file) || !!file.partial;
  // What nothing can be shown of is only kept.
  const reads = canLook(file) || /^(?:audio|video|text)\/|\/pdf$/.test(file.mimeType);
  const facts = factsOf(file).join(' · ');
  const words = (
    <>
      <FileMark file={file} />
      <span className="min-w-0 flex-1">
        <span title={file.name} className={cn(leads ? WIDGET_TITLE : cn('block', WIDGET_VALUE, CLIP_TEXT))}><FileName name={file.name} /></span>
        <span className={cn('block', WIDGET_CAPTION)}>
          {facts}
          {file.partial ? <span className={TONE_TEXT.warning}> · May not be complete</span> : null}
        </span>
      </span>
    </>
  );
  return (
    <li className="min-w-0 border-t border-[var(--ds-hairline-soft)] first:border-t-0">
      <div className="flex items-center gap-1 px-[var(--widget-pad)] py-1.5">
        {looks ? (
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            className={`${cn('-ml-1.5 flex min-w-0 flex-1 items-center gap-3 p-1.5 text-left can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, TRANSITION)} ${FOCUS_RING}`}
          >
            {words}
            <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-[var(--ds-muted)] transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', open && 'rotate-180')} />
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3 py-1.5">{words}</div>
        )}
        {only ? (
          <>
            {reads ? (
              <Button variant="outline" size="sm" className={cn('ml-2 [@container_(max-width:27rem)]:ml-0', ONLY)} onClick={read} aria-label={`Open ${file.name}`}>
                <Maximize2 aria-hidden="true" /> <span className="[@container_(max-width:27rem)]:hidden">Open</span>
              </Button>
            ) : null}
            <Button variant="outline" size="sm" className={ONLY} onClick={() => save(file)} aria-label={`Download ${file.name}`}>
              <Download aria-hidden="true" /> <span className="[@container_(max-width:27rem)]:hidden">Download</span>
            </Button>
          </>
        ) : (
          <>
            {reads ? <IconButton label={`Open ${file.name}`} onClick={read}><Maximize2 /></IconButton> : null}
            <IconButton label={`Download ${file.name}`} onClick={() => save(file)}><Download /></IconButton>
          </>
        )}
      </div>
      {looks ? (
        <Collapse open={open} id={id}>
          <div className="px-[var(--widget-pad)] pb-[var(--widget-pad)] pt-1">
            {file.partial ? <PartialNote /> : null}
            <Inside file={file} onPicture={onPicture} />
            <FileActions file={file} />
          </div>
        </Collapse>
      ) : null}
    </li>
  );
};

export const FilesCard: React.FC<{ data: FilesArtifact }> = ({ data }) => {
  const compact = useCompact();
  const files = useMemo(() => readFiles(data), [data]);
  const [chosen, choose] = useWidgetView('file', NOT_CHOSEN);
  const [all, setAll] = useWidgetView('all', false);
  const [picture, setPicture] = useState<number | null>(null);
  const seen = useRef(0);
  const left = leftWords(data?.left);

  const pictures = useMemo(() => files.filter(isPicture), [files]);
  const items = useMemo(() => pictures.map((p) => ({ key: p.name, src: p.dataUri, alt: partsOf(p.name).file })), [pictures]);

  const only = files.length === 1;
  const named = !!data?.title?.trim();
  const leads = only && !named;
  const open = chosen === NOT_CHOSEN ? (compact ? -1 : files.findIndex(canLook)) : chosen;
  const most = compact ? ROWS_COMPACT : ROWS_DETAILED;
  const shown = all || files.length <= most + 1 ? files : files.slice(0, most);
  const title = data?.title?.trim() || (only || !files.length ? '' : `${files.length} files`);
  const bytes = files.reduce((n, f) => n + f.bytes, 0);

  const saveAll = () => triggerDownload(zipName(data?.title), createZipBlob(files.map((f) => ({ name: f.name, content: bytesOf(f) }))));

  if (!files.length) {
    return (
      <Surface header={title ? <SurfaceTitle>{title}</SurfaceTitle> : undefined}>
        <p className={cn('m-0 px-[var(--widget-pad)] pb-[var(--widget-pad)]', !title && 'pt-[var(--widget-pad)]', WIDGET_BODY)}>{left ?? 'There is no file to download here. Ask for it again.'}</p>
      </Surface>
    );
  }

  return (
    <Surface
      header={
        leads ? undefined : (
          <>
            <SurfaceTitle>{title}</SurfaceTitle>
            {only ? null : <SurfaceSubtitle>{named ? `${files.length} files, ${formatBytes(bytes)}` : formatBytes(bytes)}</SurfaceSubtitle>}
          </>
        )
      }
      right={
        only ? undefined : (
          <Button variant="outline" size="sm" onClick={saveAll}>
            <Download aria-hidden="true" /> Download all
          </Button>
        )
      }
    >
      <ul className={cn('m-0 list-none p-0 [container-type:inline-size]', !leads && 'border-t border-[var(--ds-hairline-soft)]')} aria-label={title || 'Files'}>
        {shown.map((file, i) => (
          <FileRow
            key={file.name}
            file={file}
            open={open === i}
            only={only}
            leads={leads}
            onToggle={() => choose(open === i ? -1 : i)}
            onPicture={() => {
              seen.current = pictures.indexOf(file);
              setPicture(seen.current);
            }}
          />
        ))}
      </ul>
      {files.length > shown.length ? (
        <div className="border-t border-[var(--ds-hairline-soft)] px-[var(--widget-pad)] py-1.5">
          <Button variant="ghost" size="sm" className="-ml-2" onClick={() => setAll(true)}>{`Show ${files.length - shown.length} more files`}</Button>
        </div>
      ) : null}
      {left ? <p className={cn('m-0 border-t border-[var(--ds-hairline-soft)] px-[var(--widget-pad)] py-2.5', WIDGET_LABEL)}>{left}</p> : null}
      {items.length ? (
        <LightboxDialog
          open={picture !== null}
          onOpenChange={(next) => {
            if (!next) setPicture(null);
          }}
          items={items}
          index={Math.min(picture ?? seen.current, items.length - 1)}
          onIndexChange={(next) => {
            seen.current = next;
            setPicture(next);
          }}
          label="Pictures"
          actions={(item) => <PictureActions src={item.src ?? ''} name={item.alt.replace(/\.\w+$/, '')} />}
        />
      ) : null}
    </Surface>
  );
};
