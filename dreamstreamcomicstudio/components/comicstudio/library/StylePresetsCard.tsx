// `style_presets` card (contract §13.2, assets.md §9; owner P1-LIBRARY): "Looks that fit", the director's free visual
// chooser. Shows the suggested looks with each look's picture (LookArt: static art in the first render, no library
// index), each with its name and one-line pitch. Tapping one runs the free `use_preset` action: nothing is drawn and
// nothing is posted. The card marks it and says so in one line, with Undo. With pages already drawn it is asked about
// once first, in the words every look surface uses (style/SwitchLook.tsx).

import React, { useState } from 'react';
import { Check, Loader2, Palette } from 'lucide-react';
import type { Card } from '../../../shared/comic/doc';
import { getStylePreset, type StylePreset } from '../../../shared/comic/stylePresets';
import type { CardProps } from '../extensions';
import { CardShell } from '../conversation/ui';
import { useAction } from '../conversation/cards/useAction';
import { undoesPick } from '../style/lookPick';
import { askForLooks } from '../style/openLooks';
import { SwitchLook, switchWords } from '../style/SwitchLook';
import { LookArt } from './LookArt';
import { styleSamplesOn } from '../../../shared/comic/capabilities';
import { samplesLed } from '../../../shared/comic/style/sampleSet';

import { FOCUS_RING, INK, TWO_LINE_TEXT, WRAP_TEXT } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
type StylePresetsData = Extract<Card, { type: 'style_presets' }>;

/** What a tap costs, said once under the looks. */
export const STYLE_PRESETS_FREE_NOTE = 'Using one is free. Nothing is drawn.';

export const StylePresetsCard: React.FC<CardProps<StylePresetsData>> = ({ card, studio }) => {
  const { run, isPending, anyPending } = useAction(studio.act);
  const [asking, setAsking] = useState<StylePreset | null>(null);
  const doc = studio.doc;
  const presets = (card.presetIds || []).map((id) => getStylePreset(id)).filter((p): p is StylePreset => !!p).slice(0, 6);
  const current = doc && doc.style.status !== 'empty' ? doc.style.presetId : undefined;
  const chosen = current && presets.some((p) => p.id === current) ? current : card.picked;
  // Said once this card (or a look on it) was used: the look the comic has now.
  const inUse = presets.find((p) => p.id === current);
  // A tap is the person asking to replace the look their drawings lead (style-from-drawings.md): they stay in Style.
  const switchFrom = doc && samplesLed(doc, styleSamplesOn(studio.caps)) ? { switchFrom: 'samples' as const } : {};

  const use = (p: StylePreset) => {
    setAsking(null);
    void run(`use:${p.id}`, { type: 'use_preset', presetId: p.id, ...switchFrom });
  };

  const onGroupKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step && e.key !== 'Home' && e.key !== 'End') return;
    const radios = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    if (!radios.length) return;
    e.preventDefault();
    const at = Math.max(0, radios.indexOf(document.activeElement as HTMLButtonElement));
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? radios.length - 1 : (at + step + radios.length) % radios.length;
    radios.forEach((r, i) => (r.tabIndex = i === next ? 0 : -1));
    radios[next].focus();
  };

  if (!presets.length) {
    return (
      <CardShell title="Looks" icon={<Palette className="h-4 w-4" />} aria-label="Looks">
        <p className="text-[13px] text-[var(--ds-muted)]">These looks aren't here any more. Ask to see some looks for new ones.</p>
      </CardShell>
    );
  }

  return (
    <CardShell title="Looks that fit" icon={<Palette className="h-4 w-4" />} aria-label="Looks that fit">
      {card.note && <p className="mb-3 text-[13px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">{card.note}</p>}
      {/* Sized to the card, not the viewport: an iPad's 768 px window puts this card in a ~215 px column, where the
          old `sm:grid-cols-3` made 60 px tiles. Two columns, three once the card is 22rem wide (tiles ≥ ~110 px). */}
      <div className="[container-type:inline-size]" data-style-grid-container="">
        <div
          role="radiogroup"
          aria-label="Pick a look"
          onKeyDown={onGroupKey}
          className={cn('grid grid-cols-2 gap-2', presets.length > 2 && '[@container(min-width:22rem)]:grid-cols-3 [@container(min-width:22rem)]:gap-2.5')}
        >
          {presets.map((p, i) => {
            const on = chosen === p.id;
            const pending = isPending(`use:${p.id}`);
            // Roving focus (one tab stop): arrows move between looks, Enter/Space picks one.
            const tabStop = chosen && presets.some((x) => x.id === chosen) ? on : i === 0;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={`${p.name}: ${p.tagline}`}
                tabIndex={tabStop ? 0 : -1}
                aria-disabled={anyPending || undefined}
                onClick={() => {
                  if (on || anyPending) return;
                  if (doc && switchWords(doc)) setAsking(p);
                  else use(p);
                }}
                className={cn(
                  `group relative min-w-0 overflow-hidden rounded-xl border bg-[var(--ds-surface-strong)] text-left ${FOCUS_RING} aria-disabled:cursor-wait`,
                  'motion-safe:transition-[transform,border-color,box-shadow] motion-safe:duration-200',
                  on ? 'border-ds-accent/60 ring-2 ring-ds-accent/25' : 'border-[var(--ds-hairline)] hover:border-ds-accent/35 motion-safe:hover:-translate-y-px'
                )}
              >
                <span className="relative block aspect-[4/5] w-full overflow-hidden bg-[var(--ds-well)]" aria-hidden>
                  <LookArt presetId={p.id} size="tile" alt="" className="absolute inset-0" />
                  {(on || pending) && (
                    <span className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--ds-accent-fill)] text-[var(--ds-on-accent)] shadow-sm">
                      {pending ? <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden /> : <Check className="h-3.5 w-3.5" aria-hidden />}
                    </span>
                  )}
                </span>
                <span className="block px-2.5 py-2">
                  <span className="block truncate text-[12.5px] font-semibold text-[var(--ds-ink)]">{p.name}</span>
                  {/* No `block` here: it would override the -webkit-box that line-clamp needs, so the clamp (and its ellipsis)
                      never applied and a tagline was cut mid-word. TWO_LINE_TEXT also breaks a word wider than a narrow tile
                      (the 768 split's ~69 px text box: "screentones,"), hyphenated where the browser can, so it never spills out. */}
                  <span data-style-tagline="" className={`mt-0.5 ${TWO_LINE_TEXT} hyphens-auto text-[11.5px] leading-snug text-[var(--ds-muted)]`}>
                    {p.tagline}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {asking && doc && <SwitchLook doc={doc} to={asking} className="mt-3" onKeep={() => setAsking(null)} onSwitch={() => use(asking)} />}
      {/* Said politely when it changes: a pick posts nothing in the chat. */}
      <div role="status" className="empty:hidden">
        {inUse && (
          <p className={cn('m-0 mt-3 text-[13px] leading-snug', INK, WRAP_TEXT)}>
            Your book now uses <strong className="font-semibold">{inUse.name}</strong>
            {undoesPick(studio, inUse.name) && (
              <>
                {' · '}
                <button type="button" onClick={(e) => studio.undo(e.currentTarget)} className={cn('tap-target font-medium underline underline-offset-2', FOCUS_RING)}>
                  Undo
                </button>
              </>
            )}
          </p>
        )}
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] leading-snug text-[var(--ds-muted)]">
        <span>{STYLE_PRESETS_FREE_NOTE}</span>
        <button type="button" onClick={() => { askForLooks(); studio.setTab('style'); }} className={cn('tap-target font-medium underline underline-offset-2', INK, FOCUS_RING)}>
          All looks
        </button>
      </p>
    </CardShell>
  );
};

export default StylePresetsCard;
