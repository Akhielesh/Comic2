// The Panel sheet's People tab (VIS-1; docs/features/direct.md): the panel's cast as chips, Add someone and Not in
// this panel; for the chosen person their Face (12), Pose (16), where they look, where they stand on a 3 × 3 mini
// stage (arrow keys move them) and what they hold. A contradiction lintDirections finds in this panel shows as one
// quiet line with its free fix where one exists. The big-picture variant ("Faces") keeps the faces only.

import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ImageUp, PenLine, PersonStanding, UserMinus, UserPlus } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { castKindOf, type PanelCastDirection } from '../../../../shared/comic/doc';
import { drawnCastIds, lintDirections } from '../../../../shared/comic/directions';
import { FACES, GAZES, POSES, STAGE_COLS, STAGE_ROWS, faceIdOfWords, gazeIdOfWords, poseIdOfWords, stageLabel, type FaceId, type GazeId, type PoseId } from '../../../../shared/comic/direct/vocab';
import { FOCUS_RING, MUTED, RADIUS_CONTROL } from '../../../chat/studioDesign';
import { FaceGlyph, PoseGlyph } from '../../library/procedural/DirectGlyphs';
import { GhostButton } from '../../board/ui';
import { ChipRadios, NowBadge, QuietLine, SectionHeading, TileArt, TileGrid, type TabProps } from './tiles';
import type { Box, Page, Panel, PoseGuide } from '../../../../shared/comic/doc';
import { drawGuidesOn } from '../../../../shared/comic/capabilities';
import { panelEditBounds } from '../../../../shared/comic/panelEdit';
import { framesShown } from '../../../../shared/comic/editor/scene';
import { DRAWINGS_OFF, pageArtAspect } from '../../../../shared/comic/direct/pins';
import { packFigure, poseShapes, startFigure, unpackFigure, type Figure } from '../../../../shared/comic/direct/pose/skeleton';
import { announce } from '../../../ds/announce';
import { useFormFactor } from '../../mobile/useFormFactor';
import { scheduleRefresh, xhrTransport, type UploadTransport } from '../../refs/useRefUpload';
import type { StudioController } from '../../types';
import { poseRefusalWords } from './sketchRefusals';

const PoseSheetLazy = React.lazy(() => import('./PoseSheet'));
const SketchPadLazy = React.lazy(() => import('./SketchPad'));

type Pos = NonNullable<PanelCastDirection['pos']>;
type Depth = NonNullable<PanelCastDirection['depth']>;
/** A Looking chip: Anywhere, a direction, or another person in the panel. */
type LookValue = GazeId | 'auto' | `at:${string}`;
/** How many people "Add someone" lists before "N more". */
const ADD_SHOWN = 8;

const PRESSED = 'aria-pressed:border-[var(--ds-ink)] aria-pressed:ring-1 aria-pressed:ring-[var(--ds-ink)] aria-checked:border-[var(--ds-ink)] aria-checked:ring-1 aria-checked:ring-[var(--ds-ink)]';

/** VIS-4: where a panel sits on its page (page fractions): its checked box on a drawn page, else the planned frame. */
export const panelBoxOn = (doc: Parameters<typeof framesShown>[0], page: Page, panel: Panel): Box | undefined => {
  if (page.render.asset?.path) {
    const b = panelEditBounds(page, panel.n);
    if (b.ok) return b.box;
  }
  try {
    return framesShown(doc, page).boxes[page.panels.findIndex((p) => p.id === panel.id)];
  } catch {
    return undefined;
  }
};

/** A saved figure, small (the People tab's thumbnail of the pose). */
export const FigureThumb: React.FC<{ guide: PoseGuide; size?: number }> = ({ guide, size = 36 }) => {
  const figure = unpackFigure(guide);
  if (!figure) return null;
  const s = poseShapes(figure, { x: 0, y: 0, w: size, h: size });
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden className="shrink-0 rounded-[var(--ds-radius-sm)] border border-[var(--ds-hairline)] bg-[var(--ds-surface)] text-[var(--ds-ink)]" data-testid="pose-thumb">
      <g fill="none" stroke="currentColor" strokeWidth={Math.max(1.2, s.stroke * 0.8)} strokeLinecap="round">
        {s.lines.map(([x1, y1, x2, y2], i) => (
          <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />
        ))}
        <circle cx={s.head.cx} cy={s.head.cy} r={s.head.r} />
      </g>
    </svg>
  );
};

export const PeopleTab: React.FC<TabProps & { studio?: StudioController; transport?: UploadTransport }> = ({ doc, page, panel, profile, kid, readOnly, apply, studio, transport = xhrTransport }) => {
  const people = panel.castIds.map((id) => doc.cast.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c);
  const [who, setWho] = useState<string | null>(people[0]?.id ?? null);
  useEffect(() => {
    if (!who || !panel.castIds.includes(who)) setWho(panel.castIds.find((id) => doc.cast.some((c) => c.id === id)) ?? null);
  }, [panel.castIds, who, doc.cast]);
  const person = who ? doc.cast.find((c) => c.id === who) : undefined;
  const one: PanelCastDirection = (who && panel.direction?.cast?.[who]) || {};
  const others = doc.cast.filter((c) => !panel.castIds.includes(c.id));
  const [allOthers, setAllOthers] = useState(false);
  const drawn = useMemo(() => new Set(drawnCastIds(doc, panel)), [doc, panel]);
  const objects = doc.cast.filter((c) => castKindOf(c) === 'object');
  const issue = lintDirections(doc, page).find((i) => i.panelId === panel.id && i.kind !== 'lens_shot');

  const faceNow = faceIdOfWords(one.expression);
  const faceValue: FaceId | 'auto' | null = faceNow ?? (one.expression ? null : 'auto');
  const poseNow = one.poseGuide ? undefined : poseIdOfWords(one.pose);
  const poseValue: PoseId | 'auto' | null = poseNow ?? (one.pose || one.poseGuide ? null : 'auto');
  // VIS-4: the pose figure, a pose sketch and a pose picture (the last two where COMIC_DRAW_GUIDES is on).
  const ff = useFormFactor();
  const [posing, setPosing] = useState(false);
  const [sketching, setSketching] = useState(false);
  const [pictureBusy, setPictureBusy] = useState(false);
  const [poseNote, setPoseNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadAbort = useRef<AbortController | null>(null);
  useEffect(() => () => uploadAbort.current?.abort(), []);
  useEffect(() => setPoseNote(null), [who, panel.id]);
  const guidesOn = !kid && drawGuidesOn(studio?.caps);
  /** A pose drawing goes with a redraw only while guide pictures are on for the account (the server's own rule). */
  const drawingsGo = drawGuidesOn(studio?.caps);
  const box = useMemo(() => panelBoxOn(doc, page, panel), [doc, page, panel]);
  const drawnUrl = studio && page.render.asset?.path ? studio.urlFor(page.render.asset, { width: 1024 }) : undefined;
  const art = drawnUrl && box ? { url: drawnUrl, box, pageAspect: pageArtAspect(page) } : undefined;
  const startPose: Figure | null = person ? startFigure(one.poseGuide, poseNow) : null;
  const usePose = (figure: Figure) => {
    if (!person) return;
    setPosing(false);
    apply({ kind: 'figure', castId: person.id, guide: packFigure(figure) });
  };
  const onPicture = async (file: File | undefined) => {
    if (!file || !person || !studio?.doc) return;
    setPictureBusy(true);
    setPoseNote(null);
    const ac = new AbortController();
    uploadAbort.current = ac;
    try {
      const res = await transport({ projectId: studio.doc.id, blob: file, params: { to: { kind: 'page', id: page.id }, pose: { panelId: panel.id, castId: person.id }, name: file.name }, onProgress: () => undefined, signal: ac.signal });
      if (res?.ops?.length) scheduleRefresh(studio);
      announce(`${person.name}’s pose picture added. It replaces the figure.`);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      // Said once, by the note's own alert role.
      setPoseNote(poseRefusalWords(err));
    } finally {
      if (uploadAbort.current === ac) setPictureBusy(false);
    }
  };
  const gazeNow = gazeIdOfWords(one.gaze);
  const lookAt = one.gaze && !gazeNow ? doc.cast.find((c) => c.name?.trim() && c.name.trim().toUpperCase() === one.gaze?.trim().toUpperCase())?.id : undefined;

  const poseWays = person ? (
    <div className="mt-2 min-w-0" data-testid="direct-pose-ways">
      {one.poseGuide && (
        <div className="mb-1.5 flex min-w-0 items-center gap-2" data-testid="direct-pose-now">
          {one.poseGuide.j ? <FigureThumb guide={one.poseGuide} /> : <PenLine className="h-4 w-4 shrink-0 text-[var(--ds-muted)]" aria-hidden />}
          <p className="m-0 min-w-0 flex-1 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-testid="direct-pose-now-line">
            {one.poseGuide.j
              ? `The figure: ${one.pose ?? ''}`
              : drawingsGo
                ? `From ${person.name}’s pose drawing`
                : `${person.name}’s pose drawing waits: ${DRAWINGS_OFF}. Pose the figure and its words go with the redraw.`}
          </p>
        </div>
      )}
      <div role="group" aria-label={`Show how ${person.name} stands`} className="flex min-w-0 flex-wrap gap-1.5">
        <GhostButton size={kid ? 'md' : 'sm'} className={kid ? 'min-h-[56px]' : 'coarse:min-h-11'} disabled={readOnly} onClick={() => setPosing(true)} data-testid="direct-pose-figure">
          <PersonStanding className="h-3.5 w-3.5 shrink-0" aria-hidden /> {one.poseGuide?.j ? 'Change the figure' : 'Pose the figure'}
        </GhostButton>
        {guidesOn && (
          <>
            <GhostButton size="sm" className="coarse:min-h-11" disabled={readOnly || !box} onClick={() => setSketching(true)} data-testid="direct-pose-sketch">
              <PenLine className="h-3.5 w-3.5 shrink-0" aria-hidden /> Sketch a pose
            </GhostButton>
            <GhostButton size="sm" className="coarse:min-h-11" disabled={readOnly} busy={pictureBusy} onClick={() => fileRef.current?.click()} data-testid="direct-pose-picture">
              <ImageUp className="h-3.5 w-3.5 shrink-0" aria-hidden /> Pose from a picture
            </GhostButton>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              data-testid="direct-pose-file"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                void onPicture(file);
              }}
            />
          </>
        )}
        {one.poseGuide && (
          <GhostButton size="sm" className="coarse:min-h-11" disabled={readOnly} onClick={() => apply({ kind: 'figure', castId: person.id, guide: null })} data-testid="direct-pose-clear">
            Clear the pose
          </GhostButton>
        )}
      </div>
      {guidesOn && <QuietLine>A drawing or a figurine photo shows the pose. Never a photo of a real person.</QuietLine>}
      {poseNote && (
        <p role="alert" className="m-0 mt-1.5 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-testid="direct-pose-note">
          {poseNote}
        </p>
      )}
      {posing && startPose && (
        <Suspense fallback={null}>
          <PoseSheetLazy
            name={person.name}
            panelN={panel.n}
            start={startPose}
            {...(art ? { art } : {})}
            kids={kid}
            coarse={ff.coarse}
            phone={ff.widthClass === 'compact' || ff.heightClass === 'compact'}
            onUse={usePose}
            onClose={() => setPosing(false)}
          />
        </Suspense>
      )}
      {sketching && studio && box && (
        <Suspense fallback={null}>
          <SketchPadLazy
            studio={studio}
            page={page}
            pose={{ panelId: panel.id, castId: person.id, name: person.name, box }}
            {...(drawnUrl ? { imageUrl: drawnUrl } : {})}
            phone={ff.widthClass === 'compact' || ff.heightClass === 'compact'}
            transport={transport}
            onClose={() => setSketching(false)}
          />
        </Suspense>
      )}
    </div>
  ) : null;

  return (
    <div data-testid="direct-people">
      {!people.length ? (
        <QuietLine className="mt-0">Nobody is in this panel yet.</QuietLine>
      ) : (
        <div role="group" aria-label={`People in panel ${panel.n}`} className="flex min-w-0 flex-wrap gap-1.5">
          {people.map((c) => (
            <GhostButton key={c.id} size="sm" aria-pressed={who === c.id} onClick={() => setWho(c.id)} className={PRESSED}>
              <span className="max-w-[12rem] truncate">{c.name}</span>
              {!drawn.has(c.id) && <span className={cn('font-normal', MUTED)}>· not drawn</span>}
            </GhostButton>
          ))}
        </div>
      )}
      {!kid && others.length > 0 && (
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="Add someone">
          <span className={cn('text-[12px]', MUTED)}>Add someone:</span>
          {(allOthers ? others : others.slice(0, ADD_SHOWN)).map((c) => (
            <GhostButton key={c.id} size="xs" disabled={readOnly} onClick={() => apply({ kind: 'cast', castId: c.id, present: true })} aria-label={`Add ${c.name} to panel ${panel.n}`}>
              <UserPlus className="h-3 w-3 shrink-0" aria-hidden /> <span className="max-w-[9rem] truncate">{c.name}</span>
            </GhostButton>
          ))}
          {others.length > ADD_SHOWN && (
            <GhostButton size="xs" aria-expanded={allOthers} onClick={() => setAllOthers((v) => !v)} data-testid="direct-add-more">
              {allOthers ? 'Fewer' : `${others.length - ADD_SHOWN} more`}
            </GhostButton>
          )}
        </div>
      )}
      {person && (
        <>
          <SectionHeading>{kid ? `${person.name}’s face` : `Face · ${person.name}`}</SectionHeading>
          <TileGrid
            label={`${person.name}'s face`}
            testId="direct-faces"
            profile={profile}
            value={faceValue}
            onChange={(face) => apply({ kind: 'face', castId: person.id, face: face === 'auto' ? null : face })}
            options={[
              { value: 'auto' as const, label: 'Auto', art: <TileArt><FaceGlyph face="auto" /></TileArt>, disabled: readOnly },
              ...FACES.map((f) => ({ value: f.id, label: kid ? f.kid : f.label, art: <TileArt><FaceGlyph face={f.id} /></TileArt>, ...(f.id === faceNow ? { badge: <NowBadge /> } : {}), disabled: readOnly }))
            ]}
          />
          {faceValue === null && <QuietLine>Now: {one.expression}</QuietLine>}
          {kid && (
            <>
              <SectionHeading>{`${person.name}’s pose`}</SectionHeading>
              {poseWays}
            </>
          )}
          {!kid && (
            <>
              <SectionHeading>Pose</SectionHeading>
              <TileGrid
                label={`${person.name}'s pose`}
                testId="direct-poses"
                profile={profile}
                value={poseValue}
                onChange={(pose) => apply({ kind: 'pose', castId: person.id, pose: pose === 'auto' ? null : pose })}
                options={[
                  { value: 'auto' as const, label: 'Auto', art: <TileArt><PoseGlyph pose="auto" /></TileArt>, disabled: readOnly },
                  ...POSES.map((p) => ({ value: p.id, label: p.label, art: <TileArt><PoseGlyph pose={p.id} /></TileArt>, ...(p.id === poseNow ? { badge: <NowBadge /> } : {}), disabled: readOnly }))
                ]}
              />
              {poseValue === null && !one.poseGuide && <QuietLine>Now: {one.pose}</QuietLine>}
              {poseWays}
              <SectionHeading>Looking</SectionHeading>
              <ChipRadios<LookValue>
                label={`Where ${person.name} looks`}
                testId="direct-gazes"
                value={!one.gaze ? 'auto' : gazeNow ?? (lookAt ? `at:${lookAt}` : null)}
                onChange={(v) =>
                  apply(v.startsWith('at:') ? { kind: 'gaze', castId: person.id, gaze: 'cast', at: v.slice(3) } : { kind: 'gaze', castId: person.id, gaze: v === 'auto' ? null : (v as GazeId) })
                }
                options={[
                  { value: 'auto' as const, label: 'Anywhere', disabled: readOnly },
                  ...GAZES.map((g) => ({ value: g.id, label: g.label, disabled: readOnly })),
                  ...people.filter((c) => c.id !== person.id).map((c) => ({ value: `at:${c.id}` as const, label: `At ${c.name}`, disabled: readOnly }))
                ]}
              />
              {profile.stage && (
                <>
                  <SectionHeading>Where</SectionHeading>
                  <Stage name={person.name} pos={one.pos} depth={one.depth} disabled={readOnly} onPick={(spot) => apply({ kind: 'where', castId: person.id, spot })} />
                </>
              )}
              {objects.length > 0 && (
                <>
                  <SectionHeading>Holding</SectionHeading>
                  <div role="group" aria-label={`What ${person.name} holds`} className="flex min-w-0 flex-wrap gap-1.5">
                    <GhostButton size="sm" aria-pressed={!one.holding?.length} disabled={readOnly} className={PRESSED} onClick={() => one.holding?.length && apply({ kind: 'holding', castId: person.id, items: [] })}>
                      Nothing
                    </GhostButton>
                    {objects.map((o) => {
                      const on = !!one.holding?.some((h) => h.toLowerCase() === (o.name ?? '').toLowerCase());
                      const items = on ? (one.holding ?? []).filter((h) => h.toLowerCase() !== (o.name ?? '').toLowerCase()) : [...(one.holding ?? []), o.name];
                      return (
                        <GhostButton key={o.id} size="sm" aria-pressed={on} disabled={readOnly} className={PRESSED} onClick={() => apply({ kind: 'holding', castId: person.id, items })}>
                          <span className="max-w-[10rem] truncate">{o.name}</span>
                        </GhostButton>
                      );
                    })}
                  </div>
                </>
              )}
              <div className="mt-3">
                <GhostButton size="xs" disabled={readOnly} onClick={() => apply({ kind: 'cast', castId: person.id, present: false })} data-testid="direct-remove-person">
                  <UserMinus className="h-3 w-3 shrink-0" aria-hidden /> {person.name} isn’t in this panel
                </GhostButton>
              </div>
            </>
          )}
        </>
      )}
      {issue && !kid && (
        <p className={cn('m-0 mt-3 flex min-w-0 flex-wrap items-center gap-1.5 text-[12px] leading-snug', MUTED)} data-testid="direct-lint">
          <span className="min-w-0 [overflow-wrap:anywhere]">{issue.text}</span>
          {issue.kind === 'same_spot' && issue.castId && (
            <GhostButton size="xs" disabled={readOnly} onClick={() => apply({ kind: 'where', castId: issue.castId!, spot: null })}>
              Let {doc.cast.find((c) => c.id === issue.castId)?.name ?? 'them'} stand anywhere · free
            </GhostButton>
          )}
          {issue.kind === 'cast_not_drawn' && issue.castId && panel.castIds.includes(issue.castId) === false && (
            <GhostButton size="xs" disabled={readOnly} onClick={() => apply({ kind: 'cast', castId: issue.castId!, present: true })}>
              Add {doc.cast.find((c) => c.id === issue.castId)?.name ?? 'them'} · free
            </GhostButton>
          )}
        </p>
      )}
    </div>
  );
};

/** The 3 × 3 mini stage: a radiogroup (back → front rows, left → right columns as drawn); arrows move the person. */
const Stage: React.FC<{ name: string; pos?: Pos; depth?: Depth; disabled: boolean; onPick: (spot: { pos: Pos; depth: Depth } | null) => void }> = ({ name, pos, depth, disabled, onPick }) => {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const cells = STAGE_ROWS.flatMap((r) => STAGE_COLS.map((c) => ({ pos: c.pos, depth: r.depth })));
  const at = cells.findIndex((c) => c.pos === pos && c.depth === depth);
  const stop = at >= 0 ? at : 4;
  const move = (e: React.KeyboardEvent, i: number) => {
    const row = Math.floor(i / 3);
    const col = i % 3;
    const to =
      e.key === 'ArrowLeft' ? (col > 0 ? i - 1 : null) : e.key === 'ArrowRight' ? (col < 2 ? i + 1 : null) : e.key === 'ArrowUp' ? (row > 0 ? i - 3 : null) : e.key === 'ArrowDown' ? (row < 2 ? i + 3 : null) : undefined;
    if (to === undefined) return;
    e.preventDefault();
    if (to === null) return;
    refs.current[to]?.focus();
    onPick(cells[to]);
  };
  return (
    <div className="flex min-w-0 flex-wrap items-start gap-2">
      <div role="radiogroup" aria-label={`Where ${name} stands`} dir="ltr" className="grid w-[9.5rem] grid-cols-3 gap-1">
        {cells.map((c, i) => {
          const on = i === at;
          return (
            <button
              key={`${c.pos}-${c.depth}`}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={stageLabel(c.pos, c.depth)}
              tabIndex={i === stop ? 0 : -1}
              disabled={disabled}
              onClick={() => !on && onPick(c)}
              onKeyDown={(e) => move(e, i)}
              className={cn(
                'grid h-11 place-items-center border border-[var(--ds-hairline)] bg-[var(--ds-surface)] hover:bg-[var(--ds-hover)] disabled:opacity-45',
                RADIUS_CONTROL,
                'aria-checked:border-[var(--ds-ink)] aria-checked:ring-1 aria-checked:ring-[var(--ds-ink)]',
                FOCUS_RING
              )}
            >
              {on && <span aria-hidden className="h-3 w-3 rounded-full bg-[var(--ds-ink)]" />}
            </button>
          );
        })}
      </div>
      <div className="min-w-0 flex-1">
        <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>{at >= 0 ? `${name}: ${stageLabel(cells[at].pos, cells[at].depth)}.` : `${name} can stand anywhere.`} The back row is far away, the front row close.</p>
        {at >= 0 && (
          <GhostButton size="xs" className="mt-1.5" disabled={disabled} onClick={() => onPick(null)}>
            Anywhere
          </GhostButton>
        )}
      </div>
    </div>
  );
};

export default PeopleTab;
