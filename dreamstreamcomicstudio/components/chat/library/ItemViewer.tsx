// Reading an item where no full-screen reader has taken the request (services/library/openItem.ts): the words of a text
// format with their contents, a PDF in the browser's own viewer, and an honest line for the rest. The place is kept.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { downloadName } from '../../../shared/library/fileKinds';
import type { LibraryDoc } from '../../../shared/library/types';
import { canExtractText, extractFrom, type DocText } from '../../../services/library/text';
import { forDownload, library, saidWhy } from '../../../services/library/store';
import { cn } from '../../../lib/utils';
import { buttonClasses } from '../../ds/Button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../ds/Dialog';
import { Progress } from '../../ds/Progress';
import { Select } from '../../ds/Select';
import { ChatMarkdown } from '../ChatMarkdown';
import { CLIP_TEXT, HAIRLINE, INK, MUTED, RADIUS_PANEL } from '../studioDesign';
import { spokenLine } from './shelfModel';

type Loaded = { url: string; text: DocText | null; problem?: string };

/** Which section a place stands in ("c:1200" in a section that starts at "c:900"). */
const sectionAt = (text: DocText, at: string | undefined): number => {
  if (!at) return 0;
  const exact = text.sections.findIndex((s) => s.at === at);
  if (exact >= 0) return exact;
  const n = Number(/^c:(\d+)$/.exec(at)?.[1]);
  if (!Number.isFinite(n)) return 0;
  const after = text.sections.findIndex((s) => Number(s.at.slice(2)) > n);
  return Math.max(0, after < 0 ? text.sections.length - 1 : after - 1);
};

const Words: React.FC<{ doc: LibraryDoc; text: DocText; at?: string }> = ({ doc, text, at }) => {
  const box = useRef<HTMLDivElement>(null);
  const [here, setHere] = useState(() => sectionAt(text, at ?? doc.place?.at));
  const go = (i: number) => {
    const el = box.current?.querySelector<HTMLElement>(`[data-section="${i}"]`);
    if (el && box.current) box.current.scrollTop = el.offsetTop - box.current.offsetTop - 16;
  };
  useEffect(() => {
    go(here);
    // Only where it opened: after that the reader scrolls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    const top = el.scrollTop + el.offsetTop + 24;
    const starts = [...el.querySelectorAll<HTMLElement>('[data-section]')];
    const next = Math.max(0, starts.filter((s) => s.offsetTop <= top).length - 1);
    setHere(next);
    const room = el.scrollHeight - el.clientHeight;
    void library.setPlace(doc.id, { at: text.sections[next].at, percent: room > 0 ? (el.scrollTop / room) * 100 : 100, label: text.sections[next].label }).catch(() => undefined);
  };
  return (
    <>
      {text.sections.length > 1 ? (
        <Select aria-label="Contents" value={String(here)} onChange={(e) => { setHere(Number(e.target.value)); go(Number(e.target.value)); }}>
          {text.sections.map((s, i) => <option key={s.index} value={i}>{s.label}</option>)}
        </Select>
      ) : null}
      <div ref={box} onScroll={onScroll} tabIndex={0} role="document" aria-label={doc.title} className={cn('min-h-0 flex-1 overflow-y-auto bg-[var(--ds-surface)] px-4 py-6 sm:px-10', HAIRLINE, RADIUS_PANEL)}>
        <div className={cn('mx-auto max-w-[68ch] text-base leading-7', INK)}>
          {text.sections.map((s, i) => (
            <section key={s.index} data-section={i} className="pb-8">
              {doc.kind === 'md' ? <ChatMarkdown text={s.text} /> : s.text.split(/\n{2,}/).map((p, j) => <p key={j} className="m-0 mb-4 whitespace-pre-wrap [overflow-wrap:anywhere]">{p}</p>)}
            </section>
          ))}
        </div>
      </div>
    </>
  );
};

export const ItemViewer: React.FC<{ id: string; at?: string; onClose: () => void }> = ({ id, at, onClose }) => {
  const doc = useMemo(() => library.get(id), [id]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!doc) return;
    const stop = new AbortController();
    let url = '';
    void (async () => {
      try {
        const file = await library.open(id, { signal: stop.signal, onProgress: setPercent });
        let text: DocText | null = null;
        let unread: string | undefined;
        try {
          if (canExtractText(doc.kind)) text = await extractFrom(file, doc, undefined, stop.signal);
        } catch {
          unread = 'The words in this file could not be read here. Download it to read it in another app.';
        }
        if (stop.signal.aborted) return;
        // Only a PDF is shown from its address; a kept web page must never open as a page of this app.
        url = URL.createObjectURL(doc.kind === 'pdf' ? file : forDownload(file));
        setLoaded({ url, text, problem: unread });
        if (!doc.place && !unread) void library.setPlace(id, { at: text?.sections[0]?.at ?? '', percent: 0 }).catch(() => undefined);
      } catch (err) {
        if (!stop.signal.aborted) setProblem(saidWhy(err, 'This could not be opened right now. Try again in a moment.'));
      }
    })();
    return () => {
      stop.abort();
      if (url) URL.revokeObjectURL(url);
      void library.flush();
    };
  }, [doc, id]);
  if (!doc) return null;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent size="lg" className="flex h-[calc(100dvh-2rem)] max-w-5xl flex-col gap-3 p-4 sm:p-5">
        <DialogHeader className="pr-10 text-left">
          <DialogTitle className={cn('text-base leading-6', CLIP_TEXT)}>{doc.title}</DialogTitle>
          <DialogDescription className={doc.author ? CLIP_TEXT : 'sr-only'}>{doc.author ?? spokenLine(doc)}</DialogDescription>
        </DialogHeader>
        {problem ? (
          <p role="status" className={cn('m-0 text-sm leading-6', INK)}>{problem}</p>
        ) : !loaded ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3">
            <Progress size="sm" className="max-w-56" value={percent} label="Opening" />
            <p role="status" className={cn('m-0 text-sm', MUTED)}>Opening</p>
          </div>
        ) : loaded.text ? (
          <Words doc={doc} text={loaded.text} at={at} />
        ) : doc.kind === 'pdf' ? (
          <iframe title={doc.title} src={loaded.url} className={cn('min-h-0 w-full flex-1 bg-[var(--ds-surface)]', HAIRLINE, RADIUS_PANEL)} />
        ) : loaded.problem ? (
          <p role="status" className={cn('m-0 flex-1 text-sm leading-6', INK)}>{loaded.problem}</p>
        ) : (
          <p className={cn('m-0 flex flex-1 items-center justify-center text-pretty text-center text-sm leading-6', MUTED)}>This kind of file opens in another app. Download it to read it.</p>
        )}
        {loaded ? (
          <a href={loaded.url} download={downloadName(doc.title, doc.kind)} className={buttonClasses({ variant: 'outline', className: 'self-end' })}>
            <Download /> Download
          </a>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};
