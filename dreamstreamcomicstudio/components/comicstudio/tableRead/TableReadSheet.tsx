// The Table read sheet (TR-1, owner decision 23; docs/features/table-read.md): what the cast will make and what it costs,
// and nothing made until Approve. Opened from the Read tab's Table read (and the Director's "Hear a table read" chip).
//
//   offer      the cast (each with the voice they get, in two plain words, and a short list to pick another: free), the
//              line count, the length, the cost in this person's terms (useCostFormat: a share of usage for DreamStream's
//              allowance, never $), Approve (ink, nothing coloured beside it) and Not now.
//   ready      "Your table read is ready" and Listen.
//   changed    "12 lines changed" with Update 12 lines · cost, and Listen (unchanged lines play the cast).
//   recording  the live count (the doc's run, kept current by the attach stream; no timer) and Stop (table_read_stop:
//              only the recording stops, never a Director turn or the pages drawing beside it).
//   no key     nothing can record for this person (caps.tableReadKey false): one calm line why, nothing paid, and the
//              free reading on this device (Read to me's voice, with Flag this line) or Listen to an older recording.
// The server refuses anything this sheet did not approve; its calm reason (no voice provider, the story not settled, not
// enough credit) comes back on the tap (the closing `done` reports it) and shows here in one line. A spend that must
// wait for an approval in the chat (a price that grew, a spending limit) says so here too. A dropped connection is no
// problem (owner decision 25): the recording runs on the server, and the doc's run and recordings show what became of it
// once the studio catches up. A reason belongs to the state it was said in, and leaves when the sheet moves on.
// The sheet works out its view (the script walked, cast and priced) only while it is open.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Headphones } from 'lucide-react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { NARRATOR, NO_KEY_GOVERNED, NO_KEY_OWN } from '../../../shared/comic/tableRead';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Progress } from '../../ds/Progress';
import { FIELD, INK, MUTED, OVERLINE, WRAP_TEXT } from '../../chat/studioDesign';
import { actOutcomeOf } from '../actOutcome';
import { useCostFormat } from '../conversation/cost';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import type { StudioController } from '../types';
import { tableReadNoKey, tableReadView, type TableReadView } from './tableReadModel';

export interface TableReadSheetProps {
  studio: StudioController;
  doc: ComicDoc;
  /** The edition on screen (its own recording, offered and charged separately). */
  lang: string;
  /** "Spanish" when the edition is not the comic's own language. */
  editionName?: string;
  open: boolean;
  onClose(): void;
  anchorRef?: React.RefObject<HTMLElement>;
  /** Open the reader playing the cast's recording (or, with none, reading aloud on this device with Flag this line). */
  onListen(): void;
  /** This device has a voice for the edition (the free reading offered when nothing can record). */
  deviceVoice?: boolean;
  /** Young and simple creators: plain words. */
  simple?: boolean;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const TABLE_READ_COPY = {
  title: 'Table read',
  titleSimple: 'Hear your story',
  intro: 'A cast of AI voices performs your script: a narrator for captions and a voice for each character, acted to each moment.',
  introSimple: 'Hear your story read by a cast of voices.',
  castLabel: 'The cast',
  approve: 'Approve',
  notNow: 'Not now',
  listen: 'Listen',
  stop: 'Stop',
  ready: 'Your table read is ready.',
  nothingYet: 'Nothing is recorded until you approve.',
  problem: 'The table read couldn’t start just now. Nothing was spent.',
  gated: 'This waits for your approval in the chat, with its cost. Nothing is recorded until then.',
  readHere: 'Read it aloud on this device',
  stopping: 'Stopping: the lines being recorded now finish, and only what was made counts.',
  stopProblem: 'The table read couldn’t be stopped just now. Try Stop again.'
} as const;

export const TableReadSheet: React.FC<TableReadSheetProps> = ({ studio, doc, lang, editionName, open, onClose, anchorRef, onListen, deviceVoice, simple }) => {
  const fmt = useCostFormat(studio);
  const byok = !!studio.caps?.byok;
  // The server's voice model (when it is not the default): the quote binds, so it is priced at the rates it records at.
  const model = studio.caps?.tableReadModel;
  const noKey = tableReadNoKey(studio.caps);
  // Only while open: closed, the Read tab never walks the script on every change. The last view stays for the close.
  const live = useMemo(() => (open ? tableReadView(doc, lang, { byok, ...(model ? { model } : {}) }) : null), [open, doc, lang, byok, model]);
  const last = useRef<TableReadView | null>(null);
  if (live) last.current = live;
  const view = live ?? last.current;
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const recording = view?.state === 'recording';
  // A run that ended (stopped, finished or failed) leaves the Stop state behind.
  useEffect(() => {
    if (!recording) setStopping(false);
  }, [recording]);
  // A reason belongs to the state it was said in (offer, recording, ready, changed): the sheet moving on lets it go.
  useEffect(() => setProblem(null), [view?.state]);
  if (!view) {
    return (
      <AdaptiveSheet open={false} onClose={onClose} label={TABLE_READ_COPY.title} anchorRef={anchorRef} placement="below" detents={['content']} modal>
        {null}
      </AdaptiveSheet>
    );
  }

  const record = async () => {
    if (busy) return;
    setProblem(null);
    setBusy(true);
    try {
      // The price shown travels with the tap: a server price that grew since asks again.
      const out = actOutcomeOf(await studio.act({ type: 'table_read', lang: view.lang, quotedUsd: view.usd }));
      // Refused (no voice key, not enough credit, the story not settled): the server's own words. Waiting for an approval
      // in the chat (a price that grew, a spending limit): said here, so the tap never looks like it did nothing. The
      // connection dropped (the phone slept while it recorded): nothing to say, the doc's run shows it once caught up.
      if (out && !out.ok && !out.aborted && !out.lost) setProblem(out.error || TABLE_READ_COPY.problem);
      else if (out?.ok && out.gated) setProblem(TABLE_READ_COPY.gated);
    } catch {
      setProblem(TABLE_READ_COPY.problem);
    } finally {
      setBusy(false);
    }
  };
  const pickVoice = async (id: string, voice: string) => {
    setProblem(null);
    const out = actOutcomeOf(await studio.act({ type: 'table_read_voice', id, voice }));
    if (out && !out.ok && !out.aborted && !out.lost && out.error) setProblem(out.error);
  };
  // Only the recording stops (table_read_stop), never a Director turn or the pages drawing beside it.
  const stop = async () => {
    if (stopping) return;
    setProblem(null);
    setStopping(true);
    try {
      const out = actOutcomeOf(await studio.act({ type: 'table_read_stop' }));
      // A dropped connection: Stop may have landed; Stop stays tappable (a second Stop is free and harmless).
      if (out?.lost) setStopping(false);
      else if (out && !out.ok && !out.aborted) {
        setStopping(false);
        setProblem(out.error || TABLE_READ_COPY.stopProblem);
      }
    } catch {
      setStopping(false);
      setProblem(TABLE_READ_COPY.stopProblem);
    }
  };

  const where = editionName ? ` (${editionName} edition)` : '';
  const total = view.status.script.length;
  const summary = `${plural(total, 'line')} · ${view.length} · ${plural(view.cast.length, 'voice')}`;
  const canListen = view.status.current.length > 0;
  const problemLine = problem && (
    <p role="status" className={cn('m-0 text-[13px]', INK, WRAP_TEXT)} data-testid="table-read-problem">
      {problem}
    </p>
  );

  const castList = (
    <section aria-labelledby="table-read-cast" className="space-y-2">
      <h3 id="table-read-cast" className={OVERLINE}>
        {TABLE_READ_COPY.castLabel}
      </h3>
      <ul className="space-y-1.5" data-testid="table-read-cast">
        {view.cast.map(({ member, voice, choices }) => (
          <li key={member.id} className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className={cn('min-w-0 text-[length:var(--ds-text-base)]', INK, WRAP_TEXT)}>
              <span className="font-medium">{member.name}</span>
              <span className={MUTED}> — {voice?.words ?? 'a voice'}</span>
              {member.id !== NARRATOR && <span className={cn(MUTED, 'tabular-nums')}> · {plural(member.lines, 'line')}</span>}
            </span>
            <label className="sr-only" htmlFor={`tr-voice-${member.id}`}>{`Voice for ${member.name}`}</label>
            <select
              id={`tr-voice-${member.id}`}
              className={cn(FIELD, 'h-9 max-w-[12rem] px-2 text-[13px]')}
              value={member.voice}
              disabled={recording || busy}
              onChange={(e) => void pickVoice(member.id, e.target.value)}
              data-testid={`table-read-voice-${member.id}`}
            >
              {choices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.words}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
    </section>
  );

  let body: React.ReactNode;
  if (recording) {
    const p = view.progress ?? { done: 0, total: view.pending };
    body = (
      <div className="space-y-3" data-testid="table-read-recording">
        <p className={cn('m-0', INK)} aria-live="polite">{`Recording the table read — ${p.done} of ${plural(p.total, 'line')}`}</p>
        <Progress value={p.done} max={Math.max(1, p.total)} label="Recording the table read" valueText={`${p.done} of ${p.total} lines`} />
        <p className={cn('m-0 text-[13px]', MUTED)} aria-live="polite">
          {stopping ? TABLE_READ_COPY.stopping : 'It carries on if you leave. Stop keeps every line already recorded, and only those count.'}
        </p>
        {problemLine}
        <div className="flex justify-end">
          <Button variant="outline" onClick={() => void stop()} loading={stopping} data-action="table-read-stop">
            {TABLE_READ_COPY.stop}
          </Button>
        </div>
      </div>
    );
  } else if (noKey) {
    // Nothing can record for this person: why, in one line, and nothing paid. The free reading stays: an older
    // recording (Listen), or this device's voice with Flag this line.
    body = (
      <div className="space-y-4" data-testid="table-read-no-key">
        <p className={cn('m-0', MUTED, WRAP_TEXT)}>{simple ? TABLE_READ_COPY.introSimple : TABLE_READ_COPY.intro}</p>
        <p role="status" className={cn('m-0', INK, WRAP_TEXT)}>
          {fmt.governed ? NO_KEY_GOVERNED : NO_KEY_OWN}
        </p>
        {(canListen || deviceVoice) && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="default" onClick={onListen} data-action="table-read-listen">
              <Headphones className="h-4 w-4" aria-hidden /> {canListen ? TABLE_READ_COPY.listen : TABLE_READ_COPY.readHere}
            </Button>
          </div>
        )}
      </div>
    );
  } else {
    const changed = view.state === 'changed';
    const offer = view.state === 'offer';
    body = (
      <div className="space-y-4">
        <p className={cn('m-0', MUTED, WRAP_TEXT)}>{simple ? TABLE_READ_COPY.introSimple : TABLE_READ_COPY.intro}</p>
        {view.state === 'ready' && <p className={cn('m-0 font-medium', INK)}>{TABLE_READ_COPY.ready}</p>}
        {changed && (
          <p className={cn('m-0', INK)} data-testid="table-read-changed">
            {`${plural(view.pending, 'line')} changed since it was recorded. Only ${view.pending === 1 ? 'that line is' : 'those are'} recorded again.`}
          </p>
        )}
        <p className={cn('m-0 text-[13px] tabular-nums', MUTED)} data-testid="table-read-summary">
          {summary}
          {where}
        </p>
        {castList}
        {problemLine}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canListen && (
            <Button variant={changed ? 'outline' : 'default'} onClick={onListen} data-action="table-read-listen">
              <Headphones className="h-4 w-4" aria-hidden /> {TABLE_READ_COPY.listen}
            </Button>
          )}
          {offer && (
            <Button variant="ghost" onClick={onClose} data-action="table-read-not-now">
              {TABLE_READ_COPY.notNow}
            </Button>
          )}
          {(offer || changed) && (
            <Button variant="default" onClick={() => void record()} loading={busy} data-action="table-read-approve" aria-label={`${offer ? TABLE_READ_COPY.approve : `Update ${plural(view.pending, 'line')}`}, ${fmt.spoken(view.usd)}`}>
              <AudioLines className="h-4 w-4" aria-hidden />
              {offer ? `${TABLE_READ_COPY.approve} · ${fmt.approx(view.usd)}` : `Update ${plural(view.pending, 'line')} · ${fmt.approx(view.usd)}`}
            </Button>
          )}
        </div>
        {offer && <p className={cn('m-0 text-right text-[12px]', MUTED)}>{TABLE_READ_COPY.nothingYet}</p>}
      </div>
    );
  }

  return (
    <AdaptiveSheet open={open} onClose={onClose} label={simple ? TABLE_READ_COPY.titleSimple : TABLE_READ_COPY.title} title={simple ? TABLE_READ_COPY.titleSimple : TABLE_READ_COPY.title} anchorRef={anchorRef} placement="below" detents={['content']} modal className="w-[min(32rem,calc(100vw-2rem))]">
      <div className="p-4 sm:p-5" data-testid="table-read-sheet" data-state={recording ? 'recording' : noKey ? 'no_key' : view.state}>
        {body}
      </div>
    </AdaptiveSheet>
  );
};

export default TableReadSheet;
