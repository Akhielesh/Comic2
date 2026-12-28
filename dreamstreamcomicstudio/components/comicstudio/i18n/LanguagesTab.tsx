// Board tab "Languages" (i18n.md §10.1, as amended). Owner: P1-I18N.
//
//   table       one line per language: its name, how much is translated, what needs a look, and Review; the comic's own
//               language leads it
//   beside it   the chosen language: whether it can be published and what holds it, the lines that need a look (each
//               opens the review), "Translate missing · ≈ $X", voice, remove. For the comic's own language: relabel it
//               for free, or make a complete translation the source
//   adding      a searchable list in the same place (endonym + English, "Popular in India" first) → live server quote →
//               "Translate · ≈ $X" (the price is on the button; the server re-checks it)
//   lettering   overlay lettering is REQUIRED for translated editions: in-art pages get a quoted "redraw without text"
//               (or a free switch before anything is drawn); a painted cover gets the one-time quoted textless cover
//   glossary    drawer: terms × languages; a rename propagates for free
// Quotes come from GET /translation-quote when the tab opens or the work changes, never on a timer.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookA, CheckCircle2, ChevronRight, Globe, LoaderCircle, Plus, Search, Trash2, TriangleAlert, X } from 'lucide-react';
import type { ComicDoc, EditionTextField, TranslationRegister } from '../../../shared/comic/doc';
import { editionProgress, editionReadiness, i18nOf, translationProblems } from '../../../shared/comic/i18n';
import type { ProblemKind } from '../../../shared/comic/translationProblems';
import { LANGUAGES, dirOf, languageSpec, sameLanguage, scriptOf, type LanguageSpec } from '../../../shared/comic/languages';
import { estimateDocJobs } from '../../../shared/comic/plan';
import { editionTextSource } from '../../../shared/comic/translationPlan';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { useCostFormat } from '../conversation/cost';
import { useStudioPrices } from '../usage/useStudioPrices';
import { amountInSentence } from '../../../services/costDisplay';
import { getTranslationQuote, type TranslationQuote } from '../studioApi';
import { FOCUS_RING, OVERLINE, TONE_TEXT } from '../../chat/studioDesign';
import { BoardHead, BoardPage, Fact, FactList } from '../board/boardLayout';
import { EmptyHint, GhostButton, IconButton, PrimaryButton, cx } from '../board/ui';
import type { StudioController } from '../types';
import { GlossaryDrawer } from './GlossaryDrawer';
import { LanguageName } from './LanguageName';
import { languageName, ownLanguageName } from '../../../shared/appLanguage';
import { TranslationReview } from './TranslationReview';

const REGISTERS: { id: TranslationRegister; label: string }[] = [
  { id: 'everyday', label: 'Everyday speech' },
  { id: 'formal', label: 'Polished, formal' },
  { id: 'code_mixed', label: 'Mixed with English' }
];

const POPULAR_WORLD = ['es', 'fr', 'pt', 'de', 'id', 'ja', 'ko', 'zh-Hans', 'ar'];

/** Pages whose words are painted into the art (drawn, in-art lettering, with lines). */
export function inArtPages(doc: ComicDoc) {
  if (doc.format.lettering !== 'in_art') return [];
  return doc.pages.filter((p) => !!(p.render.asset || p.render.history.length) && p.panels.some((pn) => pn.lines.some((l) => l.text.trim() && !l.noTranslate)));
}

const paintedCover = (doc: ComicDoc) => (doc.cover.lettering ?? 'in_art') === 'in_art' && !!doc.cover.render.asset;

/** Redraw price on the comic's locked model (else its tier/override), at the person's PriceBook, as the server quotes it. */
const priceOf = (doc: ComicDoc, kind: 'page' | 'cover', count: number, byok: boolean, prices?: PriceBook) =>
  estimateDocJobs(doc, [{ kind, count }], { byok, ...(prices ? { prices } : {}) }).usd;

function useQuote(projectId: string | undefined, langs: string[], key: string) {
  const [state, setState] = useState<{ quote: TranslationQuote | null; loading: boolean; error: string | null }>({ quote: null, loading: false, error: null });
  const [nonce, setNonce] = useState(0);
  const list = langs.join(',');
  useEffect(() => {
    if (!projectId || !list) {
      setState({ quote: null, loading: false, error: null });
      return;
    }
    const ctrl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    const t = setTimeout(() => {
      getTranslationQuote(projectId, list.split(','), { signal: ctrl.signal })
        .then((quote) => setState({ quote, loading: false, error: null }))
        .catch((err: unknown) => {
          if (ctrl.signal.aborted) return;
          setState({ quote: null, loading: false, error: err instanceof Error && err.message ? err.message : "Couldn't get a price right now." });
        });
    }, 250);
    return () => {
      ctrl.abort();
      clearTimeout(t);
    };
  }, [projectId, list, key, nonce]);
  return { ...state, retry: () => setNonce((n) => n + 1) };
}

function LanguagePicker({ doc, exclude, onPick }: { doc: ComicDoc; exclude: Set<string>; onPick(code: string): void }) {
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const available = LANGUAGES.filter((l) => !sameLanguage(l.code, doc.format.language) && !exclude.has(l.code));
  const match = (l: LanguageSpec) => !query || l.english.toLowerCase().includes(query) || l.endonym.toLowerCase().includes(query) || l.code.toLowerCase() === query;
  const india = available.filter((l) => l.group === 'india' && match(l));
  const world = available.filter((l) => l.group === 'world' && match(l)).sort((a, b) => POPULAR_WORLD.indexOf(a.code) - POPULAR_WORLD.indexOf(b.code));
  const group = (title: string, list: LanguageSpec[]) =>
    list.length ? (
      <div>
        <p className={cx('mb-1 px-1', OVERLINE)}>{title}</p>
        <div className="flex flex-wrap gap-1.5">
          {list.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => onPick(l.code)}
              title={languageName(l.code)}
              className={`inline-flex min-h-[36px] max-w-full items-center gap-1.5 rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-3 text-[13px] text-[var(--ds-ink)] transition-colors hover:bg-[var(--ds-hover)] ${FOCUS_RING} coarse:min-h-[44px] motion-reduce:transition-none`}
            >
              <LanguageName code={l.code} className="break-words" ownClassName="text-[11.5px] text-[var(--ds-muted)]" />
            </button>
          ))}
        </div>
      </div>
    ) : null;
  return (
    <div className="space-y-3">
      <label className="relative block">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ds-muted)]" aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Telugu, తెలుగు, Hindi"
          aria-label="Search languages"
          className="h-10 w-full min-w-0 rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] pl-8 pr-3 text-[14px] text-[var(--ds-ink)] placeholder:text-[var(--ds-faint)] focus:border-[var(--ds-focus)] focus:outline-none coarse:h-11 coarse:text-[16px]"
        />
      </label>
      {group('Popular in India', india)}
      {group('World', world)}
      {!india.length && !world.length && <p className="text-[13px] text-[var(--ds-muted)]">No language matches “{q}”. The studio translates into the 19 languages listed here.</p>}
    </div>
  );
}

/** Share of the dialogue's letters written in `code`'s script (1 when there is too little text to tell). */
export function shareInScript(doc: ComicDoc, code: string): number {
  const text = doc.pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines.map((l) => l.text))).join(' ');
  const letters = text.match(/\p{L}/gu) || [];
  if (letters.length < 12) return 1;
  const re = scriptOf(code).letters;
  return letters.filter((ch) => re.test(ch)).length / letters.length;
}

/** The comic's own language: relabel it (free), or make a complete translation the source (free). */
function SourceDetails({ studio, doc }: { studio: StudioController; doc: ComicDoc }) {
  const [target, setTarget] = useState('');
  const source = languageSpec(doc.format.language);
  const editions = Object.keys(i18nOf(doc).editions);
  const t = languageSpec(target);
  const hasEdition = !!t && editions.includes(t.code);
  const complete = hasEdition && (() => {
    const p = editionProgress(doc, t!.code);
    return !p.missing && !p.stale && !p.staleEdited;
  })();
  // Relabelling says what the lines ARE: lines plainly in another script would be mislabelled, never translated.
  const otherScript = !!t && !hasEdition && shareInScript(doc, t.code) < 0.5;
  return (
    <div className="min-w-0 space-y-3">
      <BoardHead title={<LanguageName code={doc.format.language} ownClassName="ml-1.5 text-[13px] font-normal text-[var(--ds-muted)]" />} note="The language it is written in" />
      <label className="flex min-w-0 flex-wrap items-center gap-2 text-[13px]">
        <span className="text-[var(--ds-muted)]">Change it to</span>
        <select
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          className={cx('h-9 min-w-0 max-w-full rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-2 text-[var(--ds-ink)] coarse:h-11 coarse:text-[16px]', FOCUS_RING)}
          aria-label="New comic language"
        >
          <option value="">Choose…</option>
          {LANGUAGES.filter((l) => !sameLanguage(l.code, doc.format.language)).map((l) => (
            <option key={l.code} value={l.code}>
              {ownLanguageName(l.code) ? `${languageName(l.code)} (${ownLanguageName(l.code)})` : languageName(l.code)}
            </option>
          ))}
        </select>
      </label>
      {t && (
        <div className="flex min-w-0 flex-col items-start gap-2">
          <GhostButton
            size="sm"
            disabled={hasEdition || otherScript}
            title={hasEdition ? `There is a ${languageName(t.code)} translation. Make it the original instead.` : undefined}
            onClick={() => {
              void studio.patch([{ op: 'format', patch: { language: t.code } }], { label: `Comic language: ${languageName(t.code)}` });
              setTarget('');
            }}
            className="h-auto min-h-8 justify-start whitespace-normal py-1 text-left coarse:min-h-[44px]"
          >
            The lines are already in {languageName(t.code)}: just relabel (free)
          </GhostButton>
          {otherScript && (
            <p className="text-[12.5px] leading-snug text-[var(--ds-muted)]">
              The lines are written in {source ? languageName(source.code) : 'another language'}, not {languageName(t.code)}, so relabelling would only mislabel them. Add {languageName(t.code)} as a translation, then make it the original.
            </p>
          )}
          <GhostButton
            size="sm"
            disabled={!complete}
            title={!complete ? `Translate everything into ${languageName(t.code)} first.` : undefined}
            onClick={() => {
              void studio.act({ type: 'swap_source_language', lang: t.code });
              setTarget('');
            }}
            className="h-auto min-h-8 justify-start whitespace-normal py-1 text-left coarse:min-h-[44px]"
          >
            Make the {languageName(t.code)} translation the original (free{complete ? '' : ' once it is complete'})
          </GhostButton>
        </div>
      )}
    </div>
  );
}

/** Overlay lettering is required for translated editions; a painted cover gets a one-time textless redraw. */
function LetteringNotices({ studio, doc }: { studio: StudioController; doc: ComicDoc }) {
  const [confirming, setConfirming] = useState<'pages' | 'cover' | null>(null);
  // The lettering switch did not save, so the paid redraw was not started (it would have redrawn with words painted in).
  const [unsaved, setUnsaved] = useState(false);
  const byok = !!studio.caps?.byok;
  // Prices in the viewer's terms: governed users read a share of their usage, never dollars.
  const cost = useCostFormat(studio);
  // The person's PriceBook: the redraw figures (and their quotedUsd) are the ones the approval and the run use.
  const prices = useStudioPrices(studio);
  const pages = inArtPages(doc);
  const editions = Object.keys(i18nOf(doc).editions).length > 0;
  const notices: React.ReactNode[] = [];
  if (doc.format.lettering === 'in_art') {
    if (!pages.length) {
      notices.push(
        <div key="free" className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1">Translated editions need overlay lettering (software balloons). Nothing is drawn yet, so switching is free.</p>
          <PrimaryButton size="sm" className="coarse:h-11" onClick={() => void studio.patch([{ op: 'format', patch: { lettering: 'overlay' } }], { label: 'Overlay lettering' })}>
            Use overlay lettering
          </PrimaryButton>
        </div>
      );
    } else {
      const usd = priceOf(doc, 'page', pages.length, byok, prices);
      notices.push(
        <div key="pages" className="space-y-2">
          <p>
            <strong>Translated editions need overlay lettering.</strong> {pages.length === 1 ? 'Page' : `${pages.length} pages`} {pages.length === 1 ? 'has' : 'have'} the words painted into the art, so readers of a translation would still see the original words. Redrawing {pages.length === 1 ? 'it' : 'them'} without text costs {amountInSentence(cost.approx(usd))} once; after that every language, this one included, gets exact, editable balloons for free.
          </p>
          {confirming === 'pages' ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Confirm the redraw">
              <PrimaryButton
                size="sm"
                className="coarse:h-11"
                onClick={async () => {
                  setConfirming(null);
                  setUnsaved(false);
                  // The redraw is paid and only worth it once the lettering is overlay: a save that fails stops here.
                  let failed = false;
                  await studio.patch([{ op: 'format', patch: { lettering: 'overlay' } }], { label: 'Overlay lettering', onFailed: () => { failed = true; } });
                  if (failed) {
                    setUnsaved(true);
                    return;
                  }
                  await studio.act({ type: 'render_pages', pageIds: pages.map((p) => p.id), quotedUsd: usd });
                }}
              >
                Redraw {pages.length === 1 ? 'page' : `${pages.length} pages`} · {cost.approx(usd)}
              </PrimaryButton>
              <GhostButton size="sm" className="coarse:h-11" onClick={() => setConfirming(null)}>
                Not now
              </GhostButton>
            </div>
          ) : (
            <GhostButton size="sm" className="coarse:h-11" onClick={() => { setUnsaved(false); setConfirming('pages'); }}>
              Convert to overlay lettering…
            </GhostButton>
          )}
          {unsaved && <p role="status">Lettering wasn’t saved, so nothing was redrawn. Nothing was charged; try again in a moment.</p>}
        </div>
      );
    }
  }
  if (editions && paintedCover(doc)) {
    const usd = priceOf(doc, 'cover', 1, byok, prices);
    notices.push(
      <div key="cover" className="space-y-2">
        <p>
          The cover title is painted in {languageSpec(doc.format.language) ? languageName(doc.format.language) : 'the original language'}. A textless cover with an editable title costs {amountInSentence(cost.approx(usd))} once; every language's title is free after that. The reader shows the translated title either way.
        </p>
        {confirming === 'cover' ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Confirm the cover redraw">
            <PrimaryButton
              size="sm"
              className="coarse:h-11"
              onClick={() => {
                setConfirming(null);
                void studio.act({ type: 'render_cover', textless: true, quotedUsd: usd });
              }}
            >
              Textless cover · {cost.approx(usd)}
            </PrimaryButton>
            <GhostButton size="sm" className="coarse:h-11" onClick={() => setConfirming(null)}>
              Keep the painted cover
            </GhostButton>
          </div>
        ) : (
          <GhostButton size="sm" className="coarse:h-11" onClick={() => setConfirming('cover')}>
            Make a textless cover…
          </GhostButton>
        )}
      </div>
    );
  }
  if (!notices.length) return null;
  return (
    <div className="max-w-[72ch] space-y-3 rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-well)] p-3 text-[13px] leading-snug text-[var(--ds-ink)]" role="region" aria-label="Lettering for translations">
      {notices}
    </div>
  );
}

/** What still stands between an edition and publishing, in a few words ("2 missing, 1 flagged"). */
const lookWords = (doc: ComicDoc, lang: string): string => {
  const p = editionProgress(doc, lang);
  return [
    p.missing ? `${p.missing} missing` : '',
    p.stale + p.staleEdited ? `${p.stale + p.staleEdited} changed` : '',
    p.unreviewed ? `${p.unreviewed} unreviewed` : '',
    p.flagged ? `${p.flagged} flagged` : ''
  ]
    .filter(Boolean)
    .join(', ');
};

const PROBLEM_WORD: Record<ProblemKind, string> = {
  missing: 'Not translated',
  stale: 'Original changed',
  stale_edited: 'Original changed, your edit kept',
  waiting: 'Waiting for review',
  review_failed: 'The review stopped',
  flagged: 'Flagged by the review',
  note: 'A note from the review',
  refused: 'The translator declined it',
  timed_out: 'Took too long',
  provider_failed: 'The translator stopped'
};
const FIELD_WORD: Record<EditionTextField, string> = { 'brief.title': 'Title', 'brief.logline': 'Logline', 'cover.title': 'Cover title', 'cover.tagline': 'Cover tagline' };
/** Enough to know what is wrong without being the review itself. */
const PROBLEMS_SHOWN = 6;
/** Beside the table on a wide screen the lines stand in two columns, so twice as many fit in the same height. */
const PROBLEMS_WIDE = 12;

const CELL = 'py-2.5 pr-3 align-middle';

function LanguageRow({ doc, lang, selected, onSelect, onReview }: { doc: ComicDoc; lang: string; selected: boolean; onSelect(): void; onReview?: () => void }) {
  const source = !onReview;
  const p = editionProgress(doc, lang);
  const ready = !source && editionReadiness(doc, lang).publishable;
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 100;
  const look = source ? '' : lookWords(doc, lang);
  const words = source ? 'The original' : ready && !look ? 'Ready to publish' : look || 'Draft';
  return (
    <tr className={cx('relative border-t border-[var(--ds-hairline-soft)]', selected ? 'bg-[var(--ds-accent-soft)]' : 'can-hover:hover:bg-[var(--ds-hover)]')}>
      <th scope="row" className={cx(CELL, 'min-w-0 pl-3 text-left font-normal')}>
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={selected}
          className={cx("max-w-full rounded-md text-left text-[14px] font-semibold text-[var(--ds-ink)] after:absolute after:inset-0 after:content-[''] coarse:min-h-11", FOCUS_RING)}
        >
          <LanguageName code={lang} className="break-words" ownClassName="ml-1.5 text-[12.5px] font-normal text-[var(--ds-muted)]" />
        </button>
        {/* A narrow pane has no room for the third column: its words sit under the name. */}
        <span className="block text-[12.5px] text-[var(--ds-muted)] [@container(min-width:520px)]:hidden" aria-hidden>
          {words}
        </span>
      </th>
      <td className={cx(CELL, 'whitespace-nowrap')}>
        {source ? (
          <span className="text-[12.5px] text-[var(--ds-muted)]">Written in this</span>
        ) : (
          <span className="flex items-center gap-2">
            <span className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-[var(--ds-well-strong)] [@container(min-width:700px)]:w-24" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${languageName(lang)}: ${pct}% translated`}>
              <span className="block h-full rounded-full bg-[var(--ds-accent)]" style={{ width: `${pct}%` }} />
            </span>
            <span className="text-[12.5px] tabular-nums text-[var(--ds-muted)]">
              {p.done}/{p.total}
            </span>
          </span>
        )}
      </td>
      <td className={cx(CELL, 'hidden text-[13px] text-[var(--ds-muted)] [@container(min-width:520px)]:table-cell')}>
        {ready && !look ? (
          <span className={cx('inline-flex items-center gap-1 font-medium', TONE_TEXT.success)}>
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
            Ready to publish
          </span>
        ) : (
          words
        )}
      </td>
      <td className="relative z-[1] w-px whitespace-nowrap py-1.5 pr-3 text-right align-middle">
        {onReview && (
          <GhostButton size="sm" onClick={onReview} aria-label={`Review ${languageName(lang)}`} className="coarse:h-11">
            Review
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          </GhostButton>
        )}
      </td>
    </tr>
  );
}

/** The chosen translation: can it be published, what holds it, and everything one can do to it. */
function EditionDetails({ studio, doc, lang, quote, quoteLoading, onReview }: { studio: StudioController; doc: ComicDoc; lang: string; quote?: TranslationQuote['perLanguage'][number]; quoteLoading: boolean; onReview(): void }) {
  const [removing, setRemoving] = useState(false);
  const cost = useCostFormat(studio);
  const edition = i18nOf(doc).editions[lang];
  const lineText = useMemo(() => new Map(doc.pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines.map((l) => [l.id, l.text] as const)))), [doc.pages]);
  if (!edition) return null;
  const name = languageName(lang);
  const p = editionProgress(doc, lang);
  const r = editionReadiness(doc, lang);
  const work = p.missing + p.stale + p.unreviewed;
  const blocking = r.issues.filter((i) => i.blocking && i.code !== 'in_art_pages');
  // Work only the author can settle (no translator, no reviewer) that BLOCKS publishing: lines the review flagged MAJOR
  // and their own edits whose original changed. Minor notes never block, so the button never points at them.
  const majors = r.issues.find((i) => i.code === 'major_issue')?.count ?? 0;
  const attention = [majors ? `${majors} flagged` : '', p.staleEdited ? `${p.staleEdited} changed` : ''].filter(Boolean);
  const problems = translationProblems(doc, lang);
  return (
    <div className="min-w-0 space-y-4">
      <div className="space-y-1">
        <BoardHead title={<LanguageName code={lang} ownClassName="ml-1.5 text-[13px] font-normal text-[var(--ds-muted)]" />} note={r.publishable ? 'Ready to publish' : 'Draft'} />
        {!r.publishable && blocking.length > 0 && <p className="text-[13px] leading-snug text-[var(--ds-muted)]">{blocking.map((i) => i.text).join(' ')}</p>}
        {r.publishable && <p className="text-[13px] leading-snug text-[var(--ds-muted)]">Every line is translated and reviewed.</p>}
      </div>

      {(work > 0 || (!r.publishable && attention.length > 0)) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {work > 0 && (
            <PrimaryButton
              size="sm"
              className="coarse:h-11"
              disabled={!quote || quoteLoading}
              busy={quoteLoading && !quote}
              onClick={() => quote && void studio.act({ type: 'translate', languages: [lang], quotedUsd: quote.usd })}
            >
              {p.missing || p.stale ? 'Translate missing' : 'Finish the review'}
              {quote ? ` · ${cost.approx(quote.usd)}` : ''}
            </PrimaryButton>
          )}
          {!r.publishable && attention.length > 0 && (
            <GhostButton size="sm" className="coarse:h-11" onClick={onReview}>
              Review {attention.join(' · ')}
            </GhostButton>
          )}
        </div>
      )}

      {problems.length > 0 && (
        <ul aria-label="Lines that need a look" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-6 border-b border-[var(--ds-hairline-soft)] [@container(min-width:760px)]:grid-cols-2">
          {problems.slice(0, PROBLEMS_WIDE).map((problem, i) => (
            <li key={problem.ref.lineId} className={cx('min-w-0 border-t border-[var(--ds-hairline-soft)]', i >= PROBLEMS_SHOWN && 'hidden [@container(min-width:760px)]:list-item')}>
              <button type="button" onClick={onReview} className={cx('block w-full min-w-0 rounded-md px-1 py-2 text-left can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', FOCUS_RING)}>
                <span data-user-content className="line-clamp-2 text-[13.5px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
                  {problem.ref.field ? editionTextSource(doc, problem.ref.field) : lineText.get(problem.ref.lineId)}
                </span>
                <span className="mt-0.5 block text-[12px] text-[var(--ds-muted)]">
                  {problem.ref.field ? FIELD_WORD[problem.ref.field] : `Page ${problem.ref.page}`} · {PROBLEM_WORD[problem.kind]}
                </span>
              </button>
            </li>
          ))}
          {problems.length > PROBLEMS_SHOWN && (
            <li className={cx('col-span-full border-t border-[var(--ds-hairline-soft)]', problems.length <= PROBLEMS_WIDE && '[@container(min-width:760px)]:hidden')}>
              <button type="button" onClick={onReview} className={cx('w-full rounded-md px-1 py-2 text-left text-[12.5px] font-medium text-[var(--ds-ink)] can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', FOCUS_RING)}>
                See all {problems.length}
              </button>
            </li>
          )}
        </ul>
      )}

      <FactList>
        <Fact label="Voice">
          <select
            value={edition.register}
            onChange={(e) => void studio.patch([{ op: 'edition', lang, patch: { register: e.target.value as TranslationRegister } }], { label: 'Translation voice' })}
            aria-label={`${name} register (applies to new translations)`}
            className={cx('h-8 min-w-0 max-w-full rounded-lg border border-transparent bg-transparent px-1.5 text-[13.5px] text-[var(--ds-ink)] hover:border-[var(--ds-hairline)] coarse:h-11 coarse:text-[16px]', FOCUS_RING)}
          >
            {REGISTERS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
          <p className="px-2 pb-1 text-[11.5px] leading-snug text-[var(--ds-muted)]">Used the next time lines are translated.</p>
        </Fact>
      </FactList>

      {removing ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2" role="group" aria-label={`Remove ${name}`}>
          <span className="text-[13px] text-[var(--ds-ink)]">Remove the {name} translation?</span>
          <GhostButton size="sm" tone="danger" className="coarse:h-11" onClick={() => void studio.patch([{ op: 'edition', lang, patch: null }], { label: `Remove ${name}` })}>
            Remove
          </GhostButton>
          <GhostButton size="sm" className="coarse:h-11" onClick={() => setRemoving(false)}>
            Keep
          </GhostButton>
        </div>
      ) : (
        <GhostButton size="sm" className="-ml-2 border-transparent bg-transparent text-[var(--ds-muted)] coarse:h-11" onClick={() => setRemoving(true)} aria-label={`Remove the ${name} translation`}>
          <Trash2 className="h-3.5 w-3.5" aria-hidden /> Remove
        </GhostButton>
      )}
    </div>
  );
}

/** Pick languages, see what they cost, and start. */
function AddLanguages({ studio, doc, exclude, workKey, onDone }: { studio: StudioController; doc: ComicDoc; exclude: Set<string>; workKey: string; onDone(): void }) {
  const [pending, setPending] = useState<string[]>([]);
  const cost = useCostFormat(studio);
  const { quote, loading, error, retry } = useQuote(doc.id, pending, `${workKey}#${pending.join(',')}`);
  const taken = new Set([...exclude, ...pending]);
  return (
    <section aria-label="Add a language" className="min-w-0 space-y-3">
      <BoardHead title="Add a language">
        <IconButton size="sm" label="Close" onClick={onDone}>
          <X className="h-4 w-4" />
        </IconButton>
      </BoardHead>
      {pending.length > 0 && (
        <div className="space-y-2 rounded-xl bg-[var(--ds-well)] p-3">
          <div className="flex flex-wrap gap-1.5">
            {pending.map((code) => {
              const q = quote?.perLanguage.find((x) => x.lang === code);
              return (
                <span key={code} className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[var(--ds-raised)] py-1 pl-3 pr-1 text-[13px]">
                  <span className="break-words">{languageName(code)}</span>
                  {q && <span className="text-[11.5px] tabular-nums text-[var(--ds-muted)]">{cost.approx(q.usd)}</span>}
                  <button type="button" aria-label={`Remove ${languageName(code)}`} onClick={() => setPending((p) => p.filter((x) => x !== code))} className={`inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--ds-hover)] ${FOCUS_RING} coarse:h-11 coarse:w-11`}>
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </span>
              );
            })}
          </div>
          <p className="text-[12.5px] leading-snug text-[var(--ds-muted)]">
            {loading && !quote ? (
              <span className="inline-flex items-center gap-1">
                <LoaderCircle className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
                Pricing…
              </span>
            ) : quote ? (
              `${quote.perLanguage.reduce((n, q) => n + q.lines, 0)} lines to translate, ${quote.perLanguage.reduce((n, q) => n + q.free, 0)} done free by software. Every line is reviewed. About ${Math.max(5, Math.max(...quote.perLanguage.map((q) => q.seconds)))} seconds${quote.byok ? ', on your key' : ''}.`
            ) : error ? (
              <span>
                {error}{' '}
                <button type="button" className="underline underline-offset-2" onClick={retry}>
                  Try again
                </button>
              </span>
            ) : null}
          </p>
          <PrimaryButton
            size="sm"
            className="coarse:h-11"
            disabled={!quote || loading}
            onClick={() => {
              if (!quote) return;
              void studio.act({ type: 'translate', languages: pending, quotedUsd: quote.usd });
              onDone();
            }}
          >
            Translate{quote ? ` · ${cost.approx(quote.usd)}` : ''}
          </PrimaryButton>
        </div>
      )}
      <LanguagePicker doc={doc} exclude={taken} onPick={(code) => setPending((p) => (p.includes(code) || p.length >= 19 ? p : [...p, code]))} />
    </section>
  );
}

export const LanguagesTab: React.FC<{ studio: StudioController }> = ({ studio }) => {
  const doc = studio.doc;
  const [reviewLang, setReviewLang] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const beside = useRef<HTMLDivElement>(null);
  const editions = useMemo(() => (doc ? Object.keys(i18nOf(doc).editions).filter((l) => languageSpec(l)) : []), [doc]);
  // Quote key: changes only when the translatable work changes (not on every keystroke elsewhere).
  const workKey = useMemo(() => {
    if (!doc) return '';
    return editions.map((l) => {
      const p = editionProgress(doc, l);
      return `${l}:${p.missing}:${p.stale}:${p.unreviewed}:${p.total}`;
    }).join('|');
  }, [doc, editions]);
  const needingWork = useMemo(() => (doc ? editions.filter((l) => {
    const p = editionProgress(doc, l);
    return p.missing + p.stale + p.unreviewed > 0;
  }) : []), [doc, editions]);
  const rowsQuote = useQuote(doc?.id, needingWork, workKey);
  const cost = useCostFormat(studio);

  if (!doc) return null;
  if (reviewLang && editions.includes(reviewLang)) {
    return (
      <BoardPage label="Languages">
        <TranslationReview studio={studio} lang={reviewLang} onBack={() => setReviewLang(null)} onLangChange={setReviewLang} />
      </BoardPage>
    );
  }
  const source = doc.format.language;
  const hasLines = doc.pages.some((p) => p.panels.some((pn) => pn.lines.some((l) => l.text.trim())));
  // The one that needs something first; the comic's own language when there is no other.
  const chosen = picked && (picked === source || editions.includes(picked)) ? picked : (editions.find((l) => !editionReadiness(doc, l).publishable) ?? editions[0] ?? source);
  const choose = (lang: string) => {
    setAdding(false);
    setPicked(lang);
    // Under the table on a narrow pane: bring what was asked for into view.
    requestAnimationFrame(() => beside.current?.scrollIntoView?.({ block: 'nearest', behavior: 'auto' }));
  };
  const AddButton = editions.length || doc.gate?.status === 'open' ? GhostButton : PrimaryButton;

  return (
    <BoardPage label="Languages">
      <BoardHead title="Languages" note={editions.length ? 'Readers pick theirs once a language is translated and reviewed.' : undefined}>
        <GhostButton size="sm" onClick={() => setGlossaryOpen((o) => !o)} aria-expanded={glossaryOpen} className="coarse:h-11">
          <BookA className="h-3.5 w-3.5" aria-hidden />
          Glossary
        </GhostButton>
        {/* While an approval is open its Approve is the one primary action on the screen. */}
        {hasLines && !adding && (
          <AddButton size="sm" className="coarse:h-11" onClick={() => setAdding(true)}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Add a language
          </AddButton>
        )}
      </BoardHead>
      <GlossaryDrawer studio={studio} open={glossaryOpen} onClose={() => setGlossaryOpen(false)} />
      <LetteringNotices studio={studio} doc={doc} />
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-x-8 gap-y-6 [@container(min-width:860px)_and_(max-width:1299.9px)]:grid-cols-[minmax(0,1.3fr)_minmax(300px,1fr)] [@container(min-width:1300px)]:grid-cols-[minmax(0,42rem)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4 [container-type:inline-size]">
          <table aria-label="Translations" className="w-full border-collapse overflow-hidden rounded-xl">
            <thead>
              <tr className={cx('text-left', OVERLINE)}>
                <th scope="col" className="pb-1.5 pl-3 pr-3 font-medium">Language</th>
                <th scope="col" className="pb-1.5 pr-3 font-medium">Translated</th>
                <th scope="col" className="hidden pb-1.5 pr-3 font-medium [@container(min-width:520px)]:table-cell">Needs a look</th>
                <th scope="col" className="pb-1.5 pr-3">
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody className="border-b border-[var(--ds-hairline-soft)]">
              <LanguageRow doc={doc} lang={source} selected={!adding && chosen === source} onSelect={() => choose(source)} />
              {editions.map((lang) => (
                <LanguageRow key={lang} doc={doc} lang={lang} selected={!adding && chosen === lang} onSelect={() => choose(lang)} onReview={() => setReviewLang(lang)} />
              ))}
            </tbody>
          </table>
          {rowsQuote.error && needingWork.length > 0 && (
            <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--ds-muted)]">
              <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
              Couldn’t get a price right now.
              <button type="button" className={cx('rounded underline underline-offset-2', FOCUS_RING)} onClick={rowsQuote.retry}>
                Try again
              </button>
            </p>
          )}
          {!editions.length && !adding && (
            <EmptyHint icon={<Globe className="h-5 w-5" />} title="Readers in their own language">
              {hasLines
                ? `Make this comic readable in Hindi, Telugu, Tamil and 16 more languages. Each character keeps their voice and every line is reviewed. ${
                    // Governed users never see dollars (P1-LIMITS) — not even in a fixed estimate.
                    cost.governed ? 'Each language of a 6-page comic takes only a small share of your usage.' : 'A 6-page comic costs about $0.05 per language.'
                  } What is already translated is free.`
                : 'Plan the pages first. Once there is dialogue, it can be translated into Hindi, Telugu, Tamil and 16 more languages. To write the comic itself in another language, change its language before planning.'}
            </EmptyHint>
          )}
        </div>
        <div ref={beside} className="min-w-0 [container-type:inline-size] [@container(min-width:860px)]:border-l [@container(min-width:860px)]:border-[var(--ds-hairline-soft)] [@container(min-width:860px)]:pl-8">
          {adding && hasLines ? (
            <AddLanguages studio={studio} doc={doc} exclude={new Set(editions)} workKey={workKey} onDone={() => setAdding(false)} />
          ) : chosen === source ? (
            <SourceDetails studio={studio} doc={doc} />
          ) : (
            <EditionDetails key={chosen} studio={studio} doc={doc} lang={chosen} quote={rowsQuote.quote?.perLanguage.find((q) => q.lang === chosen)} quoteLoading={rowsQuote.loading} onReview={() => setReviewLang(chosen)} />
          )}
        </div>
      </div>
    </BoardPage>
  );
};

export default LanguagesTab;
