// The link-card part of "Make it look great" (PUB-1): what people see before they tap. Six designs drawn from THIS
// comic (Cover is today's card, byte-identical on the server; Poster, Panel, Quote, Issue, Peek inside), the picture
// ("Pick the picture": six parts of the book's own pages), one line (≤ 40, three suggestions built from the story), the
// Quote design's line (three spoken lines from the first part of the book), and the tone (the art blurred, paper, ink, or
// a colour from the art). A design this comic can't draw yet says why on its tile. Every tap is a free client patch
// (`release`), with Undo in the studio's toast.

import React, { useEffect, useMemo, useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { CARD_TEMPLATES, CARD_TEMPLATE_LABEL, CARD_TONES, CARD_TONE_LABEL, RELEASE_LIMITS, releaseCardOf, type CardTemplate, type CardTone } from '../../../shared/comic/release/card';
import { CARD_CROP_ASPECT } from '../../../shared/comic/release/cardLayout';
import { cardQuoteOf } from '../../../shared/comic/release/cardInput';
import { quotePick } from '../../../shared/comic/release/quotePick';
import { estimateMeasure } from '../../../shared/comic/lettering/layout';
import { cn } from '../../../lib/utils';
import { FIELD, FOCUS_RING, RADIUS_CONTROL } from '../../chat/studioDesign';
import { isImeComposing } from '../../ds/enterKey';
import { PresetGrid } from '../../ds/PresetGrid';
import { Segmented } from '../../ds/Segmented';
import type { StudioController } from '../types';
import { CardArt } from './CardArt';
import { CropPicker } from './CropPicker';
import { titleColours } from './CoverDesigner';
import { cardCropChoices, cardOps, cardPlanFor, cropOps, lineOps, lineSuggestions, templateOps, templateStates, toneOps } from './publishFlowModel';

const TEMPLATE_HINT: Record<CardTemplate, string> = {
  cover: 'Your cover and the title, as today.',
  poster: 'One big picture, the title over it.',
  panel: 'A panel from the book, framed.',
  quote: 'A line someone says, in the title’s letters.',
  issue: 'The badge’s number, big, beside the cover.',
  peek: 'Three panels from the start of the book.'
};

export interface CardDesignerProps {
  studio: StudioController;
  doc: ComicDoc;
  view?: Pick<PublicationOwnerView, 'rating'> | null;
  disabled?: boolean;
}

export const CardDesigner: React.FC<CardDesignerProps> = ({ studio, doc, view, disabled }) => {
  const card = releaseCardOf(doc);
  const states = useMemo(() => templateStates(doc), [doc]);
  const picks = useMemo(() => cardCropChoices(doc), [doc]);
  const lines = useMemo(() => lineSuggestions(doc, !!studio.caps?.simple || !!studio.caps?.youngCreator), [doc, studio.caps]);
  const quotes = useMemo(() => (card.template === 'quote' ? quotePick(doc, 3) : []), [doc, card.template]);
  const quoteNow = card.template === 'quote' ? cardQuoteOf(doc, card)?.lineId : undefined;
  const [line, setLine] = useState(card.line ?? '');
  useEffect(() => setLine(card.line ?? ''), [card.line]);
  // A run of nudges (arrow keys, zoom) folds into one Undo; a pick is its own step.
  const patch = (ops: ReturnType<typeof cardOps>, label: string, coalesce?: string) => void studio.patch(ops, { label, ...(coalesce ? { coalesce } : {}) });
  const crop = card.crop ?? (picks[0] ? { pageId: picks[0].pageId, box: picks[0].box } : null);
  const needsPicture = card.template === 'poster' || card.template === 'panel';
  const swatches = titleColours(doc).filter((c) => c !== '#ffffff' && c !== '#111111');

  return (
    <div className="min-w-0 space-y-4">
      <PresetGrid
        label="Link card"
        columns={3}
        aspect="1200 / 630"
        value={card.template}
        onChange={(t) => states[t].ok && patch(templateOps(doc, t), 'Change the link card')}
        options={CARD_TEMPLATES.map((t) => ({
          value: t,
          label: CARD_TEMPLATE_LABEL[t],
          hint: states[t].ok ? TEMPLATE_HINT[t] : states[t].why,
          disabled: disabled || !states[t].ok,
          art: <CardArt plan={cardPlanFor(doc, view, { ...card, template: t }, estimateMeasure)} doc={doc} urlFor={studio.urlFor} mark={false} className="h-full w-full" />
        }))}
      />
      {needsPicture && (
        <CropPicker
          doc={doc}
          urlFor={studio.urlFor}
          picks={picks}
          aspect={CARD_CROP_ASPECT}
          value={crop}
          onChange={(v, how) => patch(cropOps(doc, v), 'Change the card’s picture', how?.nudge ? 'release-crop' : undefined)}
          label="Pick the picture"
          disabled={disabled}
        />
      )}
      {card.template !== 'cover' && card.template !== 'quote' && (
        <div className="min-w-0 space-y-1.5">
          <label className="block min-w-0 space-y-1">
            <span className="block text-[13px] font-medium text-[var(--ds-ink)]">One line on the card</span>
            <input
              value={line}
              maxLength={RELEASE_LIMITS.lineChars}
              disabled={disabled}
              onChange={(e) => setLine(e.target.value)}
              onBlur={() => line !== (card.line ?? '') && patch(lineOps(doc, line), 'Change the card’s line')}
              onKeyDown={(e) => {
                // An IME composition keeps its Enter (it picks a candidate): never save half-converted words.
                if (isImeComposing(e)) return;
                if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
              }}
              className={cn('min-h-[44px] w-full px-3 text-[14px]', FIELD)}
            />
          </label>
          {lines.length > 0 && (
            <div role="group" aria-label="Lines from your story" className="flex min-w-0 flex-wrap gap-1.5">
              {lines.map((l) => (
                <button
                  key={l}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setLine(l);
                    patch(lineOps(doc, l), 'Change the card’s line');
                  }}
                  className={cn('min-h-[44px] max-w-full truncate rounded-full border border-[var(--ds-hairline)] px-3 text-[13px] text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', FOCUS_RING)}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {quotes.length > 1 && (
        <div role="group" aria-label="The line on the card" className="flex min-w-0 flex-col gap-1.5">
          <span className="block text-[13px] font-medium text-[var(--ds-ink)]">The line on the card</span>
          {quotes.map((q) => {
            const on = quoteNow === q.lineId;
            return (
              <button
                key={q.lineId}
                type="button"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => !on && patch(cardOps(doc, { quoteLineId: q.lineId }), 'Change the card’s line')}
                className={cn(
                  'min-h-[44px] min-w-0 border px-3 py-2 text-left text-[13px] text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]',
                  RADIUS_CONTROL,
                  FOCUS_RING,
                  on ? 'border-[var(--ds-ink)] ring-1 ring-[var(--ds-ink)]' : 'border-[var(--ds-hairline)]'
                )}
              >
                “{q.text}”{q.speaker ? <span className="text-[var(--ds-muted)]"> — {q.speaker}, page {q.n}</span> : <span className="text-[var(--ds-muted)]"> — page {q.n}</span>}
              </button>
            );
          })}
        </div>
      )}
      {card.template !== 'cover' && card.template !== 'poster' && (
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Segmented<CardTone>
            label="Tone"
            size="sm"
            value={card.tone ?? 'art'}
            onChange={(t) => patch(toneOps(doc, t, t === 'colour' ? card.swatch ?? swatches[0] : undefined), 'Change the card’s tone')}
            options={CARD_TONES.map((t) => ({ value: t, label: CARD_TONE_LABEL[t] }))}
            disabled={disabled}
          />
          {card.tone === 'colour' && swatches.length > 0 && (
            <div role="radiogroup" aria-label="Card colour" className="flex flex-wrap gap-1.5">
              {swatches.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  role="radio"
                  aria-checked={card.swatch?.toLowerCase() === hex}
                  aria-label={`Card colour ${hex}`}
                  disabled={disabled}
                  onClick={() => patch(toneOps(doc, 'colour', hex), 'Change the card’s colour')}
                  className={cn('h-11 w-11 rounded-full border-2 p-1', FOCUS_RING, card.swatch?.toLowerCase() === hex ? 'border-[var(--ds-ink)]' : 'border-transparent')}
                >
                  <span className="block h-full w-full rounded-full border border-[var(--ds-hairline)]" style={{ background: hex }} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <p className="m-0 text-[12px] text-[var(--ds-muted)]">Free · drawn from your own pages when you publish</p>
    </div>
  );
};

export default CardDesigner;
