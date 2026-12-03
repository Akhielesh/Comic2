// The Cast & look and Storyboard steps' actions on the bench: name a cover figure ("Who's this?", a new name in the
// same patch), fix its box, box a figure on another page, fix a look field, build the cast (free), make the storyboard
// (a small direct ask that states its price, sent with quotedUsd so a changed price asks again) and the storyboard's
// free edits (move a line, caption ↔ balloon, who says it, split a balloon at a word). Nothing here polls: the doc
// carries every result, and the stream the tap opened carries the progress.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { newId, type CharacterLook, type LineKind } from '../../../shared/comic/doc';
import { LOOK_PICK_ID } from '../../../shared/comic/handmade/cast';
import type { DocOp } from '../../../shared/comic/ops';
import { buildSource } from '../../../shared/comic/handmade/source';
import type { Box1000, HandmadeBook } from '../../../shared/comic/handmade/types';
import type { PlanLength } from '../../../shared/comic/handmade/verbatim';
import type { StudioController } from '../types';
import { actOutcomeOf } from '../actOutcome';
import { useCostFormat, type CostFormat } from '../conversation/cost';
import { planBarOf, splitLineAt, type NameChip, type PlanBar } from './castModel';

export interface HandmadeCast {
  cost: CostFormat;
  byok: boolean;
  bar: PlanBar;
  length: PlanLength | null;
  setLength(l: PlanLength | null): void;
  problem: string | null;
  clearProblem(): void;
  sending: 'build' | 'plan' | null;
  build(): Promise<void>;
  nameFigure(figureId: string, chip: NameChip | null): Promise<void>;
  moveFigure(figureId: string, box: Box1000): Promise<void>;
  /** Box a figure on a photo for someone (a new name in the same patch), or replace their pick (`id`). */
  pick(pick: { id?: string; photoId: string; box: Box1000; kind: 'figure' | 'prop'; characterId: string; create?: NameChip }): Promise<void>;
  /** A drawing snapped for the look of a book with no drawings on its cover (it replaces the one before). */
  pickLook(photoId: string): Promise<void>;
  removePick(id: string): Promise<void>;
  setLook(characterId: string, patch: Partial<CharacterLook>): Promise<void>;
  plan(): Promise<void>;
  moveLine(pageId: string, lineId: string, toPanelId: string, index?: number): Promise<void>;
  setKind(pageId: string, panelId: string, lineId: string, kind: LineKind, speakerId?: string): Promise<void>;
  setSpeaker(pageId: string, panelId: string, lineId: string, speakerId: string | null): Promise<void>;
  splitLine(pageId: string, panelId: string, lineId: string, at: number): Promise<void>;
}

export function useHandmadeCast(studio: StudioController, book: HandmadeBook | undefined): HandmadeCast {
  const cost = useCostFormat(studio);
  const byok = !!studio.caps?.byok;
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState<'build' | 'plan' | null>(null);
  const [length, setLength] = useState<PlanLength | null>(null);
  const doc = studio.doc;
  const bar = useMemo(() => (doc ? planBarOf(doc, { byok, cost, length }) : planBarOf({ handmade: undefined, pages: [] }, { byok, cost })), [doc, byok, cost, length]);

  const act = useCallback(
    async (what: 'build' | 'plan', action: Parameters<StudioController['act']>[0], failed: string) => {
      setProblem(null);
      setSending(what);
      try {
        const out = actOutcomeOf(await studio.act(action));
        // A tap the studio dropped as a duplicate of one in flight is not a failure.
        if (out && !out.ok && !out.aborted && !out.skipped) setProblem(out.error || failed);
      } finally {
        setSending(null);
      }
    },
    [studio]
  );

  // One build at a time from this bench, and never a change left out: a change made while a build runs queues one more
  // build, which reads the doc as it is then (the server builds one at a time too).
  const queue = useRef<{ running: Promise<void> | null; again: boolean }>({ running: null, again: false });
  const build = useCallback((): Promise<void> => {
    const q = queue.current;
    if (q.running) {
      q.again = true;
      return q.running;
    }
    const run = (async () => {
      try {
        do {
          q.again = false;
          await act('build', { type: 'handmade_build' }, 'The cast couldn’t be made just now. Try again in a moment.');
        } while (q.again);
      } finally {
        q.running = null;
      }
    })();
    q.running = run;
    return run;
  }, [act]);

  const nameFigure = useCallback(
    async (figureId: string, chip: NameChip | null) => {
      const ops: DocOp[] = [];
      if (chip && !chip.exists) ops.push({ op: 'character', id: chip.castId, patch: { name: chip.name, tier: 'lead', look: { summary: '' }, refs: [] } });
      ops.push({ op: 'handmade_figure', figureId, patch: { characterId: chip ? chip.castId : null } });
      await studio.patch(ops, { label: chip ? `name a figure ${chip.name}` : 'leave a figure unnamed' });
      await build();
    },
    [studio, build]
  );

  const moveFigure = useCallback(
    async (figureId: string, box: Box1000) => {
      await studio.patch([{ op: 'handmade_figure', figureId, patch: { box } }], { label: 'fix a figure’s box' });
      await build();
    },
    [studio, build]
  );

  const pick = useCallback(
    async (p: { id?: string; photoId: string; box: Box1000; kind: 'figure' | 'prop'; characterId: string; create?: NameChip }) => {
      const id = p.id ?? newId('pick');
      const ops: DocOp[] = [];
      if (p.create && !p.create.exists) ops.push({ op: 'character', id: p.create.castId, patch: { name: p.create.name, tier: 'lead', look: { summary: '' }, refs: [] } });
      ops.push({ op: 'handmade_pick', id, pick: { id, photoId: p.photoId, box: p.box, kind: p.kind, characterId: p.characterId } });
      await studio.patch(ops, { label: p.id ? 'pick another drawing' : 'pick a figure from a page' });
      await build();
    },
    [studio, build]
  );

  const pickLook = useCallback(
    async (photoId: string) => {
      await studio.patch([{ op: 'handmade_pick', id: LOOK_PICK_ID, pick: { id: LOOK_PICK_ID, photoId, box: [20, 20, 960, 960], kind: 'look' } }], { label: 'take the look from a drawing' });
      await build();
    },
    [studio, build]
  );

  const removePick = useCallback(
    async (id: string) => {
      await studio.patch([{ op: 'handmade_pick', id, pick: null }], { label: 'remove a picked figure' });
      await build();
    },
    [studio, build]
  );

  const setLook = useCallback(async (characterId: string, patch: Partial<CharacterLook>) => {
    await studio.patch([{ op: 'character', id: characterId, patch: { look: patch as CharacterLook } }], { label: 'fix how someone looks' });
  }, [studio]);

  // A storyboard that could not be made says why in the conversation (the server's notice or credit card); the bench,
  // which may cover the conversation, says it too: the first such message after the tap, unless the storyboard landed.
  const planFrom = useRef<number | null>(null);
  const plan = useCallback(async () => {
    const quotedUsd = bar.quote?.estimate.usd;
    planFrom.current = studio.doc?.conversation.length ?? 0;
    await act('plan', { type: 'handmade_plan', ...(bar.replan || length ? { pages: bar.pages } : {}), ...(quotedUsd !== undefined ? { quotedUsd } : {}) }, "The storyboard didn't start. Try again in a moment.");
    setLength(null);
  }, [act, bar, length, studio.doc]);
  const conversation = doc?.conversation;
  useEffect(() => {
    if (planFrom.current === null || sending === 'plan' || !conversation) return;
    const since = conversation.slice(planFrom.current);
    planFrom.current = null;
    if (since.some((m) => m.cards?.some((c) => c.type === 'handmade_plan' || c.type === 'gate'))) return;
    const failed = [...since].reverse().find((m) => m.role === 'assistant' && m.cards?.some((c) => c.type === 'notice' || c.type === 'credit'));
    if (failed?.text) setProblem(failed.text);
  }, [conversation, sending]);

  const moveLine = useCallback(async (pageId: string, lineId: string, toPanelId: string, index?: number) => {
    await studio.patch([{ op: 'line_move', pageId, id: lineId, toPanelId, ...(index !== undefined ? { index } : {}) }], { label: 'move a line to another panel' });
  }, [studio]);

  const setKind = useCallback(async (pageId: string, panelId: string, lineId: string, kind: LineKind, speakerId?: string) => {
    await studio.patch([{ op: 'line', pageId, panelId, id: lineId, patch: { kind, ...(kind === 'caption' ? { speakerId: null as unknown as undefined } : speakerId ? { speakerId } : {}) } }], { label: kind === 'caption' ? 'make a line a caption' : 'make a line a balloon' });
  }, [studio]);

  const setSpeaker = useCallback(async (pageId: string, panelId: string, lineId: string, speakerId: string | null) => {
    await studio.patch([{ op: 'line', pageId, panelId, id: lineId, patch: { speakerId: speakerId as unknown as string } }], { label: 'change who says a line' });
  }, [studio]);

  const splitLine = useCallback(
    async (pageId: string, panelId: string, lineId: string, at: number) => {
      const d = studio.doc;
      const page = d?.pages.find((p) => p.id === pageId);
      const panel = page?.panels.find((p) => p.id === panelId);
      const i = panel?.lines.findIndex((l) => l.id === lineId) ?? -1;
      const line = i >= 0 ? panel!.lines[i] : undefined;
      if (!d?.handmade || !line) return;
      const halves = splitLineAt(buildSource(d.handmade), line, at);
      if (!halves) return;
      await studio.patch(
        [
          { op: 'line', pageId, panelId, id: line.id, patch: { text: halves.first.text, ...(halves.first.src ? { src: halves.first.src } : {}) } },
          { op: 'line', pageId, panelId, id: newId('ln'), patch: { kind: line.kind, ...(line.speakerId ? { speakerId: line.speakerId } : {}), text: halves.second.text, ...(halves.second.src ? { src: halves.second.src } : {}) }, index: i + 1 }
        ],
        { label: 'split a balloon in two' }
      );
    },
    [studio]
  );

  return { cost, byok, bar, length, setLength, problem, clearProblem: () => setProblem(null), sending, build, nameFigure, moveFigure, pick, pickLook, removePick, setLook, plan, moveLine, setKind, setSpeaker, splitLine };
}
