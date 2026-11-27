// The Cast & look and Storyboard steps' actions on the bench: name a cover figure ("Who's this?", a new name in the
// same patch), fix its box, box a figure on another page, fix a look field, build the cast (free), make the storyboard
// (a small direct ask that states its price, sent with quotedUsd so a changed price asks again) and the storyboard's
// free edits (move a line, caption ↔ balloon, who says it, split a balloon at a word). Nothing here polls: the doc
// carries every result, and the stream the tap opened carries the progress.

import { useCallback, useMemo, useState } from 'react';
import { newId, type CharacterLook, type LineKind } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { buildSource } from '../../../shared/comic/handmade/source';
import type { Box1000, HandmadeBook } from '../../../shared/comic/handmade/types';
import type { PlanLength } from '../../../shared/comic/handmade/verbatim';
import type { StudioController } from '../types';
import { actOutcomeOf } from '../useStudio';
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
  pick(pick: { id?: string; photoId: string; box: Box1000; kind: 'figure' | 'prop'; characterId: string }): Promise<void>;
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
        if (out && !out.ok && !out.aborted) setProblem(out.error || failed);
      } finally {
        setSending(null);
      }
    },
    [studio]
  );

  const build = useCallback(() => act('build', { type: 'handmade_build' }, 'The cast couldn’t be made just now. Try again in a moment.'), [act]);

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
    async (p: { id?: string; photoId: string; box: Box1000; kind: 'figure' | 'prop'; characterId: string }) => {
      const id = p.id ?? newId('pick');
      await studio.patch([{ op: 'handmade_pick', id, pick: { id, photoId: p.photoId, box: p.box, kind: p.kind, characterId: p.characterId } }], { label: 'pick a figure from a page' });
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

  const plan = useCallback(async () => {
    const quotedUsd = bar.quote?.estimate.usd;
    await act('plan', { type: 'handmade_plan', ...(bar.replan || length ? { pages: bar.pages } : {}), ...(quotedUsd !== undefined ? { quotedUsd } : {}) }, "The storyboard didn't start. Try again in a moment.");
    setLength(null);
  }, [act, bar, length]);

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

  return { cost, byok, bar, length, setLength, problem, clearProblem: () => setProblem(null), sending, build, nameFigure, moveFigure, pick, removePick, setLook, plan, moveLine, setKind, setSpeaker, splitLine };
}
