// A picture question's tile art (VIS-5; docs/features/direct.md § The Director in pictures): "Closer or wider?" drawn by
// the Panel sheet's own glyphs, so a tile in the chat and a tile in the sheet are one picture. Sized by the tile, never
// in pixels: the glyph fills 72% of its box (DirectGlyphs Frame), so an 88 px phone tile and a 160 px desktop tile both
// show it whole. A shot may carry its angle: a small badge in the box's corner, over the shot, never beside it. Ink
// only (currentColor), decorative: the option's label says it in words. Loaded lazily by OptionsCard (the glyphs stay
// out of the chat's first load). A picture this build does not know draws nothing.

import React from 'react';
import { pictureVisualOf } from '../../../../shared/comic/direct/pictures';
import { AngleGlyph, FaceGlyph, MoodGlyph, PoseGlyph, ShotGlyph } from './DirectGlyphs';

export const DirectPictureArt: React.FC<{ visual: unknown }> = ({ visual }) => {
  const v = pictureVisualOf(visual);
  if (!v) return null;
  const angle = v.kind === 'shot' && v.angle && v.angle !== 'eye' ? v.angle : null;
  return (
    <span className="relative flex h-full w-full items-center justify-center text-[var(--ds-ink)]" data-visual={v.kind}>
      {v.kind === 'shot' ? <ShotGlyph shot={v.shot} /> : null}
      {v.kind === 'mood' ? <MoodGlyph mood={v.mood} /> : null}
      {v.kind === 'pose' ? <PoseGlyph pose={v.pose} /> : null}
      {v.kind === 'face' ? <FaceGlyph face={v.face} /> : null}
      {angle ? (
        <span
          className="absolute bottom-0 end-0 flex aspect-square h-[42%] items-center justify-center rounded-[var(--ds-radius-sm)] border border-[var(--ds-hairline)] bg-[var(--ds-surface)]"
          data-slot="picture-angle"
        >
          <AngleGlyph angle={angle} />
        </span>
      ) : null}
    </span>
  );
};

export default DirectPictureArt;
