// A code review (docs/design/widgets.md). In a glance: may it go in, how much there is to do, and the first thing to do.
// In full: what to fix in order of weight or by file, each with its place, the reason and the change that was suggested,
// ticked off as it is dealt with.
import React, { useId, useMemo, useState } from 'react';
import type { CodeReviewArtifact, ReviewSeverity } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Checkbox } from '../../ds/Checkbox';
import { Collapse } from '../../ds/Collapse';
import { Segmented } from '../../ds/Segmented';
import { Icon } from '../../icons';
import { INK, MUTED, RADIUS_CONTROL, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { GlanceMeta, LinkGroup, Surface, SurfaceBody, SurfaceTitle, safeHref, useCompact, useLinked, useWidgetView } from './kit';
import { BarRows } from './data/BarRows';
import { CopyText } from './data/CopyText';
import { byFile, changePage, countOf, readFindings, reviewText, targetWords, tellReview, WEIGHT, type Finding } from './data/reviewModel';
import { composeInChat } from './liveWords';
import { QuietLink } from './MarketParts';

/** How much there is of each weight, as one bar, with its words under it. */
const Weights: React.FC<{ findings: readonly Finding[]; words?: boolean }> = ({ findings, words }) => {
  const counts = countOf(findings);
  return (
    <div className="grid gap-1.5">
      <span className="flex h-2 gap-0.5" aria-hidden="true">
        {counts.map((c) => <Part key={c.severity} severity={c.severity} n={c.n} />)}
      </span>
      {words ? (
        <ul className={cn('m-0 flex list-none flex-wrap gap-x-4 gap-y-0.5 p-0', WIDGET_LABEL)}>
          {counts.map((c) => (
            <li key={c.severity} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2 rounded-[2px]" style={{ background: WEIGHT[c.severity].ink }} />
              {WEIGHT[c.severity].group} <span className={cn('font-semibold', INK)}>{c.n}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};
const Part: React.FC<{ severity: ReviewSeverity; n: number }> = ({ severity, n }) => {
  const link = useLinked(`weight:${severity}`);
  return <span {...link.bind} className={cn('h-full rounded-[2px]', TRANSITION, link.dim && 'opacity-40')} style={{ flex: `${n} 1 0`, background: WEIGHT[severity].ink }} />;
};

/** Words with `code` in them. */
const Words: React.FC<{ text: string }> = ({ text }) => <>{text.split(/`([^`\n]+)`/).map((t, i) => (i % 2 ? <code key={i} className="font-mono text-[0.93em]">{t}</code> : t))}</>;

const Place: React.FC<{ finding: Finding; page: string | null }> = ({ finding: f, page }) =>
  f.place ? <span className={cn('font-mono', WIDGET_CAPTION, 'font-mono', WRAP_TEXT)} dir="ltr">{page ? <QuietLink href={page}>{f.place}</QuietLink> : f.place}</span> : null;

const Row: React.FC<{ finding: Finding; page: string | null; done: boolean; onDone: (on: boolean) => void; showWeight: boolean }> = ({ finding: f, page, done, onDone, showWeight }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  const link = useLinked(`weight:${f.severity}`);
  return (
    <li {...link.bind} className="flex gap-3 border-0 border-t border-solid border-[var(--ds-hairline-soft)] py-2.5">
      <Checkbox aria-label={`Dealt with: ${f.title}`} checked={done} onChange={(e) => onDone(e.target.checked)} className="mt-0.5" />
      <div className={cn('min-w-0 flex-1', done && 'opacity-60')}>
        <p className={cn(WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT, 'font-semibold', done && 'line-through')}>
          {f.severity === 'critical' ? <Icon name="warning" size={16} className={cn('me-1.5 inline-block align-[-3px]', STATUS_INK.error)} /> : null}
          <Words text={f.title} />
        </p>
        <GlanceMeta items={[showWeight && WEIGHT[f.severity].group, f.place && <Place finding={f} page={page} />, f.category && f.category !== 'other' && f.category]} />
        {f.detail ? <p className={cn(WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT, 'mt-1')}><Words text={f.detail} /></p> : null}
        <div className={cn('mt-0.5 flex flex-wrap items-center', f.suggestion ? '-ms-2.5' : '-ms-3')}>
          {f.suggestion ? <Button size="sm" variant="ghost" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}><Icon name="chevron-down" size={16} className={cn(TRANSITION, open && 'rotate-180')} />Suggested change</Button> : null}
          <Button size="sm" variant="ghost" className={MUTED} onClick={() => composeInChat(`About the review: "${f.title}"${f.place ? ` in ${f.place}` : ''}. Explain why it matters and how to fix it.`)}>Ask about this</Button>
        </div>
        {f.suggestion ? (
          <Collapse open={open} id={id}>
            <div className={cn('mt-1 flex items-start gap-2 bg-[var(--ds-well)] ps-3', RADIUS_CONTROL)}>
              <pre dir="ltr" tabIndex={0} aria-label="Suggested change" className={cn('m-0 min-w-0 flex-1 overflow-x-auto py-2.5 font-mono', WIDGET_LABEL_SIZE, 'font-mono', INK)}>{f.suggestion}</pre>
              <CopyText label="Copy the suggested change" text={() => f.suggestion ?? ''} />
            </div>
          </Collapse>
        ) : null}
      </div>
    </li>
  );
};

export const CodeReviewCard: React.FC<{ data: CodeReviewArtifact }> = ({ data }) => {
  const compact = useCompact();
  const findings = useMemo(() => readFindings(data), [data]);
  const [order, setOrder] = useWidgetView<'weight' | 'file'>('order', 'weight');
  const [done, setDone] = useWidgetView<string[]>('done', []);
  if (!data.verdict && !findings.length && !data.summary) return null;

  const say = tellReview(data, findings);
  const files = byFile(findings);
  const page = changePage(data.target);
  const href = safeHref(data.target);
  const target = data.target ? (href ? <QuietLink href={href}>{targetWords(data.target)}</QuietLink> : targetWords(data.target)) : null;
  const { files: fileCount, additions, deletions } = data.stats ?? {};
  const size = [
    typeof fileCount === 'number' && `${fileCount} ${fileCount === 1 ? 'file' : 'files'}`,
    typeof additions === 'number' && `${additions.toLocaleString()} lines added`,
    typeof deletions === 'number' && `${deletions.toLocaleString()} removed`
  ].filter(Boolean).join(', ');
  const [first] = findings;

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT)}>{say}</p>
          {findings.length > 1 ? <div className="mt-2"><Weights findings={findings} /></div> : null}
          {first ? (
            <p className={cn(WIDGET_BODY, WRAP_TEXT, 'mt-1.5')}>
              <span className={MUTED}>First: </span><Words text={first.title} />
              {first.place ? <> <Place finding={first} page={page} /></> : null}
            </p>
          ) : null}
          <GlanceMeta className="mt-1" items={[target, size]} />
        </SurfaceBody>
      </Surface>
    );
  }

  const tick = (id: string, on: boolean) => setDone(on ? [...done, id] : done.filter((d) => d !== id));
  const row = (f: Finding, showWeight: boolean) => <Row key={f.id} finding={f} page={page} done={done.includes(f.id)} onDone={(on) => tick(f.id, on)} showWeight={showWeight} />;
  const ticked = findings.filter((f) => done.includes(f.id)).length;
  const progress = ticked === findings.length ? 'All of it is dealt with' : ticked ? `${ticked} of ${findings.length} dealt with. The bar shows what is left.` : 'Tick what you have dealt with';
  const scores = (data.scores ?? []).filter((s) => Number.isFinite(s.score));
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <LinkGroup>
          <SurfaceTitle>{data.title || 'Code review'}</SurfaceTitle>
          <GlanceMeta items={[target, size]} />
          <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT, 'mt-2')}>{say}</p>
          {data.summary ? <p className={cn(WIDGET_BODY, WIDGET_MEASURE, WRAP_TEXT, 'mt-1')}>{data.summary}</p> : null}
          {findings.length > 1 ? <div className="mt-3"><Weights findings={findings.filter((f) => !done.includes(f.id))} words /></div> : null}
          {findings.length ? (
            <section className="mt-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className={WIDGET_LABEL} aria-live="polite">{progress}</p>
                {files.length > 1 ? <Segmented<'weight' | 'file'> size="sm" label="Order" value={order} onChange={setOrder} options={[{ value: 'weight', label: 'By weight' }, { value: 'file', label: 'By file' }]} /> : null}
              </div>
              {order === 'file' && files.length > 1
                ? files.map((g) => (
                    <section key={g.file} className="mb-3">
                      <h4 className={cn(WIDGET_VALUE, WRAP_TEXT, 'm-0 mb-1.5 font-mono')} dir="auto">{g.file}</h4>
                      <ul className="m-0 list-none p-0">{g.items.map((f) => row(f, true))}</ul>
                    </section>
                  ))
                : countOf(findings).map((c) => (
                    <section key={c.severity} className="mb-3">
                      <h4 className={cn(WIDGET_TITLE, 'mb-1.5')}>{WEIGHT[c.severity].group}</h4>
                      <ul className="m-0 list-none p-0">{findings.filter((f) => f.severity === c.severity).map((f) => row(f, false))}</ul>
                    </section>
                  ))}
            </section>
          ) : null}
          {scores.length ? (
            <section className="mt-3">
              <h4 className={cn(WIDGET_TITLE, 'mb-1.5')}>How it was judged, out of 10</h4>
              <BarRows label="Scores out of 10" high={10} rows={scores.map((s, i) => ({ id: `score:${i}`, name: s.label, value: s.score, text: s.score.toLocaleString(undefined, { maximumFractionDigits: 1 }), color: 'var(--ds-hue-1)' }))} />
            </section>
          ) : null}
          {data.positives?.length ? (
            <section className="mt-3">
              <h4 className={cn(WIDGET_TITLE, 'mb-1.5')}>What is good about it</h4>
              <ul className="m-0 grid list-none gap-1 p-0">
                {data.positives.map((p, i) => <li key={i} className={cn('flex items-start gap-2', WIDGET_BODY)}><Icon name="check" size={16} className={cn('mt-0.5 shrink-0', STATUS_INK.healthy)} /><span className={cn(WRAP_TEXT, WIDGET_MEASURE)}>{p}</span></li>)}
              </ul>
            </section>
          ) : null}
          <div className="-ms-1.5 mt-2 flex items-center gap-x-1">
            <CopyText label="Copy the review as text" text={() => reviewText(data, findings)} />
            <span className={WIDGET_CAPTION}>Written by the assistant. Check a finding before you act on it.</span>
          </div>
        </LinkGroup>
      </SurfaceBody>
    </Surface>
  );
};
