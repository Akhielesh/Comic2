// Picking a ready or a drawn look: it applies with an Undo toast ("Your book now uses “Modern heroic”."). While the
// person's drawings lead (style-from-drawings.md) the drawings stay in Style and the toast says that too.
// A ready look is a free patch (boardModel presetOps hands the lead back in the same batch), so its Undo is exact. A
// drawn look is the server's pick_style (switchFrom 'samples' while the drawings lead): its Undo is the studio's own,
// which the server named with the choice, so the look and the page its picture became both go back. Where that is not on
// the stack, a look picked over the drawings can still make them lead again; otherwise no toast offers what it can't do.
// One shared hook for the Style tab and the Style panel; the toasts are the timeline's UndoToast.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { styleSamplesOn } from '../../../shared/comic/capabilities';
import type { ComicDoc, StyleOption } from '../../../shared/comic/doc';
import type { StylePreset } from '../../../shared/comic/stylePresets';
import { samplesLed } from '../../../shared/comic/style/sampleSet';
import { endToastClaim } from '../../ds/Toast';
import { actOutcomeOf } from '../actOutcome';
import { presetOps } from '../board/boardModel';
import { UndoToast, claimUndoToast, useTimelineEdit, type TimelineEdit, type UndoEntry } from '../timeline/UndoToast';
import type { StudioActOutcome, StudioController } from '../types';
import { DRAWINGS_COPY, leadOps } from './drawingsModel';
import { undoesPick } from './lookPick';

export interface StyleSwitch {
  /** The drawings lead this comic for this person (the flag on and one can be sent). */
  led: boolean;
  /** The surface's Undo bookkeeping (share it with YourDrawingsTile so one toast shows). */
  edit: TimelineEdit;
  /** A ready look: one free patch with an Undo toast. */
  applyPreset(doc: ComicDoc, preset: StylePreset): void;
  /** A drawn look: pick_style (with switchFrom while the drawings lead), then the Undo toast when it was set. */
  pickLook(option: Pick<StyleOption, 'id' | 'name'>): Promise<StudioActOutcome | null>;
  /** Both toasts (the edit's and the drawn look's); render once per surface. */
  toasts: React.ReactNode;
}

export function useStyleSwitch(studio: StudioController): StyleSwitch {
  const edit = useTimelineEdit(studio);
  const [kept, setKept] = useState<(UndoEntry & { name: string }) | null>(null);
  const live = useRef(studio);
  live.current = studio;
  const doc = studio.doc;
  const led = !!doc && samplesLed(doc, styleSamplesOn(studio.caps));

  useEffect(() => {
    if (!kept) return undefined;
    const id = kept.id;
    return () => endToastClaim(id);
  }, [kept]);

  const applyPreset = useCallback(
    (d: ComicDoc, preset: StylePreset) => {
      const kept = samplesLed(d, styleSamplesOn(studio.caps));
      edit.commit(presetOps(d, preset), kept ? DRAWINGS_COPY.nowUsing(preset.name) : `Your book now uses “${preset.name}”.`, { label: `look: ${preset.name}` });
    },
    [edit, studio]
  );

  const pickLook = useCallback(
    async (option: Pick<StyleOption, 'id' | 'name'>) => {
      const before = studio.doc;
      const wasLed = !!before && samplesLed(before, styleSamplesOn(studio.caps));
      const outcome = actOutcomeOf(await studio.act({ type: 'pick_style', optionId: option.id, ...(wasLed ? { switchFrom: 'samples' as const } : {}) }));
      if (before && outcome?.ok && !outcome.gated) {
        const message = wasLed ? DRAWINGS_COPY.nowUsing(option.name) : `Your book now uses “${option.name}”.`;
        setKept({ id: claimUndoToast(), name: option.name, message, inverse: wasLed ? leadOps(before) : [] });
      }
      return outcome;
    },
    [studio]
  );

  const toasts = (
    <>
      <UndoToast entry={edit.toast} onUndo={edit.undo} onDismiss={edit.dismiss} />
      <UndoToast
        entry={kept && (kept.inverse.length > 0 || undoesPick(studio, kept.name)) ? kept : null}
        onUndo={(entry) => {
          setKept(null);
          if (kept && undoesPick(live.current, kept.name)) live.current.undo();
          else void live.current.patch(entry.inverse, { label: 'Draw like your drawings' });
        }}
        onDismiss={() => setKept(null)}
      />
    </>
  );

  return { led, edit, applyPreset, pickLook, toasts };
}
