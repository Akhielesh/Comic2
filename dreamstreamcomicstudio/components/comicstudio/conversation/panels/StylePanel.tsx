// Style panel (composer chip "🎨 Style"): the curated preset grid, "explore 3 directions
// for my story" (cheap style boards, gated like any spend) and "describe your own".
// Picking a preset drafts the style bible instantly (a `style` patch, no LLM).
// Preset tiles show each look's picture through LookArt: static art in the first render, with no
// library index and no backend call (free either way). Under the grid, where COMIC_LIBRARY_PRESET_BOARD admits the
// person, the six presets with sample art offer "Use this look": the words with the picture (style/PresetLookRow.tsx).

import React, { useState } from 'react';
import { Check, Lock, PenLine, Sparkles } from 'lucide-react';
import type { ComicDoc } from '../../../../shared/comic/doc';
import type { DocOp, StudioAction } from '../../../../shared/comic/ops';
import { STYLE_DIRECTIONS_USD } from '../../../../shared/comic/models';
import { useStudioPrices } from '../../usage/useStudioPrices';
import { presetOps, quoteStyleOptions } from '../../board/boardModel';
import { styleSamplesOn, type StudioCaps } from '../../../../shared/comic/capabilities';
import { STYLE_PRESETS, type StylePreset } from '../../../../shared/comic/stylePresets';
import { LookArt } from '../../library/LookArt';
import { useCostFormat } from '../cost';
import type { StudioActOutcome, StudioController } from '../../types';
import { GhostButton, PrimaryButton, SectionLabel, cx } from '../ui';
import { YourDrawingsTile } from '../../style/YourDrawingsTile';
import { useStyleSwitch } from '../../style/useStyleSwitch';
import { PresetLookRow } from '../../style/PresetLookRow';

import { FOCUS_RING, TWO_LINE_TEXT } from '../../../chat/studioDesign';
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
   * The studio, for the person's drawings (COMIC_STYLE_SAMPLES): the "Your drawings" tile on top, and a preset picked
   * while the drawings lead says so with an Undo toast. Without it (or with the flag off) the panel is as before.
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
  props.studio && styleSamplesOn(props.studio.caps) ? <StylePanelWithDrawings {...props} studio={props.studio} /> : <StylePanelBody {...props} />;

const StylePanelWithDrawings: React.FC<StylePanelProps & { studio: StudioController }> = (props) => {
  const sw = useStyleSwitch(props.studio);
  return (
    <>
      <StylePanelBody
        {...props}
        applyPreset={(preset) => sw.applyPreset(props.doc, preset)}
        top={<YourDrawingsTile studio={props.studio} variant="compact" edit={sw.edit} />}
        below={<PresetLookRow studio={props.studio} />}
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

  const choose = (preset: StylePreset) => {
    if (preset.id === style.presetId && !locked) return;
    if (locked && preset.id !== style.presetId) {
      setConfirming(preset);
      return;
    }
    apply(preset);
  };
  const apply = (preset: StylePreset) => (applyPreset ? applyPreset(preset) : void patch(presetOps(doc, preset)));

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
            {exploring ? 'Drawing style options…' : `Explore ${STYLE_DIRECTION_COUNT} directions for my story`}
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
          <span className="min-w-0">Describe your own…</span>
        </GhostButton>
      </div>

      {confirming && (
        <div role="alertdialog" aria-label="Replace locked style" className="rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-accent-soft)] p-3 text-[12px] text-[var(--ds-ink)]">
          <p>
            Replace your locked style with <strong>{confirming.name}</strong>? Pages already drawn will be marked out of date (nothing is redrawn
            until you ask).
          </p>
          <div className="mt-2 flex gap-2">
            <PrimaryButton
              size="sm"
              data-autofocus
              onClick={() => {
                apply(confirming);
                setConfirming(null);
              }}
            >
              Replace style
            </PrimaryButton>
            <GhostButton size="sm" onClick={() => setConfirming(null)}>
              Keep current
            </GhostButton>
          </div>
        </div>
      )}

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
        <SectionLabel>Presets</SectionLabel>
        <div role="radiogroup" aria-label="Style presets" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {STYLE_PRESETS.map((preset) => {
            const on = style.presetId === preset.id && style.status !== 'empty';
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => choose(preset)}
                className={cx(
                  `group relative overflow-hidden rounded-xl border text-left transition-all duration-[var(--ds-motion-medium)] ${FOCUS_RING}`,
                  on ? 'border-ds-accent/60 ring-2 ring-ds-accent/30' : 'border-[var(--ds-hairline)] hover:-translate-y-px hover:border-ds-accent/35'
                )}
              >
                <span data-preset-art="" className="relative block aspect-[16/9] w-full overflow-hidden bg-[var(--ds-well)]" aria-hidden>
                  <LookArt presetId={preset.id} size="tile" alt="" className="absolute inset-0" />
                </span>
                <span className="block bg-[var(--ds-surface-strong)] px-2.5 py-2">
                  <span className="flex items-start gap-1 text-[12px] font-semibold leading-snug text-[var(--ds-ink)]">
                    <span className={TWO_LINE_TEXT} title={preset.name}>{preset.name}</span>
                    {on && (locked ? <Lock className="h-3 w-3 shrink-0 text-[var(--ds-accent)]" aria-label="locked" /> : <Check className="h-3 w-3 shrink-0 text-[var(--ds-accent)]" aria-hidden />)}
                  </span>
                  <span className="mt-0.5 line-clamp-2 block text-[10.5px] leading-snug text-[var(--ds-muted)]">{preset.tagline}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {below}
    </div>
  );
};
