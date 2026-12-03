// The Storyboard step of the Book bench: the plan cards page by page as each part lands (panels with what is drawn and
// the child's exact words in balloons and captions), the badge ("Every word is here: 1,812 of 1,812", "Arranged
// simply", or honestly "3 words changed"), the length control (Roomier / Balanced / Fewer: picking one only offers a
// re-plan, it never re-plans on its own), the standard approval card when the storyboard must wait for one, and the
// free edits on each line (move it to the panel before or after, caption ↔ balloon, who says it, split it at a word).
// The words never change here. Phone: one column; tablet: two; desktop: a grid beside the conversation.

import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, BookCheck, MessageSquare, Scissors, Type } from 'lucide-react';
import type { Card } from '../../../shared/comic/doc';
import type { PlanLength } from '../../../shared/comic/handmade/verbatim';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { CHIP, MUTED, OVERLINE, SECTION_CARD } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { GateCard } from '../conversation/cards/GateCard';
import type { ComicStudioController } from '../useStudio';
import type { StudioController } from '../types';
import { LINE_KIND_WORDS, lengthOptionsOf, storyboardOf, type PlanLineView, type PlanPageView } from './castModel';
import type { HandmadeCast } from './useHandmadeCast';

export interface StoryboardStepProps {
  studio: StudioController;
  cast: HandmadeCast;
  columns: 1 | 2 | 3;
}

/** The length control: it picks a length and offers the re-plan in the bar; it never re-plans on its own. */
export function LengthControl({ studio, cast }: { studio: StudioController; cast: HandmadeCast }) {
  const doc = studio.doc;
  const options = useMemo(() => (doc ? lengthOptionsOf(doc) : []), [doc]);
  if (!doc || !options.length) return null;
  const current = cast.length ?? (options.find((o) => o.pages === doc.pages.length)?.value as PlanLength | undefined) ?? 'balanced';
  return (
    <Segmented<PlanLength>
      label="How many pages"
      size="sm"
      value={current}
      options={options.map((o) => ({ value: o.value, label: o.label }))}
      onChange={(v) => cast.setLength(options.find((o) => o.value === v)?.pages === doc.pages.length ? null : v)}
    />
  );
}

interface Speaker {
  id: string;
  name: string;
}

/**
 * One line and its free edits. A line moves to the panel before only when it is its panel's first line, and to the
 * panel after only when it is the last, so a move never puts the child's words out of order. Every balloon has its
 * own "Who says it".
 */
function LineRow({
  line,
  page,
  panelIndex,
  speakers,
  locked,
  onMove,
  onKind,
  onSpeaker,
  onSplit
}: {
  line: PlanLineView;
  page: PlanPageView;
  panelIndex: number;
  speakers: Speaker[];
  /** The storyboard is still arranging: edits wait until it lands (each part adds pages). */
  locked: boolean;
  onMove(dir: -1 | 1): void;
  onKind(): void;
  onSpeaker(id: string): void;
  onSplit(at: number): void;
}) {
  const [splitting, setSplitting] = useState(false);
  const words = line.text.split(/\s+/).filter(Boolean);
  const caption = line.kind === 'caption';
  const short = line.text.length > 30 ? `${line.text.slice(0, 30)}…` : line.text;
  const canEarlier = panelIndex > 0 && line.first;
  const canLater = panelIndex < page.panels.length - 1 && line.last;
  return (
    <li className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-start gap-2">
        <span className={cn(CHIP, 'mt-0.5 shrink-0 border-[var(--ds-hairline)] bg-[var(--ds-well)] text-[var(--ds-ink)]')}>
          {caption ? 'Caption' : `${LINE_KIND_WORDS[line.kind]}${line.speakerName ? ` · ${line.speakerName}` : ''}`}
        </span>
        <p className="m-0 min-w-0 flex-1 text-[14px] leading-5 text-[var(--ds-ink)]">{line.text}</p>
      </div>
      <div className="flex flex-wrap gap-1 pl-1">
        {(canEarlier || canLater) && (
          <>
            {canEarlier && (
              <Button size="sm" variant="ghost" disabled={locked} onClick={() => onMove(-1)} aria-label={`Move “${short}” to the panel before`}>
                <ArrowUp aria-hidden />
                Earlier panel
              </Button>
            )}
            {canLater && (
              <Button size="sm" variant="ghost" disabled={locked} onClick={() => onMove(1)} aria-label={`Move “${short}” to the panel after`}>
                <ArrowDown aria-hidden />
                Later panel
              </Button>
            )}
          </>
        )}
        <Button size="sm" variant="ghost" disabled={locked} onClick={onKind} aria-label={`${caption ? 'Make it a balloon' : 'Make it a caption'}: “${short}”`}>
          {caption ? <MessageSquare aria-hidden /> : <Type aria-hidden />}
          {caption ? 'Make it a balloon' : 'Make it a caption'}
        </Button>
        {words.length > 1 && (
          <Button size="sm" variant="ghost" disabled={locked} aria-expanded={splitting} onClick={() => setSplitting((v) => !v)} aria-label={`Split “${short}”`}>
            <Scissors aria-hidden />
            Split
          </Button>
        )}
      </div>
      {!caption && speakers.length > 0 && (
        <div role="group" aria-label={`Who says “${short}”`} className="flex flex-wrap items-center gap-1 pl-1">
          <span className={cn('text-[12px] leading-4', MUTED)}>Who says it:</span>
          {speakers.map((c) => (
            <Button key={c.id} size="sm" variant={line.speakerId === c.id ? 'default' : 'outline'} aria-pressed={line.speakerId === c.id} disabled={locked} onClick={() => onSpeaker(c.id)}>
              {c.name}
            </Button>
          ))}
        </div>
      )}
      {splitting && (
        <div role="group" aria-label="Split the balloon before a word" className="flex flex-wrap gap-1 pl-1">
          {words.slice(1).map((w, i) => (
            <button
              key={`${i}-${w}`}
              type="button"
              className={cn(CHIP, 'border-[var(--ds-hairline)] bg-[var(--ds-surface)] text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]')}
              onClick={() => {
                setSplitting(false);
                onSplit(i + 1);
              }}
            >
              <span className="sr-only">Split before </span>
              {w}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

function PageCard({ page, studio, cast, locked }: { page: PlanPageView; studio: StudioController; cast: HandmadeCast; locked: boolean }) {
  const doc = studio.doc;
  const speakers = useMemo(() => (doc?.cast ?? []).filter((c) => (c.kind ?? 'person') !== 'object').map((c) => ({ id: c.id, name: c.name })), [doc?.cast]);
  return (
    <article className={cn(SECTION_CARD, 'flex min-w-0 flex-col gap-3 p-4')} aria-label={`Page ${page.n}`}>
      <p className={OVERLINE}>Page {page.n}</p>
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {page.panels.map((pan, pi) => (
          <li key={pan.id} className="flex min-w-0 flex-col gap-2 border-t border-[var(--ds-hairline)] pt-3 first:border-t-0 first:pt-0">
            <p className={cn('m-0 text-[12px] leading-4', MUTED)}>
              Panel {pan.n}: {pan.description}
              {pan.castNames.length ? ` (${pan.castNames.join(', ')})` : ''}
            </p>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {pan.lines.map((l) => (
                <LineRow
                  key={l.id}
                  line={l}
                  page={page}
                  panelIndex={pi}
                  speakers={speakers}
                  locked={locked}
                  onMove={(dir) => {
                    const to = page.panels[pi + dir];
                    if (to) void cast.moveLine(page.id, l.id, to.id, dir < 0 ? to.lines.length : 0);
                  }}
                  // A caption made a balloon is said by whoever the book says says it (else nobody yet: pick below).
                  onKind={() => void cast.setKind(page.id, pan.id, l.id, l.kind === 'caption' ? 'speech' : 'caption', l.sourceSpeakerId)}
                  onSpeaker={(id) => void cast.setSpeaker(page.id, pan.id, l.id, id)}
                  onSplit={(at) => void cast.splitLine(page.id, pan.id, l.id, at)}
                />
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </article>
  );
}

export function StoryboardStep({ studio, cast, columns }: StoryboardStepProps) {
  const doc = studio.doc;
  const view = useMemo(() => (doc ? storyboardOf(doc) : null), [doc]);
  const gate = doc?.gate && doc.gate.status === 'open' && doc.gate.action.type === 'handmade_plan' ? doc.gate : null;
  const gateCard = useMemo<Extract<Card, { type: 'gate' }> | null>(() => (gate ? { type: 'gate', id: `bench_${gate.id}`, gateId: gate.id } : null), [gate]);
  const live = [...(studio.activity ?? [])].reverse().find((a) => a.phase === 'start' && a.cost === 'text' && /^Arranging/.test(a.label));
  // While it arranges, the words still to come are not missing: no badge, and the edits wait until it lands.
  const arranging = !!live || cast.sending === 'plan';
  if (!doc || !view) return null;
  return (
    <div className="flex min-w-0 flex-col gap-4" data-slot="handmade-storyboard">
      {live && (
        <p className={cn('m-0 text-[13px] leading-5', MUTED)} role="status" aria-live="polite">
          {live.label}
        </p>
      )}
      {gateCard && <GateCard card={gateCard} studio={studio as ComicStudioController} />}
      {cast.problem && (
        <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]" role="alert">
          {cast.problem}
        </p>
      )}
      {view.badge && !arranging && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="m-0 flex items-center gap-2 text-[14px] font-medium leading-5 text-[var(--ds-ink)]" aria-live="polite">
            <BookCheck className="size-4 shrink-0" aria-hidden />
            {view.badge.text}
          </p>
          {view.badge.note && <p className={cn('m-0 text-[13px] leading-5', MUTED)}>{view.badge.note}</p>}
        </div>
      )}
      {doc.pages.length > 0 && !arranging && <LengthControl studio={studio} cast={cast} />}
      {!doc.pages.length && !live && (
        <p className={cn('m-0 text-[13px] leading-5', MUTED)}>The storyboard lays every one of the book's words on comic pages, in order, each part on a new page. Nothing is drawn yet.</p>
      )}
      <ol className={cn('m-0 grid list-none gap-3 p-0', columns === 3 ? 'grid-cols-3' : columns === 2 ? 'grid-cols-2' : 'grid-cols-1')}>
        {view.pages.map((p) => (
          <li key={p.id} className="ds-rise-in min-w-0">
            <PageCard page={p} studio={studio} cast={cast} locked={arranging} />
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The Storyboard step's bottom bar: the one paid step here, ink, its price on it; once made, "Next: draw it" (free). */
export function StoryboardBar({ cast, onDone, onDraw }: { cast: HandmadeCast; onDone(): void; onDraw?: () => void }) {
  const { bar } = cast;
  if (bar.blocked) {
    return (
      <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
        <p className={cn('m-0 min-w-0 flex-1 text-[13px] leading-5', MUTED)}>{bar.blocked}</p>
      </div>
    );
  }
  if (!bar.label) {
    return (
      <div className="flex min-w-0 flex-1 items-center justify-end gap-3">
        <p className={cn('m-0 min-w-0 flex-1 text-[13px] leading-5', MUTED)}>Move a line or change who says it: it's free. The words stay exactly as written.</p>
        {onDraw ? (
          <>
            <Button variant="ghost" onClick={onDone}>
              Done
            </Button>
            <Button onClick={onDraw}>Next: draw it</Button>
          </>
        ) : (
          <Button onClick={onDone}>Done</Button>
        )}
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-1 flex-col items-stretch gap-1.5 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
      <p className={cn('order-2 m-0 min-w-0 text-[12px] leading-4 sm:order-1 sm:flex-1', MUTED)}>The words go to our story planner, which arranges them without changing any.</p>
      {bar.replan && (
        <Button variant="ghost" className="order-3" onClick={() => cast.setLength(null)}>
          Keep these pages
        </Button>
      )}
      <Button className="order-1 sm:order-2" aria-label={bar.spoken ?? undefined} disabled={bar.disabled || cast.sending === 'plan'} loading={cast.sending === 'plan'} onClick={() => void cast.plan()}>
        {bar.label}
      </Button>
    </div>
  );
}
