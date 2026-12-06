// Picking a preset or a drawn look while the person's drawings lead (style-from-drawings.md): the look applies at once,
// the drawings stay in Style, and an Undo toast says so ("Now using “Modern heroic”. Your drawings are kept in Style.").
// A preset is today's free patch (boardModel presetOps hands the lead back in the same batch), so its Undo is exact; a
// drawn look is the server's pick_style with switchFrom 'samples', and its Undo makes the drawings lead again. Comics the
// drawings do not lead behave exactly as before (no toast, the same patch and action). One shared hook for the Style tab
// and the Style panel; the toasts are the timeline's UndoToast.

import React, { useCallback, useEffect, useState } from 'react';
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

export interface StyleSwitch {
  /** The drawings lead this comic for this person (the flag on and one can be sent). */
  led: boolean;
  /** The surface's Undo bookkeeping (share it with YourDrawingsTile so one toast shows). */
  edit: TimelineEdit;
  /** A preset: today's patch, or (while the drawings lead) the same ops with an Undo toast. */
  applyPreset(doc: ComicDoc, preset: StylePreset): void;
  /** A drawn look: pick_style (with switchFrom while the drawings lead), then the Undo toast when it was set. */
  pickLook(option: Pick<StyleOption, 'id' | 'name'>): Promise<StudioActOutcome | null>;
  /** Both toasts (the edit's and the drawn look's); render once per surface. */
  toasts: React.ReactNode;
}

export function useStyleSwitch(studio: StudioController): StyleSwitch {
  const edit = useTimelineEdit(studio);
  const [kept, setKept] = useState<UndoEntry | null>(null);
  const doc = studio.doc;
  const led = !!doc && samplesLed(doc, styleSamplesOn(studio.caps));

  useEffect(() => {
    if (!kept) return undefined;
    const id = kept.id;
    return () => endToastClaim(id);
  }, [kept]);

  const applyPreset = useCallback(
    (d: ComicDoc, preset: StylePreset) => {
      if (!samplesLed(d, styleSamplesOn(studio.caps))) {
        void studio.patch(presetOps(d, preset));
        return;
      }
      edit.commit(presetOps(d, preset), DRAWINGS_COPY.nowUsing(preset.name), { label: `look: ${preset.name}` });
    },
    [edit, studio]
  );

  const pickLook = useCallback(
    async (option: Pick<StyleOption, 'id' | 'name'>) => {
      const before = studio.doc;
      const wasLed = !!before && samplesLed(before, styleSamplesOn(studio.caps));
      const outcome = actOutcomeOf(await studio.act({ type: 'pick_style', optionId: option.id, ...(wasLed ? { switchFrom: 'samples' as const } : {}) }));
      if (wasLed && before && outcome?.ok && !outcome.gated) setKept({ id: claimUndoToast(), message: DRAWINGS_COPY.nowUsing(option.name), inverse: leadOps(before) });
      return outcome;
    },
    [studio]
  );

  const toasts = (
    <>
      <UndoToast entry={edit.toast} onUndo={edit.undo} onDismiss={edit.dismiss} />
      <UndoToast
        entry={kept}
        onUndo={(entry) => {
          setKept(null);
          void studio.patch(entry.inverse, { label: 'Draw like your drawings' });
        }}
        onDismiss={() => setKept(null)}
      />
    </>
  );

  return { led, edit, applyPreset, pickLook, toasts };
}
