// The collection studio (PUB-3; docs/features/series-and-collections.md): what opens for a collection project — a
// magazine, an anthology, a treasury, a zine or a family shelf of the person's own comics. Five steps: Stories (up to 12,
// in order, each with its rating; "Publish it first" for the ones that are not out yet), Style (four wrappers drawn live
// on the person's own covers), Cover (a mosaic in four layouts, or one story's cover, and the cover lines), Words (title,
// line, masthead, issue line, editor's note, with three free ideas built from the stories' titles) and Publish. On a phone
// one step shows at a time with a sticky Next; from 768 px the steps sit beside a live preview that flips between the
// cover and the contents. Everything here is free; ink only (no colour beside Publish).

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Globe2, Link2, Plus, X } from 'lucide-react';
import type { Project } from '../../../types';
import type { ComicStageRow } from '../../../services/comicWorkspaceActivity';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { collectionLabel, contentsOf, coverFromOf, coverLinesOf, mastheadIdeas, MOSAIC_LABEL, ratingWhy, storiesWord, WRAPPERS, wrapperOf, type CollectionPatch } from '../../../shared/comic/release/collection';
import { MOSAIC_LAYOUTS, SET_LIMITS, SET_WRAPPERS, type MosaicLayout, type SetWrapper } from '../../../shared/comic/release/set';
import { cn } from '../../../lib/utils';
import { FIELD, HEADING, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL, TONE_TEXT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { PresetGrid } from '../../ds/PresetGrid';
import { Segmented } from '../../ds/Segmented';
import { GrownUpConfirm, publishDefaultsFor } from '../share/ShareSheet';
import { coverCandidates } from '../home/homeModel';
import { isStudioV4Project } from '../../../services/studioDeepLink';
import { getPublication, publishComic } from '../studioApi';
import type { StudioController } from '../types';
import { CollectionCover } from './CollectionCover';
import { requestOpenComic } from './openComic';
import { changeSeriesMembers, seriesErrorWords } from './seriesApi';
import { moveId } from './setsModel';

export interface CollectionStudioProps {
  studio: StudioController;
  onBack(): void;
  projects?: readonly Project[];
  stageRows?: ReadonlyMap<string, ComicStageRow>;
  onOpen?: (id: string) => void;
  /** Tests and the Gallery. */
  api?: { change?: typeof changeSeriesMembers; publish?: typeof publishComic; publication?: typeof getPublication };
}

const STEPS = ['Stories', 'Style', 'Cover', 'Words', 'Publish'] as const;
type Step = (typeof STEPS)[number];
const STORY_STATE: Record<string, string> = { unpublished: 'Publish it first', less_public: 'Shared more narrowly than the collection', held: 'Held for review', unrated: 'Waiting for its check' };

export const CollectionStudio: React.FC<CollectionStudioProps> = ({ studio, onBack, projects = [], stageRows, onOpen, api }) => {
  const doc = studio.doc!;
  const set = doc.set!;
  const kids = publishDefaultsFor(doc, studio.caps).grownUpFirst;
  const wrapper = wrapperOf(set, kids);
  const from = coverFromOf(set);
  const members = useMemo(() => [...set.members].sort((a, b) => a.n - b.n), [set.members]);
  const byId = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const [step, setStep] = useState<Step>('Stories');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [view, setView] = useState<PublicationOwnerView | null>(null);
  const [face, setFace] = useState<'cover' | 'contents'>('cover');
  const [visibility, setVisibility] = useState<'unlisted' | 'public'>('unlisted');
  const [askGrownUp, setAskGrownUp] = useState(false);
  const [adding, setAdding] = useState(false);
  const [words, setWords] = useState({ title: doc.brief.title, logline: doc.brief.logline ?? '', masthead: set.masthead ?? '', issueLine: set.issueLine ?? '', note: set.note ?? '' });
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
        if (v?.slug && v.status === 'live') setVisibility(v.visibility === 'public' && !set.family ? 'public' : 'unlisted');
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [doc.id, doc.rev, readPublication, set.family]);

  useEffect(() => {
    const id = focusAfter.current;
    if (!id) return;
    focusAfter.current = null;
    document.querySelector<HTMLElement>(`[data-story="${CSS.escape(id)}"] [data-move-handle]`)?.focus();
  }, [members]);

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
  const design = (patch: CollectionPatch, words?: string) => {
    void studio.patch([{ op: 'collection', patch }]);
    if (words) setSaid(words);
  };
  const move = (id: string, delta: number) => {
    const order = members.map((m) => m.projectId);
    const next = moveId(order, id, delta);
    if (next.join() === order.join()) return;
    focusAfter.current = id;
    void run(() => change(doc.id, { order: next }), `Story ${order.indexOf(id) + 1} moved to ${next.indexOf(id) + 1}`);
  };
  const saveWords = () => {
    const brief: { title?: string; logline?: string } = {};
    if (words.title.trim() && words.title.trim() !== doc.brief.title) brief.title = words.title.trim().slice(0, SET_LIMITS.titleChars);
    if (words.logline.trim() !== (doc.brief.logline ?? '')) brief.logline = words.logline.trim().slice(0, 200);
    const patch: CollectionPatch = {};
    for (const k of ['masthead', 'issueLine', 'note'] as const) if (words[k].trim() !== (set[k] ?? '')) patch[k] = words[k].trim() || null;
    const ops = [...(Object.keys(brief).length ? [{ op: 'brief' as const, patch: brief }] : []), ...(Object.keys(patch).length ? [{ op: 'collection' as const, patch }] : [])];
    if (ops.length) void studio.patch(ops);
  };

  const stories = view?.readiness?.series?.stories ?? [];
  const stateOf = (id: string) => stories.find((s) => s.projectId === id);
  const titleOf = (id: string) => byId.get(id)?.name || stateOf(id)?.title || 'Untitled comic';
  const coverOf = (id: string) => {
    const p = byId.get(id);
    return p ? coverCandidates(p)[0] : undefined;
  };
  const covers = members.map((m) => coverOf(m.projectId));
  const lines = coverLinesOf(members.map((m) => ({ projectId: m.projectId, title: titleOf(m.projectId) })), set.hiddenLines);
  const masthead = set.masthead || doc.brief.title;
  const preview = (w: SetWrapper = wrapper, layout: MosaicLayout = from.kind === 'mosaic' ? from.layout : 'grid', compact = false) => (
    <CollectionCover wrapper={w} covers={covers} layout={layout} image={from.kind === 'member' ? coverOf(from.projectId) : undefined} masthead={masthead} issueLine={set.issueLine} lines={lines} compact={compact} />
  );
  const waiting = members.filter((m) => {
    const st = stateOf(m.projectId)?.state;
    return st === 'unpublished' || st === 'less_public';
  });
  const listed = stories.filter((s) => s.state === 'listed');
  const live = !!view?.slug && view.status === 'live';
  const inSet = new Set(members.map((m) => m.projectId));
  const candidates = projects.filter((p) => p.id !== doc.id && !inSet.has(p.id) && !stageRows?.get(p.id)?.set && isStudioV4Project(p));
  const ideas = mastheadIdeas(members.map((m) => ({ title: titleOf(m.projectId) })), { kids, wrapper });
  const target = set.family ? 'unlisted' : visibility;
  const publishWaiting = () =>
    run(async () => {
      // Each story goes out through its own normal publish, one after another, each with its own check. A young
      // creator's stories go out by link here: the Library is a grown-up's yes, story by story, in its own Share sheet.
      const storyVisibility = kids ? 'unlisted' : target;
      for (const [i, m] of waiting.entries()) {
        setSaid(`Publishing ${i + 1} of ${waiting.length}: ${titleOf(m.projectId)}`);
        await publish(m.projectId, { visibility: storyVisibility });
      }
      setView(await readPublication(doc.id));
    }, `${waiting.length === 1 ? 'The story is' : 'The stories are'} published.`);

  const stepBody: Record<Step, React.ReactNode> = {
    Stories: (
      <section aria-labelledby="stories-h">
        <h2 id="stories-h" className={cn(HEADING, 'text-[17px]')}>
          Stories <span className="text-[13px] font-normal text-[var(--ds-muted)] tabular-nums">{members.length} of {SET_LIMITS.stories}</span>
        </h2>
        <ol className="mt-3 space-y-2" aria-label="Stories in reading order. Alt and the arrow keys move a story.">
          {members.map((m, i) => {
            const st = stateOf(m.projectId);
            const cover = coverOf(m.projectId);
            return (
              <li
                key={m.projectId}
                data-story={m.projectId}
                className={cn('flex items-center gap-3 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-2', RADIUS_PANEL)}
                onKeyDown={(e) => {
                  if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
                  e.preventDefault();
                  move(m.projectId, e.key === 'ArrowUp' ? -1 : 1);
                }}
              >
                <button type="button" onClick={() => open(m.projectId)} className={cn('block w-12 shrink-0 overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL)} aria-label={`Open ${titleOf(m.projectId)}`}>
                  <span className="block aspect-[2/3]">{cover && <img src={cover} alt="" className="h-full w-full object-cover" loading="lazy" />}</span>
                </button>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[14px] font-medium">
                    <span className="tabular-nums text-[var(--ds-muted)]">{i + 1}.</span> {titleOf(m.projectId)}
                  </p>
                  <p className="m-0 text-[12px] text-[var(--ds-muted)]">
                    {st?.rating ? `Rated ${st.rating}` : ''}
                    {st && st.state !== 'listed' ? `${st.rating ? ' · ' : ''}${STORY_STATE[st.state]}` : ''}
                  </p>
                </div>
                <button type="button" data-move-handle aria-label={`Move ${titleOf(m.projectId)} earlier`} disabled={busy || i === 0} onClick={() => move(m.projectId, -1)} className={cn('grid h-11 w-11 place-items-center hover:bg-[var(--ds-hover)] disabled:opacity-40', RADIUS_CONTROL)}>
                  <ArrowUp className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" aria-label={`Move ${titleOf(m.projectId)} later`} disabled={busy || i === members.length - 1} onClick={() => move(m.projectId, 1)} className={cn('grid h-11 w-11 place-items-center hover:bg-[var(--ds-hover)] disabled:opacity-40', RADIUS_CONTROL)}>
                  <ArrowDown className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" aria-label={`Remove ${titleOf(m.projectId)} (it stays in My comics)`} disabled={busy} onClick={() => void run(() => change(doc.id, { remove: m.projectId }), `${titleOf(m.projectId)} left the collection. It stays in My comics.`)} className={cn('grid h-11 w-11 place-items-center hover:bg-[var(--ds-hover)] disabled:opacity-40', RADIUS_CONTROL)}>
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </li>
            );
          })}
        </ol>
        {members.length === 0 && <p className="mt-2 text-[14px] text-[var(--ds-muted)]">No stories yet. Add comics you made: up to {SET_LIMITS.stories}.</p>}
        {waiting.length > 0 && (
          <Button type="button" variant="outline" size="sm" className="mt-3" disabled={busy} onClick={() => void publishWaiting()}>
            {waiting.length === 1 ? 'Publish 1 story first' : `Publish ${waiting.length} stories first`}
          </Button>
        )}
        <div className="mt-3">
          {!adding ? (
            <Button type="button" variant="ghost" size="sm" disabled={busy || !candidates.length || members.length >= SET_LIMITS.stories} onClick={() => setAdding(true)}>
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
                        void run(() => change(doc.id, { add: p.id }), `${p.name || 'That comic'} is now story ${members.length + 1}.`);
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
      </section>
    ),
    Style: (
      <PresetGrid<SetWrapper>
        label="How the collection is dressed"
        columns={2}
        aspect="2 / 3"
        value={wrapper}
        onChange={(w) => design({ wrapper: w }, `${WRAPPERS[w].label} chosen.`)}
        options={SET_WRAPPERS.map((w) => ({ value: w, label: WRAPPERS[w].label, hint: WRAPPERS[w].line, art: preview(w, undefined, true) }))}
      />
    ),
    Cover: (
      <div className="space-y-4">
        <PresetGrid<MosaicLayout>
          label="Cover layout"
          columns={2}
          aspect="2 / 3"
          value={from.kind === 'mosaic' ? from.layout : null}
          onChange={(layout) => design({ cover: { kind: 'mosaic', layout } }, `${MOSAIC_LABEL[layout]} cover.`)}
          options={MOSAIC_LAYOUTS.map((l) => ({ value: l, label: MOSAIC_LABEL[l], art: <CollectionCover wrapper={wrapper} covers={covers} layout={l} masthead={masthead} compact /> }))}
        />
        {members.length > 0 && (
          <fieldset>
            <legend className={OVERLINE}>Or one story’s cover</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {members.map((m) => (
                <Button key={m.projectId} type="button" size="sm" variant={from.kind === 'member' && from.projectId === m.projectId ? 'default' : 'outline'} aria-pressed={from.kind === 'member' && from.projectId === m.projectId} onClick={() => design({ cover: { kind: 'member', projectId: m.projectId } }, `${titleOf(m.projectId)}’s cover.`)}>
                  {titleOf(m.projectId)}
                </Button>
              ))}
            </div>
          </fieldset>
        )}
        <fieldset>
          <legend className={OVERLINE}>Cover lines</legend>
          {members.map((m) => {
            const on = !(set.hiddenLines ?? []).includes(m.projectId);
            return (
              <label key={m.projectId} className="flex min-h-11 items-center gap-2 text-[14px]">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={on}
                  onChange={() => {
                    const hidden = new Set(set.hiddenLines ?? []);
                    if (on) hidden.add(m.projectId);
                    else hidden.delete(m.projectId);
                    design({ hiddenLines: hidden.size ? [...hidden] : null });
                  }}
                />
                {titleOf(m.projectId)}
              </label>
            );
          })}
        </fieldset>
      </div>
    ),
    Words: (
      <div className="space-y-3">
        {(
          [
            ['title', 'Title', SET_LIMITS.titleChars],
            ['masthead', 'Masthead (the big words on the cover)', SET_LIMITS.mastheadChars],
            ['issueLine', 'Issue line (“No. 1 · Winter 2026”)', SET_LIMITS.issueLineChars],
            ['logline', 'One line about it', 200]
          ] as const
        ).map(([key, label, max]) => (
          <label key={key} className="block text-[13px] font-medium">
            {label}
            <input className={cn(FIELD, 'mt-1 h-11 w-full px-3 text-[16px] sm:text-[13px]')} value={words[key]} maxLength={max} onChange={(e) => setWords((w) => ({ ...w, [key]: e.target.value }))} onBlur={saveWords} />
          </label>
        ))}
        {ideas.length > 0 && (
          <div>
            <p className={OVERLINE}>Masthead ideas · free</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {ideas.map((idea) => (
                <Button key={idea} type="button" size="sm" variant="outline" onClick={() => {
                  setWords((w) => ({ ...w, masthead: idea }));
                  design({ masthead: idea }, `Masthead: ${idea}`);
                }}>
                  {idea}
                </Button>
              ))}
            </div>
          </div>
        )}
        <label className="block text-[13px] font-medium">
          Editor’s note <span className="font-normal text-[var(--ds-muted)] tabular-nums">{words.note.length}/{SET_LIMITS.noteChars}</span>
          <textarea className={cn(FIELD, 'mt-1 min-h-[120px] w-full px-3 py-2 text-[16px] sm:text-[13px]')} value={words.note} maxLength={SET_LIMITS.noteChars} onChange={(e) => setWords((w) => ({ ...w, note: e.target.value }))} onBlur={saveWords} />
        </label>
      </div>
    ),
    Publish: (
      <div className="space-y-3">
        {set.family ? (
          <p className="text-[14px]">
            <Link2 className="mr-1 inline h-4 w-4" aria-hidden /> A family shelf is shared with a link only: it never goes in the Library.
          </p>
        ) : (
          <Segmented
            label="Who can read the collection"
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
        )}
        <p className="text-[13px] text-[var(--ds-muted)]">
          {target === 'public' ? 'Lists only stories that are in the Library.' : 'Lists stories shared with a link or in the Library.'} {listed.length} of {members.length} can be listed now.
          {ratingWhy(listed.map((s) => ({ title: s.title || titleOf(s.projectId), rating: s.rating }))) && ` ${ratingWhy(listed.map((s) => ({ title: s.title || titleOf(s.projectId), rating: s.rating })))}.`}
        </p>
        {askGrownUp ? (
          <GrownUpConfirm
            busy={busy}
            onKeep={() => {
              setAskGrownUp(false);
              setVisibility('unlisted');
            }}
            onYes={() => {
              setAskGrownUp(false);
              void run(async () => setView(await publish(doc.id, { visibility: 'public' })), 'The collection is live.');
            }}
          />
        ) : (
          <Button
            type="button"
            className="w-full"
            loading={busy}
            disabled={busy || !members.length}
            onClick={() => {
              if (target === 'public' && kids && !(live && view?.visibility === 'public')) setAskGrownUp(true);
              else void run(async () => setView(await publish(doc.id, { visibility: target })), live ? 'The collection is updated.' : 'The collection is live.');
            }}
          >
            {live ? 'Update the collection' : 'Publish the collection'}
          </Button>
        )}
        {live && view?.url && (
          <p className="break-all text-[12px] text-[var(--ds-muted)]">
            <a className="underline" href={view.url} target="_blank" rel="noreferrer">
              {view.url}
            </a>
          </p>
        )}
      </div>
    )
  };

  const at = STEPS.indexOf(step);
  const contents = contentsOf(members.map((m, i) => ({ slug: m.projectId, n: i + 1, title: titleOf(m.projectId), pageCount: 1 })));
  return (
    <main className="min-h-full bg-[var(--ds-canvas)] pb-24 text-[var(--ds-ink)] md:pb-12" data-part="collection-studio" aria-labelledby="collection-title">
      <div className="mx-auto max-w-[1200px] px-4 pt-3 sm:px-6">
        <button type="button" onClick={onBack} className={cn('inline-flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-medium hover:bg-[var(--ds-hover)]', RADIUS_CONTROL)}>
          <ArrowLeft className="h-4 w-4" aria-hidden /> My comics
        </button>
        <p className={cn(OVERLINE, 'mt-3')}>
          {collectionLabel(set, kids)} · {storiesWord(members.length)}
        </p>
        <h1 id="collection-title" className={cn(HEADING, 'mt-1 text-[26px] leading-tight [overflow-wrap:anywhere] sm:text-[32px]')}>
          {doc.brief.title || 'Untitled collection'}
        </h1>
        <nav aria-label="Steps" className="mt-4 overflow-x-auto">
          <Segmented<Step> label="Step" value={step} onChange={setStep} options={STEPS.map((s) => ({ value: s, label: s }))} />
        </nav>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>
      <div className="mx-auto mt-4 grid max-w-[1200px] gap-6 px-4 sm:px-6 md:grid-cols-[minmax(0,1fr)_minmax(240px,360px)]">
        <div className="min-w-0">
          {stepBody[step]}
          {error && (
            <p role="alert" className={cn('mt-3 text-[13px]', TONE_TEXT.danger)}>
              {error}
            </p>
          )}
        </div>
        <aside aria-label="Preview" className="hidden md:block">
          <div className="sticky top-4 space-y-2">
            <Segmented<'cover' | 'contents'> label="Preview" size="sm" value={face} onChange={setFace} options={[{ value: 'cover', label: 'Cover' }, { value: 'contents', label: 'Contents' }]} />
            {face === 'cover' ? (
              preview()
            ) : (
              <div className={cn('aspect-[2/3] overflow-y-auto p-5', RADIUS_CONTROL)} style={{ background: WRAPPERS[wrapper].paper, color: WRAPPERS[wrapper].ink }}>
                <p className={cn(OVERLINE, 'm-0')} style={{ color: WRAPPERS[wrapper].ink }}>Contents</p>
                <ol className="m-0 mt-3 list-none space-y-2 p-0">
                  {contents.map((c) => (
                    <li key={c.slug} className="flex gap-2 text-[14px]">
                      <span className="tabular-nums">{c.n}</span>
                      <span className="min-w-0 flex-1 truncate">{c.title}</span>
                    </li>
                  ))}
                </ol>
                {set.note && <p className="mt-4 whitespace-pre-line text-[13px]" style={{ color: WRAPPERS[wrapper].muted }}>{set.note}</p>}
              </div>
            )}
          </div>
        </aside>
      </div>
      {/* Phone: one sticky Next under the step, above the safe area. */}
      {at < STEPS.length - 1 && (
        <div className="fixed inset-x-0 bottom-0 border-t border-[var(--ds-hairline)] bg-[var(--ds-surface)] px-4 py-2 md:hidden" style={{ paddingBottom: 'max(8px, var(--sa-bottom-eff, 0px))' }}>
          <Button type="button" className="w-full" onClick={() => setStep(STEPS[at + 1])}>
            Next: {STEPS[at + 1]}
          </Button>
        </div>
      )}
    </main>
  );
};

export default CollectionStudio;
