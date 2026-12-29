// The translation's result in the conversation (i18n.md §10.4): how many languages, one short line per language with
// its state, and one next move. Owner: P1-I18N. It reads LIVE doc state (never a snapshot), so the card in an older
// message shows the editions as they are now.
//
// The list says a language is Ready, or what it still needs from the person ("1 line to review"); those that need
// something come first. Line counts, corrections and notes wait under Details. Something true of every language at once
// (words painted into the pages, a painted cover title) is said once, never per language.

import React, { useId, useState } from 'react';
import { Check, ChevronDown, CircleAlert, Globe, LoaderCircle } from 'lucide-react';
import type { Card, ComicDoc } from '../../../shared/comic/doc';
import { editionProgress, editionReadiness, i18nOf, type ReadinessIssue } from '../../../shared/comic/i18n';
import { AUTO_CORRECTED_NOTE } from '../../../shared/comic/translationPlan';
import { languageSpec } from '../../../shared/comic/languages';
import { languageName } from '../../../shared/appLanguage';
import { LanguageName } from './LanguageName';
import type { CardProps } from '../extensions';
import { FOCUS_RING, TONE_TEXT, TRANSITION, WRAP_TEXT } from '../../chat/studioDesign';
import { CardShell, GhostButton, PrimaryButton, cx, plural } from '../conversation/ui';

type TranslationCardData = Extract<Card, { type: 'translation' }>;

/** One language's live state for the card and the Languages tab. */
export function editionSummary(doc: Parameters<typeof editionProgress>[0], lang: string) {
  const p = editionProgress(doc, lang);
  const r = editionReadiness(doc, lang);
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 100;
  const blocking = r.issues.filter((i) => i.blocking);
  return { p, r, pct, blocking, exists: !!i18nOf(doc).editions[lang] };
}

type Summary = ReturnType<typeof editionSummary>;

/** True of every language at once: painted lettering and a painted cover title. */
const isBookIssue = (i: ReadinessIssue): boolean => i.code === 'in_art_pages' || i.code === 'cover_in_art';
const lineIssues = (s: Summary): ReadinessIssue[] => s.blocking.filter((i) => !isBookIssue(i));
/** Said once for the book, never once per language. */
const PAINTED_NOTE = 'The words are painted into your pages, so readers would still see the original until the pages are redrawn without text.';
/** Lines a person must look at: flagged, waiting for the review, or changed since. */
const toReview = (s: Summary): number => lineIssues(s).reduce((n, i) => n + (i.code === 'missing' ? 0 : i.count), 0);

/** A language's state in two or three words. `needs`: the person has something to do. */
export const editionState = (s: Summary, working: boolean): { text: string; tone: 'ready' | 'needs' | 'quiet' } => {
  if (working && s.p.done < s.p.total) return { text: s.p.done ? `${s.p.done} of ${s.p.total} lines` : 'Waiting', tone: 'quiet' };
  if (!s.exists) return { text: 'Not started', tone: 'needs' };
  const review = toReview(s);
  const parts = [review ? `${plural(review, 'line')} to review` : '', s.p.missing ? `${s.p.missing} missing` : ''].filter(Boolean);
  if (parts.length) return { text: parts.join(', '), tone: 'needs' };
  return { text: s.r.publishable ? 'Ready' : 'Translated', tone: 'ready' };
};

const everyLine = (s: Summary): boolean => s.exists && s.p.done === s.p.total;

/** What Details says about one language beyond "every line is there": missing lines, what the review changed, where to look. */
const detailOf = (doc: ComicDoc, lang: string, s: Summary): string => {
  if (!s.exists) return 'Not added yet.';
  const corrected = Object.values(i18nOf(doc).editions[lang]?.lines ?? {}).filter((t) => t.issue?.note?.startsWith(AUTO_CORRECTED_NOTE)).length;
  const issues = lineIssues(s).map((i) => (i.where ? `${i.text.replace(/\.$/, '')} (${i.where}).` : i.text));
  return [everyLine(s) ? '' : `${s.p.done} of ${plural(s.p.total, 'line')}.`, corrected ? `${plural(corrected, 'line')} corrected by the review.` : '', ...issues].filter(Boolean).join(' ');
};

export const TranslationCard: React.FC<CardProps<TranslationCardData>> = ({ card, studio }) => {
  const [open, setOpen] = useState(false);
  const detailsId = `tr-${useId().replace(/:/g, '')}`;
  const doc = studio.doc;
  if (!doc) return null;
  const langs = (card.languages || []).filter((l) => languageSpec(l));
  if (!langs.length) return null;
  const summaries = langs.map((lang) => ({ lang, s: editionSummary(doc, lang) }));
  const working = studio.busy && summaries.some(({ s }) => s.p.done < s.p.total);
  const rows = summaries.map((r) => ({ ...r, state: editionState(r.s, working) }));
  // What needs the person first, in the order the languages were asked for.
  const ordered = [...rows.filter((r) => r.state.tone === 'needs'), ...rows.filter((r) => r.state.tone !== 'needs')];
  const translated = rows.filter((r) => r.s.exists && r.s.p.done > 0 && r.s.p.missing === 0).length;
  const review = rows.reduce((n, r) => n + toReview(r.s), 0);
  const allReady = rows.every((r) => r.s.r.publishable);
  const painted = rows.some((r) => r.s.r.issues.some((i) => i.code === 'in_art_pages'));
  const count = langs.length;
  const title = working
    ? `Translating into ${count === 1 ? languageName(langs[0]) : `${count} languages`}`
    : count === 1
      ? translated
        ? `Translated into ${languageName(langs[0])}`
        : `${languageName(langs[0])} translation`
      : translated === count
        ? `Translated into ${count} languages`
        : translated
          ? `Translated into ${translated} of ${count} languages`
          : `${count} translations`;
  // The review opens at the first line that needs a look; a language with only missing lines opens the Languages tab.
  // Details names only the languages with something to tell; the rest are one sentence.
  const told = ordered.map((r) => ({ ...r, detail: detailOf(doc, r.lang, r.s) })).filter((r) => r.detail);
  const whole = rows.filter((r) => everyLine(r.s));
  const wholeNote = whole.length ? `${whole.length === count ? (count === 1 ? 'It has' : 'Every language has') : whole.length === 1 ? `${languageName(whole[0].lang)} has` : `${whole.length} languages have`} all ${plural(whole[0].s.p.total, 'line')}.` : '';
  const first = ordered.find((r) => toReview(r.s) > 0);
  const firstRef = first && lineIssues(first.s).find((i) => i.code !== 'missing')?.refs?.[0];
  const openReview = () =>
    first
      ? studio.runClientAction({ type: 'open_tab', tab: 'languages', review: { lang: first.lang, ...(firstRef ? { lineId: firstRef.lineId } : {}) } })
      : studio.setTab('languages');

  return (
    <CardShell
      title={title}
      icon={working ? <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <Globe className="h-4 w-4" aria-hidden />}
      aria-label={title}
      className="min-w-0 [container-type:inline-size]"
    >
      <ul role="list" className="-mt-1 grid min-w-0 gap-x-8 [@container(min-width:30rem)]:grid-cols-2">
        {ordered.map(({ lang, state }) => (
          <li key={lang} data-edition-state={state.tone} className="flex min-w-0 items-center justify-between gap-3 border-b border-[var(--ds-hairline-soft)] py-2 text-[13px] leading-5">
            <span className="min-w-0 truncate font-medium text-[var(--ds-ink)]">
              <LanguageName code={lang} ownClassName="ml-1.5 text-[12px] font-normal text-[var(--ds-muted)]" />
            </span>
            <span className={cx('inline-flex shrink-0 items-center gap-1 text-[12px] tabular-nums', state.tone === 'needs' ? 'font-medium text-[var(--ds-ink)]' : 'text-[var(--ds-muted)]')}>
              {state.tone === 'ready' && <Check className={cx('h-3.5 w-3.5', TONE_TEXT.success)} aria-hidden />}
              {state.tone === 'needs' && <CircleAlert className={cx('h-3.5 w-3.5', TONE_TEXT.warning)} aria-hidden />}
              {state.text}
            </span>
          </li>
        ))}
      </ul>
      {painted && <p className={cx('mt-3 text-[12px] leading-5 text-[var(--ds-muted)]', WRAP_TEXT)}>{PAINTED_NOTE}</p>}
      <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
        {!working &&
          (review > 0 ? (
            <PrimaryButton size="sm" className="tap-target" onClick={openReview}>
              Review {plural(review, 'line')}
            </PrimaryButton>
          ) : allReady ? (
            <PrimaryButton size="sm" className="tap-target" onClick={() => studio.runClientAction({ type: 'open_share' })}>
              Publish…
            </PrimaryButton>
          ) : painted ? (
            <PrimaryButton size="sm" className="tap-target" onClick={() => studio.setTab('languages')}>
              Set up lettering
            </PrimaryButton>
          ) : null)}
        {(working || (review === 0 && (allReady || !painted))) && (
          <GhostButton size="sm" className="tap-target" onClick={() => studio.setTab('languages')}>
            Open languages
          </GhostButton>
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? detailsId : undefined}
          onClick={() => setOpen((v) => !v)}
          className={cx('inline-flex items-center gap-1 rounded px-1 text-[12px] font-medium text-[var(--ds-muted)] hover:text-[var(--ds-ink)] coarse:min-h-11', TRANSITION, FOCUS_RING)}
        >
          Details
          <ChevronDown className={cx('h-3.5 w-3.5 transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
        </button>
      </div>
      {open && (
        <div id={detailsId} className="mt-3 min-w-0">
          {wholeNote && <p className={cx('text-[12px] leading-5 text-[var(--ds-muted)]', WRAP_TEXT)}>{wholeNote}</p>}
          {told.length > 0 && <dl className="mt-1 grid min-w-0 gap-y-2 text-[12px] leading-5 [@container(min-width:30rem)]:grid-cols-[auto_minmax(0,1fr)] [@container(min-width:30rem)]:gap-x-6 [@container(min-width:30rem)]:gap-y-1">
            {told.map(({ lang, detail }) => (
              <React.Fragment key={lang}>
                <dt className="font-medium text-[var(--ds-ink)]">{languageName(lang)}</dt>
                <dd className={cx('min-w-0 tabular-nums text-[var(--ds-muted)]', WRAP_TEXT)}>{detail}</dd>
              </React.Fragment>
            ))}
          </dl>}
          {rows.some((r) => r.s.r.issues.some((i) => i.code === 'cover_in_art')) && (
            <p className={cx('mt-1 text-[12px] leading-5 text-[var(--ds-muted)]', WRAP_TEXT)}>The cover title is painted in the original language.</p>
          )}
        </div>
      )}
    </CardShell>
  );
};

export default TranslationCard;
