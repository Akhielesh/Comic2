// Font picker (lettering.md §7.4): every self-hosted lettering face, each name shown in its own face through the
// specimen sprite (fontSpecimens.ts: one image, so browsing the list downloads no face), with its licence badge and role. Faces that do not cover the
// comic's script say so honestly ("Telugu uses Noto Sans Telugu"). Easy view: six friendly chips.

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { FONT_REGISTRY, fontCoversLanguage, fontFaceMeta, fontFamilyStack, resolveLetteringFont } from '../../../shared/comic/lettering/fonts';
import type { FontId, LatinFontId } from '../../../shared/comic/lettering/style';
import { languageSpec } from '../../../shared/comic/languages';
import { languageName } from '../../../shared/appLanguage';
import { ensureFonts } from './fontLoader';
import { fontSpecimenStyle } from './fontSpecimens';
import { PRO_FONT_ROLES } from '../../../shared/comic/lettering/proFonts';
import { proFieldsWritable, proFontIds } from '../editor/inspector/proSwitch';
import { cx } from '../board/ui';
import { DENSITY, RADIUS_PILL } from '../../chat/studioDesign';

const ROLE: Record<LatinFontId, string> = {
  'comic-neue': 'Classic dialogue',
  bangers: 'Sound effects, shouts',
  'patrick-hand': 'Handwritten',
  kalam: 'Handwritten · Hindi',
  'shantell-sans': 'Manga, webtoon',
  andika: 'Early readers',
  atkinson: 'Most legible',
  'luckiest-guy': 'Kids titles, SFX',
  'permanent-marker': 'Marker, indie',
  'special-elite': 'Typewriter captions',
  ultra: 'Retro display',
  'dela-gothic-one': 'Manga SFX'
};
export const LATIN_FONTS: LatinFontId[] = [
  'comic-neue', 'andika', 'atkinson', 'patrick-hand', 'kalam', 'shantell-sans',
  'bangers', 'luckiest-guy', 'permanent-marker', 'special-elite', 'ultra', 'dela-gothic-one'
];
/** The Easy view's friendly six. */
export const EASY_FONTS: LatinFontId[] = ['comic-neue', 'andika', 'patrick-hand', 'shantell-sans', 'atkinson', 'bangers'];

const labelOf = (id: FontId) => FONT_REGISTRY[id]?.label ?? String(id).split('-').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');

/** A Pro face's role line (PE-FONTS's PRO_FONT_ROLES; a named import since PE-FONTS merged, PE-INSPECT wave note 9). */
const proRoleOf = (id: string): string | undefined =>
  Object.prototype.hasOwnProperty.call(PRO_FONT_ROLES, id) ? (PRO_FONT_ROLES as Readonly<Record<string, string>>)[id] : undefined;

/**
 * The Easy chips for a lettering language: the friendly six for Latin-script languages; otherwise every
 * face that really letters the language — its own script faces (dialogue, legible, SFX) and any registry
 * face that covers the script (Kalam writes Devanagari) — in that order, no duplicates.
 */
export const easyFontsFor = (lang: string): FontId[] => {
  const spec = languageSpec(lang);
  if (!spec || spec.script === 'Latn') return EASY_FONTS;
  const own: FontId[] = [spec.fonts.dialogue, spec.fonts.legible, spec.fonts.sfx];
  return [...new Set<FontId>([...own, ...LATIN_FONTS.filter((f) => fontCoversLanguage(f, lang))])];
};

export interface FontPickerProps {
  value: FontId | undefined;
  onChange(id: FontId): void;
  /** The lettering language (script coverage notes). */
  lang: string;
  /** Easy chips instead of the full list. */
  simple?: boolean;
  label?: string;
  /** Pro Edit: list the Pro faces (PRO_FONT_IDS) after the base ones — only while Pro fields are writable (a Pro
   *  font is a Pro field; C-9). The open list shows each face's specimen, so no face loads to browse it. */
  pro?: boolean;
}

export const FontPicker: React.FC<FontPickerProps> = ({ value, onChange, lang, simple, label = 'Font', pro }) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // An open list closes on a press anywhere outside it (it never lingers over the other controls).
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open]);
  const spec = languageSpec(lang);
  // Script faces the comic's language can use (non-Latin languages only).
  const options: FontId[] = useMemo(() => {
    const extra = spec && spec.script !== 'Latn' ? [...new Set([spec.fonts.dialogue, spec.fonts.legible, spec.fonts.sfx])].filter((f) => !LATIN_FONTS.includes(f as LatinFontId)) : [];
    const proFaces = pro && proFieldsWritable() ? (proFontIds() as readonly string[] as readonly FontId[]).filter((f) => !LATIN_FONTS.includes(f as LatinFontId)) : [];
    return [...extra, ...LATIN_FONTS, ...proFaces];
  }, [spec, pro]);
  const proSet = useMemo(() => new Set<string>(proFontIds()), []);
  const shown = simple ? easyFontsFor(lang) : options;

  // The Easy chips are live text in their own faces, so those six load (free; files are cached). The open list draws
  // each name from the specimen sprite instead, so opening it fetches no face (PE-FONTS wave note 6).
  useEffect(() => {
    if (simple) void ensureFonts(shown, { weights: [400, 700] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simple]);
  useEffect(() => {
    if (!open) return;
    const i = Math.max(0, options.indexOf(value as FontId));
    setActive(i);
    listRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const note = (f: FontId): string | undefined => {
    if (!spec || spec.script === 'Latn' || fontCoversLanguage(f, lang)) return undefined;
    const used = resolveLetteringFont(f, 'speech', lang);
    return `${languageName(spec.code)} text uses ${labelOf(used.fontId)}`;
  };

  if (simple) {
    // A non-Latin comic (Hindi, Telugu, …): Latin-only faces would never be used for its text (the resolver
    // falls back to the script's own face), so the Easy chips are the faces that CAN letter it, the one in
    // use is the one checked, and a visible line says why (never a tooltip-only hint — LE-10).
    const chips = easyFontsFor(lang);
    const scriptOnly = !!spec && spec.script !== 'Latn';
    const current = scriptOnly && value ? resolveLetteringFont(value, 'speech', lang).fontId : value;
    return (
      <div className="min-w-0 space-y-1">
        <div role="radiogroup" aria-label={label} aria-describedby={scriptOnly ? `${id}-script` : undefined} className="flex flex-wrap gap-1.5">
          {chips.map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={current === f}
              title={`${labelOf(f)} — ${(ROLE as Record<string, string>)[f] ?? `${spec ? languageName(spec.code) : 'Script'} face`}`}
              onClick={() => onChange(f)}
              className={cx(
                RADIUS_PILL,
                'border px-2.5 py-1 text-[13px] leading-none transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)] coarse:min-h-11 coarse:px-3.5 coarse:text-[14px]',
                current === f ? 'border-[var(--ds-accent)] bg-[var(--ds-accent-soft)] text-[var(--ds-ink)]' : 'border-[var(--ds-hairline)] text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]'
              )}
              style={{ fontFamily: fontFamilyStack(f) }}
            >
              {labelOf(f)}
            </button>
          ))}
        </div>
        {scriptOnly && (
          <p id={`${id}-script`} data-testid="font-script-note" className="text-[11px] leading-snug text-[var(--ds-muted)]">
            Only faces that can write {languageName(spec!.code)} are shown — Latin-only faces (Bangers, Comic Neue…) would never be used for its text.
          </p>
        )}
      </div>
    );
  }

  const choose = (f: FontId) => {
    onChange(f);
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <div ref={rootRef} className="relative min-w-0">
      <span id={`${id}-label`} className="mb-1 block text-[11.5px] font-medium text-[var(--ds-muted)]">
        {label}
      </span>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-value`}
        onClick={() => setOpen((v) => !v)}
        className={`flex min-h-9 w-full min-w-0 items-center gap-2 rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] px-2.5 text-left text-[14px] text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)] ${DENSITY.coarse}`}
        data-slot="font-picker-trigger"
      >
        <span id={`${id}-value`} className="min-w-0 flex-1 truncate" style={{ fontFamily: value ? fontFamilyStack(value) : undefined }}>
          {value ? labelOf(value) : 'Mixed'}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)]" aria-hidden />
      </button>
      {open && (
        <ul
          ref={listRef}
          role="listbox"
          tabIndex={-1}
          aria-labelledby={`${id}-label`}
          aria-activedescendant={`${id}-opt-${active}`}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(options.length - 1, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              choose(options[active]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setOpen(false);
              buttonRef.current?.focus();
            }
          }}
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-raised,var(--ds-surface-strong))] p-1 shadow-[0_12px_40px_rgba(0,0,0,0.22)] focus:outline-none"
        >
          {options.map((f, i) => {
            const meta = fontFaceMeta(f);
            const n = note(f);
            const specimen = fontSpecimenStyle(f);
            return (
              <li
                key={f}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={value === f}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(f)}
                className={cx('flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5', i === active ? 'bg-[var(--ds-hover)]' : '')}
              >
                <span className="min-w-0 flex-1">
                  {specimen ? (
                    <>
                      <span aria-hidden data-font-specimen={f} className="block max-w-full text-[var(--ds-ink)]" style={specimen} />
                      <span className="sr-only">{labelOf(f)}</span>
                    </>
                  ) : (
                    <span className="block truncate text-[15px] leading-tight text-[var(--ds-ink)]" style={{ fontFamily: fontFamilyStack(f) }}>
                      {labelOf(f)}
                    </span>
                  )}
                  <span className="block truncate text-[11px] text-[var(--ds-muted)]">
                    {(ROLE as Record<string, string>)[f] ?? (proSet.has(f) ? proRoleOf(f) ?? 'Pro face' : 'Script face')}
                    {n ? ` · ${n}` : ''}
                  </span>
                </span>
                <span className="shrink-0 rounded-full border border-[var(--ds-hairline)] px-1.5 py-px text-[9.5px] font-medium tabular-nums text-[var(--ds-muted)]" title="Font licence">
                  {meta?.license === 'Apache-2.0' ? 'Apache' : 'OFL'}
                </span>
                {value === f && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--ds-accent)]" aria-hidden />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default FontPicker;
