// Reader HUD (reader.md §2.2): glass chips follow the room lighting. Top: close, title and position,
// then language, layout, Read to me, settings and fullscreen. Bottom: the page scrubber (the Read to me bar takes its
// place while it reads or waits paused; ready, a small Read to me pill sits beside it).
// Auto-hides; padding follows safe areas; every control is ≥ 44 px. Every label is in the app's language (readerStrings
// `appT`: English, owner decision 24), whatever edition is on screen; the title and a chapter's name are the comic's
// own words and say which language they are in.

import React from 'react';
import { AudioLines, Columns2, Download, Maximize2, Minimize2, NotebookPen, Settings2, Share2, Square, X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { ReaderLanguagePicker, type ReaderLanguageSlot } from '../i18n/ReaderLanguagePicker';
import { dirOf } from '../../../shared/comic/languages';
import { appT } from '../i18n/readerStrings';
import type { LayoutPref } from './readerLayout';

export const glass = 'bg-[var(--ds-reader-glass)] text-[var(--ds-reader-hud-ink)] backdrop-blur-md';

export const HudButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean; children: React.ReactNode }
> = ({ label, active, children, className, ...rest }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    aria-pressed={active === undefined ? undefined : active}
    // cn: a caller's size or padding wins over the defaults (the Read to me bar's fixed 44 px circles).
    className={cn(
      'press inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium outline-none transition-colors',
      'focus-visible:ring-2 focus-visible:ring-[var(--ds-reader-hud-focus)] disabled:opacity-40',
      active ? 'bg-[var(--ds-reader-hud-active)]' : 'hover:bg-[var(--ds-reader-hud-hover)]',
      className
    )}
    {...rest}
  >
    {children}
  </button>
);

/** PUB-3: where this story sits in its collection (a segment per story) and the way back to the contents. */
export const StoryStrip: React.FC<{ n: number; count: number; title: string; contentsHref: string; hidden?: boolean }> = ({ n, count, title, contentsHref, hidden }) => (
  <div className="mt-0.5 flex min-w-0 items-center gap-2 text-[11px] text-[var(--ds-reader-hud-muted)]" lang="en" dir="ltr" data-testid="reader-hud-story">
    <span className="flex shrink-0 gap-0.5" aria-hidden>
      {Array.from({ length: Math.min(count, 12) }, (_, i) => (
        <span key={i} className={`h-1 w-3 rounded-full ${i + 1 === n ? 'bg-[var(--ds-reader-hud-ink)]' : 'bg-[var(--ds-reader-hud-muted)] opacity-40'}`} />
      ))}
    </span>
    <span className="truncate">
      Story {n} of {count} ·{' '}
      <a href={contentsHref} className={`underline ${hidden ? 'pointer-events-none' : 'pointer-events-auto'}`} data-no-turn aria-label={`Contents of ${title}`} tabIndex={hidden ? -1 : undefined}>
        Contents
      </a>
    </span>
  </div>
);

export interface ReaderHudProps {
  visible: boolean;
  title: string;
  /** The language the title is written in (the edition's when it is translated, else the source's). */
  titleLang?: string;
  counter: string;
  chapter?: string;
  /** The language the chapter's name is written in (the comic's own: chapter names are never translated). */
  chapterLang?: string;
  /**
   * PUB-3: the collection this story is read in. A segmented strip (one segment per story, this one filled) and "Story 2
   * of 4 · Contents" (a link back to the collection's contents). English, in the HUD's own inks.
   */
  story?: { n: number; count: number; title: string; contentsHref: string };
  /**
   * Storyboard mode (dr-storyboard, the owner's studio only): "Storyboard: not drawn yet" after the counter (the page
   * number stays first, so a phone's truncated line keeps it), in the HUD's own ink (never a colour). English, like the
   * rest of the storyboard's words, and marked so.
   */
  note?: string;
  compact: boolean;
  language?: ReaderLanguageSlot;
  layout: { effective: 'single' | 'spread' | 'scroll' | 'strip'; allowSpread: boolean; show: boolean };
  onLayout(pref: LayoutPref): void;
  onSettings(): void;
  settingsOpen: boolean;
  fullscreen: { on: boolean; supported: boolean };
  onFullscreen(): void;
  onClose(): void;
  onShare?: () => void;
  onDownload?: () => void;
  downloadBusy?: boolean;
  scrubber: React.ReactNode;
  /** Handmade Books, the owner's reader only: flip the page on screen to the handwritten page it came from. */
  theirPage?: { on: boolean; onToggle(): void };
  /**
   * Read to me (fn-readaloud): shown only when this device has a voice for the edition's language and the book has
   * words to read. It only reads, so every reader (studio, shared, public) has it.
   */
  readAloud?: { on: boolean; onToggle(): void };
  /** The HUD fades but stays in the accessibility tree; keyboard focus brings it back. */
  onFocusWithin(): void;
}

/**
 * While hidden, nothing in a HUD row takes a tap: the rows are pointer-events-none AND so is every
 * descendant (the bars, the language picker and the host's scrubber set pointer-events-auto on
 * themselves, which would otherwise win). A tap on an invisible "Close reader" must never close the
 * reader — it falls through to the stage, which brings the HUD back. Keyboard focus still reaches the
 * controls (no `inert`): focusing one shows the HUD again (onFocusWithin).
 */
export const HUD_HIDDEN_ROW = 'pointer-events-none [&_*]:!pointer-events-none';

/**
 * The HUD rows show and hide on the reader motion tokens (reader.md §5.1): the skinned --ds-motion-medium and
 * --ds-ease, opacity and transform only; reduced motion keeps the opacity fade alone.
 */
export const HUD_ROW_MOTION = 'transition-[opacity,transform] duration-[var(--ds-reader-hud-motion)] ease-[var(--ds-ease)] motion-reduce:transition-opacity';

export const ReaderHud: React.FC<ReaderHudProps> = (p) => {
  const hidden = !p.visible;
  const t = appT;
  const bar = `${hidden ? 'pointer-events-none' : 'pointer-events-auto'} flex items-center gap-1 rounded-full p-1 shadow-[0_8px_30px_rgba(0,0,0,0.35)]`;
  return (
    <div
      className="pointer-events-none absolute inset-0 z-[40]"
      data-testid="reader-hud"
      data-visible={p.visible ? 'true' : 'false'}
      onFocusCapture={p.onFocusWithin}
    >
      <div
        className={[
          'absolute inset-x-0 top-0 flex items-start justify-between gap-2 px-[max(12px,var(--sa-left))] pr-[max(12px,var(--sa-right))] pt-[max(10px,var(--sa-top))]',
          HUD_ROW_MOTION,
          hidden ? `${HUD_HIDDEN_ROW} -translate-y-1.5 opacity-0` : 'opacity-100'
        ].join(' ')}
      >
        {/* The title chip gives way (truncates) so the controls never wrap or overflow, even at 320 px. */}
        <div className={`${bar} ${glass} min-w-0 max-w-[min(560px,60%)] shrink pe-3`}>
          <HudButton label={t('closeReader')} onClick={p.onClose}>
            <X className="h-5 w-5" aria-hidden />
          </HudButton>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[13px] font-semibold" lang={p.titleLang} dir={p.titleLang ? dirOf(p.titleLang) : undefined}>
              {p.title}
            </p>
            <p className="truncate text-[11px] tabular-nums text-[var(--ds-reader-hud-muted)]" data-testid="reader-hud-counter">
              {/* The page counter leads: it is what changes as the reader turns, so a phone's truncated line keeps it. */}
              {p.counter}
              {p.note ? (
                <>
                  {' · '}
                  <span lang="en" dir="ltr" className="font-medium text-[var(--ds-reader-hud-ink)]" data-testid="reader-hud-note">
                    {p.note}
                  </span>
                </>
              ) : null}
              {p.chapter ? (
                <>
                  {' · '}
                  <span lang={p.chapterLang} dir={p.chapterLang ? dirOf(p.chapterLang) : undefined} data-testid="reader-hud-chapter">
                    {p.chapter}
                  </span>
                </>
              ) : null}
            </p>
            {p.story && <StoryStrip {...p.story} hidden={hidden} />}
          </div>
        </div>
        <div className={`${bar} ${glass} shrink-0 justify-end`}>
          {p.language && p.language.options.length > 1 && (
            <div className={`${hidden ? 'pointer-events-none' : 'pointer-events-auto'} min-w-0`} data-no-turn>
              <ReaderLanguagePicker {...p.language} compact={p.compact} />
            </div>
          )}
          {p.layout.show && !p.compact && (p.layout.allowSpread || p.layout.effective === 'spread') && (
            <HudButton
              label={p.layout.effective === 'spread' ? t('onePageAtATime') : t('facingPages')}
              onClick={() => p.onLayout(p.layout.effective === 'spread' ? 'single' : 'spread')}
            >
              {p.layout.effective === 'spread' ? <Square className="h-5 w-5" aria-hidden /> : <Columns2 className="h-5 w-5" aria-hidden />}
            </HudButton>
          )}
          {p.onShare && !p.compact && (
            <HudButton label={t('shareComic')} onClick={p.onShare}>
              <Share2 className="h-5 w-5" aria-hidden />
            </HudButton>
          )}
          {p.onDownload && !p.compact && (
            <HudButton label={p.downloadBusy ? t('preparingDownload') : t('download')} onClick={p.onDownload} disabled={p.downloadBusy}>
              <Download className="h-5 w-5" aria-hidden />
            </HudButton>
          )}
          {p.theirPage && (
            <HudButton label={p.theirPage.on ? t('backToComicPage') : t('theirPage')} active={p.theirPage.on} onClick={p.theirPage.onToggle} aria-controls={p.theirPage.on ? 'immersive-their-page' : undefined} data-testid="reader-hud-their-page">
              <NotebookPen className="h-5 w-5" aria-hidden />
            </HudButton>
          )}
          {p.readAloud && (
            <HudButton label={t('readToMe')} active={p.readAloud.on} onClick={p.readAloud.onToggle} data-testid="reader-hud-read-to-me">
              <AudioLines className="h-5 w-5" aria-hidden />
            </HudButton>
          )}
          <HudButton label={t('readerSettings')} active={p.settingsOpen} onClick={p.onSettings} aria-haspopup="dialog" aria-expanded={p.settingsOpen}>
            <Settings2 className="h-5 w-5" aria-hidden />
          </HudButton>
          {p.fullscreen.supported && (
            <HudButton label={p.fullscreen.on ? t('exitFullScreen') : t('fullScreen')} onClick={p.onFullscreen}>
              {p.fullscreen.on ? <Minimize2 className="h-5 w-5" aria-hidden /> : <Maximize2 className="h-5 w-5" aria-hidden />}
            </HudButton>
          )}
        </div>
      </div>

      <div
        className={[
          'absolute inset-x-0 bottom-0 flex justify-center px-[max(12px,var(--sa-left))] pr-[max(12px,var(--sa-right))] pb-[max(10px,var(--sa-bottom))]',
          HUD_ROW_MOTION,
          hidden ? `${HUD_HIDDEN_ROW} translate-y-1.5 opacity-0` : 'opacity-100'
        ].join(' ')}
      >
        {p.scrubber}
      </div>
    </div>
  );
};

export default ReaderHud;
