// The cover part of "Make it look great" (PUB-1; docs/features/publishing-releases.md):
//   - the cover picture: As drawn, "Use a page's picture · Free" (cover_from_page, with its way back), or "Make the
//     cover" / "Make another cover" at its price (a direct tap starts at once and says what it costs; the balance check
//     still stops it). While the Book card or its run draws the comic, there is no price here (board/bookHold.ts);
//   - the title look (8 masthead tiles drawn on the person's own art), its place (top, middle, bottom), its colour (dots
//     from the art's palette), the kicker line (≤ 40) and the badge ("No. 2", ≤ 12).
// A painted cover keeps its painted title: it gets the kicker and the badge on top, and "Make the title editable" (a
// textless redraw, priced). A handmade book's cover is the child's own and is never touched here.
// Every design tap is a free client patch (the studio's toast has Undo).

import React, { useEffect, useMemo, useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { bookHasCover } from '../../../shared/comic/book';
import { MASTHEAD_PRESET_IDS, MASTHEAD_PRESETS, mastheadPreset, type CoverThird, type MastheadPresetId } from '../../../shared/comic/lettering/masthead';
import { RELEASE_LIMITS } from '../../../shared/comic/release/card';
import { fontString } from '../../../shared/comic/lettering/fonts';
import type { FontId } from '../../../shared/comic/lettering/style';
import { coverBefore } from '../../../shared/comic/coverPicture';
import { cn } from '../../../lib/utils';
import { FIELD, FOCUS_RING, OVERLINE } from '../../chat/studioDesign';
import { isImeComposing } from '../../ds/enterKey';
import { Button } from '../../ds/Button';
import { PresetGrid } from '../../ds/PresetGrid';
import { Segmented } from '../../ds/Segmented';
import type { StudioController } from '../types';
import { coverHold, coverTooEarly } from '../board/bookHold';
import { estimateOne, studioByok } from '../board/boardModel';
import { useCostFormat } from '../board/costFormat';
import { useStudioPrices } from '../usage/useStudioPrices';
import { useLetteringFontsReady } from '../lettering/useLetteringFontsReady';
import { CropPicker, type CropValue } from './CropPicker';
import { badgeOps, coverAspectOf, coverCropChoices, kickerOps, presetOps, thirdNow, thirdOps, titleColourOps } from './publishFlowModel';

const THIRDS: ReadonlyArray<{ value: CoverThird; label: string }> = [
  { value: 'top', label: 'Top' },
  { value: 'middle', label: 'Middle' },
  { value: 'bottom', label: 'Bottom' }
];
/** Colour dots: the art's own palette first, then white and ink (always readable over a scrim or an outline). */
export const titleColours = (doc: Pick<ComicDoc, 'style'>): string[] =>
  [...new Set([...(doc.style?.palette ?? []).filter((c) => /^#[0-9a-fA-F]{6}$/.test(c)).map((c) => c.toLowerCase()), '#ffffff', '#111111'])].slice(0, 7);

/** A masthead tile: the person's cover with the title set in that look (a picture of the choice, never a font list). */
const MastheadArt: React.FC<{ id: MastheadPresetId; title: string; coverUrl?: string; aspect: number }> = ({ id, title, coverUrl, aspect }) => {
  const p = MASTHEAD_PRESETS[id];
  const W = 200;
  const H = Math.round(W / aspect);
  const y = p.third === 'top' ? H * 0.2 : p.third === 'bottom' ? H * 0.82 : H * 0.5;
  const size = Math.min(34, Math.max(16, 300 / Math.max(6, title.length)));
  const text = p.title.textCase === 'upper' ? title.toUpperCase() : title;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" aria-hidden>
      <rect width={W} height={H} fill="#2b2b2b" />
      {coverUrl && <image href={coverUrl} width={W} height={H} preserveAspectRatio="xMidYMid slice" />}
      {p.band && <rect x={0} y={y - size} width={W} height={size * 1.6} fill="#000000" fillOpacity={0.55} />}
      {p.kickerStrip && <rect x={W * 0.2} y={y - size * 1.9} width={W * 0.6} height={size * 0.7} fill="#111111" />}
      <text
        x={p.title.align === 'left' ? 12 : W / 2}
        y={y}
        textAnchor={p.title.align === 'left' ? 'start' : 'middle'}
        fill={p.title.textColor || '#ffffff'}
        stroke={p.title.textStroke?.color}
        strokeWidth={p.title.textStroke ? 3 : undefined}
        paintOrder="stroke"
        style={{ font: fontString(p.title.font, size, Number(p.title.weight) || 700, false) }}
      >
        {text.length > 18 ? `${text.slice(0, 17)}…` : text}
      </text>
    </svg>
  );
};

export interface CoverDesignerProps {
  studio: StudioController;
  doc: ComicDoc;
  disabled?: boolean;
  /** A count raised by the readiness line's "Pick a picture": each raise opens the picture picker. */
  pick?: number;
  /** An open approval already draws the cover: its price is there, so none is shown here. */
  waiting?: boolean;
  /** The place around it already says "no cover" with the way back, so this never says it a second time. */
  noCoverSaid?: boolean;
  /** Title looks in a row (4): a wide, low place asks for all of them in one. */
  columns?: number;
}

export const CoverDesigner: React.FC<CoverDesignerProps> = ({ studio, doc, disabled, pick = 0, waiting = false, noCoverSaid = false, columns = 4 }) => {
  const cost = useCostFormat(studio.caps);
  const prices = useStudioPrices(studio);
  const byok = studioByok(studio, doc);
  const [picking, setPicking] = useState(pick > 0);
  useEffect(() => {
    if (pick > 0) setPicking(true);
  }, [pick]);
  const [crop, setCrop] = useState<CropValue | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [kicker, setKicker] = useState(doc.cover?.kicker ?? '');
  const [badge, setBadge] = useState(doc.cover?.badge?.text ?? '');
  useEffect(() => setKicker(doc.cover?.kicker ?? ''), [doc.cover?.kicker]);
  useEffect(() => setBadge(doc.cover?.badge?.text ?? ''), [doc.cover?.badge?.text]);
  const aspect = coverAspectOf(doc);
  const picks = useMemo(() => (picking ? coverCropChoices(doc) : []), [picking, doc]);
  useEffect(() => {
    if (picking && !crop && picks[0]) setCrop({ pageId: picks[0].pageId, box: picks[0].box });
  }, [picking, crop, picks]);
  useLetteringFontsReady(MASTHEAD_PRESET_IDS.map((id) => MASTHEAD_PRESETS[id].title.font) as FontId[], { weights: [400, 700] });

  if (doc.handmade) {
    return <p className="m-0 text-[13px] text-[var(--ds-muted)]">The cover is the child’s own drawing, kept exactly as drawn. Only the link card can be designed.</p>;
  }

  const asset = doc.cover?.render?.asset;
  const coverUrl = asset ? studio.urlFor(asset, { width: 480 }) : undefined;
  const overlay = doc.cover?.lettering === 'overlay';
  // Only while the cover still shows the picture cut from a page, and there is something to go back to.
  const before = coverBefore(doc);
  const canGoBack = !!before && !('held' in before);
  const title = doc.cover?.title || doc.brief?.title || 'Your comic';
  const preset = (doc.cover?.titleStyle?.preset ?? 'classic') as MastheadPresetId;
  const colour = doc.cover?.titleStyle?.title?.textColor?.toLowerCase();
  const noCover = !bookHasCover(doc);
  // The Book card, or the book it started, draws the cover too: one price, on that card.
  const hold = coverHold(doc, { planning: !!studio.writingPages });
  const drawing = doc.cover?.render?.status === 'queued' || doc.cover?.render?.status === 'rendering';
  const coverUsd = estimateOne(doc, 'cover', byok, 1, prices).usd;
  const patch = (ops: ReturnType<typeof kickerOps>, label: string) => ops.length && void studio.patch(ops, { label });
  // Enter saves the line (blur), except the Enter an IME composition uses to pick a candidate.
  const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === 'Enter') e.currentTarget.blur();
  };
  const act = async (key: string, run: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await run();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-w-0 space-y-4">
      {!(noCover && noCoverSaid && !drawing) && (
        <section aria-label="Cover picture" className="min-w-0 space-y-2">
          <div className={OVERLINE}>Cover picture</div>
          {/* "No cover" is their choice: nothing here draws one the book would leave out, and one tap brings it back. */}
          {noCover && !noCoverSaid && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
              <p className="m-0 min-w-0 flex-1 text-[13px] text-[var(--ds-ink)]">Your book has no cover. Readers start on page 1.</p>
              <Button variant="outline" size="sm" disabled={disabled || !!busy} onClick={() => act('back', () => Promise.resolve(studio.patch([{ op: 'book', patch: { cover: null } }], { label: 'Put the cover back' })))}>
                Put the cover back
              </Button>
            </div>
          )}
          {!noCover && <div className="flex min-w-0 flex-wrap gap-2">
            {canGoBack && asset && (
              <Button variant="outline" size="sm" disabled={disabled || !!busy || drawing} onClick={() => act('undo', () => studio.act({ type: 'cover_from_page_undo', path: asset.path }))}>
                Back to the cover you had
              </Button>
            )}
            <Button variant="outline" size="sm" aria-expanded={picking} disabled={disabled || drawing} onClick={() => setPicking((v) => !v)}>
              Use a page’s picture · Free
            </Button>
            {/* A direct tap: it starts at once and says what it costs (no colour beside the price). */}
            {!waiting && !hold && <Button variant="outline" size="sm" disabled={disabled || !!busy || drawing} onClick={() => act('draw', () => studio.act({ type: 'render_cover', quotedUsd: coverUsd }))}>
              {asset ? 'Make another cover' : 'Make the cover'} · {cost.quote(coverUsd)}
            </Button>}
          </div>}
          {waiting && !noCover && <p className="m-0 text-[12px] text-[var(--ds-muted)]">Drawing the cover is waiting for your OK above.</p>}
          {!waiting && hold && !noCover && !drawing && <p className="m-0 text-[12px] text-[var(--ds-muted)]">{hold}</p>}
          {!waiting && !hold && !noCover && !drawing && coverTooEarly(doc, byok) && (
            <p className="m-0 text-[12px] text-[var(--ds-muted)]">Redraw your changed pages first: that draws a new character picture, and a cover made before it would show the old one.</p>
          )}
          {drawing && <p className="m-0 text-[12px] text-[var(--ds-muted)]">The cover is being drawn. The choices come back when it’s done.</p>}
          {picking && !noCover && (
            <div className="min-w-0 space-y-2">
              <CropPicker doc={doc} urlFor={studio.urlFor} picks={picks} aspect={aspect} value={crop} onChange={setCrop} label="Pick a picture for the cover" disabled={disabled} />
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  disabled={disabled || !crop || !!busy}
                  loading={busy === 'cut'}
                  onClick={() =>
                    crop &&
                    act('cut', async () => {
                      await studio.act({ type: 'cover_from_page', pageId: crop.pageId, box: crop.box });
                      setPicking(false);
                    })
                  }
                >
                  Use this picture · Free
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setPicking(false)}>
                  Not now
                </Button>
              </div>
            </div>
          )}
        </section>
      )}

      {overlay ? (
        <>
          <PresetGrid
            label="Title look"
            columns={columns}
            wrapLabels
            aspect={String(aspect)}
            value={preset}
            onChange={(id) => patch(presetOps(doc, id), 'Change the title look')}
            options={MASTHEAD_PRESET_IDS.map((id) => ({
              value: id,
              label: MASTHEAD_PRESETS[id].label,
              hint: MASTHEAD_PRESETS[id].hint,
              art: <MastheadArt id={id} title={title} coverUrl={coverUrl} aspect={aspect} />
            }))}
          />
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Segmented label="Title place" size="sm" className="w-56" value={thirdNow(doc)} onChange={(t) => patch(thirdOps(doc, t), 'Move the title')} options={THIRDS} disabled={disabled} />
            <div role="radiogroup" aria-label="Title colour" className="flex flex-wrap gap-1.5">
              {titleColours(doc).map((hex) => (
                <button
                  key={hex}
                  type="button"
                  role="radio"
                  aria-checked={colour === hex}
                  aria-label={`Title colour ${hex}`}
                  disabled={disabled}
                  onClick={() => patch(titleColourOps(doc, hex), 'Change the title colour')}
                  className={cn('h-11 w-11 rounded-full border-2 p-1', FOCUS_RING, colour === hex ? 'border-[var(--ds-ink)]' : 'border-transparent')}
                >
                  <span className="block h-full w-full rounded-full border border-[var(--ds-hairline)]" style={{ background: hex }} />
                </button>
              ))}
            </div>
          </div>
          <p className="m-0 text-[12px] text-[var(--ds-muted)]">Look: {mastheadPreset(preset).hint} A title colour that would be hard to read on the art gets an outline on its own.</p>
        </>
      ) : (
        asset && (
          <div className="min-w-0 space-y-2">
            <p className="m-0 text-[13px] text-[var(--ds-muted)]">The title is painted into this cover. The line above it and the badge sit on top.</p>
            {!waiting && !hold && !noCover && <Button variant="outline" size="sm" disabled={disabled || !!busy || drawing} onClick={() => act('textless', () => studio.act({ type: 'render_cover', textless: true, quotedUsd: coverUsd }))}>
              Make the title editable · {cost.quote(coverUsd)}
            </Button>}
          </div>
        )
      )}

      <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)]">
        <label className="min-w-0 space-y-1">
          <span className="block text-[13px] font-medium text-[var(--ds-ink)]">Line above the title</span>
          <input
            value={kicker}
            maxLength={RELEASE_LIMITS.kickerChars}
            disabled={disabled}
            placeholder="Book one"
            onChange={(e) => setKicker(e.target.value)}
            onBlur={() => patch(kickerOps(doc, kicker), 'Change the line above the title')}
            onKeyDown={blurOnEnter}
            className={cn('min-h-[44px] w-full px-3 text-[14px]', FIELD)}
          />
        </label>
        <label className="min-w-0 space-y-1">
          <span className="block text-[13px] font-medium text-[var(--ds-ink)]">Badge</span>
          <input
            value={badge}
            maxLength={RELEASE_LIMITS.badgeChars}
            disabled={disabled}
            placeholder="No. 1"
            onChange={(e) => setBadge(e.target.value)}
            onBlur={() => patch(badgeOps(doc, badge), 'Change the badge')}
            onKeyDown={blurOnEnter}
            className={cn('min-h-[44px] w-full px-3 text-[14px]', FIELD)}
          />
        </label>
      </div>
    </div>
  );
};

export default CoverDesigner;
