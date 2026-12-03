// The public reader's cover card (reader.md §2.1, sharing.md §7.2): the cover on the reading-room
// colour, the title, logline, "by …", page count and reading direction, then **Read** (the immersive
// reader with its cover intro). It paints instantly from the server-injected boot card, before the comic itself arrives.
// The room is the same in both themes (like the immersive reader), so its ink is fixed white.
// Its words come in the reader's language (`labels`, from readerStrings; English when absent) and the card declares that
// language and its direction (`chromeLang`: an Arabic or Urdu card reads right to left, so "صُنعت باستخدام Comic Studio"
// keeps its order); the title and logline declare the language they are written in (`lang`), so a screen reader reads
// each in the right voice.

import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Rows3, Sparkles } from 'lucide-react';
import { dirOf } from '../../../shared/comic/languages';
import type { ContentRating } from '../../../shared/comic/safety';
import { FONT_DISPLAY, ON_ACCENT_TEXT } from '../../chat/studioDesign';
import { RatingBadge } from '../safety/RatingBadge';
import type { ReaderLanguageSlot } from '../i18n/ReaderLanguagePicker';
import './readerCoverCard.css';

export interface ReaderCoverCardProps {
  title: string;
  logline?: string;
  /** Public creator name (only when the author chose to show it). */
  creator?: string;
  coverUrl?: string;
  /** The cover's own description; without it the image is named by `labels.coverOf` in the chrome's language. */
  coverAlt?: string;
  /** The language `coverAlt` is written in (a BCP 47 tag) when it is not the chrome's: the image says so. */
  coverAltLang?: string;
  fallbackCoverUrl?: string;
  /** Cover width / height. */
  aspect?: number;
  pageCount?: number;
  kindLabel?: string;
  rtl?: boolean;
  rating?: ContentRating;
  /** #rrggbb from the share card: tints the room. */
  themeColor?: string;
  /** The comic is still on its way (buttons wait, the cover already shows). */
  loading?: boolean;
  languageChoice?: ReaderLanguageSlot;
  onRead(): void;
  /** Read inline, on this page (no full screen). */
  onReadHere?(): void;
  /** Footer call to action (hidden in embeds). */
  cta?: { label: string; href: string };
  labels?: {
    read?: string;
    readHere?: string;
    opening?: string;
    readsRightToLeft?: string;
    chooseLanguage?: string;
    byCreator?: (name: string) => string;
    pageCount?: (n: number) => string;
    coverOf?: (title: string) => string;
    loadingCover?: string;
    coverUnavailable?: string;
  };
  /** The reading language the card's own words are in (its lang and direction). */
  chromeLang?: string;
  /** The language the title is written in (the edition's, or the source's when the edition kept it). */
  lang?: string;
  /** The logline's language, when it differs from the title's. */
  loglineLang?: string;
  onCoverReady?(): void;
  onReadingIntent?(): void;
  /** The cover image failed (expired link). */
  onCoverError?(): void;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

const roomBackground = (themeColor?: string): string => {
  // No colour of the comic's own: a faint glow of the reader's paper over the room (tokens only, both content-side).
  if (!themeColor || !HEX.test(themeColor)) return 'radial-gradient(120% 90% at 50% 30%, color-mix(in srgb, var(--ds-reader-paper-back) 6%, transparent), transparent 70%), var(--ds-reader-room)';
  const r = parseInt(themeColor.slice(1, 3), 16);
  const g = parseInt(themeColor.slice(3, 5), 16);
  const b = parseInt(themeColor.slice(5, 7), 16);
  return `radial-gradient(120% 90% at 50% 30%, rgba(${r},${g},${b},0.28), transparent 70%), var(--ds-reader-room)`;
};

const BTN =
  'press inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-[14px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--ds-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ds-reader-room)] disabled:cursor-wait disabled:opacity-60 touch-manipulation';

export const ReaderCoverCard: React.FC<ReaderCoverCardProps> = ({
  title,
  logline,
  creator,
  coverUrl,
  coverAlt,
  coverAltLang,
  fallbackCoverUrl,
  aspect,
  pageCount,
  kindLabel,
  rtl,
  rating,
  themeColor,
  loading,
  languageChoice,
  onRead,
  onReadHere,
  cta,
  labels,
  onCoverReady,
  onReadingIntent,
  onCoverError,
  chromeLang,
  lang,
  loglineLang
}) => {
  const langOf = (tag?: string) => (tag ? { lang: tag, dir: dirOf(tag) } : {});
  const a = aspect && Number.isFinite(aspect) && aspect > 0.2 && aspect < 5 ? aspect : 2 / 3;
  const coverImage = useRef<HTMLImageElement>(null);
  const [failedCovers, setFailedCovers] = useState<string[]>([]);
  const visibleCover = [coverUrl, fallbackCoverUrl].find((url) => url && !failedCovers.includes(url));
  useEffect(() => {
    const img = coverImage.current;
    if (!loading && (!visibleCover || (img?.complete && img.naturalWidth > 0))) onCoverReady?.();
  }, [loading, onCoverReady, visibleCover]);
  const meta = [
    creator ? labels?.byCreator?.(creator) || `by ${creator}` : null,
    kindLabel || null,
    typeof pageCount === 'number' && pageCount > 0 ? labels?.pageCount?.(pageCount) || `${pageCount} ${pageCount === 1 ? 'page' : 'pages'}` : null,
    rtl ? labels?.readsRightToLeft || 'Reads right to left' : null
  ].filter(Boolean) as string[];
  return (
    <section
      data-testid="reader-cover-card"
      aria-label={title}
      {...langOf(chromeLang)}
      className="reader-cover-card relative flex min-h-full w-full flex-col items-center justify-center overflow-hidden px-4 py-6 text-white"
      style={{ background: roomBackground(themeColor) }}
    >
      <div className="reader-cover-card-content flex w-full max-w-[min(100%,34rem)] flex-col items-center gap-4">
        <div
          className="reader-cover-card-art relative overflow-hidden rounded-[6px] bg-white/5 shadow-[0_18px_50px_rgba(0,0,0,0.55)]"
          // Fits the room: never taller than ~52% of the viewport, never wider than the column.
          style={{ aspectRatio: String(a), width: `min(100%, calc(52dvh * ${a.toFixed(4)}), 22rem)` }}
        >
          {visibleCover ? (
            <img
              ref={coverImage}
              src={visibleCover}
              alt={coverAlt || labels?.coverOf?.(title) || `Cover of ${title}`}
              {...(coverAlt ? langOf(coverAltLang) : {})}
              className="absolute inset-0 h-full w-full object-cover"
              decoding="async"
              fetchPriority="high"
              onLoad={() => !loading && onCoverReady?.()}
              onError={() => {
                setFailedCovers((current) => [...current, visibleCover]);
                onCoverError?.();
              }}
            />
          ) : (
            <div className="absolute inset-0 grid place-items-center text-white/50" role="img" aria-label={loading ? labels?.loadingCover || 'Loading cover' : labels?.coverUnavailable || 'Cover unavailable'}>
              <BookOpen className="size-7" aria-hidden />
            </div>
          )}
        </div>
        <div className="reader-cover-card-details flex w-full min-w-0 flex-col items-center gap-4">
          <div className="reader-cover-card-summary flex w-full min-w-0 flex-col items-center gap-1.5 text-center">
            <h1 className={`max-w-full text-[22px] font-semibold leading-tight tracking-tight [overflow-wrap:anywhere] sm:text-[26px] ${FONT_DISPLAY}`} {...langOf(lang)}>
              {title}
            </h1>
            {logline && (
              <p className="line-clamp-3 max-w-full text-[14px] leading-snug text-white/75 [overflow-wrap:anywhere]" {...langOf(loglineLang ?? lang)}>
                {logline}
              </p>
            )}
            {(meta.length > 0 || rating) && (
              <div className="reader-cover-card-meta flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[12px] text-white/70">
                {rating && <RatingBadge rating={rating} />}
                {meta.map((m, i) => (
                  <span key={m} className="inline-flex min-w-0 items-center gap-2">
                    {i > 0 || rating ? <span aria-hidden>·</span> : null}
                    <span className="min-w-0 truncate">{m}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
          {languageChoice && (
            <label className="flex w-full max-w-64 flex-col gap-1.5 text-start text-[13px] font-medium text-white/90">
              {labels?.chooseLanguage || 'Choose a language'}
              <select
                value={languageChoice.current}
                onChange={(event) => languageChoice.onChange(event.currentTarget.value)}
                className="min-h-11 w-full rounded-xl border border-white/30 bg-[var(--ds-reader-room)] px-3 text-[16px] text-white outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-accent)]"
              >
                {languageChoice.options.map(({ code, label, native }) => (
                  <option key={code} value={code} lang={code} dir={dirOf(code)}>{native && native !== label ? `${native} (${label})` : label}</option>
                ))}
              </select>
            </label>
          )}
          <div className="reader-cover-card-actions flex max-w-full flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onRead}
              onFocus={onReadingIntent}
              onPointerEnter={onReadingIntent}
              disabled={loading}
              aria-busy={loading || undefined}
              className={`${BTN} bg-[var(--ds-accent)] ${ON_ACCENT_TEXT} hover:bg-[var(--ds-accent-hover)]`}
            >
              <BookOpen className="h-4 w-4" aria-hidden /> {loading ? labels?.opening || 'Opening…' : labels?.read || 'Read'}
            </button>
          </div>
          {onReadHere && (
            <button
              type="button"
              onClick={onReadHere}
              onFocus={onReadingIntent}
              onPointerEnter={onReadingIntent}
              disabled={loading}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-[13px] text-white/75 underline-offset-4 outline-none hover:text-white hover:underline focus-visible:ring-2 focus-visible:ring-[var(--ds-accent)] disabled:opacity-50"
            >
              <Rows3 className="h-3.5 w-3.5" aria-hidden /> {labels?.readHere || 'Read on this page'}
            </button>
          )}
        </div>
      </div>
      {cta && (
        <a
          href={cta.href}
          className="mt-6 inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full px-3 text-[12px] text-white/60 outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-[var(--ds-accent)]"
          style={{ marginBottom: 'var(--sa-bottom)' }}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {/* Wraps rather than cutting off at narrow widths (320 px). */}
          <span className="min-w-0 text-balance [overflow-wrap:anywhere]">{cta.label}</span>
        </a>
      )}
    </section>
  );
};

export default ReaderCoverCard;
