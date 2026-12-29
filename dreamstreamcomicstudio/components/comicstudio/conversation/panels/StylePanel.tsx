// Style panel (the composer's Style chip): the looks to choose from, the same tiles in the same order as the Style tab
// (best fit first, looks with a real drawing before the swatches), with "draw 3 looks from your story" (gated like any
// spend) and "describe your own" above them. A look applies at once with Undo; with pages already drawn, or a locked
// board, it is asked about once in the same words as the Style tab (style/SwitchLook.tsx). Pictures are static files
// through LookArt: no library index and no backend call. Under them, where COMIC_LIBRARY_PRESET_BOARD admits the person,
// the six presets with sample art offer "Use this look": the words with the picture (style/PresetLookRow.tsx).

import React, { useMemo, useState } from 'react';
import { Check, Lock, PenLine, Sparkles } from 'lucide-react';
import type { ComicDoc } from '../../../../shared/comic/doc';
import type { DocOp, StudioAction } from '../../../../shared/comic/ops';
import { STYLE_DIRECTIONS_USD } from '../../../../shared/comic/models';
import { useStudioPrices } from '../../usage/useStudioPrices';
import { presetOps, quoteStyleOptions } from '../../board/boardModel';
import { styleSamplesOn, type StudioCaps } from '../../../../shared/comic/capabilities';
import type { StylePreset } from '../../../../shared/comic/stylePresets';
import { hasLookArt } from '../../library/lookSources';
import { useCostFormat } from '../cost';
import type { StudioActOutcome, StudioController } from '../../types';
import { GhostButton, PrimaryButton, SectionLabel } from '../ui';
import { YourDrawingsTile } from '../../style/YourDrawingsTile';
import { useStyleSwitch } from '../../style/useStyleSwitch';
import { PresetLookRow } from '../../style/PresetLookRow';
import { looksFor } from '../../style/LookGallery';
import { LookTile } from '../../style/LookTile';
import { SwitchLook, switchWords } from '../../style/SwitchLook';

/** Ops that make a preset the (drafted) style: one function, the board's (board/boardModel.ts). */
export { presetOps };

export const STYLE_DIRECTION_COUNT = 3;

/** The writer cost for proposing directions — the shared constant the server gate uses (P2-AMEND). */
export const STYLE_DIRECTIONS_TEXT_USD = STYLE_DIRECTIONS_USD;

/** The style options' quote lives with the board's (board/boardModel.ts): the panel, the cards and the Style tab share it. */
export { quoteStyleOptions };

export interface StylePanelProps {
  doc: ComicDoc;
  patch: (ops: DocOp[]) => Promise<void> | void;
  /** `studio.act` as is: it resolves the action's outcome, which the panel never reads (it fires and moves on). */
  act: (action: StudioAction) => Promise<StudioActOutcome | void> | void;
  /** Prefill the composer so the user can describe a look in their own words. */
  onDescribeOwn: () => void;
  /** Close the panel (after an action that moves the conversation on). */
  onDone: () => void;
  byok?: boolean;
  /** The user's caps (usage-terms prices for governed users; admins and own keys see dollars). */
  caps?: StudioCaps;
  /**
   * The studio: a look applies with an Undo toast, and where the person's drawings are on (COMIC_STYLE_SAMPLES) the
   * "Your drawings" tile sits on top. Without it a look is the plain patch.
   */
  studio?: StudioController;
}

interface StylePanelBodyProps extends StylePanelProps {
  /** A preset becomes the style (default: the patch as before). */
  applyPreset?(preset: StylePreset): void;
  top?: React.ReactNode;
  /** Under the preset grid: "Use this look" for the presets with sample art (STY-5, style/PresetLookRow.tsx). */
  below?: React.ReactNode;
}

export const StylePanel: React.FC<StylePanelProps> = (props) =>
  props.studio ? <StylePanelInStudio {...props} studio={props.studio} /> : <StylePanelBody {...props} />;

/** In the studio a look applies with an Undo toast; the drawings tile and the presets' pictures where they are on. */
const StylePanelInStudio: React.FC<StylePanelProps & { studio: StudioController }> = (props) => {
  const sw = useStyleSwitch(props.studio);
  const samples = styleSamplesOn(props.studio.caps);
  return (
    <>
      <StylePanelBody
        {...props}
        applyPreset={(preset) => sw.applyPreset(props.doc, preset)}
        top={samples ? <YourDrawingsTile studio={props.studio} variant="compact" edit={sw.edit} /> : undefined}
        below={samples ? <PresetLookRow studio={props.studio} /> : undefined}
      />
      {sw.toasts}
    </>
  );
};

const StylePanelBody: React.FC<StylePanelBodyProps> = ({ doc, patch, act, onDescribeOwn, onDone, byok = false, caps, applyPreset, top, below }) => {
  const [confirming, setConfirming] = useState<StylePreset | null>(null);
  const cost = useCostFormat({ byok, caps });
  const prices = useStudioPrices({ doc });
  const style = doc.style;
  const locked = style.status === 'locked';
  const exploring = style.options.some((o) => o.render.status === 'queued' || o.render.status === 'rendering');
  const quote = quoteStyleOptions(doc, STYLE_DIRECTION_COUNT, byok, false, prices);
  const custom = style.status !== 'empty' && !style.presetId && (style.name || style.spec);

  // Best fit first; the ones with a real drawing lead.
  const looks = useMemo(() => {
    const all = looksFor(doc);
    return [...all.filter((p) => hasLookArt(p.id)), ...all.filter((p) => !hasLookArt(p.id))];
  }, [doc]);
  const isCurrent = (preset: StylePreset) => preset.id === style.presetId && style.status !== 'empty';
  const apply = (preset: StylePreset) => (applyPreset ? applyPreset(preset) : void patch(presetOps(doc, preset)));
  const choose = (preset: StylePreset) => {
    if (isCurrent(preset)) return;
    if (switchWords(doc)) setConfirming(preset);
    else apply(preset);
  };

  return (
    <div className="space-y-4 p-4">
      {top}
      {/* Wraps by the panel's own width (it also opens inside the recap card): the buttons take
          their own rows when narrow, and the long label wraps inside its button instead of
          spilling out of a fixed-height pill. */}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton
          className="!h-auto min-h-9 flex-1 basis-[13rem] py-2 text-left leading-snug coarse:min-h-11"
          disabled={exploring}
          onClick={() => {
            void act({ type: 'render_style_options', quotedUsd: quote });
            onDone();
          }}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="min-w-0">
            {exploring ? 'Drawing looks' : `Draw ${STYLE_DIRECTION_COUNT} looks from your story`}
            {!exploring && <span className="whitespace-nowrap font-normal opacity-80"> · {cost.approx(quote)}</span>}
          </span>
        </PrimaryButton>
        <GhostButton
          className="!h-auto min-h-9 flex-1 basis-[9rem] py-2 leading-snug coarse:min-h-11"
          onClick={() => {
            onDescribeOwn();
            onDone();
          }}
        >
          <PenLine className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="min-w-0">Describe your own</span>
        </GhostButton>
      </div>

      {custom && (
        <div className="flex items-start gap-2 rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-accent-soft)] px-3 py-2.5">
          {locked ? <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ds-accent)]" aria-hidden /> : <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ds-accent)]" aria-hidden />}
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[var(--ds-ink)]">
              {locked ? 'Locked' : 'Current'}: {style.name || 'Custom style'}
            </div>
            {style.spec && <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--ds-muted)]">{style.spec}</p>}
          </div>
        </div>
      )}

      <div>
        <SectionLabel>Looks</SectionLabel>
        <ul role="radiogroup" aria-label="Style presets" className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3">
          {looks.map((preset) => (
            <li key={preset.id} role="none" className="min-w-0">
              <LookTile preset={preset} role="radio" compact current={isCurrent(preset)} locked={locked} asking={confirming?.id === preset.id} onPick={() => choose(preset)} sizes="220px" />
            </li>
          ))}
        </ul>
      </div>
      {below}
      {confirming && (
        <div className="sticky bottom-3">
          <SwitchLook
            doc={doc}
            to={confirming}
            onKeep={() => setConfirming(null)}
            onSwitch={() => {
              apply(confirming);
              setConfirming(null);
            }}
          />
        </div>
      )}
    </div>
  );
};
