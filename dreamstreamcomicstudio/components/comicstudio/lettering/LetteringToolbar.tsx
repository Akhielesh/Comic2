// Lettering toolbar for the page editor's mode row (lettering.md §7.2): add a Speech / Thought /
// Caption / SFX balloon (pick, then click on the page), undo / redo, Tidy (free re-layout of balloons
// you haven't placed by hand), Fix edges (move balloons back inside the safe area) and the Easy/Pro view.
// Wraps instead of overflowing; every control is a 44 px target on touch.
//
// With COMIC_PRO_EDITOR_V2 on (PE-SHELL), the page editor's header holds the one Easy | Pro switch, so the page editor
// passes showMode={false} (the duplicate goes); in Pro with the tool rail, adding lives on the rail (showAdd={false})
// and undo with its label in the top bar (showUndo={false}). Every prop defaults to today's toolbar.

import React from 'react';
import { Cloud, MessageCircle, Redo2, Sparkles, Square, Undo2, Wand2, Zap } from 'lucide-react';
import type { LineKind } from '../../../shared/comic/doc';
import type { StudioMode } from '../../../shared/comic/capabilities';
import { SEGMENTED_ACTIVE, TONE_TEXT } from '../../chat/studioDesign';
import { Segmented, cx } from '../board/ui';

export interface LetteringToolbarProps {
  addKind: LineKind | null;
  onAddKind(kind: LineKind | null): void;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel?: string;
  onUndo(): void;
  onRedo(): void;
  /** null = nothing to tidy. */
  onTidy: (() => void) | null;
  /** Balloons outside the safe area (0 hides the button). */
  outsideCount: number;
  onFixEdges(): void;
  mode: StudioMode;
  onModeChange(mode: StudioMode): void;
  canPro: boolean;
  disabled?: boolean;
  /** The Easy | Pro switch (default true; the page editor drops it with the Pro editor flag on). */
  showMode?: boolean;
  /** The add-a-balloon group (default true; the Pro tool rail replaces it). */
  showAdd?: boolean;
  /** Undo / redo (default true; the Pro top bar shows them with their label). */
  showUndo?: boolean;
  /** One line, never wrapping (the page editor's sideways-scrolling tool line on tablets and touch, fx-editor). */
  nowrap?: boolean;
  /**
   * Fix edges (default true). The page editor's scrolling tool line shows it in its fixed status slot instead, beside
   * the warning chips, so a warning never scrolls out of sight (FixEdgesButton).
   */
  showFixEdges?: boolean;
}

const ADD: { kind: LineKind; label: string; icon: React.ReactNode }[] = [
  { kind: 'speech', label: 'Speech', icon: <MessageCircle className="h-3.5 w-3.5" aria-hidden /> },
  { kind: 'thought', label: 'Thought', icon: <Cloud className="h-3.5 w-3.5" aria-hidden /> },
  { kind: 'caption', label: 'Caption', icon: <Square className="h-3.5 w-3.5" aria-hidden /> },
  { kind: 'sfx', label: 'Sound effect', icon: <Zap className="h-3.5 w-3.5" aria-hidden /> }
];

// Touch: real 44 px buttons (a 30x28 button's ::after hit area overlapped its neighbours' — P1-QA
// lettering-toolbar-small-add); fine pointers keep the compact 28 px row.
// The button's shape without its resting ink (`cx` does not merge: a tone stacked on the muted ink
// competes with it in stylesheet order). BTN is the quiet button; Fix edges is BTN_SHAPE + the tone.
const BTN_SHAPE =
  'inline-flex h-7 items-center justify-center gap-1 rounded-lg px-2 text-[11.5px] font-medium transition-colors duration-150 hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none coarse:h-11 coarse:min-w-11 coarse:px-2.5 coarse:text-[12.5px]';
const BTN = `${BTN_SHAPE} text-[var(--ds-muted)]`;
/** The add-a-balloon group's track: it wraps, or holds one line in the editor's scrolling tool line. */
const ADD_GROUP = 'flex flex-wrap items-center gap-0.5 rounded-xl bg-[var(--ds-segment-track)] p-0.5';
const ADD_GROUP_LINE = 'flex shrink-0 flex-nowrap items-center gap-0.5 rounded-xl bg-[var(--ds-segment-track)] p-0.5';

/** Fix edges (n): the warning ink, free. Shared by the toolbar and the page editor's status slot. */
export const FixEdgesButton: React.FC<{ count: number; onFix(): void; disabled?: boolean; className?: string }> = ({ count, onFix, disabled, className }) => (
  <button type="button" className={cx(BTN_SHAPE, TONE_TEXT.warning, className)} disabled={disabled} onClick={onFix} title="Move balloons that hug the page edge back inside the safe area (free)">
    <Sparkles className="h-3.5 w-3.5" aria-hidden /> Fix edges ({count})
  </button>
);

export const LetteringToolbar: React.FC<LetteringToolbarProps> = ({
  addKind,
  onAddKind,
  canUndo,
  canRedo,
  undoLabel,
  onUndo,
  onRedo,
  onTidy,
  outsideCount,
  onFixEdges,
  mode,
  onModeChange,
  canPro,
  disabled,
  showMode = true,
  showAdd = true,
  showUndo = true,
  nowrap = false,
  showFixEdges = true
}) => (
  <div role="toolbar" aria-label="Lettering tools" className={nowrap ? 'flex shrink-0 flex-nowrap items-center gap-1' : 'flex min-w-0 flex-wrap items-center gap-1'} data-testid="lettering-toolbar">
    {showAdd && (
    <div className={nowrap ? ADD_GROUP_LINE : ADD_GROUP} role="group" aria-label="Add a balloon">
      {ADD.map((a) => (
        <button
          key={a.kind}
          type="button"
          disabled={disabled}
          aria-pressed={addKind === a.kind}
          title={addKind === a.kind ? 'Click on the page to place it (Esc to cancel)' : a.kind === 'sfx' ? 'Add a sound effect (SFX)' : `Add a ${a.label.toLowerCase()} balloon`}
          // The name contains the visible words ("+ Sound effect" → "Add a sound effect"; WCAG 2.5.3).
          aria-label={a.kind === 'sfx' ? 'Add a sound effect' : `Add ${a.label.toLowerCase()} balloon`}
          onClick={() => onAddKind(addKind === a.kind ? null : a.kind)}
          className={cx(BTN_SHAPE, addKind === a.kind ? SEGMENTED_ACTIVE : 'text-[var(--ds-muted)]')}
        >
          {a.icon}
          <span aria-hidden className="hidden sm:inline">
            + {a.label}
          </span>
        </button>
      ))}
    </div>
    )}
    {showUndo && (
      <>
        <button type="button" className={BTN} disabled={!canUndo} onClick={onUndo} title={undoLabel ? `Undo: ${undoLabel} (⌘Z)` : 'Undo (⌘Z)'} aria-label={undoLabel ? `Undo ${undoLabel}` : 'Undo'}>
          <Undo2 className="h-3.5 w-3.5" aria-hidden />
        </button>
        <button type="button" className={BTN} disabled={!canRedo} onClick={onRedo} title="Redo (⇧⌘Z)" aria-label="Redo">
          <Redo2 className="h-3.5 w-3.5" aria-hidden />
        </button>
      </>
    )}
    <button type="button" className={BTN} disabled={disabled || !onTidy} onClick={() => onTidy?.()} title={onTidy ? 'Re-place the balloons you haven’t moved by hand (free)' : 'Nothing to tidy — every balloon is placed by hand'}>
      <Wand2 className="h-3.5 w-3.5" aria-hidden /> Tidy
    </button>
    {showFixEdges && outsideCount > 0 && <FixEdgesButton count={outsideCount} onFix={onFixEdges} disabled={disabled} />}
    {canPro && showMode && (
      <Segmented<StudioMode>
        label="Editor view"
        size="xs"
        value={mode}
        onChange={onModeChange}
        options={[
          { value: 'easy', label: 'Easy' },
          { value: 'pro', label: 'Pro' }
        ]}
      />
    )}
  </div>
);

export default LetteringToolbar;
