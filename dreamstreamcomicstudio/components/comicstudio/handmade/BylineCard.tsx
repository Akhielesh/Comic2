// The artist's name on a handmade book's cover (Cast & look, and the share sheet): "The name at the bottom of the cover
// is the artist's. Shared copies hide it." The switch is on by default; the preview shows the shared copy (the server's
// masked cover once it is made for the box as it is, the same paper drawn live over the cover until then and while the
// box moves). The box can be adjusted in place (corner handles, arrows move it, Shift + arrows resize it), or drawn
// when the reading found none ("Draw a box over the name"); "There's no name" turns the switch off. Every change is a
// free doc op (handmade_share), and the masked copy is made right after it (handmade_mask, free, software only).
// Ink controls only; the state is a word and an icon; the paper's own colours sit inside ART_SCOPE, nowhere near a price.

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, LoaderCircle, PenLine, ScanLine } from 'lucide-react';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { Box1000, PaperSpec } from '../../../shared/comic/handmade/types';
import { Button } from '../../ds/Button';
import { Switch } from '../../ds/Switch';
import { ART_SCOPE, MUTED, OVERLINE, RADIUS_CONTROL, SECTION_CARD, TONE_TEXT } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { StudioController } from '../types';
import { BoxEditor } from './BoxEditor';
import { actOutcomeOf } from '../useStudio';
import { bylineViewOf, DEFAULT_BYLINE_BOX, previewPatchOf, previewRulesOf, type BylineView } from './bylineModel';

type UrlFor = (path: string | undefined, width?: number) => string | undefined;

/** The by-line's actions on the bench or the share sheet: the switch and the box, then the masked copy (all free). */
export function useByline(studio: StudioController) {
  const view = useMemo(() => (studio.doc ? bylineViewOf(studio.doc) : null), [studio.doc]);
  const [problem, setProblem] = useState<string | null>(null);
  const mask = useCallback(async () => {
    const out = actOutcomeOf(await studio.act({ type: 'handmade_mask' }));
    if (out && !out.ok && !out.aborted && !out.skipped) setProblem(out.error || 'Couldn’t hide the name just now. Try again in a moment.');
  }, [studio]);
  const setHide = useCallback(
    async (hide: boolean) => {
      setProblem(null);
      await studio.patch([{ op: 'handmade_share', patch: { hideByline: hide } }], { label: hide ? 'hide the artist’s name on shared copies' : 'show the artist’s name on shared copies' });
      if (hide) await mask();
    },
    [studio, mask]
  );
  const setBox = useCallback(
    async (box: Box1000 | null) => {
      setProblem(null);
      await studio.patch([{ op: 'handmade_share', patch: { box, ...(box ? { hideByline: true } : {}) } }], { label: box ? 'box the artist’s name' : 'use the box found on the cover' });
      await mask();
    },
    [studio, mask]
  );
  // A masked copy still to be made when the card is shown (the one made after the reading did not land): asked for once
  // for this cover and box while the card is open (a view, never a timer).
  const asked = useRef(new Set<string>());
  const wanted = view?.state === 'pending' && view.box ? `${view.coverPath}|${view.box.join(',')}` : null;
  useEffect(() => {
    if (!wanted || asked.current.has(wanted)) return;
    asked.current.add(wanted);
    void mask();
  }, [wanted, mask]);
  return { view, setHide, setBox, problem };
}

/** The live paper over the cover: the base tone, the ruled lines and the margin, in the page's own coordinates. */
function PaperPatch({ box, paper }: { box: Box1000; paper?: PaperSpec }) {
  const patch = previewPatchOf(box);
  const rules = previewRulesOf(paper, patch);
  const base = paper?.base ?? '#f5f3ec';
  const ruleW = Math.max(1.5, (paper?.rule?.width ?? 0.002) * 1000);
  const margin = paper?.margin && paper.margin.x * 1000 >= patch.x && paper.margin.x * 1000 <= patch.x + patch.w ? paper.margin : undefined;
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 1000 1000" preserveAspectRatio="none">
      <rect x={patch.x} y={patch.y} width={patch.w} height={patch.h} fill={base} />
      {paper?.rule && rules.map((y) => <line key={y} x1={patch.x} x2={patch.x + patch.w} y1={y} y2={y} stroke={paper.rule!.color} strokeWidth={ruleW} />)}
      {margin && <line x1={margin.x * 1000} x2={margin.x * 1000} y1={patch.y} y2={patch.y + patch.h} stroke={margin.color} strokeWidth={ruleW} />}
    </svg>
  );
}

export interface MaskedCoverProps {
  view: BylineView;
  urlFor: UrlFor;
  /** Show the cover as it is with the paper drawn live (while the box moves, or until the server's copy is made). */
  live?: boolean;
  /** The box being moved right now. */
  box?: Box1000;
  width?: number;
  className?: string;
  children?: React.ReactNode;
}

/** The cover as shared copies show it. */
export function MaskedCover({ view, urlFor, live, box, width = 480, className, children }: MaskedCoverProps) {
  const shownBox = box ?? view.box;
  const server = !live && view.hide && view.maskedPath ? urlFor(view.maskedPath, width) : undefined;
  const src = server ?? urlFor(view.coverPath, width);
  const paint = !server && view.hide && !!shownBox;
  return (
    <div className={cn(ART_SCOPE, 'relative w-full overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL, className)} style={{ aspectRatio: String(view.aspect) }}>
      {src && (
        <img
          src={src}
          alt={view.hide ? 'The cover as shared copies show it, with the artist’s name hidden' : 'The cover as shared copies show it'}
          className="absolute inset-0 size-full object-fill"
          draggable={false}
        />
      )}
      {paint && <PaperPatch box={shownBox!} paper={view.paper} />}
      {children}
    </div>
  );
}

const STATUS_ICON = { hidden: EyeOff, shown: Eye, needs: PenLine, working: LoaderCircle } as const;

/** The state in a word and an icon. */
export function BylineStatus({ view, id }: { view: BylineView; id?: string }) {
  const Icon = STATUS_ICON[view.tone];
  return (
    <p id={id} className="m-0 flex items-center gap-1.5 text-[13px] font-medium leading-5 text-[var(--ds-ink)]" role="status" aria-live="polite">
      <Icon aria-hidden className={cn('size-4 shrink-0', view.tone === 'hidden' ? TONE_TEXT.success : view.tone === 'needs' ? TONE_TEXT.warning : MUTED, view.tone === 'working' && 'motion-safe:animate-spin')} />
      {view.status}
    </p>
  );
}

export interface BylineEditorProps {
  view: BylineView;
  urlFor: UrlFor;
  coarse?: boolean;
  onDone(box: Box1000): void;
  onReset?(): void;
  onCancel(): void;
}

/** The cover large, with the box over the name to move and resize; the paper follows it live. */
export function BylineEditor({ view, urlFor, coarse, onDone, onReset, onCancel }: BylineEditorProps) {
  const [box, setBox] = useState<Box1000>(view.box ?? DEFAULT_BYLINE_BOX);
  const hint = useId();
  return (
    <div className="flex min-w-0 flex-col gap-3" role="group" aria-label="The box over the artist’s name" aria-describedby={hint}>
      <p id={hint} className={cn('m-0 text-[13px] leading-5', MUTED)}>
        Cover the whole name. Drag the box or its corners; arrows move it, Shift and arrows resize it.
      </p>
      <div className="mx-auto w-full max-w-sm">
        <MaskedCover view={{ ...view, hide: true }} urlFor={urlFor} live box={box} width={1080}>
          <BoxEditor box={box} label="The artist’s name" coarse={coarse} onChange={setBox} onCommit={setBox} autoFocus />
        </MaskedCover>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {onReset && (
          <Button variant="ghost" onClick={onReset}>
            <ScanLine aria-hidden />
            Use the found box
          </Button>
        )}
        <Button variant="outline" onClick={() => onDone(box)}>
          Done
        </Button>
      </div>
    </div>
  );
}

export interface BylineControlsProps {
  view: BylineView;
  urlFor: UrlFor;
  coarse?: boolean;
  problem?: string | null;
  onHide(hide: boolean): void;
  onBox(box: Box1000 | null): void;
  /** The share sheet's smaller preview. */
  compact?: boolean;
}

/** The sentence, the state, the switch, the preview and the box (the card's body; the share sheet shows it too). */
export function BylineControls({ view, urlFor, coarse, problem, onHide, onBox, compact }: BylineControlsProps) {
  const [editing, setEditing] = useState(false);
  const switchId = useId();
  const statusId = useId();
  if (editing) {
    return (
      <BylineEditor
        view={view}
        urlFor={urlFor}
        coarse={coarse}
        onCancel={() => setEditing(false)}
        onDone={(box) => {
          setEditing(false);
          onBox(box);
        }}
        {...(view.source === 'family' && view.foundBox
          ? {
              onReset: () => {
                setEditing(false);
                onBox(null);
              }
            }
          : {})}
      />
    );
  }
  return (
    <div className="flex min-w-0 gap-3">
      <div className={cn('shrink-0', compact ? 'w-20' : 'w-24')}>
        <MaskedCover view={view} urlFor={urlFor} width={480} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]">{view.sentence}</p>
        <BylineStatus view={view} id={statusId} />
        <label htmlFor={switchId} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-[13px] font-medium text-[var(--ds-ink)]">
          <span className="min-w-0">Hide the artist’s name on the cover</span>
          <Switch id={switchId} checked={view.hide} aria-describedby={statusId} onCheckedChange={onHide} />
        </label>
        {problem && (
          <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]" role="alert">
            {problem}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {view.box ? (
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              <PenLine aria-hidden />
              Adjust the box
            </Button>
          ) : (
            <>
              <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                <PenLine aria-hidden />
                Draw a box over the name
              </Button>
              {view.hide && (
                <Button size="sm" variant="ghost" onClick={() => onHide(false)}>
                  There’s no name
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export interface BylineCardProps {
  studio: StudioController;
  urlFor: UrlFor;
  coarse?: boolean;
}

/** Cast & look's by-line card. Absent when the comic's cover is not the child's own. */
export function BylineCard({ studio, urlFor, coarse }: BylineCardProps) {
  const { view, setHide, setBox, problem } = useByline(studio);
  if (!view) return null;
  return (
    <section className={cn(SECTION_CARD, 'flex min-w-0 flex-col gap-2 p-3')} aria-label="The artist’s name">
      <p className={OVERLINE}>The artist’s name</p>
      <BylineControls view={view} urlFor={urlFor} coarse={coarse} problem={problem} onHide={(h) => void setHide(h)} onBox={(b) => void setBox(b)} />
    </section>
  );
}

/** The doc's view, for callers that only read it (the share sheet's readiness line). */
export const bylineOf = (doc: Pick<ComicDoc, 'handmade' | 'cover'> | null | undefined): BylineView | null => (doc ? bylineViewOf(doc) : null);
