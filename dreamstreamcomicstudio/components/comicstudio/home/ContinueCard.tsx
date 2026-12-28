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
  /** For tests and scenes; the card reads the clock when it renders otherwise. */
  now?: number;
  /** The relative time's language; the page's own language by default. */
  locale?: string;
}

/**
 * The card: a grid of the cover (a 5 rem column, 7 rem from 640 px) and the words; the buttons run under both on a phone
 * and sit under the words beside the cover from 640 px.
 */
const CONTINUE_LAYOUT = 'cursor-pointer grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-x-4 gap-y-3 p-3 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-x-5 sm:p-4';

/** Explicit size for the cover (a portrait page, framed from the top); the box sets what is shown. */
const COVER_W = 240;
const COVER_H = 320;

export function ContinueCard({ project, onOpen, onRead, stageRow, stageStatus = 'settled', card, now, locale }: ContinueCardProps) {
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
  return (
    <section aria-labelledby={`${id}-label ${id}-title`} className="mb-6 min-w-0">
      {/* The whole card is the pointer target; keyboard and screen readers use the buttons inside it. */}
      <div
        data-testid="continue-card"
        onClick={open}
        className={cn(CARD, SHADOW_SOFT, LIFT, CONTINUE_LAYOUT)}
      >
        <div className={cn('relative aspect-[3/4] w-full overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)] sm:row-span-2', RADIUS_CONTROL)}>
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
        <div className="flex min-w-0 flex-col gap-1 sm:self-end">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <p id={`${id}-label`} className={cn('m-0', OVERLINE)}>Continue</p>
            {card && <span className="-my-2 shrink-0" onClick={(event) => event.stopPropagation()}><CardMenu id={project.id} model={card.model} actions={card.actions} /></span>}
          </div>
          <h2 ref={titleRef} tabIndex={-1} id={`${id}-title`} className={cn('m-0 outline-none text-[length:var(--ds-text-xl)] leading-7', HEADING, CLIP_TEXT)} title={title}>
            {card && renaming ? (
              <span onClick={(event) => event.stopPropagation()}><TitleRenameInput initial={project.name} onDone={(value, byKey) => { focusTitle.current = byKey; card.actions.finishRename(project.id, value); }} /></span>
            ) : title}
          </h2>
          <CardStageLine model={model} />
          <CardStatus text={model.status} />
        </div>
        {/* Its own controls: a tap on one never also opens the card behind it. Under the cover and the words on a phone, so
            the next step keeps its words on one line; beside the cover, under the words, from 640 px. */}
        <div data-slot="continue-actions" className="col-span-2 flex min-w-0 flex-wrap items-center gap-2 sm:col-span-1 sm:col-start-2 sm:self-start" onClick={(event) => event.stopPropagation()}>
          {next ? (
            <NextStep id={project.id} title={title} next={next} kind={model.kind} onOpen={(comic, destination) => onOpen(comic, destination)} size="default" className="max-w-full" />
          ) : (
            <Button variant="outline" onClick={only(open)}>
              Continue <ArrowRight aria-hidden />
            </Button>
          )}
          {model.canRead && (
            <Button variant="ghost" aria-label={`Read ${title}`} onClick={only(() => onRead(project.id))}>
              <BookOpen aria-hidden /> Read
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
