// The one "Continue" card at the top of My comics in Comic Studio: the comic the member was working on, its cover, where
// it stands (its saved stage, the same words as its card and the studio's stage strip) and its next step one tap away.
// No fill (the frame's New comic stays the view's one), no price, no request of its own (the cover is the URL the list
// load already signed; the stage comes from the page's one stage read). The next step only opens a place in the studio.

import React, { useEffect, useId, useRef } from 'react';
import { ArrowRight, BookOpen } from 'lucide-react';
import type { Project } from '../../../types';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { CARD } from '../../ds/Card';
import { CLIP_TEXT, HEADING, LIFT, MUTED, OVERLINE, RADIUS_CONTROL, SHADOW_SOFT } from '../../chat/studioDesign';
import { SmartImage } from '../../common/SmartImage';
import { hasArtOnFile, UndrawnCover } from '../../app/UndrawnCover';
import { coverCandidates, myComicCard, pageLocale, type CardStageRow, type CardStageStatus, type MyComicCardModel } from './homeModel';
import { CardMenu, CardStageLine, CardStatus, NextStep, TitleRenameInput, type MyComicCardActions } from './MyComicCard';
import type { TaskDestination } from './workspaceTaskTarget';

export interface ContinueCardProps {
  project: Project;
  /** Open the comic; at a place in the studio when the next step names one. */
  onOpen(id: string, destination?: TaskDestination | null): void;
  onRead(id: string): void;
  /** The comic's row from the page's stage read; absent before stages or until the read answers. */
  stageRow?: CardStageRow;
  /** Whether the stage read has answered: until it does, the stage line is a placeholder. */
  stageStatus?: CardStageStatus;
  /** The comic's card controls, when this card stands for it on the page: ⋯ and the title being renamed. */
  card?: { model: MyComicCardModel; actions: MyComicCardActions; renaming: boolean };
  /** The only comic there is: a large card, since no grid follows it. */
  lone?: boolean;
  /** For tests and scenes; the card reads the clock when it renders otherwise. */
  now?: number;
  /** The relative time's language; the page's own language by default. */
  locale?: string;
}

/**
 * The card: the cover (a 5 rem column) and the words; the buttons run under both on a phone and at the end of the same
 * row from 640 px, so the card is one low strip above the comics, not a banner.
 */
const CONTINUE_LAYOUT = 'cursor-pointer grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-3 p-3 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]';
/** The person's only comic: its cover large, the words and the buttons beside it. */
const CONTINUE_LONE = 'sm:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] sm:gap-x-8 sm:gap-y-5 sm:p-5';

/** Explicit size for the cover (a portrait page, framed from the top); the box sets what is shown. */
const COVER_W = 240;
const COVER_H = 320;

export function ContinueCard({ project, onOpen, onRead, stageRow, stageStatus = 'settled', card, lone = false, now, locale }: ContinueCardProps) {
  const id = useId();
  const model = myComicCard(project, stageRow, stageStatus, now ?? Date.now(), locale ?? pageLocale());
  const { title } = model;
  const [cover, ...fallbacks] = coverCandidates(project);
  const titled = <UndrawnCover id={project.id} title={title} undrawn={!hasArtOnFile(project)} />;
  // A rename ended from the keyboard leaves focus on the title, as on the grid's cards.
  const titleRef = useRef<HTMLHeadingElement>(null);
  const focusTitle = useRef(false);
  const renaming = !!card?.renaming;
  useEffect(() => {
    if (renaming || !focusTitle.current) return;
    focusTitle.current = false;
    titleRef.current?.focus();
  }, [renaming]);
  const open = () => !renaming && onOpen(project.id, null);
  const only = (action: () => void) => (event: React.MouseEvent) => {
    event.stopPropagation();
    action();
  };
  // The next step when it names a place in the studio; otherwise the comic opens as it was left.
  const next = model.next?.destination ? model.next : null;
  // Finished and published: nothing to continue, so reading comes first and the studio is a plain Open.
  const finished = !model.next && model.canRead;
  const read = (
    <Button variant={finished ? 'outline' : 'ghost'} aria-label={`Read ${title}`} onClick={only(() => onRead(project.id))}>
      <BookOpen aria-hidden /> Read
    </Button>
  );
  return (
    <section data-comic={project.id} aria-labelledby={`${id}-label ${id}-title`} className={cn('mb-5 min-w-0', lone && 'max-w-4xl')}>
      {/* The whole card is the pointer target; keyboard and screen readers use the buttons inside it. */}
      <div
        data-testid="continue-card"
        onClick={open}
        data-lone={lone || undefined}
        className={cn(CARD, SHADOW_SOFT, LIFT, CONTINUE_LAYOUT, lone && CONTINUE_LONE)}
      >
        <div className={cn('relative aspect-[3/4] w-full overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', lone && 'sm:row-span-2', RADIUS_CONTROL)}>
          {cover ? (
            <SmartImage
              src={cover}
              fallbackSources={fallbacks}
              alt={`${title} cover`}
              width={COVER_W}
              height={COVER_H}
              fetchPriority="high"
              decoding="async"
              className="h-full w-full object-cover object-top"
              containerClassName="h-full w-full"
              loadingComponent={titled}
              fallbackIcon={<BookOpen className={cn('size-6', MUTED)} aria-hidden />}
            />
          ) : (
            titled
          )}
        </div>
        <div className={cn('flex min-w-0 flex-col gap-0.5', lone && 'sm:gap-1.5 sm:self-end')}>
          <p id={`${id}-label`} className={cn('m-0', OVERLINE)}>{finished ? 'Latest' : 'Continue'}</p>
          <h2 ref={titleRef} tabIndex={-1} id={`${id}-title`} className={cn('m-0 outline-none', lone ? 'text-[length:var(--ds-text-xl)] leading-7 sm:text-[length:var(--ds-text-3xl)] sm:leading-9' : 'text-[length:var(--ds-text-xl)] leading-7', HEADING, CLIP_TEXT)} title={title}>
            {card && renaming ? (
              <span onClick={(event) => event.stopPropagation()}><TitleRenameInput initial={project.name} onDone={(value, byKey) => { focusTitle.current = byKey; card.actions.finishRename(project.id, value); }} /></span>
            ) : title}
          </h2>
          <CardStageLine model={model} />
          <CardStatus text={model.status} />
        </div>
        {/* Its own controls: a tap on one never also opens the card behind it. Under the cover and the words on a phone, so
            the next step keeps its words on one line; at the end of the row from 640 px. */}
        <div data-slot="continue-actions" className={cn('col-span-2 flex min-w-0 flex-wrap items-center gap-2 sm:col-span-1', lone ? 'sm:col-start-2 sm:self-start' : 'sm:flex-nowrap')} onClick={(event) => event.stopPropagation()}>
          {finished && read}
          {next ? (
            <NextStep id={project.id} title={title} next={next} kind={model.kind} onOpen={(comic, destination) => onOpen(comic, destination)} size="default" className="max-w-full" />
          ) : (
            <Button variant={finished ? 'ghost' : 'outline'} onClick={only(open)}>
              {finished ? 'Open' : 'Continue'} <ArrowRight aria-hidden />
            </Button>
          )}
          {model.canRead && !finished && read}
          {card && <span className="ms-auto shrink-0 sm:ms-0"><CardMenu id={project.id} model={card.model} actions={card.actions} /></span>}
        </div>
      </div>
    </section>
  );
}
