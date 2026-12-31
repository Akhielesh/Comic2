// Publish panel (sharing.md §7.3 #2): readiness (drawn/planned pages, stale pages, safety by
// page, languages) plus the toggles (languages, downloads, embedding, show my name) and the
// primary "Publish" / "Update published version". Honest: blockers are listed in plain words,
// safety-blocked pages need an explicit "Publish without page N" tap, and nothing about the
// comic changes until the server confirms.
//
// A first publish (PUB-1, the Publish sheet; `first`): the readiness is ONE line, the first thing not ready with its fix
// ("Pick a picture" for the cover, "See pages" for the pages), and the full rows, the languages and the switches fold
// under "More options" (none for a kid: the defaults hold). The button can carry the sheet's words ("Send to family").

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, CircleDashed, Globe2, Link2 } from 'lucide-react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { bookHasCover } from '../../../shared/comic/book';
import { languageName } from '../../../shared/appLanguage';
import type { PublicationOwnerView, PublishReadiness, PublishRequest } from '../../../shared/comic/publication';
import { CONTROL_BTN, FOCUS_RING, OVERLINE, RADIUS_CONTROL, STATUS_SURFACE, TONE_TEXT } from '../../chat/studioDesign';
import { cx, plural } from '../conversation/ui';
import { MAX_LINK_LANGUAGES, pageIdsFor, readinessLine } from './shareModel';
import { Collapse } from '../../ds/Collapse';
import { scheduleButton, type SetRhythm } from '../../../shared/comic/release/schedule';
import { WhenPicker } from './WhenPicker';

export interface PublishPanelProps {
  doc: ComicDoc;
  view: PublicationOwnerView | null;
  visibility: 'unlisted' | 'public';
  busy?: boolean;
  error?: string | null;
  /**
   * Where the owner view stands when there is none to show: 'loading' while it is on its way ("Checking your
   * comic…"), 'error' when it could not be fetched (an alert with Try again). Absent = the view is here, or the
   * comic has none; the panel then works from the doc.
   */
  check?: 'loading' | 'error';
  /** Fetch the owner view again (the failed check's Try again). */
  onRetry?(): void;
  /**
   * AH-2 (the Share sheet passes its EDITION_ON_LINK stage): on a first publish every finished language starts
   * ticked, and the ticks follow the owner view until the owner changes one. Absent = the panel as it was.
   */
  tickReady?: boolean;
  onPublish(request: PublishRequest): void;
  onCancel?(): void;
  /** A young creator (KID-4): the creator's name stays off; no "Show my username", and the publish sends it off. */
  bylineOff?: boolean;
  /**
   * A handmade book's part of the panel (handmade/HandmadeShare.tsx: the artist's name, the dedication, the names
   * check), shown above the readiness. Absent for any other comic.
   */
  handmade?: React.ReactNode;
  /** Why Publish waits for the family, in words (a handmade book's box over the name, or the name in the words). */
  hold?: string | null;
  /**
   * PUB-1 first publish: the readiness as one line with its fix, the rest (every row, languages, the switches) under
   * "More options"; a kid's sheet has no "More options" (the defaults hold).
   */
  first?: { kid: boolean; onFix?(fix: 'cover' | 'pages'): void };
  /** The button's words on a first publish ("Send to family"); default "Publish". */
  publishLabel?: string;
  /**
   * PUB-5: the When step (absent: scheduling is off, or the link is live). `now` is when the sheet opened, `tz` the
   * device's zone; a kid gets day chips only; a series' rhythm puts its usual day first.
   */
  when?: { now: number; tz: string; kids?: boolean; rhythm?: SetRhythm | null };
}

/** PUB-5: the When step starts folded on a phone ("When · Now") and open from 768 px. */
const wideScreen = (): boolean => {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 768px)').matches;
  } catch {
    return false;
  }
};

const Row: React.FC<{ ok: boolean | 'warn'; children: React.ReactNode }> = ({ ok, children }) => (
  <li className="flex min-w-0 items-start gap-2 text-[13px] leading-snug text-[var(--ds-ink)]">
    {ok === true ? (
      <CheckCircle2 className={cx('mt-0.5 h-4 w-4 shrink-0', TONE_TEXT.success)} aria-label="Ready" />
    ) : ok === 'warn' ? (
      <AlertTriangle className={cx('mt-0.5 h-4 w-4 shrink-0', TONE_TEXT.warning)} aria-label="Needs attention" />
    ) : (
      <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ds-muted)]" aria-label="Not ready" />
    )}
    <span className="min-w-0">{children}</span>
  </li>
);

/** A labelled switch row (also the Share sheet's live "Link settings"). */
export const Toggle: React.FC<{ label: string; hint?: string; checked: boolean; disabled?: boolean; onChange(v: boolean): void }> = ({ label, hint, checked, disabled, onChange }) => (
  <label className={cx('flex min-h-[44px] items-center justify-between gap-3 rounded-xl px-1 text-[13px] text-[var(--ds-ink)]', disabled ? 'opacity-60' : 'cursor-pointer')}>
    <span className="min-w-0">
      <span className="block font-medium">{label}</span>
      {hint && <span className="block text-[12px] text-[var(--ds-muted)]">{hint}</span>}
    </span>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 shrink-0 accent-[var(--ds-accent)]" />
  </label>
);

/** The owner view could not be fetched: what happened, and the one next step (the Share sheet and the panel share it). */
export const CheckFailed: React.FC<{ onRetry?(): void }> = ({ onRetry }) => (
  <div role="alert" className={cx('flex min-w-0 flex-wrap items-center justify-between gap-2 border px-3 py-2 text-[13px] text-[var(--ds-ink)]', RADIUS_CONTROL, STATUS_SURFACE.error)}>
    <span className="min-w-0">Couldn’t check your comic.</span>
    {onRetry && (
      <button type="button" onClick={onRetry} className={cx('min-h-[44px] px-3 text-[13px] font-semibold text-[var(--ds-ink)] touch-manipulation', CONTROL_BTN, FOCUS_RING)}>
        Try again
      </button>
    )}
  </div>
);

/** Pages with art that can be published, counted from the doc itself: what the panel shows until the server's count arrives. */
const drawnPagesOf = (doc: ComicDoc): number => doc.pages.filter((p) => p.render?.asset && (p.render.status === 'ready' || p.render.status === 'stale')).length;

/**
 * The server's readiness words for a cover that has NO publishable art yet (publication.ts STATUS_WORD).
 * Any other word on a cover entry describes art that exists but that publishing would refuse — today
 * "uses an image from outside the studio — redraw it or upload the image again" (OUTSIDE_IMAGE_STATUS) —
 * and the row repeats it instead of claiming there is no cover.
 */
const NO_COVER_ART_WORDS: ReadonlySet<string> = new Set(['not drawn yet', 'waiting to draw', 'drawing now', "didn't draw"]);

export function readinessRows(r: PublishReadiness | undefined, doc: ComicDoc): Array<{ ok: boolean | 'warn'; text: string }> {
  const rows: Array<{ ok: boolean | 'warn'; text: string }> = [];
  const planned = r?.plannedPages ?? doc.pages.length;
  const drawn = r?.drawnPages ?? drawnPagesOf(doc);
  rows.push({ ok: drawn > 0 && drawn === planned ? true : drawn > 0 ? 'warn' : false, text: `${drawn} of ${plural(planned, 'page')} drawn${drawn < planned && drawn > 0 ? ' — undrawn pages are left out' : ''}` });
  const missingPages = (r?.missing || []).filter((m) => m.kind === 'page');
  for (const m of missingPages.slice(0, 4)) rows.push({ ok: 'warn', text: `Page ${m.n}: ${m.status}` });
  const coverMissing = r?.missing.find((m) => m.kind === 'cover');
  const coverWord = typeof coverMissing?.status === 'string' ? coverMissing.status.trim() : '';
  if (!bookHasCover(doc)) rows.push({ ok: true, text: 'No cover, as you chose' });
  else if (r && !coverMissing) rows.push({ ok: true, text: 'Cover ready' });
  else if (coverWord && !NO_COVER_ART_WORDS.has(coverWord)) rows.push({ ok: 'warn', text: `Cover ${coverWord}` });
  else rows.push({ ok: 'warn', text: 'No cover yet — the preview uses page 1' });
  if (r?.stalePages.length) rows.push({ ok: 'warn', text: `${r.stalePages.length === 1 ? 'Page' : 'Pages'} ${r.stalePages.join(', ')} changed since drawing (the drawn version is published)` });
  // PD-5: printed photos and frame pictures that can't go out (from outside the studio, never checked, or over the
  // rating) are left out of the published page. Said before publishing; it never blocks.
  for (const p of (r?.leftOutPictures || []).slice(0, 4)) {
    const what = [p.photos ? plural(p.photos, 'printed photo') : '', p.frames ? plural(p.frames, 'panel picture') : ''].filter(Boolean).join(' and ');
    if (what) rows.push({ ok: 'warn', text: `Page ${p.n}: ${what} can’t be published — readers see the drawing there` });
  }
  if (r?.safety.status === 'blocked') rows.push({ ok: false, text: `Page ${r.safety.blockedPages.join(', ')} ${r.safety.blockedPages.length === 1 ? "doesn't" : "don't"} fit the content rules` });
  else if (r?.safety.status === 'needs_check') rows.push({ ok: 'warn', text: 'A quick safety check runs when you publish (free)' });
  else if (r) rows.push({ ok: true, text: 'Safety check passed' });
  return rows;
}

const FIX_WORDS: Record<'cover' | 'pages', string> = { cover: 'Pick a picture', pages: 'See pages' };

export const PublishPanel: React.FC<PublishPanelProps> = ({ doc, view, visibility, busy, error, check, onRetry, tickReady, onPublish, onCancel, handmade, hold, bylineOff, first, publishLabel, when }) => {
  const [more, setMore] = useState(false);
  const moreId = useId();
  // PUB-5: null = now; a time schedules the release (the button says when).
  const [releaseAt, setReleaseAt] = useState<number | null>(null);
  const [whenOpen, setWhenOpen] = useState(wideScreen);
  const whenId = useId();
  const source = doc.format?.language || 'en';
  const editions = useMemo(() => Object.keys(doc.i18n?.editions || {}), [doc.i18n]);
  const readiness = view?.readiness;
  const publishable = new Set((readiness?.languages || []).filter((l) => l.publishable).map((l) => l.lang));
  // AH-2: a first publish (no link yet, live or paused) starts with every finished edition ticked, in the doc's order. An update
  // of a live link keeps to what the link carries: the sheet offers the rest in its own row, never silently.
  const preTick = !!tickReady && !view?.slug;
  const readyKey = preTick ? editions.filter((l) => l !== source && publishable.has(l)).join(' ') : '';
  // The original is always published (readers always get it; the server adds it even when left out).
  const startLanguages = (): string[] => {
    const chosen = view?.languages?.length ? view.languages : [];
    const others = [...new Set([...chosen, ...(readyKey ? readyKey.split(' ') : [])].filter((l) => l !== source))];
    // The ticks added here never go past what one publication can carry (publishing would refuse the lot).
    return [source, ...(readyKey ? others.slice(0, MAX_LINK_LANGUAGES - 1) : others)];
  };
  const [languages, setLanguages] = useState<string[]>(startLanguages);
  // The owner's own ticks win from the first one on. Until then the ticks follow the owner view: it can arrive after
  // the panel opened, and an edition can stop being ready.
  const touched = useRef(false);
  useEffect(() => {
    if (!preTick || touched.current) return;
    setLanguages((cur) => {
      const next = startLanguages();
      return next.join(' ') === cur.join(' ') ? cur : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preTick, readyKey]);
  // The language suggested on the shared cover; an unticked choice falls back to the original.
  const [defaultLang, setDefaultLang] = useState<string>(() => (view?.defaultLang && languages.includes(view.defaultLang) ? view.defaultLang : source));
  const [allowDownload, setAllowDownload] = useState(view?.allowDownload ?? true);
  const [allowEmbed, setAllowEmbed] = useState(view?.allowEmbed ?? true);
  const [showCreator, setShowCreator] = useState(view?.showCreator ?? false);
  const blocked = readiness?.safety.status === 'blocked' ? readiness.safety.blockedPages : [];
  // The same count the readiness row shows: the server's when its view is here, else the doc's own. Never 0 only
  // because the view has not arrived ("7 of 12 pages drawn" over "Draw at least one page to publish").
  const drawn = readiness?.drawnPages ?? drawnPagesOf(doc);

  const startInId = useId();
  const holdId = useId();
  const sent = [source, ...languages.filter((l) => l !== source)];
  const startIn = sent.includes(defaultLang) ? defaultLang : source;
  // A ticked edition that is no longer ready (changed since it was published): publishing would refuse it.
  const unready = readiness ? sent.filter((l) => l !== source && !publishable.has(l)) : [];

  const live = !!view?.slug && view.status === 'live';
  // The When step is for a link that is not out there yet; a live one moves its time from the link's own row.
  const scheduling = when && !live ? when : undefined;
  const scheduled = scheduling && releaseAt !== null ? releaseAt : null;
  const request = (exclude?: number[]): PublishRequest => ({
    visibility,
    languages: sent,
    ...(sent.length > 1 ? { defaultLang: startIn } : {}),
    allowDownload,
    allowEmbed,
    showCreator: bylineOff ? false : showCreator,
    ...(exclude?.length ? { excludePageIds: pageIdsFor(doc, exclude) } : {}),
    ...(scheduling && scheduled !== null ? { releaseAt: scheduled, releaseTz: scheduling.tz } : {})
  });

  const rows = readinessRows(readiness, doc);
  const line = readinessLine(rows);
  const lineOk: boolean | 'warn' = line.ready ? true : (rows.find((r) => r.text === line.text)?.ok ?? 'warn');
  const rowsList = (
    <ul className="m-0 list-none space-y-1.5 p-0" aria-label={first ? 'Everything about this publish' : 'Readiness'}>
      {rows.map((r, i) => (
        <Row key={i} ok={r.ok}>
          {r.text}
        </Row>
      ))}
    </ul>
  );
  // What "More options" holds, folded: the languages that go out, named in the app's language, and the switches
  // ("English, Hindi · downloads on").
  const moreSummary = [
    sent.length > 1 ? sent.map((l) => languageName(l)).join(', ') : '',
    allowDownload ? 'downloads on' : 'downloads off',
    allowEmbed ? 'embedding on' : 'embedding off',
    !bylineOff && showCreator ? 'your username shown' : ''
  ]
    .filter(Boolean)
    .join(' · ');
  // The languages and the switches (under "More options" on a first publish).
  const options = (
    <>
      {(editions.length > 0 || languages.length > 1) && (
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className={cx('mb-1.5', OVERLINE)}>Languages</legend>
          <div className="flex flex-wrap gap-2">
            {/* Every edition, plus a ticked language whose edition is gone (so it can still be unticked). */}
            {[source, ...editions.filter((e) => e !== source), ...languages.filter((l) => l !== source && !editions.includes(l))].map((lang) => {
              const isSource = lang === source;
              const ready = isSource || publishable.has(lang);
              const on = isSource || languages.includes(lang);
              // AH-2: before the owner view arrives nothing is known about an edition, so nothing calls it "not ready".
              const known = !!readiness || !tickReady;
              // An unready edition can be unticked (a published one that went stale) but never ticked.
              return (
                <label
                  key={lang}
                  className={cx(
                    'inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3 text-[13px]',
                    on ? 'border-ds-accent/45 bg-[var(--ds-accent-soft)]' : 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)]',
                    !ready && 'opacity-60'
                  )}
                  title={isSource ? 'The original is always published' : ready || !known ? undefined : on ? 'Not ready any more: untick it to publish without it, or finish and review it first' : 'Finish and review this translation first'}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={isSource || (!ready && !on)}
                    onChange={(e) => {
                      if (isSource) return;
                      touched.current = true;
                      setLanguages((cur) => (e.target.checked ? [...cur, lang] : cur.filter((l) => l !== lang)));
                    }}
                    className="h-4 w-4 accent-[var(--ds-accent)]"
                  />
                  {languageName(lang)}
                  {isSource && <span className="text-[11px] text-[var(--ds-muted)]">original</span>}
                  {!ready && known && <span className="text-[11px] text-[var(--ds-muted)]">not ready</span>}
                </label>
              );
            })}
          </div>
          <p className="m-0 mt-1.5 text-[12px] text-[var(--ds-muted)]">Readers can choose from the languages you publish before they start reading.</p>
          {unready.length > 0 && (
            <p className={cx('m-0 mt-1.5 text-[12px]', TONE_TEXT.warning)}>
              {unready.map((l) => languageName(l)).join(', ')} {unready.length === 1 ? 'isn’t' : 'aren’t'} ready to publish: untick {unready.length === 1 ? 'it' : 'them'} to publish without {unready.length === 1 ? 'it' : 'them'}, or finish the translation first.
            </p>
          )}
          {sent.length > 1 && (
            <div className="mt-2 flex min-h-[44px] min-w-0 items-center justify-between gap-3 text-[13px] text-[var(--ds-ink)]">
              <label htmlFor={startInId} className="min-w-0 font-medium">
                Suggested language
              </label>
              <select
                id={startInId}
                value={startIn}
                onChange={(e) => setDefaultLang(e.target.value)}
                className={`min-h-[44px] min-w-0 max-w-[60%] rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-3 text-[13px] text-[var(--ds-ink)] ${FOCUS_RING}`}
              >
                {sent.map((l) => (
                  <option key={l} value={l}>
                    {`${languageName(l)}${l === source ? ' (original)' : ''}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </fieldset>
      )}
      <div className="divide-y divide-[var(--ds-hairline-soft)]">
        <Toggle label="Readers can download" hint="PDF and page images of the published version" checked={allowDownload} onChange={setAllowDownload} />
        <Toggle label="Allow embedding" hint="Lets websites show it in a frame" checked={allowEmbed} onChange={setAllowEmbed} />
        {!bylineOff && <Toggle label="Show my username" hint="Off keeps you anonymous to readers" checked={showCreator} onChange={setShowCreator} />}
      </div>
    </>
  );

  return (
    <div className="min-w-0 space-y-4">
      <p className="flex items-start gap-2 text-[13px] text-[var(--ds-muted)]">
        {visibility === 'public' ? <Globe2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <Link2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
        <span>
          {visibility === 'public'
            ? handmade
              ? 'Anyone can find it in the Library, and anyone with the link can read it.'
              : 'It’s listed in the Library, and anyone with the link can read it.'
            : handmade
              ? allowDownload
                ? 'A family link: anyone you send it to can read it and download it. It isn’t listed or searchable.'
                : 'A family link: anyone you send it to can read it. It isn’t listed or searchable.'
              : 'Anyone with the link can read it. It isn’t listed or searchable.'}{' '}
          Readers can never edit. Later changes stay private until you update.
        </span>
      </p>
      {handmade}
      {first ? (
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1" data-testid="readiness-line">
          <ul className="m-0 min-w-0 flex-1 list-none p-0" aria-label="Readiness">
            {check === 'loading' ? <Row ok="warn">Checking your comic…</Row> : <Row ok={lineOk}>{line.text}</Row>}
          </ul>
          {check !== 'loading' && line.fix && first.onFix && (
            <button
              type="button"
              onClick={() => line.fix && first.onFix?.(line.fix)}
              className={cx('-my-3 min-h-[44px] shrink-0 px-1 text-[13px] font-medium text-[var(--ds-ink)] underline underline-offset-4 touch-manipulation', RADIUS_CONTROL, FOCUS_RING)}
            >
              {FIX_WORDS[line.fix]}
            </button>
          )}
        </div>
      ) : (
        rowsList
      )}
      {scheduling && (
        <div className="min-w-0" data-publish-when="">
          <button
            type="button"
            aria-expanded={whenOpen}
            aria-controls={whenId}
            onClick={() => setWhenOpen((v) => !v)}
            className={cx('flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 px-1 text-left text-[13px] text-[var(--ds-ink)] touch-manipulation', RADIUS_CONTROL, FOCUS_RING)}
          >
            <span className="min-w-0">
              <span className="font-medium">When</span>
              <span className="text-[var(--ds-muted)] tabular-nums"> · {scheduled === null ? 'Now' : scheduleButton(scheduled, scheduling.tz).replace(/^Schedule · /, '')}</span>
            </span>
            <ChevronDown aria-hidden className={cx('h-4 w-4 shrink-0 motion-safe:transition-transform', whenOpen && 'rotate-180')} />
          </button>
          <Collapse open={whenOpen} id={whenId}>
            <div className="min-w-0 pt-1">
              <WhenPicker value={releaseAt} onChange={setReleaseAt} now={scheduling.now} tz={scheduling.tz} kids={scheduling.kids} rhythm={scheduling.rhythm} disabled={busy} />
            </div>
          </Collapse>
        </div>
      )}
      {first && !first.kid && (
        <div className="min-w-0">
          <button
            type="button"
            aria-label="More options"
            aria-describedby={`${moreId}-sum`}
            aria-expanded={more}
            aria-controls={moreId}
            onClick={() => setMore((v) => !v)}
            className={cx('flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 px-1 text-left text-[13px] text-[var(--ds-ink)] touch-manipulation', RADIUS_CONTROL, FOCUS_RING)}
          >
            <span className="min-w-0">
              <span className="font-medium">More options</span>
              <span id={`${moreId}-sum`} className="text-[var(--ds-muted)]">
                {' '}
                · {moreSummary}
              </span>
            </span>
            <ChevronDown aria-hidden className={cx('h-4 w-4 shrink-0 motion-safe:transition-transform', more && 'rotate-180')} />
          </button>
          <Collapse open={more} id={moreId}>
            <div className="min-w-0 space-y-4 pt-2">
              {rowsList}
              {options}
            </div>
          </Collapse>
        </div>
      )}
      {!first && options}
      {error && (
        <p role="alert" className={`rounded-xl border ${STATUS_SURFACE.error} px-3 py-2 text-[13px] text-[var(--ds-ink)]`}>
          {error}
        </p>
      )}
      {check === 'error' && <CheckFailed onRetry={onRetry} />}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className="min-h-[44px] rounded-xl px-4 text-[14px] font-medium text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]">
            Not now
          </button>
        )}
        {blocked.length > 0 && (
          <button
            type="button"
            disabled={busy || !!check || drawn <= blocked.length}
            onClick={() => onPublish(request(blocked))}
            className="min-h-[44px] rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-4 text-[14px] font-semibold text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] disabled:opacity-45"
          >
            Publish without page {blocked.join(', ')}
          </button>
        )}
        <button
          type="button"
          disabled={busy || !!check || drawn === 0 || blocked.length > 0 || !!hold}
          aria-busy={busy || check === 'loading' || undefined}
          aria-describedby={hold ? holdId : undefined}
          onClick={() => onPublish(request())}
          className="min-h-[44px] rounded-xl bg-[var(--ds-accent-fill)] px-5 text-[14px] font-semibold text-[var(--ds-on-accent)] hover:bg-[var(--ds-accent-fill-hover)] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busy ? (scheduled !== null ? 'Scheduling…' : 'Publishing…') : check === 'loading' ? 'Checking your comic…' : live ? 'Update published version' : scheduled !== null && scheduling ? scheduleButton(scheduled, scheduling.tz) : publishLabel || 'Publish'}
        </button>
      </div>
      {hold && (
        <p id={holdId} className="text-right text-[12px] text-[var(--ds-ink)]" role="status">
          {hold}
        </p>
      )}
      {/* Said only when it is known: never while the comic is still being checked, or when the check failed. */}
      {drawn === 0 && !check && <p className="text-right text-[12px] text-[var(--ds-muted)]">Draw at least one page to publish.</p>}
    </div>
  );
};

export default PublishPanel;
