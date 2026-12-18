// The POSE GUIDE image (VIS-4; docs/features/direct.md § Show it with a drawing): a person's pose figure drawn black on
// white, at the panel's place on a canvas the shape of the job's picture — the page for a page job, the panel's crop
// for a panel redraw. Made at prepare time from the figure's joints (shared/comic/direct/pose/skeleton.ts poseSvg, the
// same strokes the studio shows), rasterized by sharp inside withSharpSlot, and never stored: the figure is about 120
// bytes of doc JSON, the picture exists only for the request. $0.

import sharp from 'sharp';
import type { AspectRatio, Box, PoseGuide } from '../../../../shared/comic/doc.js';
import { aspectRatioOf } from '../../../../shared/comic/models.js';
import { poseSvg, unpackFigure } from '../../../../shared/comic/direct/pose/skeleton.js';
import { withSharpSlot } from '../imageMeasure.js';

/** The guide's long edge in pixels (plenty for a stick figure; light to send). */
export const POSE_GUIDE_EDGE = 768;

/** The canvas for an aspect ratio, its long edge POSE_GUIDE_EDGE. */
export const poseCanvasOf = (aspect: AspectRatio): { width: number; height: number } => {
  const r = aspectRatioOf(aspect);
  return r >= 1 ? { width: POSE_GUIDE_EDGE, height: Math.max(64, Math.round(POSE_GUIDE_EDGE / r)) } : { width: Math.max(64, Math.round(POSE_GUIDE_EDGE * r)), height: POSE_GUIDE_EDGE };
};

/** A panel's box (page fractions) as it sits on a crop of the page (crop fractions), clipped to the crop. */
export const boxOnCrop = (box: Box, crop: Box): Box => {
  const x0 = Math.max(0, (box.x - crop.x) / crop.w);
  const y0 = Math.max(0, (box.y - crop.y) / crop.h);
  const x1 = Math.min(1, (box.x + box.w - crop.x) / crop.w);
  const y1 = Math.min(1, (box.y + box.h - crop.y) / crop.h);
  return { x: x0, y: y0, w: Math.max(0.01, x1 - x0), h: Math.max(0.01, y1 - y0) };
};

/** The figure as SVG on the canvas for `aspect`, inside `box` (canvas fractions). Null for a guide that is no figure. */
export const poseGuideSvg = (guide: PoseGuide | undefined, aspect: AspectRatio, box: Box): string | null => {
  const figure = unpackFigure(guide);
  if (!figure) return null;
  const canvas = poseCanvasOf(aspect);
  return poseSvg(figure, canvas, { x: box.x * canvas.width, y: box.y * canvas.height, w: box.w * canvas.width, h: box.h * canvas.height });
};

/** The POSE GUIDE as a PNG data URL (sharp, inside the shared sharp slot). Null when there is no figure to draw. */
export async function renderPoseGuide(guide: PoseGuide | undefined, aspect: AspectRatio, box: Box): Promise<string | null> {
  const svg = poseGuideSvg(guide, aspect, box);
  if (!svg) return null;
  const png = await withSharpSlot(() => sharp(Buffer.from(svg)).flatten({ background: '#ffffff' }).png({ compressionLevel: 9 }).toBuffer());
  return `data:image/png;base64,${png.toString('base64')}`;
}
