// Style panel (the composer's Style chip): the looks to choose from, the same tiles in the same order as the Style tab
// (best fit first, looks with a real drawing before the swatches; the rest behind "All looks"), with "describe your own"
// above them and, once page 1 is written and nothing is drawn, "See page 1 in 4 looks" with its price: a tap opens the
// approval, so nothing here draws. A look applies at once with Undo; with pages already drawn, or a look chosen before,
// it is asked about once in the same words as the Style tab (style/SwitchLook.tsx). Pictures are static files through
// LookArt: no library index and no backend call.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, PenLine, Sparkles } from 'lucide-react';
import type { ComicDoc } from '../../../../shared/comic/doc';
import type { DocOp, StudioAction } from '../../../../shared/comic/ops';
import { useStudioPrices } from '../../usage/useStudioPrices';
import { presetOps } from '../../board/boardModel';
import { styleSamplesOn, type StudioCaps } from '../../../../shared/comic/capabilities';
import type { StylePreset } from '../../../../shared/comic/stylePresets';
import { hasLookArt } from '../../library/lookSources';
import { useCostFormat } from '../cost';
import type { StudioActOutcome, StudioController } from '../../types';
import { GhostButton, PrimaryButton, SectionLabel } from '../ui';
import { YourDrawingsTile } from '../../style/YourDrawingsTile';
import { useStyleSwitch } from '../../style/useStyleSwitch';
import { pageLooksOffer } from '../../style/lookPick';
import { looksFor } from '../../style/LookGallery';
import { LookTile } from '../../style/LookTile';
import { SwitchLook, switchWords } from '../../style/SwitchLook';

/** Ops that make a preset the (drafted) style: one function, the board's (board/boardModel.ts). */
export { presetOps };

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
}

export const StylePanel: React.FC<StylePanelProps> = (props) =>
  props.studio ? <StylePanelInStudio {...props} studio={props.studio} /> : <StylePanelBody {...props} />;

/** In the studio a look applies with an Undo toast; the drawings tile where it is on. */
const StylePanelInStudio: React.FC<StylePanelProps & { studio: StudioController }> = (props) => {
  const sw = useStyleSwitch(props.studio);
  const samples = styleSamplesOn(props.studio.caps);
  return (
    <>
      <StylePanelBody
        {...props}
        applyPreset={(preset) => sw.applyPreset(props.doc, preset)}
        top={samples ? <YourDrawingsTile studio={props.studio} variant="compact" edit={sw.edit} /> : undefined}
      />
      {sw.toasts}
    </>
  );
};

const StylePanelBody: React.FC<StylePanelBodyProps> = ({ doc, patch, act, onDescribeOwn, onDone, byok = false, caps, applyPreset, top }) => {
  const [confirming, setConfirming] = useState<StylePreset | null>(null);
  const [all, setAll] = useState(false);
  const cost = useCostFormat({ byok, caps });
  const prices = useStudioPrices({ doc });
  const style = doc.style;
  const exploring = style.options.some((o) => o.render.status === 'queued' || o.render.status === 'rendering');
  const pageLooks = pageLooksOffer(doc, byok, prices);
  const custom = style.status !== 'empty' && !style.presetId && (style.name || style.spec);

  // Best fit first; the ones with a real drawing lead, and the look in use is always among them.
  const ranked = useMemo(() => looksFor(doc), [doc]);
  const isCurrent = (preset: StylePreset) => preset.id === style.presetId && style.status !== 'empty';
  const lead = ranked.filter((p) => hasLookArt(p.id) || isCurrent(p));
  const looks = all ? [...lead, ...ranked.filter((p) => !lead.includes(p))] : lead;
  // "All looks" goes once it is tapped: the first look it brought takes the focus it had.
  const list = useRef<HTMLUListElement>(null);
  const firstNew = useRef(0);
  useEffect(() => {
    if (all) list.current?.querySelectorAll<HTMLElement>('[role="radio"]')[firstNew.current]?.focus();
  }, [all]);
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
        {(pageLooks || exploring) && (
          <PrimaryButton
            className="!h-auto min-h-9 flex-1 basis-[13rem] py-2 text-left leading-snug coarse:min-h-11"
            disabled={exploring}
            onClick={() => {
              if (pageLooks) void act(pageLooks.action);
              onDone();
            }}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="min-w-0">
              {exploring || !pageLooks ? 'Drawing looks' : pageLooks.label}
              {!exploring && pageLooks && <span className="whitespace-nowrap font-normal opacity-80"> · {cost.approx(pageLooks.usd)}</span>}
            </span>
          </PrimaryButton>
        )}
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
          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ds-accent)]" aria-hidden />
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[var(--ds-ink)]">
              Your look: {style.name || 'your own'}
            </div>
            {style.spec && <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--ds-muted)]">{style.spec}</p>}
          </div>
        </div>
      )}

      <div>
        <SectionLabel>Looks</SectionLabel>
        <ul ref={list} role="radiogroup" aria-label="Looks" className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3">
          {looks.map((preset) => (
            <li key={preset.id} role="none" className="min-w-0">
              <LookTile preset={preset} role="radio" compact current={isCurrent(preset)} asking={confirming?.id === preset.id} onPick={() => choose(preset)} sizes="220px" />
            </li>
          ))}
        </ul>
        {!all && lead.length < ranked.length && (
          <GhostButton
            className="mt-3"
            onClick={() => {
              firstNew.current = lead.length;
              setAll(true);
            }}
          >
            All looks
          </GhostButton>
        )}
      </div>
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
