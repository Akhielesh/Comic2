// The Table read's actions (owner decision 23; docs/features/table-read.md; the run is tableRead/run.ts):
//
//   table_read {lang, quotedUsd}          SPEND: record the edition's missing and changed lines. Only from the sheet's
//                                         Approve (cast, lines, length and cost shown); refused from the Director, a plan
//                                         of work and any unconfirmed ask. Gated by runFeatureAction like every feature
//                                         spend: the quote binds, a budget cap still asks, the balance check always runs
//                                         (payer: the Gemini key that records).
//   table_read_redo {lang, keys, …}       SPEND, a direct ask: those lines recorded again ("Do these lines again").
//   table_read_voice {id, voice}          free: another voice for the narrator or a character, from the catalog. The
//                                         lines that voice reads become changed; nothing is recorded or spent.

import { tableReadCast, tableReadScript, tableReadVoice, NARRATOR } from '../../../../shared/comic/tableRead.js';
import type { StudioAction } from '../../../../shared/comic/ops.js';
import { logger } from '../../lib/logger.js';
import type { ActionHandler } from '../extensions.js';
import type { RunActionOptions, StartedAction } from '../jobs.js';
import { estimateTableReadAction, estimateTableRedoAction, runTableRead, tableReadPayer, tableReadUnavailable } from '../tableRead/run.js';
import { StudioError, type StudioContext } from '../types.js';

type TableReadAction = Extract<StudioAction, { type: 'table_read' }>;
type TableReadRedoAction = Extract<StudioAction, { type: 'table_read_redo' }>;
type TableReadVoiceAction = Extract<StudioAction, { type: 'table_read_voice' }>;

const finished = (outcome: StartedAction['outcome']): StartedAction => ({ outcome, done: Promise.resolve() });

/** Another voice for one member of the cast: stored (it is theirs from now on); taken from someone else, refused. */
export async function runTableReadVoice(ctx: StudioContext, action: TableReadVoiceAction, opts: RunActionOptions): Promise<StartedAction> {
  const voice = tableReadVoice(action?.voice);
  const id = typeof action?.id === 'string' ? action.id : '';
  if (!voice || !id) throw new StudioError('BAD_REQUEST', 'Which voice?', { status: 400 });
  const doc = ctx.session.doc;
  if (id !== NARRATOR && !doc.cast.some((c) => c.id === id)) throw new StudioError('BAD_REQUEST', 'That character isn’t in the cast any more.', { status: 400 });
  const cast = tableReadCast(doc, tableReadScript(doc));
  const holder = cast.find((m) => m.voice === voice.id && m.id !== id);
  if (holder) return finished({ status: 'blocked', message: `${holder.name} already reads with that voice: pick another so everyone sounds different.`, code: 'CONFLICT' });
  if (cast.find((m) => m.id === id)?.voice === voice.id && doc.tableRead?.cast[id] === voice.id) return finished({ status: 'nothing', message: 'That voice is already theirs.', nextSteps: [] });
  ctx.session.commit([{ op: 'table_read', patch: { cast: { [id]: voice.id } } }], { origin: opts.origin ?? 'user', label: 'Table read voice' });
  // Enums only.
  logger.info('comic_table_read_voice', { projectId: ctx.projectId, narrator: id === NARRATOR });
  return finished({ status: 'done', message: `They read with a ${voice.words} voice now.` });
}

const tableReadHandler: ActionHandler<TableReadAction> = {
  type: 'table_read',
  spend: true,
  unavailable: (ctx, action) => tableReadUnavailable(ctx, action),
  estimate: (ctx, action) => estimateTableReadAction(ctx, action),
  payer: (ctx) => tableReadPayer(ctx),
  run: runTableRead
};

const tableReadRedoHandler: ActionHandler<TableReadRedoAction> = {
  type: 'table_read_redo',
  spend: true,
  directAsk: true,
  unavailable: (ctx, action) => tableReadUnavailable(ctx, action),
  estimate: (ctx, action) => estimateTableRedoAction(ctx, action),
  payer: (ctx) => tableReadPayer(ctx),
  run: runTableRead
};

const tableReadVoiceHandler: ActionHandler<TableReadVoiceAction> = { type: 'table_read_voice', spend: false, run: runTableReadVoice };

export const TABLE_READ_ACTIONS: ActionHandler[] = [tableReadHandler, tableReadRedoHandler, tableReadVoiceHandler] as unknown as ActionHandler[];
