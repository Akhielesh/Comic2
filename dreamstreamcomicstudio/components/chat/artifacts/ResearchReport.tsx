// A piece of research (docs/design/widgets.md): the answer, what it covers, and what it stands on. In full its parts open
// where they stand, each source can be opened, and pointing at one shows which parts rest on it. A card saved before the
// text was part of it says what was asked and what was found, and that the answer is in the chat.
import React, { useMemo, useState } from 'react';
import type { ResearchReportArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Collapse } from '../../ds/Collapse';
import { Segmented } from '../../ds/Segmented';
import { Icon } from '../../icons';
import { ChatMarkdown } from '../ChatMarkdown';
import { SourceLink } from '../SourceLink';
import { SourcesProvider } from '../sourcesContext';
import { publishedWords, siteOf } from '../sourceText';
import { FOCUS_RING, INK, MUTED, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WRAP_TEXT } from '../studioDesign';
import { GlanceMeta, safeHref, Surface, SurfaceBody, SurfaceTitle, useCompact, useWidgetView } from './kit';
import { CopyText } from './data/CopyText';
import { coversWords, readReport, reportText, type Report, type ReportSource } from './data/reportModel';
import { composeInChat, dayText } from './liveWords';
import './data/data.css';

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const tookWords = (ms?: number): string | false => (!ms || ms < 1000 ? false : ms < 90_000 ? `took ${Math.round(ms / 1000)} seconds` : `took ${count(Math.round(ms / 60_000), 'minute')}`);

const metaOf = (data: ResearchReportArtifact, r: Report): (string | false)[] => [
  r.found > 0 && r.answer !== '' && (r.read > 0 ? `${count(r.found, 'source')}, ${r.read >= r.found ? 'all' : r.read} read in full` : `${count(r.found, 'source')}${r.sources.some((s) => s.read !== null) || data.depth === 'quick' ? ', from their search results only' : ''}`),
  r.minutes > 0 && `${r.minutes} min read`,
  Boolean(data.finishedAt) && dayText(data.finishedAt!)
];

/** What one source is to the report: the page, who runs it, when it is from, and whether anyone opened it. */
const SourceRow: React.FC<{ source: ReportSource; parts: number; on: boolean; dim: boolean; onNear: (n: number | null) => void }> = ({ source: s, parts, on, dim, onNear }) => {
  const href = safeHref(s.url);
  return (
    <li onPointerEnter={(e) => e.pointerType === 'mouse' && onNear(s.n)} onPointerLeave={() => onNear(null)} onFocus={() => onNear(s.n)} onBlur={() => onNear(null)} data-on={on || undefined} className={cn('flex items-baseline gap-3', TRANSITION, dim && 'opacity-60')}>
      <span className={cn('w-5 shrink-0 text-end leading-5', WIDGET_LABEL)}>{s.n}</span>
      <div className="min-w-0">
        {href ? (
          // Its panel has "Read here": a paper or a book opens in the reader, a page in the page reader.
          <SourceLink source={{ url: s.url, title: s.title, ...(s.snippet ? { snippet: s.snippet } : {}), ...(s.date ? { publishedAt: s.date } : {}) }} fact={s.title} className={cn(WIDGET_BODY, WRAP_TEXT)}>{s.title || siteOf(s)}</SourceLink>
        ) : <span className={cn(WIDGET_BODY, WRAP_TEXT)}>{s.title}</span>}
        <GlanceMeta items={[siteOf(s), publishedWords(s.date), s.read === null ? null : s.read ? 'read in full' : 'search result only', parts > 0 && (s.citedIn.length ? `cited in ${s.citedIn.length === parts && parts > 1 ? 'every part' : count(s.citedIn.length, 'part')}` : 'not cited')]} />
      </div>
    </li>
  );
};

type Which = 'all' | 'read' | 'cited';
const FEW = 6;

const Sources: React.FC<{ report: Report; near: number | null; lit: readonly number[] | null; onNear: (n: number | null) => void }> = ({ report: r, near, lit, onNear }) => {
  const [which, setWhich] = useState<Which>('all');
  const [all, setAll] = useState(false);
  const cited = r.sources.filter((s) => s.citedIn.length);
  const read = r.sources.filter((s) => s.read);
  const options = [
    { value: 'all' as const, label: `All ${r.sources.length}` },
    ...(read.length && read.length < r.sources.length ? [{ value: 'read' as const, label: `Read in full ${read.length}` }] : []),
    ...(cited.length && cited.length < r.sources.length ? [{ value: 'cited' as const, label: `Cited ${cited.length}` }] : [])
  ];
  const list = which === 'read' ? read : which === 'cited' ? cited : r.sources;
  const shown = all || list.length <= FEW + 2 ? list : list.slice(0, FEW);
  return (
    <section aria-label="Sources" className="data-box mt-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h4 className={WIDGET_TITLE}>Sources</h4>
        {options.length > 1 ? <Segmented<Which> size="sm" label="Which sources" value={which} onChange={setWhich} options={options} /> : null}
      </div>
      <ol className="data-pair m-0 list-none p-0">
        {shown.map((s) => <SourceRow key={s.n} source={s} parts={r.sections.length} on={near === s.n || Boolean(lit?.includes(s.n))} dim={lit !== null && lit.length > 0 && !lit.includes(s.n)} onNear={onNear} />)}
      </ol>
      {shown.length < list.length ? <Button size="sm" variant="ghost" className="-ms-2.5 mt-1.5" onClick={() => setAll(true)}>{`${list.length - shown.length} more`}<Icon name="chevron-down" size={16} /></Button> : null}
    </section>
  );
};

/** One dot a page: filled when it was read in full. */
const Pages: React.FC<{ report: Report; sources: readonly number[] }> = ({ report, sources }) => (
  <span aria-hidden="true" className="inline-flex flex-wrap items-center gap-1">
    {sources.map((n) => <span key={n} className={cn('size-2 rounded-full border border-solid border-[var(--ds-hue-1)]', report.sources[n - 1]?.read && 'bg-[var(--ds-hue-1)]')} />)}
  </span>
);

const Questions: React.FC<{ report: Report }> = ({ report: r }) => (
  <section aria-label="What was asked" className="data-box mt-5">
    <h4 className={cn(WIDGET_TITLE, 'mb-2')}>What was asked</h4>
    <ul className="data-pair m-0 list-none p-0">
      {r.questions.map((q, i) => {
        const read = q.sources?.filter((n) => r.sources[n - 1]?.read).length ?? 0;
        return (
          <li key={i}>
            <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT)}>{q.question}</p>
            {q.sources ? (
              <p className={cn('m-0 flex flex-wrap items-center gap-x-2', WIDGET_CAPTION)}>
                {q.sources.length ? <Pages report={r} sources={q.sources} /> : null}
                {q.unasked ? 'Could not be searched, so it was not checked' : !q.sources.length ? 'No pages found' : `${count(q.sources.length, 'page')}${read ? `, ${read === q.sources.length ? (read === 1 ? 'read' : 'all read') : `${read} read`} in full` : ''}`}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  </section>
);

export const ResearchReport: React.FC<{ data: ResearchReportArtifact }> = ({ data }) => {
  const compact = useCompact();
  const r = useMemo(() => readReport(data), [data]);
  const [open, setOpen] = useWidgetView<ReadonlySet<number>>('open', new Set());
  const [near, setNear] = useState<number | null>(null);
  const [part, setPart] = useState<number | null>(null);
  const citations = useMemo(() => r.sources.map((s) => ({ n: s.n, title: s.title, url: s.url, snippet: s.snippet, publishedAt: s.date })), [r]);
  const covers = coversWords(r);

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <SurfaceTitle>{r.topic}</SurfaceTitle>
          <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT)}>{r.say}</p>
          {covers ? <p className={cn('m-0 mt-1', WIDGET_LABEL, WIDGET_MEASURE, WRAP_TEXT)}>{covers}</p> : null}
          <GlanceMeta className="mt-1.5" items={metaOf(data, r)} />
        </SurfaceBody>
      </Surface>
    );
  }

  const toggle = (i: number) => setOpen((was) => {
    const next = new Set(was);
    if (!next.delete(i)) next.add(i);
    return next;
  });
  const allOpen = r.sections.length > 0 && open.size >= r.sections.length;
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <SourcesProvider citations={citations}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <SurfaceTitle>{r.topic}</SurfaceTitle>
              <GlanceMeta items={[...metaOf(data, r), tookWords(data.tookMs), data.audience ? `written for ${data.audience}` : null]} />
            </div>
            {r.answer || r.sections.length ? <CopyText className="-my-1.5 shrink-0" label="Copy the whole report" text={() => reportText(r)} /> : null}
          </div>
          {r.answer ? <ChatMarkdown text={r.answer} className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-2.5')} /> : <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-2.5')}>{r.say}</p>}

          {r.sections.length ? (
            <section aria-label="Parts" className="mt-4">
              <div className="mb-1 flex items-center justify-between gap-2">
                <h4 className={WIDGET_TITLE}>In this report</h4>
                {r.sections.length > 1 ? <Button size="sm" variant="ghost" className="-me-2.5" onClick={() => setOpen(allOpen ? new Set() : new Set(r.sections.map((_, i) => i)))}>{allOpen ? 'Close all' : 'Open all'}</Button> : null}
              </div>
              {r.sections.map((s, i) => {
                const is = open.has(i);
                const id = `part-${i}`;
                return (
                  <div key={i} onPointerEnter={(e) => e.pointerType === 'mouse' && setPart(i)} onPointerLeave={() => setPart(null)} className={cn('border-0 border-t border-solid border-[var(--ds-hairline-soft)]', TRANSITION, near !== null && !s.cites.includes(near) && 'opacity-60')}>
                    <button type="button" aria-expanded={is} aria-controls={is ? id : undefined} onClick={() => toggle(i)} className={cn('flex w-full items-baseline gap-3 py-2 text-start coarse:min-h-11 can-hover:hover:bg-[var(--ds-hover)]', TRANSITION, FOCUS_RING)}>
                      <span className={cn('min-w-0 flex-1', WIDGET_BODY, WRAP_TEXT, INK, is && 'font-semibold')}>{s.heading}</span>
                      <span className={cn('shrink-0', WIDGET_CAPTION)}>{`${s.cites.length ? count(s.cites.length, 'source') : 'no source'}${r.minutes > 2 ? `, ${s.minutes} min` : ''}`}</span>
                      <Icon name="chevron-down" size={16} className={cn('shrink-0 self-center', MUTED, TRANSITION, is && 'rotate-180')} />
                    </button>
                    <Collapse open={is} id={id}>
                      <div className="pb-4 pt-1">
                        <ChatMarkdown text={s.text} className={cn(WIDGET_BODY, WIDGET_MEASURE)} />
                        <Button size="sm" variant="ghost" className="-ms-2.5 mt-1" onClick={() => composeInChat(`Look further into "${s.heading}" from the research on ${r.topic}.`)}><Icon name="search" size={16} />Look further into this</Button>
                      </div>
                    </Collapse>
                  </div>
                );
              })}
            </section>
          ) : null}

          {r.questions.length ? <Questions report={r} /> : null}
          {r.sources.length ? <Sources report={r} near={near} lit={part === null ? null : r.sections[part].cites} onNear={setNear} /> : null}
        </SourcesProvider>
      </SurfaceBody>
    </Surface>
  );
};
