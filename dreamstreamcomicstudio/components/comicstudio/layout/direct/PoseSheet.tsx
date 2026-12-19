// Pose the figure (VIS-4; docs/features/direct.md § Show it with a drawing): the Panel sheet's People tab opens this for
// one person in one panel. Lazy. A dialog over the studio — full screen on phones (the figure gets the whole sheet), a
// card elsewhere — with the panel's own picture under the figure (the drawn crop, or plain paper on a page not drawn
// yet), the presets, Flip and Facing, and per-limb Raise / Lower / Bend buttons that say what they did ("Right arm,
// raised high"). The big-picture variant offers six presets as big tiles and Flip; no facing, no limb buttons, no twist.
//
// Nothing is saved until "Use this pose · free": one undoable `panel` edit (direct/ops.ts `figure`) writes the figure and
// its plain words. On a page not drawn yet that is the plan; on a drawn page it waits for "Redraw panel N" and the tray
// reads "Panel 2: how Maya stands". Cancel and Esc keep the panel as it was. No timers, no requests of its own.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlipHorizontal2, X } from 'lucide-react';
import { useBackLayer } from '../../mobile/backStack';
import { cn } from '../../../../lib/utils';
import type { Box, PoseFacing } from '../../../../shared/comic/doc';
import { bendLimb, faceFigure, flipFigure, KID_PRESET_IDS, LIMB_NAMES, LIMBS, limbSpeech, liftLimb, poseWords, presetFigure, presetOf, PRESET_IDS, type Figure, type Limb } from '../../../../shared/comic/direct/pose/skeleton';
import { POSES, type PoseId } from '../../../../shared/comic/direct/vocab';
import { DIALOG_TITLE, MUTED, OVERLAY, OVERLINE, RADIUS_PANEL, SCRIM, WRAP_TEXT, Z } from '../../../chat/studioDesign';
import { ModalPortal } from '../../../modals/ModalPortal';
import { Segmented } from '../../../ds/Segmented';
import { PoseGlyph } from '../../library/procedural/DirectGlyphs';
import { feel } from '../../mobile/feedback';
import { GhostButton, PrimaryButton, useFocusTrap } from '../../board/ui';
import { PoseFigure } from './PoseFigure';

export interface PoseSheetProps {
  /** The person's name, as the cast has it. */
  name: string;
  panelN: number;
  /** The figure the sheet starts from (the saved one, the pose tile's preset, or Stand). */
  start: Figure;
  /** The panel's drawn picture (a signed URL of the page) and where the panel sits on it (page fractions). */
  art?: { url: string; box: Box; pageAspect: number };
  kids?: boolean;
  coarse?: boolean;
  phone?: boolean;
  onUse(figure: Figure, words: string): void;
  onClose(): void;
}

const FACINGS: readonly { value: PoseFacing; label: string }[] = [
  { value: 'front', label: 'Front' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'back', label: 'Back' }
];

/** The panel's picture behind the figure: the drawn crop (background-size/position), else plain paper. */
const backdropStyle = (art: PoseSheetProps['art']): React.CSSProperties | undefined => {
  if (!art) return undefined;
  const { box } = art;
  return {
    backgroundImage: `url("${art.url.replace(/"/g, '%22')}")`,
    backgroundSize: `${100 / Math.max(0.01, box.w)}% ${100 / Math.max(0.01, box.h)}%`,
    backgroundPosition: `${box.w >= 1 ? 0 : (box.x / (1 - box.w)) * 100}% ${box.h >= 1 ? 0 : (box.y / (1 - box.h)) * 100}%`
  };
};

export const PoseSheet: React.FC<PoseSheetProps> = ({ name, panelN, start, art, kids = false, coarse = false, phone = false, onUse, onClose }) => {
  const [figure, setFigure] = useState<Figure>(start);
  const [said, setSaid] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true);
  const words = useMemo(() => poseWords(figure), [figure]);
  const preset = useMemo(() => presetOf(figure), [figure]);
  // The panel's own shape (its picture), else square paper.
  const aspect = art ? Math.max(0.3, Math.min(3, (art.box.w * art.pageAspect) / Math.max(0.01, art.box.h))) : 1;

  // Esc closes the sheet only (taken at the window before the Panel sheet's own Esc), and focus goes back.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // The phone's Back (and the iOS app's Studio Back) closes the sheet first, the same way, before the Panel sheet.
  useBackLayer(true, () => closeRef.current(), 'pose-sheet');
  useEffect(() => {
    const before = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      try {
        before?.focus?.({ preventScroll: true });
      } catch {
        /* gone */
      }
    };
  }, []);

  // Said once: the words line under the figure is the sheet's own polite live region.
  const tell = (text: string) => setSaid(text);
  const pick = (id: PoseId) => {
    setFigure(presetFigure(id));
    tell(`${POSES.find((p) => p.id === id)?.label ?? 'Pose'}: ${poseWords(presetFigure(id))}.`);
  };
  const limb = (l: Limb, act: 'raise' | 'lower' | 'bend') => {
    const next = act === 'bend' ? bendLimb(figure, l) : liftLimb(figure, l, act === 'raise' ? 1 : -1);
    setFigure(next);
    tell(`${limbSpeech(next, l)}.`);
  };
  const use = () => {
    feel('commit', stageRef.current);
    onUse(figure, words);
  };

  const presets = kids ? KID_PRESET_IDS : PRESET_IDS;
  return (
    <ModalPortal>
      <div className={cn('fixed inset-0 grid place-items-center', Z.dialog, phone ? '' : SCRIM)} data-testid="pose-sheet">
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pose-sheet-title"
          tabIndex={-1}
          data-kids={kids || undefined}
          className={cn(
            'flex min-h-0 min-w-0 flex-col gap-2.5 p-3 focus:outline-none',
            OVERLAY,
            phone
              ? 'h-[100dvh] w-full overflow-y-auto pb-[calc(var(--sa-bottom-eff,0px)+12px)] pt-[calc(var(--sa-top-eff,0px)+12px)]'
              : cn('max-h-[92dvh] w-[min(34rem,calc(100vw-16px))] overflow-y-auto', RADIUS_PANEL)
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <h2 id="pose-sheet-title" className={cn('m-0 min-w-0 flex-1 truncate', DIALOG_TITLE)}>
              How {name} stands · panel {panelN}
            </h2>
            <button type="button" aria-label="Close without changing the pose" onClick={onClose} className="tap-target grid h-8 w-8 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] coarse:h-11 coarse:w-11">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>
            {kids ? 'Pick a pose, or drag a hand or a foot.' : 'Drag a hand, foot, elbow or knee. Two fingers turn the figure. Tab to a joint and use the arrow keys (Shift for bigger steps).'}
          </p>
          {/* shrink-0: the figure is absolutely placed, so in the scrolling column the stage would otherwise shrink to
              nothing once the sheet's content is taller than the screen (a 360 px phone). */}
          <div ref={stageRef} className={cn('relative mx-auto w-full min-w-0 shrink-0 overflow-hidden rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)] bg-[var(--ds-surface)]', phone ? 'max-h-[52dvh]' : 'max-h-[56dvh]')} style={{ aspectRatio: String(aspect), maxWidth: `calc(${phone ? 52 : 56}dvh * ${aspect})` }} data-testid="pose-stage">
            {art && <div aria-hidden className="pointer-events-none absolute inset-0 bg-no-repeat opacity-45" style={backdropStyle(art)} data-testid="pose-backdrop" />}
            <PoseFigure figure={figure} onChange={setFigure} onSettle={(f) => setSaid(poseWords(f))} kids={kids} coarse={coarse} name={name} />
          </div>
          <p role="status" aria-live="polite" className="m-0 min-h-[1.25em] text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-testid="pose-words">
            {said || `Says: ${words}`}
          </p>

          <div>
            <h3 className={cn('m-0 mb-1.5', OVERLINE)}>{kids ? 'Poses' : 'Start from'}</h3>
            <div role="group" aria-label="Poses" className={cn('grid min-w-0 gap-1.5', kids ? 'grid-cols-3' : 'grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))]')} data-testid="pose-presets">
              {presets.map((id) => {
                const p = POSES.find((x) => x.id === id)!;
                return (
                  <GhostButton
                    key={id}
                    size="sm"
                    aria-pressed={preset === id}
                    onClick={() => pick(id)}
                    data-preset={id}
                    className={cn(
                      // A label never cuts off: "Ready to fight" wraps to a second line in a narrow column.
                      '!h-auto min-h-8 min-w-0 justify-start !whitespace-normal py-1 text-start leading-tight coarse:min-h-11 aria-pressed:border-[var(--ds-ink)] aria-pressed:ring-1 aria-pressed:ring-[var(--ds-ink)]',
                      kids && 'min-h-[56px] flex-col justify-center gap-0.5 text-center text-[13px]'
                    )}
                  >
                    <span className="grid h-6 w-6 shrink-0 place-items-center" aria-hidden>
                      <PoseGlyph pose={id} size={kids ? 28 : 22} />
                    </span>
                    <span className={WRAP_TEXT}>{kids ? p.kid : p.label}</span>
                  </GhostButton>
                );
              })}
            </div>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <GhostButton size="sm" className="coarse:min-h-11" onClick={() => {
              const next = flipFigure(figure);
              setFigure(next);
              tell(`Flipped: ${poseWords(next)}.`);
            }} data-testid="pose-flip">
              <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden /> Flip
            </GhostButton>
            {!kids && (
              <Segmented<PoseFacing>
                label="Facing"
                size="sm"
                className="shrink-0"
                value={figure.facing}
                options={FACINGS}
                onChange={(facing) => {
                  const next = faceFigure(figure, facing);
                  setFigure(next);
                  tell(`Facing ${facing === 'front' ? 'us' : facing === 'back' ? 'away' : facing}.`);
                }}
              />
            )}
          </div>

          {!kids && (
            <div>
              <h3 className={cn('m-0 mb-1.5', OVERLINE)}>Arms and legs</h3>
              <div className="grid min-w-0 gap-1.5 sm:grid-cols-2" data-testid="pose-limbs">
                {LIMBS.map((l) => (
                  <div key={l} role="group" aria-label={limbSpeech(figure, l)} className="flex min-w-0 flex-wrap items-center gap-1">
                    <span className="w-[5.5rem] shrink-0 truncate text-[12px] text-[var(--ds-ink)]">{LIMB_NAMES[l]}</span>
                    {(['raise', 'lower', 'bend'] as const).map((act) => (
                      <GhostButton key={act} size="xs" className="coarse:min-h-11" aria-label={`${act === 'raise' ? 'Raise' : act === 'lower' ? 'Lower' : 'Bend'} ${LIMB_NAMES[l].toLowerCase()}`} onClick={() => limb(l, act)} data-limb={`${l}-${act}`}>
                        {act === 'raise' ? 'Raise' : act === 'lower' ? 'Lower' : 'Bend'}
                      </GhostButton>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-1 flex min-w-0 flex-wrap items-center justify-end gap-2">
            <GhostButton size="sm" className="coarse:min-h-11" onClick={onClose}>
              Cancel
            </GhostButton>
            <PrimaryButton className="coarse:min-h-11" onClick={use} data-testid="pose-use">
              Use this pose · free
            </PrimaryButton>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};

export default PoseSheet;
