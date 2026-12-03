// The Read and Check steps' actions on the bench: read the book (or one page), stop, confirm the words (or ask for a
// second look), and the free edits of the Check step (a line, the book's choices, a missing page, the order). Prices
// come from the same quote the server gates with (readModel.readBarOf), sent as quotedUsd so a changed price re-asks.
// Nothing here polls: progress arrives on the action stream the tap opened, and the doc carries every result.

import { useCallback, useMemo, useState } from 'react';
import type { HandmadeBook } from '../../../shared/comic/handmade/types';
import type { ChoicesPatch, GapState, LinePatch } from '../../../shared/comic/handmade/ops';
import type { StudioController } from '../types';
import { actOutcomeOf } from '../actOutcome';
import { useCostFormat, type CostFormat } from '../conversation/cost';
import { quoteHandmadeRead } from '../../../shared/comic/handmade/readQuote';
import { checkViewOf, orderMovedTo, readBarOf, type CheckView, type ReadBar } from './readModel';

export interface HandmadeRead {
  cost: CostFormat;
  byok: boolean;
  bar: ReadBar;
  check: CheckView | null;
  /** The last thing a tap could not do, in words (null when it went). */
  problem: string | null;
  clearProblem(): void;
  /** A read or a confirm is on its way from this device. */
  sending: 'read' | 'confirm' | null;
  read(photoIds?: string[]): Promise<void>;
  stop(): Promise<void>;
  /** Confirm the words; `secondLook` asks for the appeal, `noTitle` leaves a stopped cover title out. */
  confirm(opts?: { secondLook?: boolean; noTitle?: boolean }): Promise<void>;
  patchLine(photoId: string, lineId: string, patch: LinePatch, label?: string): Promise<void>;
  setChoices(patch: ChoicesPatch): Promise<void>;
  answerGap(gapId: string, state: GapState): Promise<void>;
  moveTo(key: string, index: number): Promise<void>;
}

/** `onTheirWay`: photos still preparing, sending or being straightened (the Read button waits for them). */
export function useHandmadeRead(studio: StudioController, book: HandmadeBook | undefined, onTheirWay: number): HandmadeRead {
  const cost = useCostFormat(studio);
  const byok = !!studio.caps?.byok;
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState<'read' | 'confirm' | null>(null);
  const bar = useMemo(() => readBarOf(book, { byok, cost, onTheirWay }), [book, byok, cost, onTheirWay]);
  const check = useMemo(() => (book && book.photos.some((p) => p.read) ? checkViewOf(book) : null), [book]);

  const read = useCallback(
    async (photoIds?: string[]) => {
      if (!book) return;
      setProblem(null);
      setSending('read');
      try {
        // The price the button showed travels with the tap: a server price that grew since asks again.
        const quotedUsd = quoteHandmadeRead(book, { byok, ...(photoIds?.length ? { photoIds } : {}) }).estimate.usd;
        const out = actOutcomeOf(await studio.act({ type: 'handmade_read', ...(photoIds?.length ? { photoIds } : {}), quotedUsd }));
        if (out && !out.ok && !out.aborted) setProblem(out.error || "Reading didn't start. Try again in a moment.");
      } finally {
        setSending(null);
      }
    },
    [book, byok, studio]
  );

  const stop = useCallback(async () => {
    await studio.cancel();
  }, [studio]);

  const confirm = useCallback(
    async (opts?: { secondLook?: boolean; noTitle?: boolean }) => {
      setProblem(null);
      setSending('confirm');
      try {
        const out = actOutcomeOf(await studio.act({ type: 'handmade_confirm', ...(opts?.secondLook ? { secondLook: true } : {}), ...(opts?.noTitle ? { noTitle: true } : {}) }));
        if (out && !out.ok && !out.aborted) setProblem(out.error || "The words couldn't be confirmed just now. Try again in a moment.");
      } finally {
        setSending(null);
      }
    },
    [studio]
  );

  const patchLine = useCallback(
    async (photoId: string, lineId: string, patch: LinePatch, label = 'fix a line of the book') => {
      await studio.patch([{ op: 'handmade_line', photoId, lineId, patch }], { label });
    },
    [studio]
  );
  const setChoices = useCallback(async (patch: ChoicesPatch) => studio.patch([{ op: 'handmade_choices', patch }], { label: 'change how the words are kept' }), [studio]);
  const answerGap = useCallback(async (gapId: string, state: GapState) => studio.patch([{ op: 'handmade_gap', gapId, state }], { label: 'answer a missing page' }), [studio]);
  const moveTo = useCallback(
    async (key: string, index: number) => {
      const b = studio.doc?.handmade;
      const next = b ? orderMovedTo(b, key, index) : null;
      if (next) await studio.patch([{ op: 'handmade_order', order: next }], { label: 'reorder the book’s pages' });
    },
    [studio]
  );

  return { cost, byok, bar, check, problem, clearProblem: () => setProblem(null), sending, read, stop, confirm, patchLine, setChoices, answerGap, moveTo };
}
