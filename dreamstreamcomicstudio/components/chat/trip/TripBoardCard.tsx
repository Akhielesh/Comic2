// A researched trip in a chat answer. While the helpers work it fills up in place; once it is finished it is saved as a
// board of its own, and from then on this card and that board are one thing: a date moved here has moved there.
//
//  - `detailed`: the digest, with every part behind one press (TripDigest);
//  - `compact`: the dates on a small slider, the weather, the price and the next thing to do;
//  - opened large: the whole board (TripBoardPage).
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, LayoutDashboard } from 'lucide-react';
import type { TripBoardArtifact, TripBoardData, TripWhen } from '../../../shared/trip/types';
import { addDays, clampWhen, firstWhen, tripView } from '../../../shared/trip/when';
import { readTripBoard } from '../../../shared/board/data/tripBoard';
import { lentLegs } from '../../../shared/trip/lent';
import { useLentFacts } from '../../../services/board/lentFacts';
import { useTripBoard, useTripSave, type TripSaveState } from '../../../services/board/tripBoard';
import { cn } from '../../../lib/utils';
import { Button, IconButton, LiveDot } from '../../ds';
import { Surface, SurfaceBody, SurfaceTitle, useCardFrame, useDensity, useWidgetView } from '../artifacts/kit';
import { WIDGET_BODY, WRAP_TEXT } from '../studioDesign';
import { nextStep, progressOf, whoWords } from './boardFacts';
import { NO_EDITS, type TripEdits } from './contract';
import { formatMoney, formatMonth, formatSpan, monthBasis, PER_WORDS } from './format';
import { todayHere } from './listModel';
import { BODY, Links, QUIET, TextButton } from './listParts';
import { LookAgain } from './LookAgain';
import { lastStart, moveTo } from './railModel';
import { agedBoard, cutParts, cutWords, mayBeLive, settleBoard } from './seek';
import { RailTrack } from './SlimRail';
import { degreeRange, useTempUnit } from './temperature';
import { AboutTrip } from './AboutTrip';
import { TripBoardPage } from './TripBoardView';
import { TripDigest } from './TripDigest';

interface Shown {
  board: TripBoardData;
  when: TripWhen;
  onWhen(when: TripWhen): void;
  edits: TripEdits;
}

const CHANGED = 'The board has changed since, so nothing was taken back.';

/** What became of the trip: on a board, waiting to be put there, or why it could not be. */
const Foot: React.FC<{ save: TripSaveState }> = ({ save }) => {
  const [kept, setKept] = useState(false);
  if (save.status === 'making' || save.status === 'loading') return null;
  const words = save.newer
    ? 'Your board has newer research than this answer.'
    : save.says ?? (kept ? CHANGED : save.status === 'saved' ? 'Saved to your boards. Dates, picks and notes are kept there.' : 'Not on a board yet. A board keeps your dates, picks and notes.');
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {save.open ? (
        <Button variant="outline" size="sm" onClick={save.open}>
          <LayoutDashboard aria-hidden="true" />
          Open the board
        </Button>
      ) : null}
      {save.save && !save.newer ? (
        <Button variant="outline" size="sm" onClick={save.save}>
          <LayoutDashboard aria-hidden="true" />
          {save.status === 'problem' ? 'Try again' : save.open ? 'Update the board' : 'Save as a board'}
        </Button>
      ) : null}
      <p role="status" className={cn(QUIET, WRAP_TEXT, 'm-0 min-w-0 flex-1 basis-40')}>
        {words}
        {save.undo ? <TextButton className="ms-2" onClick={() => setKept(!save.undo?.())}>Undo</TextButton> : null}
      </p>
    </div>
  );
};

/** The trip in the height of a paragraph. The dates still move. */
const Glance: React.FC<Shown & { save: TripSaveState | null }> = ({ board, when, onWhen, edits, save }) => {
  const [unit] = useTempUnit();
  const { showAll } = useCardFrame();
  const { brief } = board;
  const { picked } = edits;
  const view = useMemo(() => tripView(board, when, picked, edits.hidden), [board, when, picked, edits.hidden]);
  const progress = progressOf(board);
  const cut = cutParts(board);
  const next = useMemo(() => (progress ? null : nextStep(board, view.when, edits.hidden, todayHere())), [progress, board, view.when, edits.hidden]);
  // The fare of these very days, as on the slider and in the total: the month's lowest may be for another day.
  const { budget, fare: flight } = view;
  const facts = [
    ...view.climate.slice(0, 2).map((c) => ({
      key: c.placeKey, label: brief.stops.find((s) => s.key === c.placeKey)?.name ?? '', value: degreeRange(c.highC.low, c.highC.high, unit),
      note: `by day, ${c.from === 'forecast' ? 'forecast' : 'usual'}`
    })),
    ...(flight ? [{ key: 'fare', label: 'Flights', value: `from ${formatMoney(flight.low, flight.currency)}`, note: `${PER_WORDS[flight.per]}, ${monthBasis(flight, brief.nights)}` }] : []),
    ...(budget ? [{ key: 'total', label: budget.missing.length ? 'So far' : 'In all', value: budget.low === budget.high ? formatMoney(Math.round(budget.low), budget.currency) : `${formatMoney(Math.round(budget.low), budget.currency)} to ${formatMoney(Math.round(budget.high), budget.currency)}`, note: 'for everyone' }] : [])
  ];

  return (
    <Surface tone="plain">
      <SurfaceBody className="[container-type:inline-size] pt-[var(--widget-pad)]">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <div className="min-w-0 flex-1 basis-32">
            <SurfaceTitle>{brief.title}</SurfaceTitle>
            <p className={cn(QUIET, WRAP_TEXT, 'm-0 tabular-nums')}>{whoWords(brief, view.when)}</p>
          </div>
          <div className="-mx-2 flex shrink-0 items-center coarse:-mx-3">
            <IconButton label="A day earlier" size="sm" disabled={view.when.start <= brief.windowFrom} onClick={() => onWhen(moveTo(brief, view.when, addDays(view.when.start, -1)))}><ChevronLeft className="size-4" /></IconButton>
            <span className={cn(WIDGET_BODY, 'min-w-[6.5rem] text-center font-semibold tabular-nums')}>{formatSpan(view.when.start, view.end)}</span>
            <IconButton label="A day later" size="sm" disabled={view.when.start >= lastStart(brief, view.when.nights)} onClick={() => onWhen(moveTo(brief, view.when, addDays(view.when.start, 1)))}><ChevronRight className="size-4" /></IconButton>
          </div>
        </div>
        <div className={cn(QUIET, 'mt-1 flex items-center gap-x-3 tabular-nums')}>
          <span>{formatMonth(brief.windowFrom.slice(0, 7), 'short')}</span>
          <RailTrack board={board} view={view} onWhen={onWhen} className="flex-1" />
          <span>{formatMonth(brief.windowTo.slice(0, 7), 'short')}</span>
        </div>
        {facts.length ? (
          <dl className={cn('m-0 mt-1 grid grid-cols-2 gap-x-5 gap-y-2', facts.length > 2 && '[@container(min-width:30rem)]:grid-cols-[repeat(auto-fit,minmax(7rem,1fr))]')}>
            {facts.map((f) => (
              <div key={f.key} className="min-w-0">
                <dt className={QUIET}>{f.label}</dt>
                <dd className={cn(BODY, WRAP_TEXT, 'm-0 tabular-nums')}><span className="font-semibold">{f.value}</span> <span className="block text-[12px] leading-4 text-[var(--ds-muted)]">{f.note}</span></dd>
              </div>
            ))}
          </dl>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          {progress ? (
            <p role="status" className={cn(BODY, WRAP_TEXT, 'm-0 flex min-w-0 flex-1 basis-56 items-start gap-2 tabular-nums')}>
              <LiveDot className="mt-1.5 shrink-0" />
              <span className="min-w-0">{`${progress.done} of ${progress.total} parts checked.`} <span className="text-[var(--ds-muted)]">{progress.now}</span></span>
            </p>
          ) : cut.length ? (
            <div className={cn(BODY, WRAP_TEXT, 'flex min-w-0 flex-1 basis-56 flex-wrap items-center gap-x-3 gap-y-1')}>
              <span className="min-w-0"><span className="font-medium">Not finished: </span>{cutWords(cut)}.</span>
              <LookAgain board={board} keys={cut} />
            </div>
          ) : next ? (
            <div className={cn(BODY, WRAP_TEXT, 'flex min-w-0 flex-1 basis-56 flex-wrap items-baseline gap-x-2')}>
              <span>{next.words}</span>
              {next.link ? <Links links={[next.link]} /> : null}
            </div>
          ) : <span className="flex-1" />}
          {showAll ? <TextButton onClick={showAll}>Show the plan</TextButton> : null}
          {save?.open ? <TextButton onClick={save.open}>Open the board</TextButton> : null}
        </div>
      </SurfaceBody>
    </Surface>
  );
};

/** The same trip, whichever way it is looked at. */
const Drawn: React.FC<Shown & { save: TripSaveState | null }> = ({ save, ...shown }) => {
  const density = useDensity();
  const { inAnswer, edged } = useCardFrame();
  if (density === 'compact') return <Glance {...shown} save={save} />;
  // Opened large: there is room for the board itself. What sticks in it sticks to the edge of the dialog, over its padding.
  if (edged && !inAnswer) return <div className="px-1 pb-4 pt-2 [--trip-top:-0.75rem] sm:px-3 sm:[--trip-top:-1rem]"><TripBoardPage {...shown} />{save ? <Foot save={save} /> : null}</div>;
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <TripDigest {...shown} foot={save ? <Foot save={save} /> : <></>} />
      </SurfaceBody>
    </Surface>
  );
};

/** With the words for a new chat around it: pinned to a board, the card stands in no chat. */
const Look: React.FC<React.ComponentProps<typeof Drawn>> = (props) => <AboutTrip board={props.board} when={props.when} edits={props.edits}><Drawn {...props} /></AboutTrip>;

/** The trip as the answer holds it, before it is on a board. The dates still move, and stay in this card. */
const useOwnDates = (board: TripBoardData): [TripWhen, (when: TripWhen) => void, TripWhen | null, () => void] => {
  const [moved, setMoved] = useWidgetView<TripWhen | null>('trip-when', null);
  const when = useMemo(() => (moved ? clampWhen(board.brief, moved) : firstWhen(board.brief)), [moved, board.brief]);
  return [when, setMoved, moved, () => setMoved(null)];
};

const SavedCard: React.FC<{ data: TripBoardArtifact; board: TripBoardData }> = ({ data, board }) => {
  const save = useTripSave(data);
  const saved = useTripBoard(save.datasetId);
  const [own, setOwn, moved, forget] = useOwnDates(board);
  const { inAnswer, edged } = useCardFrame();
  // The answer that has just come in still holds what a map service told it. The board it was saved to may not, and
  // neither may the chat when it is opened again (shared/trip/lent.ts): then the trip asks once, when it is opened large.
  const same = saved.board && saved.board.runId === board.runId && !lentLegs(board).length && lentLegs(saved.board).length > 0;
  const kept = saved.status === 'ready' && saved.board && saved.when ? { board: same ? board : saved.board, when: saved.when } : null;
  // What a map service lends is asked for today, so only what the board itself holds has an age.
  const base = kept?.board ?? board;
  const dated = useMemo(() => agedBoard(base), [base]);
  const shown = useLentFacts(dated, kept?.when ?? own, edged && !inAnswer);
  const there = kept && { ...kept, board: shown };
  const { setWhen, dates } = saved;
  // Dates moved while the helpers were still at work go to the board with it, unless it has the person's own already.
  const bring = !!there && !!moved && dates !== 'you';
  useEffect(() => {
    if (!there || !moved) return;
    if (dates !== 'you') setWhen(moved);
    forget();
  }); // eslint-disable-line react-hooks/exhaustive-deps
  if (there) return <Look board={there.board} when={bring ? own : there.when} onWhen={setWhen} edits={saved.edits} save={save} />;
  return <Look board={shown} when={own} onWhen={setOwn} edits={NO_EDITS} save={save} />;
};

const SampleCard: React.FC<{ board: TripBoardData }> = ({ board }) => {
  const [when, onWhen] = useOwnDates(board);
  return <Look board={board} when={when} onWhen={onWhen} edits={NO_EDITS} save={null} />;
};

/**
 * `preview`: a sample in the gallery. It is never saved. `live`: the answer this trip came in is still being written.
 * Once it is over nobody works on the trip, whatever its parts last said, so what is open is shown as not finished.
 */
const TripBoardCard: React.FC<{ data: TripBoardArtifact; preview?: boolean; live?: boolean }> = ({ data, preview, live }) => {
  const board = useMemo(() => {
    const { density: _shown, ...rest } = data;
    const read = readTripBoard(rest);
    return read && settleBoard(read, live ?? (!!preview || mayBeLive(read)));
  }, [data, live, preview]);
  if (!board) return <p className={cn(BODY, 'm-0 text-[var(--ds-muted)]')}>This trip was made by a newer version of the app. Reload the page to see it.</p>;
  return preview ? <SampleCard board={board} /> : <SavedCard data={board} board={board} />;
};
export default TripBoardCard;
