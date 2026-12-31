import React, { useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { FileText, Download, Maximize2, Printer, Check, ChevronDown, ChevronUp } from 'lucide-react';
import { ChatMarkdown } from '../ChatMarkdown';
import { downloadTextFile } from '../../../services/chatUtils';
import type { DocumentArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { toast } from '../../ds/Toast';
import { FactList, GlanceMeta, LongBody, Surface, SurfaceBody, SurfaceSubtitle, SurfaceTitle, useCardFrame, useCompact } from './kit';
import { useIsAdmin } from '../../../hooks/useIsAdmin';
import { platformDocsVisible } from '../../../services/platformFlags';
import { downloadPlatformFile, exportMarkdownDocx } from '../../../services/platformExport';
import { friendlyExportError } from '../../comicstudio/export/errors';
import { madeDocument } from '../../../services/reader/madeDocument';
import { useOpenMadeFile } from '../files/turnFiles';
import { RADIUS_CONTROL, STATUS_INK, STATUS_SURFACE, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE } from '../studioDesign';

// A document the assistant wrote, in two sizes:
//  - compact: its name and length, how it opens, and its parts with the first words of each. Pressing it opens it.
//  - detailed: the whole document, with ways to keep it (.md, .html, PDF, Word).

const safeName = (s: string) =>
  (s || 'document').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'document';

const buildHtml = (title: string, bodyHtml: string): string =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/</g, '&lt;')}</title>` +
  `<style>body{font:16px/1.6 -apple-system,Segoe UI,Roboto,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#111}` +
  `h1,h2,h3{line-height:1.25}pre{background:#f4f4f5;padding:12px;border-radius:8px;overflow:auto}` +
  `code{background:#f4f4f5;padding:2px 4px;border-radius:4px}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:6px 10px}` +
  `blockquote{border-left:4px solid #ddd;margin:0;padding-left:16px;color:#555}img{max-width:100%}</style></head>` +
  `<body><h1>${title.replace(/</g, '&lt;')}</h1>${bodyHtml}</body></html>`;

/** Approximate word count of the markdown body. */
const wordCount = (content: string): number => (content.trim() ? content.trim().split(/\s+/).length : 0);

const plainLine = (line: string): string =>
  line.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(?:[-*+]|\d+[.)]|>|\|)\s*(?:\[[ xX]\]\s*)?/, '').replace(/[*_`~|]/g, '').replace(/\s+/g, ' ').trim();

/** Enough for two lines at any width. */
const OPENING_LENGTH = 220;
const joinWords = (was: string, line: string, item: boolean): string => (!was ? line : was.length > OPENING_LENGTH ? was : `${was}${item && !/[.:;!?]$/.test(was) ? '; ' : ' '}${line}`);

export interface DocumentOutline {
  /** The words before its first section, or all of it when it has none. */
  opening: string;
  /** Its sections, with the first words of each. */
  parts: { name: string; opening: string }[];
}

/** What a document says it holds: its opening and its sections, from the Markdown itself. */
export const outlineOf = (content: string): DocumentOutline => {
  const heads: { level: number; name: string; opening: string }[] = [];
  let first = '';
  let fenced = false;
  for (const line of content.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const head = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (head) {
      heads.push({ level: head[1].length, name: plainLine(head[2]), opening: '' });
      continue;
    }
    const words = /^\s*(?:[-*_]\s*){3,}$|^\s*\|?[\s:|-]+$/.test(line) ? '' : plainLine(line);
    if (!words) continue;
    const item = /^\s*(?:[-*+]|\d+[.)])\s/.test(line);
    const at = heads[heads.length - 1];
    if (at) at.opening = joinWords(at.opening, words, item);
    else first = joinWords(first, words, item);
  }
  // The sections are the highest level used more than once: a single heading on top is the title again.
  const level = [1, 2, 3, 4, 5, 6].find((l) => heads.filter((h) => h.level === l).length > 1);
  const parts = heads.filter((h) => h.level === level).map(({ name, opening }) => ({ name, opening }));
  const top = heads.find((h) => h.level !== level && h.opening);
  return { opening: first || (parts.length && heads[0].level === level ? '' : top?.opening ?? ''), parts };
};

/** Shown at most in the glance; the rest are named in one line. */
const MAX_PARTS = 4;

const ActionButton: React.FC<{ onClick: () => void; title?: string; children: React.ReactNode }> = ({ onClick, title, children }) => (
  <Button variant="ghost" size="sm" onClick={onClick} title={title}>{children}</Button>
);

/**
 * "Word (.docx)": the shared platform's Word export (services/platformExport: Markdown → RichDoc → DOCX, built on the
 * device in a lazy chunk). Shown only where the platform rollout admits the person (VITE_PLATFORM_DOCS and the stage).
 */
const WordButton: React.FC<{ title: string; content: string }> = ({ title, content }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const downloadDocx = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const file = await exportMarkdownDocx(content || '', { fileName: title });
      downloadPlatformFile(file);
    } catch (err) {
      setError(friendlyExportError(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="ghost" size="sm" onClick={downloadDocx} loading={busy} title="Download as a Word document">
        {!busy && <Download aria-hidden="true" />} Word (.docx)
      </Button>
      {error && (
        <p role="alert" className={`basis-full border px-2.5 py-1.5 text-xs leading-5 ${RADIUS_CONTROL} ${STATUS_SURFACE.error} ${STATUS_INK.error} [overflow-wrap:anywhere]`}>
          {error}
        </p>
      )}
    </>
  );
};

export const DocumentCard: React.FC<{ data: DocumentArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const outline = useMemo(() => outlineOf(data.content || ''), [data.content]);
  const words = wordCount(data.content || '');
  const bodyRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(true);
  const [copied, setCopied] = useState(false);
  const [printing, setPrinting] = useState(false);
  const base = safeName(data.filename || data.title);
  const showWord = platformDocsVisible(useIsAdmin());

  const openFile = useOpenMadeFile();
  const read = () => {
    const { name, words: text } = madeDocument(data);
    const blob = new Blob([text], { type: 'text/markdown' });
    // With no reader on the page the file itself is the way on.
    void openFile({ name, blob, mime: 'text/markdown' }).then((taken) => {
      if (!taken) downloadMd();
    });
  };

  const downloadMd = () =>
    downloadTextFile(`${base}.md`, `# ${data.title}\n\n${data.content || ''}`, 'text/markdown');

  const downloadHtml = () => {
    // What is kept is what is drawn, so a closed card opens first.
    if (!bodyRef.current) flushSync(() => setExpanded(true));
    const body = bodyRef.current?.innerHTML || '';
    downloadTextFile(`${base}.html`, buildHtml(data.title, body), 'text/html');
  };

  const printPdf = async () => {
    if (printing) return;
    setPrinting(true);
    try {
      const { name, words: text } = madeDocument(data);
      const { printMarkdown } = await import('../../reader/marked/printMarkdown');
      await printMarkdown(text, name);
    } catch {
      toast({ title: 'This did not print', message: 'Open the document and print it from there, or keep it as .html.', tone: 'error' });
    } finally {
      setPrinting(false);
    }
  };

  const copyMd = async () => {
    try { await navigator.clipboard.writeText(`# ${data.title}\n\n${data.content || ''}`); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* noop */ }
  };

  const length = [`${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`, words > 220 && `${Math.round(words / 220)} min read`];

  if (compact) {
    const { opening, parts } = outline;
    // One part left over is shown, not counted.
    const shown = parts.length === MAX_PARTS + 1 ? parts.length : MAX_PARTS;
    return (
      <Surface
        onOpen={showAll}
        header={
          <>
            <SurfaceTitle>{data.title}</SurfaceTitle>
            <GlanceMeta items={[data.subtitle, ...length]} />
          </>
        }
        right={
          <span className="-mr-1.5 -mt-1.5 flex">
            <IconButton label={`Read ${data.title}`} onClick={read}>
              <Maximize2 className="size-4" />
            </IconButton>
            <IconButton label={`Download ${base}.md`} onClick={downloadMd}>
              <Download className="size-4" />
            </IconButton>
          </span>
        }
      >
        <SurfaceBody>
          {opening && <p className={cn('line-clamp-3', WIDGET_LEAD)}>{opening}</p>}
          <FactList
            className={opening ? 'mt-2' : undefined}
            facts={parts.slice(0, shown).map((part, i) => ({ id: i, label: part.name, value: <span className="line-clamp-2">{part.opening || 'No words yet'}</span> }))}
          />
          {parts.length > shown && <p className={cn('m-0 mt-1.5', WIDGET_LABEL)}>Then {parts.slice(shown).map((part) => part.name).join(', ')}</p>}
        </SurfaceBody>
      </Surface>
    );
  }

  return (
    <Surface
      header={
        <>
          <SurfaceTitle>{data.title}</SurfaceTitle>
          {data.subtitle && <SurfaceSubtitle>{data.subtitle}</SurfaceSubtitle>}
        </>
      }
      right={
        <IconButton label={expanded ? 'Collapse' : 'Expand'} size="sm" className="-mr-1 -mt-1 text-[var(--ds-muted)]" onClick={() => setExpanded((v) => !v)}>
          {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </IconButton>
      }
      footer={
        <div className="-mx-2 flex flex-wrap items-center gap-x-1 gap-y-1.5">
          <ActionButton onClick={read} title="Open it to read, search and ask about"><Maximize2 /> Open</ActionButton>
          <ActionButton onClick={downloadMd} title={`Download ${base}.md`}><Download /> .md</ActionButton>
          <ActionButton onClick={downloadHtml} title={`Download ${base}.html`}><Download /> .html</ActionButton>
          <Button variant="ghost" size="sm" loading={printing} onClick={() => void printPdf()} title="Print it, or save it as a PDF from the print window">{printing ? null : <Printer aria-hidden="true" />} PDF</Button>
          {showWord && <WordButton title={data.title} content={data.content || ''} />}
          <ActionButton onClick={copyMd}>{copied ? <Check className={STATUS_INK.healthy} /> : <FileText />} {copied ? 'Copied' : 'Copy'}</ActionButton>
          <GlanceMeta items={length} className="ml-auto px-2" />
        </div>
      }
    >
      {expanded && (
        <LongBody more="Show the whole document" className="px-[var(--widget-pad)] pb-3 pt-1 text-[length:var(--ds-text-md)]">
          <div ref={bodyRef} className={WIDGET_MEASURE}>
            <ChatMarkdown text={data.content || ''} />
          </div>
        </LongBody>
      )}
    </Surface>
  );
};
