import React, { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, Code2, Copy, Download, Maximize2, Monitor, Play, Smartphone, X } from 'lucide-react';
import { downloadTextFile } from '../../services/chatUtils';
import { cn } from '../../lib/utils';
import { pictureIdsIn } from '../../shared/pagePictures';
import { isWholePage, webPageTitle } from '../../shared/websitePage';
import { announce } from '../ds/announce';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '../ds/Dialog';
import { Button } from '../ds/Button';
import { IconButton } from '../ds/IconButton';
import { LiveDot } from '../ds/LiveDot';
import { LoadingState } from '../ds/LoadingState';
import { Segmented, type SegmentedOption } from '../ds/Segmented';
import { AnswerArriving, AskAgain, JustWritten } from './answerContext';
import { usePagePictures } from './chatPictures';
import { usesPageLibrary, withPageLibraries } from './pageLibraries';
import { fixRequest, isGamePage, pageProblem, readProbe, trialSteps, trialWords, type PageTrial } from './pageTrial';
import { RunStrip } from './RunStrip';
import { FOCUS_RING, INK, MAKING_DOT, MAKING_TEXT, MUTED, SECTION_CARD, WRAP_TEXT } from './studioDesign';
import { usePageTrial } from './usePageTrial';
import { pageFileName, PREVIEW_ALLOW, PREVIEW_SANDBOX, previewDoc, TRIAL_ALLOW, TRIAL_SANDBOX } from './websitePreview';

// A web page the chat built, shown as the page it is: how it looks on a computer and on a phone, its code, the whole
// thing at full size, and the file to keep. The answer's own ```html block is the only copy of it (CodeBlock.tsx), so
// what is shown, what is downloaded and what the next message changes are always the same page. The code stays short:
// it names the chat's pictures and the code library it uses, and both are put in when the page runs or is downloaded.
// A page that was just written is tried out in front of the person first (pageTrial.ts), and says so when something in
// it does not work.

type View = 'desktop' | 'phone' | 'code';

const VIEWS: readonly SegmentedOption<View>[] = [
  { value: 'desktop', label: 'Desktop', icon: <Monitor className="size-3.5" /> },
  { value: 'phone', label: 'Phone', icon: <Smartphone className="size-3.5" /> },
  { value: 'code', label: 'Code', icon: <Code2 className="size-3.5" /> }
];

/** The widths the page is laid out at; the frame is then scaled to fit where it is shown. */
const PAGE_WIDTH: Record<'desktop' | 'phone', number> = { desktop: 1280, phone: 390 };

interface PageToRun {
  /** The page with everything in it, or null while something is on its way. */
  page: string | null;
  /** The code it uses did not arrive. */
  failed: boolean;
  retry: () => void;
  /** One of its pictures comes with the end of the answer. */
  waiting: boolean;
  /** The same page as a file that works alone. */
  file: () => Promise<string>;
}

/** The page as it runs: the chat's pictures and the code it imports are in it. */
const usePageToRun = (html: string, { near, arriving }: { near: boolean; arriving: boolean }): PageToRun => {
  const { missing, fill } = usePagePictures(html);
  const needsCode = useMemo(() => usesPageLibrary(html), [html]);
  const [code, setCode] = useState<{ of: string; page?: string } | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!near || !needsCode) return;
    let on = true;
    setCode(null);
    withPageLibraries(html).then((page) => { if (on) setCode({ of: html, page }); }, () => { if (on) setCode({ of: html }); });
    return () => { on = false; };
  }, [html, near, needsCode, tries]);
  const mine = code?.of === html ? code : null;
  const ready = needsCode ? mine?.page : html;
  // A picture made for this answer comes with the answer's end, some sentences after the page: the page waits for it
  // instead of opening twice.
  const waiting = missing && arriving;
  const page = useMemo(() => (ready === undefined || waiting ? null : fill(ready)), [ready, waiting, fill]);
  const file = useCallback(async () => fill(needsCode ? await withPageLibraries(html) : html), [fill, needsCode, html]);
  return { page, failed: Boolean(mine) && ready === undefined, retry: () => setTries((n) => n + 1), waiting, file };
};

/** How long a page that went away has to be back by itself, as after a reload, before it counts as gone to another site. */
const GREETING_MS = 500;

/** One line in place of the page, and the button that goes on. */
const InPlaceOfPage: React.FC<{ say: string; button: string; onPress: () => void }> = ({ say, button, onPress }) => (
  <>
    <span role="status" className={cn('text-[length:var(--ds-text-base)]', MUTED)}>{say}</span>
    <Button type="button" variant="outline" size="sm" onClick={onPress}>{button}</Button>
  </>
);
const PLACE = 'flex flex-col items-center justify-center gap-3 bg-[var(--ds-well)] px-4 text-center';

/** What a frame signs its messages with. */
const newWord = (): string => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('-');

/** The page in its sandbox, laid out at the real width of the device and scaled down to the room there is. */
const PageFrame: React.FC<{
  /** The page with everything in it (usePageToRun). */
  page: string;
  device: 'desktop' | 'phone';
  title: string;
  className?: string;
  /** The page is being tried out: hands off until that is done. */
  tryOut?: boolean;
  /** Everything the page's frame sends. */
  onSay: (data: unknown) => void;
  /** Keys go to the page as soon as it is there. */
  takesKeys?: boolean;
}> = ({ page, device, title, className, tryOut = false, onSay, takesKeys = false }) => {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // Out of sight there is no room at all. The page keeps what it had, or it would be taken away and start over.
    const read = () => { if (el.clientWidth) setSize({ width: el.clientWidth, height: el.clientHeight }); };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // Every document gets a frame and a word of its own: the person never gets the copy that was tried out, and neither a
  // page that is replaced nor a site the frame went to can speak for the page.
  const [opened, setOpened] = useState(0);
  const copy = useMemo(() => {
    const word = newWord();
    return { word, doc: previewDoc(page, tryOut, word), greeted: 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, tryOut, opened]);
  const now = useRef(copy);
  now.current = copy;
  // How often this page went away by itself. It comes back once; a page that goes again would do so for ever.
  const [went, setWent] = useState({ page, times: 0 });
  const rests = went.page === page && went.times > 1;
  const gone = useCallback((hand: boolean) => {
    const it = now.current;
    const { greeted } = it;
    window.setTimeout(() => {
      if (now.current !== it || it.greeted > greeted) return;
      if (!hand) setWent((was) => ({ page, times: was.page === page ? was.times + 1 : 1 }));
      setOpened((n) => n + 1);
      onSay({ dreamstreamPage: { kind: 'refused' } });
    }, GREETING_MS);
  }, [page, onSay]);
  // In place before the new frame can say anything.
  useLayoutEffect(() => {
    const hear = (e: MessageEvent) => {
      // The word and not the sender: a page that is going away has no window left to be known by.
      if ((e.data as { word?: unknown } | null)?.word !== now.current.word) return;
      const said = readProbe(e.data);
      if (said?.kind === 'gone') return gone(said.hand);
      if (said?.kind === 'alive') now.current.greeted += 1;
      onSay(e.data);
    };
    window.addEventListener('message', hear);
    return () => window.removeEventListener('message', hear);
  }, [onSay, gone]);
  // A wide screen shows the desktop page at its own width instead of a small copy with empty edges.
  const pageWidth = device === 'desktop' ? Math.max(PAGE_WIDTH.desktop, size.width) : Math.min(PAGE_WIDTH.phone, size.width || PAGE_WIDTH.phone);
  const scale = size.width ? Math.min(1, size.width / pageWidth) : 1;
  return (
    <div ref={box} className={cn('relative overflow-hidden bg-[var(--ds-well)]', className)}>
      {rests ? (
        <div className={cn('absolute inset-0', PLACE)}>
          <InPlaceOfPage say="This page sends itself to another site." button="Open it again" onPress={() => setWent({ page, times: 1 })} />
        </div>
      ) : size.width > 0 && (
        <iframe
          key={copy.word}
          ref={frame}
          title={title}
          sandbox={tryOut ? TRIAL_SANDBOX : PREVIEW_SANDBOX}
          allow={tryOut ? TRIAL_ALLOW : PREVIEW_ALLOW}
          referrerPolicy="no-referrer"
          srcDoc={copy.doc}
          tabIndex={tryOut ? -1 : undefined}
          onLoad={takesKeys ? () => frame.current?.focus() : undefined}
          className={cn('absolute top-0 border-0 bg-white', tryOut && 'pointer-events-none')}
          style={{ width: pageWidth, height: size.height / scale, transform: `scale(${scale})`, transformOrigin: 'top left', left: Math.max(0, (size.width - pageWidth * scale) / 2) }}
        />
      )}
    </div>
  );
};

/** In place of the page while its pictures or its code are on their way, or when they did not arrive. */
const PageOnItsWay: React.FC<{ run: PageToRun; className?: string }> = ({ run, className }) => (
  <div className={cn(PLACE, className)}>
    {run.failed ? (
      <InPlaceOfPage say="The code this page uses did not load. Check your connection." button="Try again" onPress={run.retry} />
    ) : (
      <LoadingState variant="inline" title="Getting the page ready" />
    )}
  </div>
);

const PageCode: React.FC<{ html: string; className?: string }> = ({ html, className }) => (
  <pre tabIndex={0} role="group" aria-label="Page code" className={cn('!my-0 !rounded-none !border-0 overflow-auto', FOCUS_RING, 'focus-visible:-outline-offset-2', className)}>
    <code>{html}</code>
  </pre>
);

/** Copies the page's code. `copied` is what there is to say about it for a moment, or ''. */
const useCopyCode = (html: string): { copied: string; copy: () => Promise<void> } => {
  const [copied, setCopied] = useState('');
  const quiet = useRef(0);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(html);
    } catch {
      return; // The browser refused: the code can still be selected in the Code view.
    }
    // The copy is the short code. What it only names is in the file, and the person has to know before they paste it.
    const left = [pictureIdsIn(html).length ? 'pictures' : '', usesPageLibrary(html) ? '3D code' : ''].filter(Boolean).join(' and ');
    const words = left ? `Copied. Its ${left} ${left === '3D code' ? 'is' : 'are'} only in the downloaded file.` : 'Copied';
    if (left) announce(words);
    setCopied(words);
    window.clearTimeout(quiet.current);
    quiet.current = window.setTimeout(() => setCopied(''), left ? 8_000 : 1_500);
  };
  return { copied, copy };
};

const PageActions: React.FC<{ html: string; run: PageToRun; code: ReturnType<typeof useCopyCode>; children?: React.ReactNode }> = ({ html, run: { file, waiting }, code: { copied, copy }, children }) => {
  const [saving, setSaving] = useState<'busy' | 'failed' | null>(null);
  const save = async () => {
    setSaving('busy');
    try {
      downloadTextFile(pageFileName(html), await file(), 'text/html');
      setSaving(null);
    } catch {
      // Without its code the file would not work: better none than a broken one.
      setSaving('failed');
      announce('The code this page uses did not load. Check your connection and try again.');
    }
  };
  return (
    <div className="flex shrink-0 items-center gap-1">
      <IconButton label={copied || 'Copy the code'} size="sm" onClick={copy}>
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </IconButton>
      {children}
      <Button type="button" variant="outline" size="sm" disabled={saving === 'busy' || waiting} onClick={save}>
        <Download className="size-3.5" /> {saving === 'failed' ? 'Try again' : 'Download'}
      </Button>
    </div>
  );
};

/** What the page is called and whether it is all there, in the card and at full size. */
const PAGE_TITLE = 'm-0 truncate text-sm font-semibold tracking-tight text-[var(--ds-ink)]';
const PageName: React.FC<{ note: string; children: React.ReactNode }> = ({ note, children }) => (
  <div className="min-w-0 flex-1 basis-40">
    {children}
    <div className="text-[11px] leading-4 text-[var(--ds-muted)]">{note}</div>
  </div>
);

/** The page while it is being written: how far it is, and the last lines as they arrive. */
const BuildingPage: React.FC<{ code: string }> = ({ code }) => {
  const lines = code.split('\n');
  const title = webPageTitle(code);
  return (
    <div data-surface="" className={cn('my-2 overflow-hidden', SECTION_CARD)}>
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <LiveDot className={MAKING_DOT} />
        <div className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight" role="status">
          <span className={MAKING_TEXT}>{title ? `Building ${title}` : 'Building your page'}</span>
        </div>
        <span className="shrink-0 text-[11px] tabular-nums text-[var(--ds-muted)]">{lines.length === 1 ? '1 line' : `${lines.length} lines`}</span>
      </div>
      <div aria-hidden="true" className="h-24 overflow-hidden border-t border-[var(--ds-hairline-soft)] bg-[var(--ds-well)] px-3 py-2 font-mono text-[11px] leading-4 text-[var(--ds-muted)]">
        {lines.slice(-5).map((line, i) => (
          <div key={lines.length - 5 + i} className="truncate whitespace-pre">{line || ' '}</div>
        ))}
      </div>
    </div>
  );
};

/** What trying the page out found, and the way to have it fixed. Until then, how to change the page or finish it. */
const PageVerdict: React.FC<{ html: string; whole: boolean; trying: boolean; trial: PageTrial | undefined }> = ({ html, whole, trying, trial }) => {
  const ask = useContext(AskAgain);
  const text = cn('text-[length:var(--ds-text-sm)] leading-5', WRAP_TEXT);
  if (!whole) return <span className={cn(text, INK)}>This page stopped before its end. Ask to finish it.</span>;
  if (trying) {
    return (
      <div role="status" className="flex min-w-0 items-center gap-2">
        <LiveDot className={MAKING_DOT} />
        <span className={cn(text, MAKING_TEXT)}>Trying it out</span>
      </div>
    );
  }
  if (!trial) return <span className={cn(text, MUTED)}>Say what to change and it is rebuilt here.</span>;
  const problem = pageProblem(trial);
  return (
    <div role="status" className="flex min-w-0 flex-1 basis-60 flex-wrap items-center gap-x-3 gap-y-2 sm:justify-end">
      <span className={cn('flex min-w-0 items-start gap-2.5', problem ? INK : MUTED)}>
        <RunStrip steps={trialSteps(trial)} className="mt-[3px]" />
        <span className={text}>{problem ?? trialWords(trial)}</span>
      </span>
      {problem && ask ? (
        // Sends a message, which spends: it waits for the person, and carries no colour.
        <Button type="button" variant="outline" size="sm" disabled={ask.busy} onClick={() => window.dispatchEvent(new CustomEvent('dreamstream:send', { detail: { text: fixRequest(html, trial) } }))}>
          Fix it
        </Button>
      ) : null}
    </div>
  );
};

export const WebsiteCard: React.FC<{ code: string; streaming?: boolean }> = ({ code, streaming = false }) => {
  const whole = isWholePage(code);
  if (streaming && !whole) return <BuildingPage code={code} />;
  return <FinishedPage html={code} whole={whole} arriving={streaming} />;
};

/** The page has a use of its own for Escape (a pause, a menu), so the key does not also close it. */
const USES_ESCAPE = /['"`]Esc(?:ape)?['"`]/;

/** A page starts this close to the screen, and an older version stops this far from it. */
const START_WITHIN = '300px';
const STOP_BEYOND = '2000px';

/**
 * Whether the page runs. A long chat can hold many versions: each starts when it is scrolled to, and one that a newer
 * answer has followed stops again far from the screen, with its sound and its work. The newest one is `kept` running
 * wherever the person looks, because stopping it throws away a game in play or a field filled in.
 */
const useRunsNear = (card: React.RefObject<Element | null>, kept: boolean): boolean => {
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (!card.current || typeof IntersectionObserver === 'undefined' || (near && kept)) return;
    const margin = near ? STOP_BEYOND : START_WITHIN;
    const watch = new IntersectionObserver(
      (seen) => setNear(seen[seen.length - 1].isIntersecting),
      // The chat scrolls in a box of its own: scrollMargin looks past the edge of that box, rootMargin past the edge of
      // the window behind it. A browser that does not know the first starts a page when it comes into view.
      { rootMargin: margin, scrollMargin: margin } as IntersectionObserverInit
    );
    watch.observe(card.current);
    return () => watch.disconnect();
  }, [card, near, kept]);
  return near;
};

const FinishedPage: React.FC<{ html: string; whole: boolean; arriving: boolean }> = ({ html, whole, arriving }) => {
  const [picked, setPicked] = useState<View | null>(null);
  const [full, setFull] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const answerArriving = useContext(AnswerArriving) || arriving;
  const newest = useContext(AskAgain) !== null || answerArriving;
  const near = useRunsNear(card, newest);
  useLayoutEffect(() => {
    const width = card.current?.clientWidth;
    if (width) setNarrow(width < 560);
  }, [near]);
  // On a phone the phone page is the one that can be read.
  const view: View = picked ?? (narrow ? 'phone' : 'desktop');
  const title = webPageTitle(html) || 'Web page';
  const game = useMemo(() => whole && isGamePage(html), [whole, html]);
  const note = !whole ? 'Not finished' : game ? 'Game' : 'Web page';
  const run = usePageToRun(html, { near, arriving: answerArriving });
  const code = useCopyCode(html);
  // Only the longer words need room: "Copied" alone is what the button says.
  const said = code.copied.includes('.') ? code.copied : note;
  const fresh = useContext(JustWritten) && whole;
  const { trying, trial, onSay, stop } = usePageTrial(html, { wanted: fresh, shown: near && !full && view !== 'code' && run.page !== null });
  // Keys pressed in the page never reach the dialog around it: the page passes Escape on.
  const closes = useMemo(() => full && !USES_ESCAPE.test(html), [full, html]);
  const dialog = useRef<HTMLDivElement>(null);
  const hear = useCallback((data: unknown) => {
    if (!closes || readProbe(data)?.kind !== 'escape') return onSay(data);
    // Out of the frame first: a focus that goes away with it cannot be given back.
    dialog.current?.focus();
    setFull(false);
  }, [closes, onSay]);
  const open = () => {
    stop();
    setFull(true);
  };
  const show = (next: View) => {
    if (next === 'code') stop();
    setPicked(next);
  };
  const views = (label: string) => <Segmented<View> label={label} size="sm" value={view} onChange={show} options={VIEWS} />;
  const body = (className: string) =>
    view === 'code' ? <PageCode html={html} className={className} />
      : run.page === null ? <PageOnItsWay run={run} className={className} />
      : <PageFrame page={run.page} device={view} title={`${title}, preview`} className={className} tryOut={trying} onSay={hear} takesKeys={full} />;
  // The control that opened the page has the focus again when it is closed.
  const opener = useRef<HTMLButtonElement>(null);
  // Tab out of the page's end goes on to the dialog's controls, and Shift+Tab from them back into the page.
  const passOn = (e: React.FocusEvent) => {
    const frame = dialog.current?.querySelector('iframe') ?? null;
    const first = dialog.current?.querySelector<HTMLElement>('[tabindex="0"], button');
    (e.relatedTarget === frame ? first : frame ?? first)?.focus();
  };
  return (
    <div ref={card} data-surface="" className={cn('my-2 overflow-hidden animate-fade-in', SECTION_CARD)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
        <PageName note={said}><div className={PAGE_TITLE}>{title}</div></PageName>
        <PageActions html={html} run={run} code={code}>
          {game ? (
            <Button ref={opener} type="button" size="sm" onClick={open}>
              <Play className="size-3.5" /> Play
            </Button>
          ) : (
            <IconButton ref={opener} label="Open full size" size="sm" onClick={open}>
              <Maximize2 className="size-3.5" />
            </IconButton>
          )}
        </PageActions>
      </div>
      <div className="border-y border-[var(--ds-hairline-soft)]">
        {/* One live copy at a time: the card rests while the page is open at full size. */}
        <div className="h-[78vh] max-h-[420px] overflow-hidden bg-[var(--ds-well)]">{near && !full ? body('h-full') : null}</div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2">
        {views('How to show the page')}
        <PageVerdict html={html} whole={whole} trying={trying} trial={trial} />
      </div>
      <Dialog open={full} onOpenChange={setFull}>
        <DialogContent
          ref={dialog}
          hideClose
          aria-describedby={undefined}
          onCloseAutoFocus={() => opener.current?.focus()}
          scrimClassName="p-2 sm:p-4"
          className="flex h-[var(--app-h,100dvh)] max-h-[calc(var(--app-h,100dvh)-2rem)] max-w-none flex-col gap-0 overflow-hidden p-0"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--ds-hairline)] px-3 py-2">
            <PageName note={said}><DialogTitle className={PAGE_TITLE}>{title}</DialogTitle></PageName>
            {/* A phone keeps the room for the page: closing it stands by the name, and the card has the rest. */}
            <div className="order-1 sm:order-none">{views('How to show the page at full size')}</div>
            <div className="hidden sm:block"><PageActions html={html} run={run} code={code} /></div>
            <DialogClose asChild>
              <IconButton label="Close" size="sm">
                <X className="size-4" />
              </IconButton>
            </DialogClose>
          </div>
          {body('min-h-0 flex-1')}
          {view === 'code' ? null : <span tabIndex={0} aria-hidden="true" className="sr-only" onFocus={passOn} />}
        </DialogContent>
      </Dialog>
    </div>
  );
};
