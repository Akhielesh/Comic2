// A picture question's tile art (VIS-5; docs/features/direct.md § The Director in pictures): "Closer or wider?" drawn by
// the Panel sheet's own glyphs, so a tile in the chat and a tile in the sheet are one picture. A shot may carry its
// angle (a small second glyph). Ink only (currentColor), decorative: the option's label says it in words. Loaded lazily
// by OptionsCard (the glyphs stay out of the chat's first load). A picture this build does not know draws nothing.

import React from 'react';
import { pictureVisualOf } from '../../../../shared/comic/direct/pictures';
import { AngleGlyph, FaceGlyph, MoodGlyph, PoseGlyph, ShotGlyph } from './DirectGlyphs';

export const DirectPictureArt: React.FC<{ visual: unknown; size?: number }> = ({ visual, size = 72 }) => {
  const v = pictureVisualOf(visual);
  if (!v) return null;
  return (
    <span className="flex h-full w-full items-center justify-center gap-1 text-[var(--ds-ink)]" data-visual={v.kind}>
      {v.kind === 'shot' ? <ShotGlyph shot={v.shot} size={size} /> : null}
      {v.kind === 'shot' && v.angle && v.angle !== 'eye' ? <AngleGlyph angle={v.angle} size={Math.round(size * 0.55)} /> : null}
      {v.kind === 'mood' ? <MoodGlyph mood={v.mood} size={size} /> : null}
      {v.kind === 'pose' ? <PoseGlyph pose={v.pose} size={size} /> : null}
      {v.kind === 'face' ? <FaceGlyph face={v.face} size={size} /> : null}
    </span>
  );
};

export default DirectPictureArt;
