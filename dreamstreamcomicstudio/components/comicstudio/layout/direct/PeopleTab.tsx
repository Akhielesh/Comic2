// The Panel sheet's People tab (VIS-1; docs/features/direct.md): the panel's cast as chips, Add someone and Not in
// this panel; for the chosen person their Face (12), Pose (16), where they look, where they stand on a 3 × 3 mini
// stage (arrow keys move them) and what they hold. A contradiction lintDirections finds in this panel shows as one
// quiet line with its free fix where one exists. The big-picture variant ("Faces") keeps the faces only.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { UserMinus, UserPlus } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { castKindOf, type PanelCastDirection } from '../../../../shared/comic/doc';
import { drawnCastIds, lintDirections } from '../../../../shared/comic/directions';
import { FACES, GAZES, POSES, STAGE_COLS, STAGE_ROWS, faceIdOfWords, gazeIdOfWords, poseIdOfWords, stageLabel, type FaceId, type GazeId, type PoseId } from '../../../../shared/comic/direct/vocab';
import { FOCUS_RING, MUTED, RADIUS_CONTROL } from '../../../chat/studioDesign';
import { FaceGlyph, PoseGlyph } from '../../library/procedural/DirectGlyphs';
import { GhostButton } from '../../board/ui';
import { ChipRadios, NowBadge, QuietLine, SectionHeading, TileArt, TileGrid, type TabProps } from './tiles';

type Pos = NonNullable<PanelCastDirection['pos']>;
type Depth = NonNullable<PanelCastDirection['depth']>;
/** A Looking chip: Anywhere, a direction, or another person in the panel. */
type LookValue = GazeId | 'auto' | `at:${string}`;
/** How many people "Add someone" lists before "N more". */
const ADD_SHOWN = 8;

const PRESSED = 'aria-pressed:border-[var(--ds-ink)] aria-pressed:ring-1 aria-pressed:ring-[var(--ds-ink)] aria-checked:border-[var(--ds-ink)] aria-checked:ring-1 aria-checked:ring-[var(--ds-ink)]';

export const PeopleTab: React.FC<TabProps> = ({ doc, page, panel, profile, kid, readOnly, apply }) => {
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
  const poseNow = poseIdOfWords(one.pose);
  const poseValue: PoseId | 'auto' | null = poseNow ?? (one.pose ? null : 'auto');
  const gazeNow = gazeIdOfWords(one.gaze);
  const lookAt = one.gaze && !gazeNow ? doc.cast.find((c) => c.name?.trim() && c.name.trim().toUpperCase() === one.gaze?.trim().toUpperCase())?.id : undefined;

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
              {poseValue === null && <QuietLine>Now: {one.pose}</QuietLine>}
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
