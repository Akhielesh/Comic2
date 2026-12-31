// The cover's software lettering (contract §13.3; decisions-final #2; PUB-1). On a textless cover (`cover.lettering ===
// 'overlay'`) the title and tagline are set by software over the art in the chosen masthead look — free to edit and
// per-language (the doc passed in is the localized one). Any cover, painted too, also gets its kicker line, badge and
// byline here. A painted cover with none of them renders nothing. The plan is shared/comic/lettering/coverTitle.ts (`planCoverTitle`, re-
// exported here), the one plan the board, the readers, the exports and the Publish sheet draw.

import React, { useMemo } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { resolveLetteringFont } from '../../../shared/comic/lettering/fonts';
import { coverBlocks, coverLettered, planCoverTitle, type CoverShape, type CoverTextBlock, type CoverTitlePlan } from '../../../shared/comic/lettering/coverTitle';
import { mastheadFaces } from '../../../shared/comic/lettering/masthead';
import type { AnyFontId } from '../../../shared/comic/lettering/proFonts';
import type { FontId } from '../../../shared/comic/lettering/style';
import { paintOf, type SvgNode } from './svgMarkup';
import { svgNodeToReact } from './LetteringSvg';
import { useLetteringFontsReady } from './useLetteringFontsReady';

// The plan moved to shared/comic/lettering/coverTitle.ts (PUB-1): the exports, the board and the server share it.
export { planCoverTitle, type CoverShape, type CoverTextBlock, type CoverTitlePlan };

export interface CoverTitleLayerProps {
  /** The (localized) doc. */
  doc: ComicDoc;
  aspect: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const FONT_RE = /^(italic\s+)?(\d{3})\s+([\d.]+)px\s+(.*)$/;

/**
 * Drawing nodes for one title/tagline block, in plan units: a shadow copy, then the fill with its outline
 * (stroke colour, opacity and width; `paint-order: stroke`). The ONE implementation the screen draws and the
 * exports reuse (export/coverTitle.ts can call this instead of keeping a copy), so a translucent outline or a
 * shadow offset reads the same on the board, in the reader and in the PNG/PDF.
 */
export const blockNodes = (blk: CoverTextBlock): SvgNode[] => {
  const fill = paintOf(blk.style.textColor) ?? { color: '#ffffff', opacity: 1 };
  const stroke = blk.style.textStroke ? paintOf(blk.style.textStroke.color) : null;
  const shadow = blk.style.shadow ? paintOf(blk.style.shadow.color) : null;
  const m = FONT_RE.exec(blk.font);
  const base: SvgNode['attrs'] = {
    'font-family': m?.[4] ?? 'sans-serif',
    'font-size': blk.fontSize,
    'font-weight': m ? Number(m[2]) : 400,
    'font-style': m?.[1] ? 'italic' : undefined,
    'text-anchor': blk.anchor,
    direction: blk.dir === 'rtl' ? 'rtl' : undefined
  };
  const texts = (attrs: SvgNode['attrs']): SvgNode[] => blk.lines.map((line, i) => ({ tag: 'text', attrs: { ...base, ...attrs, x: blk.x, y: blk.ys[i] }, text: line }));
  const out: SvgNode[] = [];
  if (shadow && blk.style.shadow) {
    out.push({
      tag: 'g',
      attrs: { transform: `translate(${r2(blk.style.shadow.dx * blk.fontSize)} ${r2(blk.style.shadow.dy * blk.fontSize)})`, opacity: shadow.opacity < 1 ? shadow.opacity : undefined },
      children: texts({ fill: shadow.color })
    });
  }
  out.push({
    tag: 'g',
    attrs: { 'fill-opacity': fill.opacity < 1 ? fill.opacity : undefined, lang: blk.lang },
    children: texts({
      fill: fill.color,
      ...(stroke && blk.style.textStroke
        ? { stroke: stroke.color, 'stroke-opacity': stroke.opacity < 1 ? stroke.opacity : undefined, 'stroke-width': r2(blk.style.textStroke.width * blk.fontSize), 'stroke-linejoin': 'round', 'paint-order': 'stroke' }
        : {})
    })
  });
  return out;
};

/** A shape under the words (the Minimal band, the kicker strip, the badge disc), in plan units. */
export const shapeNodes = (shape: CoverShape): SvgNode => {
  const fill = paintOf(shape.fill) ?? { color: '#000000', opacity: 1 };
  const opacity = r2(fill.opacity * shape.opacity);
  const paint = { fill: fill.color, 'fill-opacity': opacity < 1 ? opacity : undefined };
  return shape.kind === 'disc'
    ? { tag: 'circle', attrs: { cx: r2(shape.x + shape.w / 2), cy: r2(shape.y + shape.h / 2), r: r2(shape.w / 2), ...paint } }
    : { tag: 'rect', attrs: { x: shape.x, y: shape.y, width: shape.w, height: shape.h, rx: r2(Math.min(shape.h / 2, 10)), ...paint } };
};

/** Everything a cover plan draws, in order: the shapes, then each block (shadow, fill and outline). */
export const coverPlanNodes = (plan: CoverTitlePlan): SvgNode[] => [...plan.shapes.map(shapeNodes), ...coverBlocks(plan).flatMap(blockNodes)];

/** The faces a cover's software lettering may draw (its preset's faces and any face its style names), per language. */
export const coverFaceIds = (doc: ComicDoc): AnyFontId[] => {
  const lang = doc.format?.language || 'en';
  const t = doc.cover?.titleStyle;
  const ids: AnyFontId[] = [...mastheadFaces(t?.preset), ...[t?.title?.font, t?.tagline?.font].filter((f): f is NonNullable<typeof f> => !!f)];
  return [...new Set(ids.map((id) => resolveLetteringFont(id, 'caption', lang).fontId))];
};

export const CoverTitleLayer: React.FC<CoverTitleLayerProps> = ({ doc, aspect }) => {
  const cover = doc.cover;
  // A textless cover's typed title, and (any cover) the kicker line, the badge and the byline.
  const drawn = coverLettered(cover);
  // The faces actually drawn: a Telugu or Hindi cover letters in the language's script face, so load
  // that one (a Latin-only face would leave the title in a system fallback).
  const fonts = useMemo(() => coverFaceIds(doc), [doc]);
  const sample = `${cover?.title || doc.brief?.title || ''} ${cover?.tagline || ''} ${cover?.kicker || ''} ${cover?.badge?.text || ''} ${cover?.byline || ''}`.slice(0, 200);
  const { measure } = useLetteringFontsReady((drawn ? fonts : []) as FontId[], { weights: [400, 600, 700], sample });
  const asp = Number.isFinite(aspect) && aspect > 0 ? aspect : 2 / 3;
  const plan = useMemo(() => (drawn ? planCoverTitle(doc, asp, measure) : null), [drawn, doc, asp, measure]);
  if (!plan || !coverBlocks(plan).length) return null;
  const H = Math.round((1000 / asp) * 100) / 100;
  const label = [plan.kicker?.text, plan.title?.text, plan.tagline?.text, plan.badge?.text, plan.byline?.text].filter(Boolean).join(' — ');
  const nodes = coverPlanNodes(plan);
  return (
    <svg
      data-testid="cover-title"
      viewBox={`0 0 1000 ${H}`}
      preserveAspectRatio="none"
      textRendering="geometricPrecision" // see LetteringSvg
      className="pointer-events-none absolute inset-0 z-[2] h-full w-full select-none"
      role="img"
      aria-label={label}
      focusable="false"
    >
      {nodes.map((n, i) => svgNodeToReact(n, i))}
    </svg>
  );
};

export default CoverTitleLayer;
