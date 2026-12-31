import React, { lazy, Suspense, useContext, useMemo, useState } from 'react';
import { Copy, Check, Download, ChevronDown, ChevronUp, Eye, Code2, Play, Loader2 } from 'lucide-react';
import { downloadTextFile, languageToExt } from '../../services/chatUtils';
import { cn } from '../../lib/utils';
import { SLIDES_LANG } from '../../shared/slideDeck';
import { isWebPage, PAGE_EDIT_LANG } from '../../shared/websitePage';
import { LiveDot } from '../ds/LiveDot';
import { AnswerArriving, StillArriving } from './answerContext';
import { SlidesCard } from './SlidesCard';
import { WebsiteCard } from './WebsiteCard';
import { DENSITY, FOCUS_RING, HAIRLINE, MAKING_DOT, MAKING_TEXT, RADIUS_CONTROL } from './studioDesign';

const ReactPlayground = lazy(() => import('./ReactPlayground'));

interface CodeBlockProps {
  code: string;
  lang: string;
}

const COLLAPSE_LINES = 24;
const PREVIEWABLE = ['html', 'htm', 'svg', 'xml'];
const RUNNABLE = ['js', 'jsx', 'ts', 'tsx', 'javascript', 'typescript'];

type View = 'code' | 'preview' | 'run';

/** Show more / Copy / Save in the dark header: 44 px tall under a coarse pointer, like the view tabs beside them. */
const HEADER_BTN = cn('flex items-center gap-0.5 px-1.5 py-0.5 hover:text-white', DENSITY.coarse);

const isPreviewable = (lang: string, code: string): boolean => {
  if (PREVIEWABLE.includes(lang.toLowerCase())) return true;
  return !lang && /^\s*<(!doctype|html|svg|body|div|section|main)/i.test(code);
};

const DOCTYPE = '<!doctype html>';

/** Too little of the block has arrived to say what it is, and so far it could be a page. */
const mayBePage = (code: string, lang: string): boolean => {
  const start = code.trimStart().toLowerCase();
  return /^html?$/i.test(lang) && start.length < DOCTYPE.length && DOCTYPE.startsWith(start);
};

/**
 * A change to the chat's web page while it is written. The server puts it into the page before the answer is saved,
 * so a finished answer shows the page; one that was stopped says so instead of showing the change's raw lines.
 */
const PageChange: React.FC<{ arriving: boolean }> = ({ arriving }) => (
  <div role="status" className={cn('my-2 flex items-center gap-2.5 bg-[var(--ds-surface)] px-3 py-2.5 text-[13px] font-medium', HAIRLINE, RADIUS_CONTROL)}>
    {arriving ? (
      <>
        <LiveDot className={MAKING_DOT} />
        <span className={MAKING_TEXT}>Updating the page</span>
      </>
    ) : (
      <span className="text-[var(--ds-muted)]">This change was not finished, so the page is as it was. Ask for it again.</span>
    )}
  </div>
);

/** A fenced block of an answer: a web page is shown as the page, slides as slides, anything else as code. */
export const CodeBlock: React.FC<CodeBlockProps> = ({ code, lang }) => {
  const arriving = useContext(StillArriving);
  const answerArriving = useContext(AnswerArriving);
  // The change goes in when the answer ends, some sentences after its block.
  if (lang === PAGE_EDIT_LANG) return <PageChange arriving={arriving || answerArriving} />;
  if (lang === SLIDES_LANG) return <SlidesCard code={code} streaming={arriving} />;
  if (isWebPage(code) || (arriving && mayBePage(code, lang))) return <WebsiteCard code={code} streaming={arriving} />;
  return <Snippet code={code} lang={lang} />;
};

const Snippet: React.FC<CodeBlockProps> = ({ code, lang }) => {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState<View>('code');

  const previewable = useMemo(() => isPreviewable(lang, code), [lang, code]);
  const runnable = useMemo(() => RUNNABLE.includes(lang.toLowerCase()), [lang]);
  const previewDoc = useMemo(() => {
    if (!previewable) return '';
    const isSvg = lang.toLowerCase() === 'svg' || /^\s*<svg/i.test(code);
    return isSvg
      ? `<!doctype html><html><body style="margin:0;display:flex;justify-content:center;align-items:center;min-height:100vh">${code}</body></html>`
      : code;
  }, [previewable, lang, code]);

  const lines = code.split('\n');
  const collapsible = lines.length > COLLAPSE_LINES;
  const shown = collapsible && !expanded ? lines.slice(0, COLLAPSE_LINES).join('\n') : code;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  const download = () => downloadTextFile(`snippet.${languageToExt(lang)}`, code);

  const tabButton = (target: View, label: string, Icon: React.ComponentType<{ className?: string }>, activeClass: string) => (
    <button
      onClick={() => setView(target)}
      className={cn('flex items-center gap-0.5 px-1.5 py-0.5', DENSITY.coarse, view === target ? activeClass : 'hover:text-white')}
    >
      <Icon className="w-3 h-3" /> {label}
    </button>
  );

  return (
    <div className="my-2 rounded-lg border border-[var(--ds-hairline)] overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1 bg-zinc-800 text-zinc-200 text-[11px] font-mono">
        <div className="flex items-center gap-2">
          <span className="uppercase tracking-wide">{lang || 'code'}</span>
          {(previewable || runnable) && (
            <div className="flex items-center rounded border border-zinc-600 overflow-hidden">
              {tabButton('code', 'Code', Code2, 'bg-zinc-600 text-white')}
              {previewable && tabButton('preview', 'Preview', Eye, 'bg-zinc-600 text-white')}
              {runnable && tabButton('run', 'Run', Play, 'bg-zinc-600 text-white')}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          {collapsible && view === 'code' && (
            <button type="button" onClick={() => setExpanded((v) => !v)} className={HEADER_BTN} title={expanded ? 'Show less' : 'Show more'}>
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              {expanded ? 'Less' : `+${lines.length - COLLAPSE_LINES}`}
            </button>
          )}
          <button type="button" onClick={copy} className={HEADER_BTN} title="Copy code">
            {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" onClick={download} className={HEADER_BTN} title="Download file">
            <Download className="w-3.5 h-3.5" /> Save
          </button>
        </div>
      </div>

      {view === 'preview' && previewable ? (
        <iframe
          title="code preview"
          sandbox="allow-scripts"
          srcDoc={previewDoc}
          className="w-full h-72 bg-[var(--ds-raised)] border-0"
        />
      ) : view === 'run' && runnable ? (
        <Suspense fallback={<div className="flex items-center justify-center h-72 bg-zinc-900 text-zinc-300"><Loader2 className="w-6 h-6 animate-spin" /></div>}>
          <ReactPlayground code={code} lang={lang} />
        </Suspense>
      ) : (
        // A long line scrolls sideways: the block takes focus so a keyboard can scroll it (arrow keys), and is named.
        // The focus outline sits inside its edge (the card clips anything outside it).
        <pre
          tabIndex={0}
          role="group"
          aria-label={lang ? `${lang} code` : 'Code'}
          className={cn('!my-0 !rounded-none !border-0 overflow-x-auto', FOCUS_RING, 'focus-visible:-outline-offset-2')}
        >
          <code>{shown}{collapsible && !expanded ? '\n…' : ''}</code>
        </pre>
      )}
    </div>
  );
};
