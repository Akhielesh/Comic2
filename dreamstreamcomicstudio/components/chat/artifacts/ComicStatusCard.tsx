// "How's my comic going?" (dr-chatlink): one of the person's own comics, from the private status mirror
// (shared/comic/chatLink.ts). The cover, the title, the five steps from story to reader, the pages as small sheets, what
// it waits on, the next step, and Open. The person's other comics stand under it with where each one is. The chat's own
// project list (ChatComicsContext) is read first, so a card from an older answer shows the comic as it is now; the
// snapshot is the fallback, and says "As of" when shown.
//
// Ink and paper only: no colour, no spark, no price. Open only opens the comic: Chat never spends, publishes or shares.

import React, { useContext, useState } from 'react';
import type { ComicStatusArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { requestComicFromChat } from '../../../services/chatComicLink';
import { NEEDS_WORDS, readComicStatus } from '../../../shared/comic/chatLink';
import { lowerFirst, stageView, type StageFacts, type StageView } from '../../../shared/comic/stage';
import { Button } from '../../ds';
import { Icon } from '../../icons';
import { StageMark } from '../../comicstudio/stage/stageMarks';
import { FOCUS_RING, INK, MUTED, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_TITLE, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { ChatComicsContext } from './chatComicsContext';
import { sheetWidth, sheetsOf } from './comic/sheets';
import { Glance, GlanceMeta, LinkGroup, Surface, SurfaceBody, useCompact, useLinked } from './kit';
import './comic/comic.css';

const NOT_HERE = 'Open it from your chat or from My comics.';
/** "3 days ago" in the person's own language. */
const ago = (t: number): string => {
  const hours = Math.max(0, (Date.now() - t) / 3_600_000);
  const say = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (hours < 1) return hours * 60 < 1 ? 'just now' : say.format(-Math.round(hours * 60), 'minute');
  if (hours < 24) return say.format(-Math.round(hours), 'hour');
  return hours < 24 * 60 ? say.format(-Math.round(hours / 24), 'day') : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
};
/** So many of the other comics stand under the one that was asked for. */
const OTHERS = 4;

const Sheets: React.FC<{ state: string; count: number }> = ({ state, count }) => {
  const { dim, bind } = useLinked(state);
  return <>{Array.from({ length: count }, (_, i) => <span key={i} className="comic-sheet" data-state={state} data-dim={dim || undefined} onPointerEnter={bind.onPointerEnter} onPointerLeave={bind.onPointerLeave} />)}</>;
};
const Words: React.FC<{ state: string; count: number; words: string }> = ({ state, count, words }) => {
  const { on, dim, bind } = useLinked(state);
  return (
    <li {...bind} tabIndex={0} className={cn('inline-flex items-baseline gap-1.5 rounded-[2px]', WIDGET_LABEL_SIZE, on ? INK : MUTED, dim && 'opacity-60', FOCUS_RING)}>
      <span aria-hidden="true" className="comic-sheet self-center" data-state={state} style={{ '--sheet': '9px' } as React.CSSProperties} />
      <span><span className={cn('tabular-nums', WIDGET_VALUE, 'text-[13px]')}>{count}</span> {words}</span>
    </li>
  );
};

const Pages: React.FC<{ facts: StageFacts; small?: boolean }> = ({ facts, small }) => {
  const groups = sheetsOf(facts);
  if (!groups.length || facts.pages > 120) return null;
  return (
    <LinkGroup className="grid min-w-0 gap-2">
      <div aria-hidden="true" className="comic-pages" style={{ '--sheet': `${sheetWidth(facts.pages, Boolean(small))}px` } as React.CSSProperties}>
        {groups.map((g) => <Sheets key={g.state} state={g.state} count={g.count} />)}
      </div>
      {small || groups.length < 2 ? null : <ul aria-label="Pages" className="m-0 flex min-w-0 list-none flex-wrap gap-x-4 gap-y-1 p-0">{groups.map((g) => <Words key={g.state} {...g} />)}</ul>}
    </LinkGroup>
  );
};

const Steps: React.FC<{ view: StageView }> = ({ view }) => (
  <ol aria-label="From the story to its readers" className="comic-steps">
    {view.steps.map((s) => (
      <li key={s.stage} className="comic-step" data-done={s.done || undefined} aria-current={s.current && !view.complete ? 'step' : undefined}>
        <span aria-hidden="true" className={cn('comic-dot', s.done || s.current ? INK : MUTED)}><StageMark done={s.done} current={s.current} /></span>
        <span className={cn('max-w-full truncate pe-1', s.current && !view.complete ? WIDGET_VALUE : WIDGET_LABEL, 'text-[13px] leading-[18px]')}>{s.label}<span className="sr-only">{s.done ? ', done' : s.current ? ', now' : ', to come'}</span></span>
      </li>
    ))}
  </ol>
);

const Other: React.FC<{ title: string; line: string; onOpen(): void }> = ({ title, line, onOpen }) => (
  <li className="min-w-0">
    <button type="button" onClick={onOpen} aria-label={`Open “${title}” in Comic Studio. ${line}`} className={cn('-mx-2 flex w-[calc(100%+1rem)] min-w-0 items-center gap-3 rounded-[var(--ds-radius-control)] px-2 py-1.5 text-start can-hover:hover:bg-[var(--ds-hover)]', FOCUS_RING)}>
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate', WIDGET_VALUE)} dir="auto">{title}</span>
        <span className={cn('block', WIDGET_LABEL)}>{line}</span>
      </span>
      <Icon name="chevron-right" size={16} className={cn(MUTED, 'rtl:-scale-x-100')} />
    </button>
  </li>
);

export const ComicStatusCard: React.FC<{ data: ComicStatusArtifact }> = ({ data }) => {
  const compact = useCompact();
  const projects = useContext(ChatComicsContext);
  const [note, setNote] = useState<string | null>(null);
  const live = projects?.find((p) => p.id === data?.projectId);
  const title = (live?.name || data?.title || '').trim() || 'Untitled comic';
  const published = live ? live.isPublic === true : data?.published === true;
  // The live row's own status first; the card's snapshot is the fallback, and then it says when it was read.
  const statusOf = (p: { state?: unknown } | undefined) => readComicStatus((p?.state as { studioStatus?: unknown } | undefined)?.studioStatus);
  const liveStatus = published ? null : statusOf(live);
  const status = published ? null : liveStatus ?? readComicStatus(data?.status);
  const fromSnapshot = !liveStatus && (!!status || !live);
  const view = status ? stageView(status.stage) : null;
  const waiting = status?.needs ? NEEDS_WORDS[status.needs] : null;
  const cover = typeof live?.state?.coverImageUrl === 'string' && live.state.coverImageUrl ? live.state.coverImageUrl : null;
  const word = published ? 'Published' : view ? view.word : 'Open to see where it stands';
  const next = view && !view.complete ? `Next: ${lowerFirst(view.next.label)}` : null;
  const open = (id: string | undefined) => {
    const handled = !!id && requestComicFromChat({ kind: 'open', id });
    setNote(handled ? null : NOT_HERE);
  };
  const asOf = typeof data?.updatedAt === 'number' && fromSnapshot ? <p className={cn('m-0', WIDGET_CAPTION)}>As of {ago(data.updatedAt)}</p> : null;
  const press = <Button variant={compact ? 'outline' : 'default'} size={compact ? 'sm' : 'default'} onClick={() => open(data?.projectId)} aria-label={`Open “${title}” in Comic Studio`}><Icon name="comic" size={16} />{compact ? 'Open' : 'Open in Comic Studio'}</Button>;
  const picture = (size: 'small' | 'large') => (cover ? <div className="comic-cover" data-size={size}><img src={cover} alt="" loading="lazy" decoding="async" /></div> : null);

  if (compact) {
    const body = (
      <div className="grid min-w-0 gap-1">
        <h3 className={cn(WIDGET_TITLE, WRAP_TEXT)} dir="auto">{title}</h3>
        <GlanceMeta items={[<span className={INK}>{word}</span>, view?.progress]} />
        {status ? <div className="my-1"><Pages facts={status.stage} small /></div> : null}
        {waiting || next ? <p className={cn('m-0', waiting ? WIDGET_VALUE : WIDGET_LABEL)}>{waiting ?? next}</p> : null}
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">{press}{note ? <span aria-live="polite" className={WIDGET_LABEL}>{note}</span> : asOf}</div>
      </div>
    );
    return <Surface tone="plain"><SurfaceBody><Glance>{cover ? <div className="comic-lead">{picture('small')}{body}</div> : body}</Glance></SurfaceBody></Surface>;
  }

  const logline = (live?.state?.overview || data?.logline || '').trim();
  const others = (projects ?? []).filter((p) => p.id !== data?.projectId && !p.isPublic).flatMap((p) => {
    const s = statusOf(p);
    return s ? [{ id: p.id, title: p.name?.trim() || 'Untitled comic', at: p.updatedAt ?? 0, line: s.needs ? `${NEEDS_WORDS[s.needs]}. ${stageView(s.stage).summary}` : stageView(s.stage).summary, needs: Boolean(s.needs) }] : [];
  }).sort((a, b) => Number(b.needs) - Number(a.needs) || b.at - a.at);
  const more = Math.max(data?.others ?? 0, others.length) - Math.min(OTHERS, others.length);
  const head = (
    <div className="grid min-w-0 gap-1.5">
      <h3 className={cn(WIDGET_TITLE, WRAP_TEXT)} dir="auto">{title}</h3>
      {logline ? <p className={cn('m-0 max-w-[60ch]', WIDGET_LEAD, WRAP_TEXT)} dir="auto">{logline}</p> : null}
      <p className={cn('m-0', WIDGET_BODY)}><span className="font-semibold">{word}</span>{view && !(view.complete && published) ? <span className={cn('tabular-nums', MUTED)}> · {view.progress}</span> : null}</p>
      {waiting ? <p className={cn('m-0 flex items-start gap-1.5', WIDGET_VALUE)}><Icon name="clock" size={20} className={MUTED} /><span>{waiting}</span></p> : next ? <p className={cn('m-0', WIDGET_LABEL)}>{next}</p> : null}
      {asOf}
    </div>
  );
  return (
    <Surface tone="plain"><SurfaceBody><Glance>
      <div className="grid min-w-0 gap-5">
        {cover ? <div className="comic-lead" data-size="large">{picture('large')}{head}</div> : head}
        {view && status ? (
          <div className="grid min-w-0 gap-4">
            <Steps view={view} />
            <Pages facts={status.stage} />
          </div>
        ) : null}
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">{press}{note ? <span aria-live="polite" className={WIDGET_LABEL}>{note}</span> : null}</div>
        {others.length ? (
          <section className="min-w-0">
            <h3 className={cn(WIDGET_TITLE, 'mb-1')}>Your other comics</h3>
            <ul className="m-0 grid min-w-0 list-none p-0">{others.slice(0, OTHERS).map((o) => <Other key={o.id} title={o.title} line={o.line} onOpen={() => open(o.id)} />)}</ul>
          </section>
        ) : null}
        {more > 0 ? <p className={cn('m-0', WIDGET_CAPTION)}>{more} more comic{more === 1 ? '' : 's'} in My comics.</p> : null}
      </div>
    </Glance></SurfaceBody></Surface>
  );
};
