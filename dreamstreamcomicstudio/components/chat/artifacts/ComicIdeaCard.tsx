// "Make this a comic" (dr-chatlink): the idea card start_comic_idea returns. It is something to read first: the story in
// a few panels, laid out the way it would be told, and who is in it. Then the few choices New comic would ask for (the
// way of telling, how many pages, how it feels), and Open in Comic Studio, which fills in New comic with all of it
// (comicIdeaDraft's sessionStorage, never the URL). Nothing is created, planned or drawn until the person sends it
// there; the card says so.
//
// Ink and paper only: no colour, no spark (it starts nothing that spends). The panels hold words, never a picture that
// was not drawn.
//  • compact: the title, the logline, the shape of its page and Open.

import React, { useId, useState } from 'react';
import type { ComicIdeaArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { comicIdeaSeedText, requestComicFromChat } from '../../../services/chatComicLink';
import { Button, Segmented, Select } from '../../ds';
import { Icon } from '../../icons';
import { MUTED, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_TITLE, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { useAskChat } from '../trip/askChat';
import { PageShape } from './comic/PageShape';
import { FEELS, KINDS, LENGTHS, feelIn, kindIn, widthsFor, type Kind } from './comic/kinds';
import { Glance, GlanceMeta, Surface, SurfaceBody, useCompact, useWidgetView } from './kit';
import './comic/comic.css';

const NOT_HERE = 'Comic Studio opens this from your own chat, signed in.';
const UNMADE = 'Nothing is made until you send it in Comic Studio.';
const pagesWord = (n: number): string => `${n} page${n === 1 ? '' : 's'}`;
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export const ComicIdeaCard: React.FC<{ data: ComicIdeaArtifact }> = ({ data }) => {
  const compact = useCompact();
  const id = useId();
  const [note, setNote] = useState<string | null>(null);
  const { ask, said } = useAskChat();
  const title = text(data?.title) || 'Comic idea';
  const logline = text(data?.logline);
  const look = text(data?.look);
  const cast = Array.isArray(data?.cast) ? data.cast.filter((c) => c && text(c.name)).slice(0, 8) : [];
  const beats = Array.isArray(data?.beats) ? data.beats.map(text).filter(Boolean).slice(0, 6) : [];
  // What the idea came with, until the person picks something else. Both copies of the card (in the answer and opened)
  // share the picks.
  const [pickedKind, setKind] = useWidgetView<Kind | null>('comic-kind', null);
  const [pickedPages, setPages] = useWidgetView<number | null>('comic-pages', null);
  const [pickedFeel, setFeel] = useWidgetView<string | null>('comic-feel', null);
  const kind = pickedKind ?? kindIn(data?.format);
  const pages = pickedPages ?? (typeof data?.pages === 'number' && data.pages > 0 ? data.pages : 0);
  const feel = pickedFeel ?? feelIn(data?.feel) ?? '';
  const way = pickedKind ? KINDS.find((k) => k.kind === pickedKind)!.label : text(data?.format);
  const open = () => {
    const handled = requestComicFromChat({
      kind: 'idea', name: title,
      idea: comicIdeaSeedText({ ...data, title, logline, beats, look, format: way || undefined, pages: pages || undefined, feel: feel || undefined })
    });
    setNote(handled ? null : NOT_HERE);
  };
  const press = (
    <Button onClick={open} aria-label={`Open “${title}” in Comic Studio`}><Icon name="comic" size={16} />Open in Comic Studio</Button>
  );
  const facts = [way, pages ? pagesWord(pages) : null, look, feel];

  if (compact) {
    return (
      <Surface tone="plain"><SurfaceBody><Glance>
        <div className="comic-lead">
          <PageShape kind={kind ?? 'comic'} parts={beats.length || 4} height={60} className="mt-0.5" />
          <div className="grid min-w-0 gap-1">
            <h3 className={cn(WIDGET_TITLE, WRAP_TEXT)} dir="auto">{title}</h3>
            {logline ? <p className={cn('m-0', WIDGET_BODY, WRAP_TEXT)} dir="auto">{logline}</p> : null}
            <GlanceMeta items={[...facts, cast.length ? `with ${cast.slice(0, 2).map((c) => text(c.name)).join(' and ')}${cast.length > 2 ? ` and ${cast.length - 2} more` : ''}` : null]} />
            <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">{press}<span aria-live="polite" className={cn('min-w-0', WIDGET_LABEL)}>{note ?? UNMADE}</span></div>
          </div>
        </div>
      </Glance></SurfaceBody></Surface>
    );
  }

  // Each part takes the width its panel has on the page.
  const wide = widthsFor(kind ?? 'comic', beats.length);
  return (
    <Surface tone="plain"><SurfaceBody><Glance>
      <div className="grid min-w-0 gap-5">
        <div className="grid min-w-0 gap-1.5">
          <h2 className={cn('m-0 text-[20px] font-semibold leading-7 text-[var(--ds-ink)]', WRAP_TEXT)} dir="auto">{title}</h2>
          {logline ? <p className={cn('m-0 max-w-[60ch]', WIDGET_LEAD, WRAP_TEXT)} dir="auto">{logline}</p> : null}
          <GlanceMeta items={facts} />
        </div>
        {beats.length ? (
          <ol className="comic-story" data-kind={kind ?? 'comic'} dir={kind === 'manga' ? 'rtl' : undefined} aria-label="What happens" key={`${kind}-${beats.length}`}>
            {beats.map((b, i) => (
              <li key={i} style={{ '--wide': wide[i], '--i': i } as React.CSSProperties}>
                <div className="comic-panel h-full" dir="auto">
                  <p className={cn('m-0', WIDGET_BODY, WRAP_TEXT)} dir="auto">{b}</p>
                  <span aria-hidden="true" className={cn('tabular-nums', WIDGET_CAPTION)}>{i + 1}</span>
                </div>
              </li>
            ))}
          </ol>
        ) : null}
        {cast.length ? (
          <section className="min-w-0">
            <h3 className={cn(WIDGET_TITLE, 'mb-1')}>Who is in it</h3>
            <ul className={cn('m-0 grid min-w-0 list-none gap-1 p-0', WIDGET_BODY)}>
              {cast.map((c, i) => <li key={i} className={WRAP_TEXT} dir="auto"><span className="font-semibold">{text(c.name)}</span>{text(c.role) ? <span className={MUTED}>, {text(c.role)}</span> : null}</li>)}
            </ul>
          </section>
        ) : null}
        <section className="grid min-w-0 gap-3">
          <h3 className={WIDGET_TITLE}>How to tell it</h3>
          <div role="radiogroup" aria-label="The way to tell it" className="comic-kinds">
            {KINDS.map((k) => (
              <label key={k.kind} className="comic-kind">
                <input type="radio" name={`${id}-kind`} checked={kind === k.kind} onChange={() => setKind(k.kind)} aria-label={`${k.label}: ${k.line}`} />
                <PageShape kind={k.kind} parts={beats.length || 4} height={44} />
                <span className={cn('max-w-full text-center [overflow-wrap:anywhere]', kind === k.kind ? WIDGET_VALUE : WIDGET_LABEL, 'text-[13px] leading-[18px]')}>{k.label}</span>
              </label>
            ))}
          </div>
          <p className={cn('m-0', WIDGET_LABEL)}>{kind ? `${KINDS.find((k) => k.kind === kind)!.line}.` : 'Comic Studio picks one when you do not.'}</p>
          <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className={WIDGET_LABEL}>Pages</span>
              <Segmented<string> size="sm" label="How many pages" value={pages ? String(pages) : '0'} onChange={(v) => setPages(Number(v))} options={[...(data?.pages ? [] : [{ value: '0', label: 'Any' }]), ...[...new Set([...LENGTHS, ...(data?.pages ? [data.pages] : [])])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: String(n) }))]} />
            </div>
            <div className="flex min-w-0 items-center gap-3">
              <label htmlFor={`${id}-feel`} className={WIDGET_LABEL}>Feel</label>
              <Select id={`${id}-feel`} size="sm" wrapperClassName="w-auto" value={feel} onChange={(e) => setFeel(e.target.value)} options={[{ value: '', label: 'As the story asks' }, ...FEELS.map((f) => ({ value: f, label: f }))]} />
            </div>
          </div>
        </section>
        <div className="grid min-w-0 gap-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1">
            {press}
            <div className="-mx-3 flex min-w-0 flex-wrap items-center">
              <Button variant="ghost" onClick={() => ask('Give me a different comic idea from the same start.')}>Another idea</Button>
              {beats.length ? <Button variant="ghost" onClick={() => ask('Keep that comic idea and give it a different ending.')}>Another ending</Button> : null}
            </div>
          </div>
          <p aria-live="polite" className={cn('m-0', WIDGET_CAPTION)}>{note ?? said ?? UNMADE}</p>
        </div>
      </div>
    </Glance></SurfaceBody></Surface>
  );
};
