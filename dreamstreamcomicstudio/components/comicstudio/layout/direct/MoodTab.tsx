// The Panel sheet's Mood tab (VIS-1; docs/features/direct.md): Auto + twelve lights, each a picture and its word;
// for adults a scope (This panel · This page), and "Add weather", which opens fn-effects' Effects drawer on this panel
// (a free effect on the drawing; only where the page's drawing may be shown).

import React, { Suspense, useRef, useState } from 'react';
import { CloudRain } from 'lucide-react';
import { Segmented } from '../../../ds/Segmented';
import { effectsCanGoOn } from '../../../../shared/comic/assets/effects';
import { lightFiltersCanGoOn, lightLayersOn } from '../../../../shared/comic/direct/light';
import { MOODS, moodIdOfValue, type MoodId } from '../../../../shared/comic/direct/vocab';
import type { StudioController } from '../../types';
import { MoodGlyph } from '../../library/procedural/DirectGlyphs';
import { GhostButton } from '../../board/ui';
import { loadEffectsDrawer } from '../../editor/assets';
import { NowBadge, QuietLine, SectionHeading, TileArt, TileGrid, type TabProps } from './tiles';

const EffectsDrawer = React.lazy(loadEffectsDrawer);

export const MoodTab: React.FC<TabProps & { studio: StudioController }> = ({ studio, page, panel, profile, kid, readOnly, apply }) => {
  const [scope, setScope] = useState<'panel' | 'page'>('panel');
  const [weather, setWeather] = useState(false);
  const weatherAnchor = useRef<HTMLSpanElement>(null);
  const now = moodIdOfValue(panel.mood);
  const value: MoodId | 'auto' | null = panel.userSet?.mood ? now ?? null : 'auto';
  const options = [
    { value: 'auto' as const, label: 'Auto', hint: 'The Director chooses the light', art: <TileArt><MoodGlyph mood="auto" /></TileArt>, disabled: readOnly },
    ...MOODS.map((m) => ({
      value: m.id,
      label: kid ? m.kid : m.label,
      hint: m.check,
      art: <TileArt><MoodGlyph mood={m.id} /></TileArt>,
      ...(m.id === now ? { badge: <NowBadge /> } : {}),
      disabled: readOnly
    }))
  ];
  const canWeather = !kid && effectsCanGoOn(page);
  return (
    <div data-testid="direct-mood">
      {profile.scope && page.panels.length > 1 && (
        <div className="mb-2">
          <Segmented
            label="Where the light goes"
            size="sm"
            value={scope}
            onChange={(v) => setScope(v === 'page' ? 'page' : 'panel')}
            options={[
              { value: 'panel', label: 'This panel' },
              { value: 'page', label: `All of page ${page.n}` }
            ]}
          />
        </div>
      )}
      <SectionHeading>{kid ? 'Light' : 'Light and mood'}</SectionHeading>
      <TileGrid label="Light" options={options} value={value} onChange={(mood) => apply({ kind: 'mood', mood, ...(scope === 'page' ? { scope: 'page' as const } : {}) })} profile={profile} testId="direct-moods" />
      {!now && panel.mood?.trim() && <QuietLine>Now: {panel.mood}</QuietLine>}
      {lightFiltersCanGoOn(page) && (
        <QuietLine>
          {lightLayersOn(page, panel.id).length
            ? kid
              ? 'You can see the new light now. Draw it again to make it real.'
              : `The light shows as a free filter on the drawing until panel ${panel.n} is redrawn.`
            : kid
              ? 'Pick a light to see it on the drawing.'
              : 'A light you pick shows at once as a free filter on the drawing.'}
        </QuietLine>
      )}
      {canWeather && (
        <div className="mt-3 flex min-w-0 flex-wrap items-center gap-1.5">
          <span ref={weatherAnchor} className="inline-flex">
            <GhostButton size="sm" aria-haspopup="dialog" aria-expanded={weather} disabled={readOnly} onClick={() => setWeather(true)} data-testid="direct-weather">
              <CloudRain className="h-3.5 w-3.5 shrink-0" aria-hidden /> Add weather <span className="font-normal text-[var(--ds-muted)]">· Free</span>
            </GhostButton>
          </span>
          <QuietLine className="mt-0">Rain, snow or petals on the drawing, in this panel.</QuietLine>
        </div>
      )}
      {weather && (
        <Suspense fallback={null}>
          <EffectsDrawer open onClose={() => setWeather(false)} anchorRef={weatherAnchor} studio={studio} pageId={page.id} panelId={panel.id} />
        </Suspense>
      )}
    </div>
  );
};

export default MoodTab;
