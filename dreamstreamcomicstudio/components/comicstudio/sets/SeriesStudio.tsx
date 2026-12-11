// The series studio (PUB-2; docs/features/series-and-collections.md): what opens for a series project. A masthead over
// issue 1's cover, the issues in reading order (cover, "No. N", a status word with its icon), "+ Issue N" (this view's
// main button, in ink: the app pins no spark fill outside its definitions), reordering by the handles or Alt+arrows (announced), "Add a comic I made", Remove ("It stays in My
// comics"), and the series page card (its title and line, who can read it, Publish or Update). Everything here is free.
//
// It reads only what App already holds (the project list and the one stage read) and the series doc; every change goes
// to the server (sets/seriesApi.ts) and the doc is read again. Phone: a snap scroller of issues; tablet: 3-4 columns;
// desktop: 5-6 columns with the settings beside them.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, BookOpen, CheckCircle2, Globe2, Link2, Loader2, PenLine, Plus, X } from 'lucide-react';
import type { Project } from '../../../types';
import type { ComicStageRow } from '../../../services/comicWorkspaceActivity';
import { issuesWord } from '../../../shared/comic/release/set';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { cn } from '../../../lib/utils';
import { FIELD, HEADING, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL, TONE_TEXT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { GrownUpConfirm, publishDefaultsFor } from '../share/ShareSheet';
import { coverCandidates } from '../home/homeModel';
import { isStudioV4Project } from '../../../services/studioDeepLink';
import { getPublication, publishComic } from '../studioApi';
import type { StudioController } from '../types';
import { requestOpenComic } from './openComic';
import { changeSeriesMembers, seriesErrorWords } from './seriesApi';
import { issueStatus, ISSUE_STATUS_WORD, moveId, movedWords, scheduledWord, type IssueStatus } from './setsModel';
import { StartIssueButton } from './StartIssue';
import { SeriesRhythm } from './SeriesRhythm';
import { deviceZone } from '../../../shared/comic/release/schedule';

export interface SeriesStudioProps {
  studio: StudioController;
  onBack(): void;
  /** App's comic list (names, covers, public state) and the one stage read. */
  projects?: readonly Project[];
  stageRows?: ReadonlyMap<string, ComicStageRow>;
  /** Open an issue (App's opener). */
  onOpen?: (id: string) => void;
  /** Tests and the Gallery. */
  api?: { change?: typeof changeSeriesMembers; publish?: typeof publishComic; publication?: typeof getPublication };
}

const STATUS_ICON: Record<IssueStatus, React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>> = { draft: PenLine, drawing: Loader2, ready: BookOpen, published: CheckCircle2 };

export const SeriesStudio: React.FC<SeriesStudioProps> = ({ studio, onBack, projects = [], stageRows, onOpen, api }) => {
  const doc = studio.doc!;
  const members = useMemo(() => [...(doc.set?.members ?? [])].sort((a, b) => a.n - b.n), [doc.set?.members]);
  const byId = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [title, setTitle] = useState(doc.brief.title);
  const [logline, setLogline] = useState(doc.brief.logline ?? '');
  const [view, setView] = useState<PublicationOwnerView | null>(null);
  // Link only by default; a young creator's Library choice waits for a grown-up (owner decision 4), as in the Share sheet.
  const [visibility, setVisibility] = useState<'unlisted' | 'public'>('unlisted');
  const grownUpFirst = publishDefaultsFor(doc, studio.caps).grownUpFirst;
  const [askGrownUp, setAskGrownUp] = useState(false);
  const [adding, setAdding] = useState(false);
  // PUB-5: the rhythm's slots are worked out from when the studio opened, in this device's zone.
  const [openedAt] = useState(Date.now);
  const [zone] = useState(deviceZone);
  const focusAfter = useRef<string | null>(null);
  const change = api?.change ?? changeSeriesMembers;
  const publish = api?.publish ?? publishComic;
  const readPublication = api?.publication ?? getPublication;
  const open = (id: string) => (onOpen ? onOpen(id) : requestOpenComic(id));

  useEffect(() => {
    let alive = true;
    void readPublication(doc.id)
      .then((v) => {
        if (!alive) return;
        setView(v);
        if (v?.slug && v.status === 'live') setVisibility(v.visibility === 'public' ? 'public' : 'unlisted');
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [doc.id, doc.rev, readPublication]);

  useEffect(() => {
    const id = focusAfter.current;
    // After the move has landed (while it is on its way every handle is off).
    if (!id || busy) return;
    focusAfter.current = null;
    // The first handle that can still move it (at the top, "earlier" is off), so focus never falls to the page.
    const row = document.querySelector<HTMLElement>(`[data-issue="${CSS.escape(id)}"]`);
    const handles = [...(row?.querySelectorAll<HTMLButtonElement>('[data-move-handle]') ?? [])];
    (handles.find((b) => !b.disabled) ?? row?.querySelector<HTMLElement>('button:not([disabled])'))?.focus();
  }, [members, busy]);

  const run = async (work: () => Promise<unknown>, words?: string) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await studio.refresh();
      if (words) setSaid(words);
    } catch (err) {
      setError(seriesErrorWords(err, 'That didn’t work. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const move = (id: string, delta: number) => {
    const order = members.map((m) => m.projectId);
    const next = moveId(order, id, delta);
    if (next.join() === order.join()) return;
    focusAfter.current = id;
    const fromN = order.indexOf(id) + 1;
    void run(() => change(doc.id, { order: next }), movedWords(fromN, next.indexOf(id) + 1));
  };

  const publishPage = (to: 'unlisted' | 'public') =>
    run(async () => {
      setView(await publish(doc.id, { visibility: to }));
    }, live ? 'The series page is updated.' : 'The series page is live.');

  // PUB-5: "Show issues still to come" is part of the live series page: once the choice is saved, a live page is
  // published again at the visibility it has (its readers see the change); an unpublished one takes it on its first publish.
  const showUpcoming = async (on: boolean) => {
    await studio.patch([{ op: 'collection', patch: { showUpcoming: on } }]);
    if (!live || !view) return;
    await studio.whenSaved?.();
    await publishPage(view.visibility === 'public' ? 'public' : 'unlisted');
  };

  const saveWords = () => {
    const patch: { title?: string; logline?: string } = {};
    if (title.trim() && title.trim() !== doc.brief.title) patch.title = title.trim().slice(0, 120);
    if (logline.trim() !== (doc.brief.logline ?? '')) patch.logline = logline.trim().slice(0, 200);
    if (Object.keys(patch).length) void studio.patch([{ op: 'brief', patch }]);
  };

  const inSeries = new Set(members.map((m) => m.projectId));
  // A comic or a collection (one level: "Room 4 Monthly, No. 3"), never a series, a family shelf or one in a series.
  const addable = (id: string): boolean => {
    const row = stageRows?.get(id);
    if (row?.series) return false;
    return !row?.set || (row.set.kind === 'collection' && !row.set.family);
  };
  const candidates = projects.filter((p) => p.id !== doc.id && !inSeries.has(p.id) && addable(p.id) && isStudioV4Project(p));
  const first = members[0] ? byId.get(members[0].projectId) : undefined;
  const banner = first ? coverCandidates(first)[0] : undefined;
  const last = members[members.length - 1];
  const live = !!view?.slug && view.status === 'live';
  const listed = view?.readiness?.series?.listed;
  // PUB-5: drawn issues not out yet, in reading order (what "Release one a week" schedules).
  const readyIssues = members
    .filter((m) => issueStatus(byId.get(m.projectId), stageRows?.get(m.projectId)) === 'ready')
    .map((m) => ({ projectId: m.projectId, n: m.n, name: byId.get(m.projectId)?.name || `Issue ${m.n}` }));

  return (
    <main className="min-h-full bg-[var(--ds-canvas)] pb-16 text-[var(--ds-ink)]" data-part="series-studio" aria-labelledby="series-title">
      <div className="relative overflow-hidden">
        {banner && <img src={banner} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-xl" />}
        <div className="relative mx-auto max-w-[1440px] px-4 pb-6 pt-3 sm:px-6">
          <button type="button" onClick={onBack} className={cn('inline-flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-medium hover:bg-[var(--ds-hover)]', RADIUS_CONTROL)}>
            <ArrowLeft className="h-4 w-4" aria-hidden /> My comics
          </button>
          <p className={cn(OVERLINE, 'mt-4')}>Series · {issuesWord(members.length)}</p>
          <h1 id="series-title" className={cn(HEADING, 'mt-1 text-[28px] leading-tight [overflow-wrap:anywhere] sm:text-[36px]')}>
            {doc.brief.title || 'Untitled series'}
          </h1>
          {doc.brief.logline && <p className="mt-2 max-w-2xl text-[15px] text-[var(--ds-muted)] [overflow-wrap:anywhere]">{doc.brief.logline}</p>}
        </div>
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>

      <div className="mx-auto grid max-w-[1440px] gap-6 px-4 sm:px-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-labelledby="issues-h" className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 id="issues-h" className={cn(HEADING, 'text-[17px]')}>
              Issues
            </h2>
            {last && (
              <StartIssueButton
                projectId={last.projectId}
                n={last.n + 1}
                seriesTitle={doc.brief.title}
                label={`+ Issue ${last.n + 1}`}
                variant="default"
                size="sm"
                disabled={busy}
                onOpened={() => setSaid(`Issue ${last.n + 1} is ready.`)}
              />
            )}
          </div>
          <ol
            className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:snap-none md:grid-cols-3 md:overflow-visible md:px-0 lg:grid-cols-4 2xl:grid-cols-6"
            aria-label="Issues in reading order. Alt and the arrow keys move an issue."
          >
            {members.map((m, i) => {
              const p = byId.get(m.projectId);
              const status = issueStatus(p, stageRows?.get(m.projectId));
              const Icon = STATUS_ICON[status];
              const cover = p ? coverCandidates(p)[0] : undefined;
              const name = p?.name || 'Issue';
              return (
                <li
                  key={m.projectId}
                  data-issue={m.projectId}
                  className={cn('w-[46vw] max-w-[220px] shrink-0 snap-start border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-2 md:w-auto md:max-w-none', RADIUS_PANEL)}
                  onKeyDown={(e) => {
                    if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
                    e.preventDefault();
                    move(m.projectId, e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1);
                  }}
                >
                  <button type="button" onClick={() => open(m.projectId)} className={cn('relative block w-full overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL)} aria-label={`Open issue ${m.n}: ${name}`}>
                    <span className="block aspect-[2/3]">{cover ? <img src={cover} alt="" className="h-full w-full object-cover object-top" loading="lazy" /> : null}</span>
                    <span className="absolute left-1.5 top-1.5 rounded-full bg-[var(--ds-raised)] px-2 py-0.5 text-[11px] font-semibold tabular-nums">No. {m.n}</span>
                  </button>
                  <p className="mt-2 line-clamp-2 text-[13px] font-medium [overflow-wrap:anywhere]">{name}</p>
                  <p className="mt-0.5 inline-flex items-center gap-1 text-[12px] text-[var(--ds-muted)]">
                    <Icon className={cn('h-3.5 w-3.5', status === 'drawing' && 'motion-safe:animate-spin')} aria-hidden /> {scheduledWord(p, openedAt, zone) ?? ISSUE_STATUS_WORD[status]}
                    {!p && ' · not in your list'}
                  </p>
                  <div className="mt-1 flex items-center gap-1">
                    <button type="button" data-move-handle aria-label={`Move issue ${m.n} earlier`} disabled={busy || i === 0} onClick={() => move(m.projectId, -1)} className={cn('grid h-11 w-11 place-items-center hover:bg-[var(--ds-hover)] disabled:opacity-40', RADIUS_CONTROL)}>
                      <ArrowUp className="h-4 w-4 md:-rotate-90" aria-hidden />
                    </button>
                    <button type="button" data-move-handle aria-label={`Move issue ${m.n} later`} disabled={busy || i === members.length - 1} onClick={() => move(m.projectId, 1)} className={cn('grid h-11 w-11 place-items-center hover:bg-[var(--ds-hover)] disabled:opacity-40', RADIUS_CONTROL)}>
                      <ArrowDown className="h-4 w-4 md:-rotate-90" aria-hidden />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove issue ${m.n} from the series (it stays in My comics)`}
                      title="Remove · It stays in My comics"
                      disabled={busy}
                      onClick={() => void run(() => change(doc.id, { remove: m.projectId }), `Issue ${m.n} left the series. It stays in My comics.`)}
                      className={cn('ml-auto grid h-11 w-11 place-items-center hover:bg-[var(--ds-hover)] disabled:opacity-40', RADIUS_CONTROL)}
                    >
                      <X className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
          {members.length === 0 && <p className="text-[14px] text-[var(--ds-muted)]">No issues yet. Add a comic you made to start the series.</p>}

          <div className="mt-4">
            {!adding ? (
              <Button type="button" variant="ghost" size="sm" disabled={busy || !candidates.length} onClick={() => setAdding(true)}>
                <Plus className="h-4 w-4" aria-hidden /> Add a comic I made
              </Button>
            ) : (
              <div className={cn('border border-[var(--ds-hairline)] p-3', RADIUS_PANEL)}>
                <p className={OVERLINE}>Add a comic I made</p>
                <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
                  {candidates.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setAdding(false);
                          void run(() => change(doc.id, { add: p.id }), `${p.name || 'That comic'} is now issue ${members.length + 1}.`);
                        }}
                        className={cn('flex min-h-11 w-full items-center px-2 text-start text-[14px] hover:bg-[var(--ds-hover)]', RADIUS_CONTROL)}
                      >
                        {p.name || 'Untitled comic'}
                      </button>
                    </li>
                  ))}
                </ul>
                <Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>
                  Cancel
                </Button>
              </div>
            )}
          </div>
          {error && (
            <p role="alert" className={cn('mt-3 text-[13px]', TONE_TEXT.danger)}>
              {error}
            </p>
          )}
        </section>

        <aside aria-labelledby="page-h" className={cn('h-fit border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-4', RADIUS_PANEL)}>
          <h2 id="page-h" className={cn(HEADING, 'text-[17px]')}>
            Series page
          </h2>
          <label className="mt-3 block text-[13px] font-medium" htmlFor="series-name">
            Title
          </label>
          {/* 16 px text on a phone, so focusing a field never zooms the page (iOS); the studio's 13 px from sm up. */}
          <input id="series-name" className={cn(FIELD, 'mt-1 h-11 w-full px-3 text-[16px] sm:text-[13px]')} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} onBlur={saveWords} />
          <label className="mt-3 block text-[13px] font-medium" htmlFor="series-line">
            One line about it
          </label>
          <textarea
            id="series-line"
            className={cn(FIELD, 'mt-1 min-h-[72px] w-full px-3 py-2 text-[16px] sm:text-[13px]')}
            value={logline}
            maxLength={200}
            onChange={(e) => setLogline(e.target.value)}
            onBlur={saveWords}
          />
          <Segmented
            className="mt-3"
            label="Who can read the series page"
            fullWidth
            value={visibility}
            disabled={busy}
            onChange={(v) => {
              setVisibility(v);
              setAskGrownUp(false);
            }}
            options={[
              { value: 'unlisted', label: 'Link only', icon: <Link2 className="h-4 w-4" aria-hidden /> },
              { value: 'public', label: 'Library + link', icon: <Globe2 className="h-4 w-4" aria-hidden /> }
            ]}
          />
          <p className="mt-2 text-[12px] text-[var(--ds-muted)]">
            {visibility === 'public' ? 'Lists only issues that are in the Library.' : 'Lists issues shared with a link or in the Library.'}
            {typeof listed === 'number' && ` ${listed} of ${members.length} can be listed now.`}
          </p>
          {askGrownUp ? (
            <div className="mt-3">
              <GrownUpConfirm
                busy={busy}
                onKeep={() => {
                  setAskGrownUp(false);
                  setVisibility('unlisted');
                }}
                onYes={() => {
                  setAskGrownUp(false);
                  void publishPage('public');
                }}
              />
            </div>
          ) : (
            <Button
              type="button"
              className="mt-3 w-full"
              disabled={busy || !members.length}
              loading={busy}
              onClick={() => {
                // A young creator's first step to the Library is a grown-up's yes (the page is already public: no ask).
                if (visibility === 'public' && grownUpFirst && !(live && view?.visibility === 'public')) setAskGrownUp(true);
                else void publishPage(visibility);
              }}
            >
              {live ? 'Update the series page' : 'Publish the series page'}
            </Button>
          )}
          {live && view?.url && (
            <p className="mt-2 break-all text-[12px] text-[var(--ds-muted)]">
              <a className="underline" href={view.url} target="_blank" rel="noreferrer">
                {view.url}
              </a>
            </p>
          )}
          {studio.caps?.releaseScheduling && (
            <SeriesRhythm
              rhythm={doc.set?.rhythm}
              showUpcoming={doc.set?.showUpcoming !== false}
              ready={readyIssues}
              visibility={visibility}
              tz={zone}
              now={openedAt}
              disabled={busy}
              onRhythm={(rhythm) => void studio.patch([{ op: 'collection', patch: { rhythm } }])}
              onShowUpcoming={(on) => void showUpcoming(on)}
              publish={publish}
              onDone={() => void studio.refresh()}
            />
          )}
        </aside>
      </div>
    </main>
  );
};

export default SeriesStudio;
