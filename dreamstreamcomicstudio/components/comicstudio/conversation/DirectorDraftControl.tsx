import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronDown, Feather } from 'lucide-react';
import { DIRECTOR_DRAFT_IDEA_LIMIT, type ComicDoc } from '../../../shared/comic/doc';
import { draftShape } from '../../../shared/comic/bookShape';
import { youngCreatorOf } from '../../../shared/comic/capabilities';
import { stageFacts } from '../../../shared/comic/stage';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL, TRANSITION } from '../../chat/studioDesign';
import { openHandmadeBench } from '../handmade/openBench';
import { AdaptiveSheet, type AdaptiveSheetProps } from '../mobile/sheets/AdaptiveSheet';
import { useStudioPrices } from '../usage/useStudioPrices';
import type { ComicStudioController } from '../useStudio';
import { useCostFormat } from './cost';
import { useVoice } from '../voice/useVoice';
import { planningCostText, planningQuote } from './planningQuote';
import { GhostButton, PrimaryButton } from './ui';

// Who plans the comic: the person (hands-on) or the Director. Hands-on is how every comic starts, so it takes no room in
// the conversation: "Drafting" in the composer's + menu opens the sheet. Once the Director leads, one slim row at the top
// says where its draft is and what to do next.

const ledByDirector = (doc: ComicDoc): boolean => !!doc.directorDraft && doc.directorDraft.status !== 'hands_on';

/** The mode, as both the row and the + menu say it. */
export const draftingMode = (doc: ComicDoc): 'Director-led' | 'Hands-on' => (ledByDirector(doc) ? 'Director-led' : 'Hands-on');

/** Whether the sheet has anything to offer: a draft to follow or take over, or a comic with no plan yet to hand over. */
export const draftingOffered = (doc: ComicDoc): boolean => ledByDirector(doc) || (!doc.pages.length && doc.planStatus === 'none');

interface Props {
  studio: ComicStudioController;
  readComposerDraft: () => string;
}

interface SheetProps extends Props {
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  placement?: 'above' | 'below';
  presentation?: AdaptiveSheetProps['presentation'];
  /** Kept in view while the sheet is open: the message box. */
  clearOfRef?: AdaptiveSheetProps['clearOfRef'];
}

export function DraftingSheet({ studio, readComposerDraft, open, onClose, anchorRef, placement = 'below', presentation, clearOfRef }: SheetProps) {
  const [idea, setIdea] = useState<string | null>(null);
  const [request, setRequest] = useState<'start' | 'takeover' | null>(null);
  const [problem, setProblem] = useState('');
  const active = useRef(new Set<'start' | 'takeover'>());
  const field = useId();
  const doc = studio.doc;
  // Planning states its cost (docs/features/cost-optimization.md): the person's book and words, read before the tap.
  const prices = useStudioPrices(studio);
  const cost = useCostFormat(studio);
  // The book the draft takes (a kids audience, a young creator): the quote prices the pages it plans (KID-3).
  const { voice } = useVoice(studio);
  const directorLed = !!doc && ledByDirector(doc);
  // Opened on a hands-on comic, the idea starts as what is in the message box, once.
  useEffect(() => {
    if (!open || directorLed) return;
    const words = readComposerDraft().trim();
    if (words) setIdea((current) => current ?? words);
    // Only as it opens: typing in the box behind it never rewrites the idea.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!doc) return null;

  const draft = doc.directorDraft;
  const status = draft?.status;
  const planning = status === 'planning';
  const hasPages = doc.pages.length > 0;
  const openGate = doc.gate?.status === 'open';
  const plans = [...doc.pages].sort((a, b) => a.n - b.n);
  // The states the server's claim takes (routes/comic.ts draftStartBlock): a plan whose pages were all deleted is not one.
  const canStart = !hasPages && !openGate && !studio.renderingTotal && !planning && status !== 'review' && doc.planStatus === 'none';
  const value = idea ?? draft?.idea ?? doc.source.script ?? doc.brief.premise ?? doc.brief.logline ?? '';
  const review = () => { onClose(); studio.setTab('pages'); };
  // A handmade book is never asked for an idea: its story is the child's words, made into the storyboard on the bench.
  const openBench = () => { onClose(); openHandmadeBench(); };
  const run = async (kind: 'start' | 'takeover') => {
    if (active.current.has(kind)) return;
    active.current.add(kind);
    setRequest(kind);
    setProblem('');
    try {
      const result = await studio.act(kind === 'start'
        // On a hands-on comic, this button in the Drafting mode sheet IS the creator handing it back to the Director.
        ? { type: 'start_director_draft', idea: value.trim(), expectedRev: doc.rev, ...(status === 'hands_on' ? { confirmSwitch: true as const } : {}) }
        : { type: 'take_over_director_draft' });
      if (result && !result.ok && !result.aborted) {
        setProblem(result.error || 'The comic may have changed. Check the latest saved version and try again.');
        await studio.refresh();
      } else if (!result || result.ok) {
        setIdea(null);
        onClose();
      }
    } catch {
      setProblem('The request could not be confirmed. Check the saved draft before trying again.');
    } finally {
      active.current.delete(kind);
      setRequest(current => current === kind ? null : current);
    }
  };

  return (
    <AdaptiveSheet open={open} onClose={onClose} anchorRef={anchorRef} label="Drafting mode" title="Drafting mode" placement={placement} align="start" presentation={presentation} clearOfRef={clearOfRef} className="w-[min(25rem,calc(100vw-24px))]">
      <div className="space-y-3 p-4 text-[14px] leading-relaxed text-[var(--ds-ink)]">
        <h3 className="text-base font-semibold">{planning ? 'The Director is planning' : directorLed ? 'Your Director draft' : 'Draft with the Director'}</h3>
        {canStart && doc.handmade ? <>
          <p className="text-[var(--ds-muted)]">This book’s story is the words in it. Its storyboard is made on the Book bench, from every one of them, in order.</p>
          <GhostButton onClick={openBench}>Open the Book bench</GhostButton>
        </> : canStart ? <>
          <p className="text-[var(--ds-muted)]">The Director turns your idea into a page plan. Approve one price for the pages, your characters’ pictures and the cover. Then the Director draws your comic.</p>
          <label htmlFor={field} className="block font-medium">Idea for the Director</label>
          <textarea id={field} value={value} rows={3} onChange={e => setIdea(e.target.value)}
            className={`block w-full resize-y rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3 text-base ${FOCUS_RING}`}
            aria-describedby={value.trim().length > DIRECTOR_DRAFT_IDEA_LIMIT ? field + '-limit' : undefined} />
          {value.trim().length > DIRECTOR_DRAFT_IDEA_LIMIT && <p id={field + '-limit'}>Shorten the idea to {DIRECTOR_DRAFT_IDEA_LIMIT.toLocaleString('en-US')} characters to start a plan.</p>}
          {/* The plan's own price, in ink beside the button that spends it (the pages this idea plans). */}
          <p id={field + '-cost'} className="tabular-nums text-[var(--ds-ink)]">
            {planningCostText(planningQuote(value, { byok: studio.byok, prices, format: doc.format, maxPages: studio.caps?.maxPages, shape: draftShape(doc, voice, value, { young: voice === 'young' || youngCreatorOf(studio.caps), maxPages: studio.caps?.maxPages }) }), cost)}
          </p>
          <PrimaryButton busy={request === 'start'} disabled={!value.trim() || value.trim().length > DIRECTOR_DRAFT_IDEA_LIMIT || !!request || studio.busy || studio.messageBusy}
            aria-describedby={field + '-cost'} onClick={() => void run('start')}>Draft page plan</PrimaryButton>
        </> : planning ? <>
          <p role="status" className="text-[var(--ds-muted)]">{studio.activity[studio.activity.length - 1]?.label || 'Preparing the story and page plan for your review.'}</p>
          <p className="text-[var(--ds-muted)]">Taking over keeps the work saved so far. A model call already in progress may still use allowance.</p>
          <GhostButton onClick={() => void studio.refresh()} disabled={studio.refreshing}>Check progress</GhostButton>
          {draft?.idea && <p className="max-h-24 overflow-y-auto whitespace-pre-wrap border-s-2 border-[var(--ds-hairline)] ps-3">{draft.idea}</p>}
        </> : hasPages ? <>
          <p className="text-[var(--ds-muted)]">{openGate ? 'Review your saved plan and the drawing estimate before you approve drawing.' : 'Your pages are on the board. Review the panels or ask the Director for a specific change.'}</p>
          {/* The Director's choices, in a few lines: the book, its cast, and what happens on each page. */}
          <details className="text-[13px]">
            <summary className={`min-h-8 cursor-pointer rounded-md py-1 ${FOCUS_RING}`} aria-label="See the Director’s choices">{doc.brief.title || 'Your comic'} · {plans.length} {plans.length === 1 ? 'page' : 'pages'}{doc.style.name ? ` · ${doc.style.name}` : ''}</summary>
            {doc.cast.length > 0 && <p className="py-1">Cast · {doc.cast.map(person => person.name).join(', ')}</p>}
            <ol className="max-h-56 list-decimal space-y-1 overflow-y-auto ps-5">{plans.map(p => <li key={p.id}>{p.summary || `Page ${p.n}`} · {p.panels.length} {p.panels.length === 1 ? 'panel' : 'panels'}</li>)}</ol>
          </details>
          <GhostButton onClick={review}>Open page plan</GhostButton>
        </> : <p className="text-[var(--ds-muted)]">{openGate ? 'Resolve the current approval in the conversation before starting a new draft.' : studio.renderingTotal ? 'Finish the current render before starting a new draft.' : directorLed ? 'The saved draft no longer has pages. Switch to hands-on to start again.' : 'This comic’s page plan has no pages left. Add a page on the board, or ask the Director to plan the pages again.'}</p>}
        {directorLed && <GhostButton disabled={request === 'takeover'} busy={request === 'takeover'} onClick={() => void run('takeover')}>Switch to hands-on</GhostButton>}
        {problem && <p role="alert" className="text-[var(--ds-ink)]">{problem}</p>}
      </div>
    </AdaptiveSheet>
  );
}

export function DirectorDraftControl({ studio, readComposerDraft }: Props) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const doc = studio.doc;
  // The stage strip's count (shared/comic/stage.ts): pages with a picture shown to you, changed since or not. A withheld
  // picture is never counted.
  // Once per doc: the facts also read what waits on the person (a pass over the conversation).
  const readyPages = useMemo(() => (doc && ledByDirector(doc) ? stageFacts(doc).drawn : 0), [doc]);
  if (!doc || !ledByDirector(doc)) return null;

  const status = doc.directorDraft?.status;
  const total = doc.pages.length;
  const readable = total > 0 && readyPages === total;
  const drawing = doc.pages.some(p => p.render.status === 'queued' || p.render.status === 'rendering');
  const reviewable = total > 0 && (status === 'review' || status === 'interrupted');
  const statusText = status === 'planning' ? 'Planning pages' : status === 'ready' ? 'Brief saved' : status === 'interrupted' ? 'Draft paused'
    : status === 'review' ? doc.gate?.status === 'open' ? 'Drawing approval pending' : total ? 'Plan ready' : 'Plan changed' : '';
  const next = cn('flex min-h-9 shrink-0 items-center gap-1.5 px-2 text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, TRANSITION, FOCUS_RING);

  return (
    <div className="shrink-0 px-3 pt-1.5 sm:px-5" data-draft-row>
      <div className="mx-auto flex min-h-9 w-full max-w-[46rem] items-center justify-between gap-2">
        <button type="button" ref={anchor} aria-haspopup="dialog" aria-expanded={open} data-draft-control onClick={() => setOpen(o => !o)}
          className={cn(next, '-ml-2 font-normal')}>
          <Feather size={15} aria-hidden /><span><span className="text-[var(--ds-muted)]">Drafting · </span>Director-led</span><ChevronDown size={13} aria-hidden />
        </button>
        {readable
          ? <button type="button" onClick={() => studio.runClientAction({ type: 'open_reader', immersive: true })} className={next}><BookOpen size={15} aria-hidden />Read comic</button>
          : drawing ? <span role="status" className="min-w-0 truncate text-[12.5px] tabular-nums text-[var(--ds-muted)]">Drawing your comic · {readyPages} of {total} {total === 1 ? 'page' : 'pages'} drawn</span>
          : reviewable
          ? <button type="button" onClick={() => { setOpen(false); studio.setTab('pages'); }} className={next}><BookOpen size={15} aria-hidden />Review page plan</button>
          : statusText && <span role="status" className="text-[12.5px] text-[var(--ds-muted)]">{statusText}</span>}
      </div>
      <DraftingSheet studio={studio} readComposerDraft={readComposerDraft} open={open} onClose={() => setOpen(false)} anchorRef={anchor} />
    </div>
  );
}
