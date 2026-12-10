// The Panel sheet's Camera tab (VIS-1; docs/features/direct.md): Auto + nine shot pictures, a Closer ◀ ▶ Farther
// stepper, Auto + six angles, and (adults) the lens behind More. The panel's current shot and angle carry "Now"; the
// checked tile is the person's pick (Auto while the Director chooses). Each tap is one free edit.

import React, { useState } from 'react';
import { ChevronDown, ZoomIn, ZoomOut } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { SHOT_LENSES, lensFits, lintDirections } from '../../../../shared/comic/directions';
import { ANGLES, LENS_ENTRIES, SHOTS, angleIdOfValue, shotStep, type AngleId } from '../../../../shared/comic/direct/vocab';
import type { DirectionLens, ShotType } from '../../../../shared/comic/doc';
import { AngleGlyph, ShotGlyph } from '../../library/procedural/DirectGlyphs';
import { GhostButton } from '../../board/ui';
import { MUTED } from '../../../chat/studioDesign';
import { NowBadge, QuietLine, SectionHeading, TileArt, TileGrid, type TabProps } from './tiles';

export const CameraTab: React.FC<TabProps> = ({ doc, page, panel, profile, kid, readOnly, apply }) => {
  const [more, setMore] = useState(false);
  const shotValue: ShotType | 'auto' = panel.userSet?.camera ? panel.shot : 'auto';
  const shots = [
    { value: 'auto' as const, label: 'Auto', hint: 'The Director chooses the camera', art: <TileArt><ShotGlyph shot="auto" /></TileArt>, disabled: readOnly },
    ...SHOTS.map((s) => ({
      value: s.id,
      label: kid ? s.kid : s.label,
      hint: s.words,
      art: <TileArt><ShotGlyph shot={s.id} /></TileArt>,
      ...(s.id === panel.shot ? { badge: <NowBadge /> } : {}),
      disabled: readOnly
    }))
  ];
  const nowAngle = angleIdOfValue(panel.angle);
  const angleValue: AngleId | 'auto' | null = nowAngle ?? (panel.angle?.trim() ? null : 'auto');
  const angles = [
    { value: 'auto' as const, label: kid ? 'Eye level' : 'Auto', hint: 'No special angle', art: <TileArt><AngleGlyph angle="auto" /></TileArt>, disabled: readOnly },
    ...ANGLES.map((a) => ({
      value: a.id,
      label: kid ? a.kid : a.label,
      art: <TileArt><AngleGlyph angle={a.id} /></TileArt>,
      ...(a.id === nowAngle ? { badge: <NowBadge /> } : {}),
      disabled: readOnly
    }))
  ].filter((a) => !(kid && a.value === 'eye'));
  const closer = shotStep(panel.shot, 1);
  const farther = shotStep(panel.shot, -1);
  const lenses = [...SHOT_LENSES[panel.shot]];
  const lens = panel.direction?.lens;
  if (lens && !lenses.includes(lens)) lenses.push(lens);
  const lensIssue = lintDirections(doc, page).find((i) => i.panelId === panel.id && i.kind === 'lens_shot');
  const stepLabel = (dir: 'closer' | 'farther', to: ShotType | null) => (to ? `${dir === 'closer' ? 'Closer' : 'Farther'}: ${SHOTS.find((s) => s.id === to)?.label ?? to}` : dir === 'closer' ? 'As close as it goes' : 'As far as it goes');

  return (
    <div data-testid="direct-camera">
      <SectionHeading>{kid ? 'How close' : 'Shot'}</SectionHeading>
      <TileGrid label="Shot" options={shots} value={shotValue} onChange={(shot) => apply({ kind: 'shot', shot })} profile={profile} testId="direct-shots" />
      <div role="group" aria-label="Closer or farther" className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
        <GhostButton size="sm" disabled={readOnly || !farther} aria-label={stepLabel('farther', farther)} onClick={() => farther && apply({ kind: 'shot', shot: farther })} className="coarse:min-h-11">
          <ZoomOut className="h-3.5 w-3.5 shrink-0" aria-hidden /> Farther
        </GhostButton>
        <GhostButton size="sm" disabled={readOnly || !closer} aria-label={stepLabel('closer', closer)} onClick={() => closer && apply({ kind: 'shot', shot: closer })} className="coarse:min-h-11">
          Closer <ZoomIn className="h-3.5 w-3.5 shrink-0" aria-hidden />
        </GhostButton>
      </div>
      <SectionHeading>{kid ? 'Where from' : 'Angle'}</SectionHeading>
      <TileGrid label="Camera angle" options={angles} value={angleValue} onChange={(angle) => apply({ kind: 'angle', angle })} profile={profile} testId="direct-angles" />
      {angleValue === null && <QuietLine>Now: {panel.angle}</QuietLine>}
      {profile.lens && (
        <div className="mt-3">
          <GhostButton size="xs" aria-expanded={more} aria-controls={`direct-lens-${panel.id}`} onClick={() => setMore((v) => !v)}>
            More <ChevronDown className={cn('h-3 w-3 shrink-0', more && 'rotate-180')} aria-hidden />
          </GhostButton>
          {more && (
            <div id={`direct-lens-${panel.id}`} className="mt-2">
              <SectionHeading>Lens</SectionHeading>
              <div role="radiogroup" aria-label="Lens" className="flex min-w-0 flex-wrap gap-1.5">
                {(['auto', ...lenses] as (DirectionLens | 'auto')[]).map((id) => {
                  const on = (lens ?? 'auto') === id;
                  const label = id === 'auto' ? 'Auto' : LENS_ENTRIES.find((l) => l.id === id)?.label ?? id;
                  return (
                    <GhostButton
                      key={id}
                      size="sm"
                      role="radio"
                      aria-checked={on}
                      disabled={readOnly}
                      onClick={() => !on && apply({ kind: 'lens', lens: id })}
                      className="aria-checked:border-[var(--ds-ink)] aria-checked:ring-1 aria-checked:ring-[var(--ds-ink)]"
                    >
                      {label}
                    </GhostButton>
                  );
                })}
              </div>
              <QuietLine>Lenses that suit this shot.</QuietLine>
            </div>
          )}
        </div>
      )}
      {lensIssue && lens && !lensFits(panel.shot, lens) && (
        <p className={cn('m-0 mt-2 flex min-w-0 flex-wrap items-center gap-1.5 text-[12px] leading-snug', MUTED)} data-testid="direct-lint">
          <span className="min-w-0 [overflow-wrap:anywhere]">The {lens} lens doesn’t suit this shot.</span>
          <GhostButton size="xs" disabled={readOnly} onClick={() => apply({ kind: 'lens', lens: SHOT_LENSES[panel.shot][0] })}>
            Use a {SHOT_LENSES[panel.shot][0]} lens · free
          </GhostButton>
        </p>
      )}
    </div>
  );
};

export default CameraTab;
