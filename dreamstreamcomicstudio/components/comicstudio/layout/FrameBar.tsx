// Layout mode's panel bar (LAY-3; docs/features/pro-edit.md § Layout mode): Bigger · Split · Join · Edge · More
// (Shadow, Breathing room, Mirror), from ONE tool list (layoutModeModel LAYOUT_TOOLS: VIS-4's "Draw it" joins it there,
// never a second bar). Kids see Bigger · Split · Join on the bar, with Edges and Shadow behind More, in plain words.
//
// Every control is one shared pure edit committed as one change (one Undo toast); a refusal comes back in words.
// Nothing here spends: no price sits on this bar (the redraws are FitWord's, below it).
//
// Presented three ways (presentationFor): docked above the safe area on a phone in portrait (at most 40 % of the stage,
// scrolling inside, so the page keeps the rest), a 300 px right rail on a phone in landscape, a popover beside the chosen
// panel on tablets and desktops (else above or below it, never over it; docked when neither has room: popoverSpot). Pro
// adds the chosen panel's numbers (x / y / w / h, ScrubField: a scrub previews live and commits once on release).

import React, { useId, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { Box, CellEdge, ComicDoc, Page } from '../../../shared/comic/doc';
import { CELL_EDGES } from '../../../shared/comic/doc';
import { moveFrameEdit } from '../../../shared/comic/editor/frames';
import { BREATHE_LEVELS, breatheEdit, breatheLevelOf, edgeEdit, edgeWord, handEdit, mirrorEdit, shadowEdit } from '../../../shared/comic/editor/handLayout';
import type { EditResult } from '../../../shared/comic/editor/scene';
import { MUTED, OVERLAY, OVERLINE } from '../../chat/studioDesign';
import { Segmented } from '../../ds/Segmented';
import { ScrubField } from '../editor/kit/ScrubField';
import { GhostButton } from '../board/ui';
import { barToolsFor, biggerEdit, joinEdit, layoutWords, moreItemsFor, splitEdit, type LayoutPresentation, type LayoutToolId } from './layoutModeModel';

export interface FrameBarProps {
  doc: ComicDoc;
  page: Page;
  selectedId: string | null;
  /** The chosen panel's straight frame (page units). */
  selectedBox?: Box;
  kids: boolean;
  compose: boolean;
  /** Pro: the chosen panel's numbers. */
  pro?: boolean;
  presentation: LayoutPresentation;
  onCommit(r: EditResult): void;
  onPreview(r: EditResult | null, panelId?: string): void;
  onDone(): void;
  /** The page is drawing: the tools wait (said once). */
  waiting?: string;
  /** Below the tools: the fit words and the reading-order note. */
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

/** Breathing room's four steps, adult and kid. */
const breatheLabels = (kids: boolean): string[] => (kids ? ['None', 'A bit', 'More', 'Lots'] : ['None', 'A little', 'More', 'Most']);

/** The edge a panel has now (a slanted line beside it reads as Slant). */
export const edgeOf = (page: Page, panelId: string): CellEdge => page.composition?.edges?.[panelId] ?? 'straight';

const pct1 = (v: number) => Math.round(v * 1000) / 10;

export const FrameBar: React.FC<FrameBarProps> = ({
  doc,
  page,
  selectedId,
  selectedBox,
  kids,
  compose,
  pro,
  presentation,
  onCommit,
  onPreview,
  onDone,
  waiting,
  children,
  className,
  style
}) => {
  const words = layoutWords(kids);
  const [open, setOpen] = useState<'edge' | 'more' | null>(null);
  const headingId = useId();
  const opts = { compose };
  const panel = selectedId ? page.panels.find((p) => p.id === selectedId) : undefined;
  const tools = barToolsFor(kids).filter((t) => !t.needsPanel || panel);
  const more = moreItemsFor(kids).filter((m) => m !== 'edge' || panel);
  const shadowOn = !!page.composition?.shadow;
  const breathe = breatheLevelOf(page);
  const labels = breatheLabels(kids);

  const run = (id: LayoutToolId) => {
    if (id === 'edge' || id === 'more') {
      setOpen((o) => (o === id ? null : id));
      return;
    }
    if (!panel || waiting) return;
    setOpen(null);
    if (id === 'bigger') onCommit(biggerEdit(doc, page, panel.id, opts));
    else if (id === 'split') onCommit(splitEdit(doc, page, panel.id, opts));
    else if (id === 'join') onCommit(joinEdit(doc, page, panel.id, opts));
  };

  const edges = panel ? (
    <Segmented<CellEdge>
      label={kids ? `Edges of picture ${panel.n}` : `Edge of panel ${panel.n}`}
      size="sm"
      fullWidth
      disabled={!!waiting}
      value={edgeOf(page, panel.id)}
      onChange={(e) => onCommit(edgeEdit(doc, page, panel.id, e, opts))}
      options={CELL_EDGES.map((e) => ({ value: e, label: edgeWord(e, kids) }))}
    />
  ) : null;

  const numbers = pro && panel && selectedBox && (
    <fieldset className="m-0 mt-2 min-w-0 border-0 p-0" data-testid="layout-numbers">
      <legend className={cn('mb-1 p-0', OVERLINE)}>{words.numbers}</legend>
      <div className="grid grid-cols-2 gap-1.5">
        {(['x', 'y', 'w', 'h'] as const).map((k) => {
          const to = (v: number): Box => ({ ...selectedBox, [k]: v / 100 });
          const edit = (v: number) => handEdit(doc, page, (d, p) => moveFrameEdit(d, p, panel.id, to(v)), opts);
          return (
            <ScrubField
              key={k}
              label={k.toUpperCase()}
              unit="%"
              min={0}
              max={100}
              step={0.5}
              value={pct1(selectedBox[k])}
              disabled={!!waiting}
              onChange={(v) => {
                const r = edit(v);
                onPreview(r.ok ? r : null, panel.id);
              }}
              onCommit={(v) => {
                onPreview(null);
                onCommit(edit(v));
              }}
            />
          );
        })}
      </div>
    </fieldset>
  );

  const shell =
    presentation === 'dock'
      ? // Its host caps it (PageEditor: dockMaxHeight; a docked popover: 40 % of the stage); the tools scroll inside.
        'min-h-0 overflow-y-auto overscroll-contain border-t border-[var(--ds-hairline)] bg-[var(--ds-raised)] px-3 pb-2 pt-2'
      : presentation === 'rail'
        ? 'h-full overflow-y-auto overscroll-contain border-l border-[var(--ds-hairline)] bg-[var(--ds-raised)] p-3'
        : cn('pointer-events-auto max-h-full w-[288px] max-w-[calc(100%-16px)] overflow-y-auto overscroll-contain p-3', OVERLAY);

  return (
    <section
      aria-labelledby={headingId}
      data-testid="layout-bar"
      data-presentation={presentation}
      data-kids={kids || undefined}
      className={cn('min-w-0 text-[var(--ds-ink)]', shell, className)}
      style={style}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(null);
        }
      }}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <h2 id={headingId} className={cn('m-0 min-w-0 truncate', OVERLINE)}>
          {panel ? (kids ? `Picture ${panel.n}` : `Panel ${panel.n}`) : words.bar}
        </h2>
        <GhostButton size="sm" className="shrink-0 coarse:min-h-11" data-testid="layout-done" onClick={onDone}>
          {words.done}
        </GhostButton>
      </div>
      {!panel && <p className={cn('m-0 mt-1 text-[12px] leading-snug', MUTED)}>{words.pick}</p>}
      {waiting && (
        <p className={cn('m-0 mt-1 text-[12px] leading-snug', MUTED)} data-testid="layout-waiting">
          {waiting}
        </p>
      )}

      <div role="group" aria-label={words.bar} className={cn('mt-2 flex min-w-0 flex-wrap gap-1.5', presentation === 'dock' && 'flex-nowrap overflow-x-auto')}>
        {tools.map((t) => {
          const disclosure = t.id === 'edge' || t.id === 'more';
          return (
            <GhostButton
              key={t.id}
              size="sm"
              data-tool={t.id}
              className={cn('shrink-0 coarse:min-h-11', kids && 'min-h-14 px-4 text-[15px]', disclosure && open === t.id && 'bg-[var(--ds-hover)]')}
              aria-expanded={disclosure ? open === t.id : undefined}
              disabled={!disclosure && !!waiting}
              onClick={() => run(t.id)}
            >
              {kids ? t.kids : t.label}
            </GhostButton>
          );
        })}
      </div>

      {open === 'edge' && edges && (
        <div className="mt-2 min-w-0" data-testid="layout-edges">
          {edges}
        </div>
      )}

      {open === 'more' && (
        <div className="mt-2 flex min-w-0 flex-col gap-2" data-testid="layout-more">
          {more.map((m) => {
            if (m === 'edge')
              return (
                <div key={m} className="min-w-0">
                  <p className={cn('m-0 mb-1', OVERLINE)}>{words.edges}</p>
                  {edges}
                </div>
              );
            if (m === 'shadow')
              return (
                <GhostButton
                  key={m}
                  size="sm"
                  data-testid="layout-shadow"
                  aria-pressed={shadowOn}
                  disabled={!!waiting}
                  className={cn('justify-start coarse:min-h-11', kids && 'min-h-14', shadowOn && 'bg-[var(--ds-hover)]')}
                  onClick={() => onCommit(shadowEdit(doc, page, !shadowOn, opts))}
                >
                  {/* One word; aria-pressed (and the pressed fill) says whether it is on. */}
                  {words.shadow}
                </GhostButton>
              );
            if (m === 'breathe')
              return (
                <div key={m} className="min-w-0">
                  <p className={cn('m-0 mb-1', OVERLINE)}>{words.breathe}</p>
                  <Segmented<string>
                    label={words.breathe}
                    size="sm"
                    fullWidth
                    disabled={!!waiting}
                    value={String(breathe)}
                    onChange={(v) => onCommit(breatheEdit(doc, page, Number(v), opts))}
                    options={BREATHE_LEVELS.map((_, i) => ({ value: String(i), label: labels[i] ?? String(i) }))}
                  />
                </div>
              );
            return (
              <GhostButton
                key={m}
                size="sm"
                data-testid="layout-mirror"
                disabled={!!waiting}
                className={cn('justify-start coarse:min-h-11', kids && 'min-h-14')}
                onClick={() => onCommit(mirrorEdit(doc, page, opts))}
              >
                {words.mirror}
              </GhostButton>
            );
          })}
        </div>
      )}

      {numbers}
      {children && <div className="mt-2 min-w-0 border-t border-[var(--ds-hairline)] pt-2">{children}</div>}
    </section>
  );
};

export default FrameBar;
