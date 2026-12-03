// Story: the brief the director keeps up to date as the user talks — every field edits in
// place — plus the user's standing notes, the format at a glance, the source script they
// pasted, and a truthful spend breakdown (BYOK spend included and labeled).
//
// Wave 2 (P2-BOARD): the content-rating picker sits by the audience (PG-13 ceiling; kids
// audiences and the account's age cap disable what is above them and say why); the language
// chip shows the comic's language by its own name plus its editions and opens Languages; spend
// prints through formatCostForUser (governed users see shares of their usage, never dollars),
// with the "saved by software" amount shown quietly; long values wrap; 44 px controls on touch.
// W-M (M1-INSIGHTS-UI): the spend list is the shared SpendByKindList over the shared spend summary — the same
// kinds (Translate included), order and own-key split as the header's Spending sheet and the cost card.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Coins, FileText, Languages, NotebookPen, Plus, ScrollText, X } from 'lucide-react';
import type { Brief, ComicDoc } from '../../../shared/comic/doc';
import { TIER_PRESETS } from '../../../shared/comic/models';
import { i18nOf } from '../../../shared/comic/i18n';
import { languageSpec, sameLanguage } from '../../../shared/comic/languages';
import type { StudioController } from '../types';
import { languagesTabVisible } from '../i18n/index';
import { StudioRatingPicker } from '../safety/RatingPicker';
import { KIND_LABEL, plural } from './boardModel';
import { spendSummary } from '../insights/insightsModel';
import { SpendByKindList } from '../insights/OverviewTab';
import { useCostFormat, type CostFormat } from './costFormat';
import { FOCUS_RING, OVERLINE } from '../../chat/studioDesign';
import { Chip, InlineField, SectionTitle, Surface, cx } from './ui';

const SCRIPT_PREVIEW_LINES = 14;
const RECENT_SPEND = 8;

const briefIsEmpty = (doc: ComicDoc) =>
  !doc.brief.logline && !doc.brief.premise && !doc.brief.genre && !doc.brief.setting && !doc.brief.notes.length && !doc.cast.length;

/** Chips that can be added/removed (themes). */
const TagEditor: React.FC<{ label: string; values: string[]; onChange: (next: string[]) => void; placeholder: string }> = ({ label, values, onChange, placeholder }) => {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (v && !values.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...values, v]);
    setDraft('');
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-2" aria-label={label} role="group">
      {values.map((v) => (
        <Chip key={v}>
          {v}
          <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))} className="tap-target -mr-1 grid h-4 w-4 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] hover:bg-[var(--ds-hover)]">
            <X className="h-3 w-3" aria-hidden />
          </button>
        </Chip>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            add();
          }
        }}
        onBlur={add}
        aria-label={`Add ${label.toLowerCase()}`}
        placeholder={placeholder}
        maxLength={60}
        className="h-7 min-w-[8rem] flex-1 rounded-full border border-dashed border-[var(--ds-hairline)] bg-transparent px-2.5 text-[12px] text-[var(--ds-ink)] placeholder:text-[var(--ds-faint)] focus:border-[var(--ds-focus)] focus:outline-none coarse:h-11 coarse:text-base"
      />
    </div>
  );
};

const NotesList: React.FC<{ studio: StudioController; doc: ComicDoc }> = ({ studio, doc }) => {
  const [draft, setDraft] = useState('');
  const notes = doc.brief.notes;
  const add = () => {
    const text = draft.trim();
    if (!text) return;
    void studio.patch([{ op: 'note_add', text }]);
    setDraft('');
  };
  return (
    <div>
      {notes.length ? (
        <ul className="space-y-1">
          {notes.map((note, i) => (
            <li key={`${i}-${note}`} className="group flex items-start gap-2 rounded-lg px-2 py-1 hover:bg-[var(--ds-hover)]">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ds-accent)]" aria-hidden />
              <span className="min-w-0 flex-1 text-[13px] leading-relaxed text-[var(--ds-ink)] [overflow-wrap:anywhere]">{note}</span>
              <button
                type="button"
                aria-label={`Remove note: ${note}`}
                onClick={() => void studio.patch([{ op: 'brief', patch: { notes: notes.filter((_, j) => j !== i) } }])}
                className={`hover-reveal tap-target mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] ${FOCUS_RING}`}
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-2 text-[12.5px] text-[var(--ds-muted)]">Rules the comic must follow (“no gore”, “ends on a cliffhanger”) land here as you mention them.</p>
      )}
      <form
        className="mt-2 flex items-center gap-2 px-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label="Add a note"
          placeholder="Add a note…"
          maxLength={500}
          className="h-8 min-w-0 flex-1 rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] px-3 text-[13px] text-[var(--ds-ink)] placeholder:text-[var(--ds-faint)] focus:border-[var(--ds-focus)] focus:outline-none coarse:h-11 coarse:text-base"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="Add note"
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[var(--ds-accent-fill)] text-[var(--ds-on-accent)] hover:bg-[var(--ds-accent-fill-hover)] ${FOCUS_RING} disabled:opacity-40 coarse:h-11 coarse:w-11`}
        >
          <Plus className="h-4 w-4" aria-hidden />
        </button>
      </form>
    </div>
  );
};

/** "English · +2 editions (తెలుగు, हिन्दी)": the comic's language by its own name, then its editions. */
export const languageChipText = (doc: ComicDoc): { label: string; title: string } => {
  const source = doc.format.language || 'en';
  const spec = languageSpec(source);
  const name = spec?.endonym || source.toUpperCase();
  const editions = Object.keys(i18nOf(doc).editions)
    .filter((code) => !sameLanguage(code, source))
    .map((code) => languageSpec(code))
    .filter((x): x is NonNullable<typeof x> => !!x);
  if (!editions.length) return { label: name, title: `Written in ${spec?.english || source}` };
  return {
    label: `${name} · ${editions.map((e) => e.endonym).join(', ')}`,
    title: `Written in ${spec?.english || source}; editions: ${editions.map((e) => e.english).join(', ')}`
  };
};

const FormatChips: React.FC<{ doc: ComicDoc; onLanguages?: () => void }> = ({ doc, onLanguages }) => {
  const f = doc.format;
  const tier = TIER_PRESETS[doc.settings.quality] || TIER_PRESETS.standard;
  const lang = languageChipText(doc);
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Format summary" role="group">
      <Chip tone="accent">{KIND_LABEL[f.kind] || f.kind}</Chip>
      <Chip>{plural(f.pageCount, 'page')}</Chip>
      <Chip title="Page aspect ratio">{f.pageAspect}</Chip>
      <Chip>{f.panelsPerPage === 'auto' ? 'Auto panels' : `${f.panelsPerPage} panels/page`}</Chip>
      <Chip title={f.lettering === 'overlay' ? 'Editable balloons placed over the art' : 'The image model letters the page'}>
        {f.lettering === 'overlay' ? 'Overlay lettering' : 'In-art lettering'}
      </Chip>
      <Chip>{f.readingDirection === 'rtl' ? 'Right to left' : 'Left to right'}</Chip>
      <Chip>{f.colorMode === 'bw' ? 'Black & white' : f.colorMode === 'limited' ? 'Limited palette' : 'Full color'}</Chip>
      {onLanguages ? (
        <button
          type="button"
          onClick={onLanguages}
          title={`${lang.title} — open Languages`}
          aria-label={`Language: ${lang.label}. Open Languages`}
          data-testid="language-chip"
          className={`tap-target inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-2.5 py-1 text-[12px] leading-none text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${FOCUS_RING}`}
        >
          <Languages className="h-3 w-3 shrink-0 text-[var(--ds-muted)]" aria-hidden />
          <span className="min-w-0 truncate">{lang.label}</span>
        </button>
      ) : (
        <Chip title={lang.title}>
          <Languages className="h-3 w-3 shrink-0 text-[var(--ds-muted)]" aria-hidden />
          <span className="min-w-0 truncate" data-testid="language-chip">
            {lang.label}
          </span>
        </Chip>
      )}
      <Chip title={tier.blurb}>{tier.label} quality</Chip>
    </div>
  );
};

const SourceViewer: React.FC<{ script: string }> = ({ script }) => {
  const [open, setOpen] = useState(false);
  const lines = script.split('\n');
  const long = lines.length > SCRIPT_PREVIEW_LINES;
  return (
    <div>
      <pre
        className={cx(
          'whitespace-pre-wrap break-words rounded-xl bg-[var(--ds-well)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--ds-ink)]',
          open ? 'max-h-[480px] overflow-y-auto' : ''
        )}
        aria-label="Source script"
      >
        {open || !long ? script : `${lines.slice(0, SCRIPT_PREVIEW_LINES).join('\n')}\n…`}
      </pre>
      {long && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="tap-target mt-1.5 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]"
        >
          {open ? <ChevronUp className="h-3.5 w-3.5" aria-hidden /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden />}
          {open ? 'Collapse' : `Show all ${lines.length} lines`}
        </button>
      )}
    </div>
  );
};

export const SpendBreakdown: React.FC<{ doc: ComicDoc; cost?: CostFormat; caps?: StudioController['caps'] }> = ({ doc, cost: costProp, caps }) => {
  const fallback = useCostFormat(caps);
  const cost = costProp ?? fallback;
  const [all, setAll] = useState(false);
  const spend = doc.spend;
  // One summary for every Spending view (insights/insightsModel.ts over shared/comic/modelInsights.ts): the kinds
  // in the shared order (Translate included, unknown kinds kept), the own-key split, failed attempts, savings.
  const summary = useMemo(() => spendSummary(doc), [doc]);
  const byokTotal = summary.byok.usd;
  const entries = all ? spend.entries : spend.entries.slice(0, RECENT_SPEND);
  const saved = summary.savedUsd;
  if (!spend.totalUsd && !spend.entries.length) {
    return <p className="text-[12.5px] text-[var(--ds-muted)]">Nothing spent yet. Every paid step shows an estimate first, and lands here with its real cost.</p>;
  }
  // Governed users: what went through their included usage reads as a share of it; their own key's
  // spend (their money with the provider) stays in dollars and is labelled.
  const headline = cost.governed ? cost.spent(Math.max(0, spend.totalUsd - byokTotal)) : cost.spent(spend.totalUsd);
  return (
    <div className="space-y-3">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <span className="min-w-0 text-[22px] font-semibold tabular-nums tracking-tight text-[var(--ds-ink)] [overflow-wrap:anywhere]">{headline}</span>
        {byokTotal > 0 && (
          <span className="text-[11.5px] text-[var(--ds-muted)]">
            {cost.governed ? 'plus' : 'incl.'} {cost.spent(byokTotal, { byok: true })} on your own key
          </span>
        )}
      </div>
      {saved > 0 && (
        <p className="text-[11.5px] text-[var(--ds-muted)]" data-testid="saved-by-software">
          Saved by software: {cost.spent(saved)} — done by the editor, no AI cost.
        </p>
      )}
      <SpendByKindList rows={summary.kinds} format={(usd) => cost.spent(usd)} bars className="space-y-1.5" />
      {summary.failed.count > 0 && (
        <p className="text-[11.5px] text-[var(--ds-muted)]">
          Failed attempts: {summary.failed.count} · {summary.failed.usd > 0 ? cost.spent(summary.failed.usd) : 'nothing charged'}
        </p>
      )}
      {entries.length > 0 && (
        <div>
          <p className={cx('mb-1', OVERLINE)}>Recent</p>
          <ul className="divide-y divide-[var(--ds-hairline-soft)]" aria-label="Recent spend">
            {entries.map((e) => (
              <li key={e.id} className="flex min-w-0 items-center gap-2 py-1.5 text-[12px]">
                <span className="min-w-0 flex-1 truncate text-[var(--ds-ink)]" title={e.model ? `${e.label} · ${e.model}` : e.label}>
                  {e.label}
                  {e.model && <span className="text-[var(--ds-muted)]"> · {e.model}</span>}
                </span>
                {e.byok && <span className="shrink-0 rounded-full bg-[var(--ds-well-strong)] px-1.5 py-px text-[10px] font-medium text-[var(--ds-muted)]">your key</span>}
                {e.estimated && (
                  <span className="shrink-0 text-[10px] text-[var(--ds-muted)]" title="The provider didn’t report a cost; this is the registry estimate">
                    est.
                  </span>
                )}
                <span className="shrink-0 tabular-nums text-[var(--ds-ink)]">{cost.spent(e.usd, { byok: e.byok })}</span>
              </li>
            ))}
          </ul>
          {spend.entries.length > RECENT_SPEND && (
            <button
              type="button"
              onClick={() => setAll((v) => !v)}
              className="tap-target mt-1 rounded-lg px-2 py-1 text-[12px] font-medium text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]"
            >
              {all ? 'Show recent only' : `Show all ${spend.entries.length}`}
            </button>
          )}
        </div>
      )}
      {doc.settings.budgetUsd ? (
        <p className="text-[11.5px] text-[var(--ds-muted)]">
          Budget cap {cost.spent(doc.settings.budgetUsd)} · {cost.spent(Math.max(0, doc.settings.budgetUsd - spend.totalUsd))} left
        </p>
      ) : null}
    </div>
  );
};

/**
 * The Brief's own content width at which it takes two columns: the story's words on the left, Genre · Tone · Audience
 * and the content rating in a 17rem column beside them. Measured on the card, not the viewport, because the board's
 * width depends on the split, the side panel and board-only mode (about 1500 px of viewport in the split, 1000 px with
 * the board alone). Narrower, the card is the single column it always was.
 */
export const STORY_BRIEF_TWO_COLUMN_PX = 760;

/**
 * Whether the element is at least `px` wide. Only the answer is state, so the Story tab re-renders when the Brief's
 * layout flips, not when the Brief grows taller as a field wraps or each time a split drag nudges its width.
 */
const useWidthAtLeast = <T extends HTMLElement>(px: number): [React.RefCallback<T>, boolean] => {
  const [wide, setWide] = useState(false);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback(
    (el: T | null) => {
      observer.current?.disconnect();
      observer.current = null;
      if (!el) return;
      const measure = () => setWide(el.getBoundingClientRect().width >= px);
      measure();
      if (typeof ResizeObserver !== 'undefined') {
        observer.current = new ResizeObserver(measure);
        observer.current.observe(el);
      }
    },
    [px]
  );
  useEffect(() => () => observer.current?.disconnect(), []);
  return [ref, wide];
};

export const StoryTab: React.FC<{ studio: StudioController; doc: ComicDoc }> = ({ studio, doc }) => {
  const brief = doc.brief;
  const cost = useCostFormat(studio.caps);
  const [briefBodyRef, twoColumn] = useWidthAtLeast<HTMLDivElement>(STORY_BRIEF_TWO_COLUMN_PX);
  const setBrief = (patch: Partial<Brief>) => void studio.patch([{ op: 'brief', patch }]);
  let showLanguages = false;
  try {
    showLanguages = languagesTabVisible(doc);
  } catch {
    showLanguages = false;
  }
  return (
    // ux-studio-story-tab-unbounded-width: every Story card stops at 60rem, left-aligned in the board, so a 2560 px
    // screen no longer stretches the rating control, the note field and the script edge to edge.
    <div data-story-board className="w-full max-w-[60rem] space-y-4 p-4 sm:p-5">
      <Surface className="p-3 sm:p-4" aria-label="Brief">
        {briefIsEmpty(doc) && (
          <div className="mb-3 flex items-start gap-3 rounded-xl bg-[var(--ds-well)] px-3 py-2.5">
            <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[var(--ds-accent-soft)] text-[var(--ds-accent)]" aria-hidden>
              <FileText className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[var(--ds-ink)]">Your story will take shape here</p>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-[var(--ds-muted)]">
                Tell the director what your comic is about — the title, logline, premise, tone and setting fill in as you talk. You can also type
                straight into any field below.
              </p>
            </div>
          </div>
        )}
        {/* One DOM order in both layouts (Title, Logline, Genre, Tone, Audience, rating, Premise, Setting, Themes), so the
            tab and reading order never change with the width; two columns only place the details beside the words. */}
        <div
          ref={briefBodyRef}
          data-brief-layout={twoColumn ? 'two-column' : 'stacked'}
          className={cx('min-w-0', twoColumn && 'grid grid-cols-[minmax(0,1fr)_17rem] grid-rows-[auto_1fr] gap-x-8')}
        >
          <div className={cx('min-w-0', twoColumn && 'col-start-1 row-start-1')}>
            <InlineField
              label="Title"
              value={brief.title}
              placeholder="Untitled comic"
              onCommit={(title) => setBrief({ title })}
              allowEmpty={false}
              multiline
              rows={1}
              submitOnEnter
              inputClassName="text-[20px] font-semibold tracking-tight"
              maxLength={200}
            />
            <InlineField
              label="Logline"
              multiline
              rows={1}
              value={brief.logline || ''}
              placeholder="One sentence: who wants what, and what stands in the way."
              onCommit={(logline) => setBrief({ logline })}
              inputClassName="text-[14px] text-[var(--ds-ink)]"
              maxLength={600}
            />
          </div>
          <div data-brief-details className={cx('min-w-0', twoColumn && 'col-start-2 row-span-2 row-start-1 self-start')}>
            <div className={cx('grid gap-x-2 gap-y-1', twoColumn ? 'mt-1' : 'mt-2 sm:grid-cols-3')}>
              <InlineField label="Genre" showLabel value={brief.genre || ''} placeholder="e.g. Crime drama" onCommit={(genre) => setBrief({ genre })} />
              <InlineField label="Tone" showLabel value={brief.tone || ''} placeholder="e.g. Warm, tense" onCommit={(tone) => setBrief({ tone })} />
              <InlineField label="Audience" showLabel value={brief.audience || ''} placeholder="e.g. Teens and up" onCommit={(audience) => setBrief({ audience })} />
            </div>
            <div className="mt-2 px-2" data-testid="rating-picker">
              <StudioRatingPicker studio={studio} />
            </div>
          </div>
          <div className={cx('min-w-0', twoColumn && 'col-start-1 row-start-2 self-start')}>
            <InlineField
              className="mt-1"
              label="Premise"
              showLabel
              multiline
              rows={2}
              value={brief.premise || ''}
              placeholder="The situation, the characters’ stakes, how it unfolds."
              onCommit={(premise) => setBrief({ premise })}
            />
            <InlineField
              className="mt-1"
              label="Setting"
              showLabel
              multiline
              rows={1}
              value={brief.setting || ''}
              placeholder="Where and when"
              onCommit={(setting) => setBrief({ setting })}
            />
            <div className="mt-2">
              <p className="mb-1 px-2 text-[11px] font-medium text-[var(--ds-muted)]">Themes</p>
              <TagEditor label="Themes" values={brief.themes || []} placeholder="Add a theme…" onChange={(themes) => setBrief({ themes })} />
            </div>
          </div>
        </div>
      </Surface>

      <Surface className="p-3 sm:p-4" aria-label="Notes">
        <SectionTitle icon={<NotebookPen className="h-3.5 w-3.5" />}>Notes the comic follows</SectionTitle>
        <NotesList studio={studio} doc={doc} />
      </Surface>

      <Surface className="p-3 sm:p-4" aria-label="Format">
        <SectionTitle>Format</SectionTitle>
        <FormatChips doc={doc} onLanguages={showLanguages ? () => studio.setTab('languages') : undefined} />
      </Surface>

      {doc.source.script && (
        <Surface className="p-3 sm:p-4" aria-label="Source script">
          <SectionTitle icon={<ScrollText className="h-3.5 w-3.5" />} right={<span className="text-[11px] text-[var(--ds-muted)]">{doc.source.script.length.toLocaleString()} chars</span>}>
            Your script
          </SectionTitle>
          <SourceViewer script={doc.source.script} />
        </Surface>
      )}

      <Surface className="p-3 sm:p-4" aria-label="Spend">
        <SectionTitle icon={<Coins className="h-3.5 w-3.5" />}>Spend on this comic</SectionTitle>
        <SpendBreakdown doc={doc} cost={cost} />
      </Surface>
    </div>
  );
};
