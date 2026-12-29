// Story: the comic's brief as a page one reads and edits, with its acts and pages beside it.
//
// The words come first and at reading size: title, logline, premise. What is known about the story sits under them as one
// line each. Every field edits in place and saves when it is left. The pages beside it are the outline: what happens on
// each, in book order, under the acts that have a title; one opens on a click. What the comic has cost is in the header's
// spending view and nowhere else.

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Plus, X } from 'lucide-react';
import type { Brief, ComicDoc, Page } from '../../../shared/comic/doc';
import { TIER_PRESETS } from '../../../shared/comic/models';
import { i18nOf } from '../../../shared/comic/i18n';
import { languageName } from '../../../shared/appLanguage';
import { languageSpec, sameLanguage } from '../../../shared/comic/languages';
import type { StudioController } from '../types';
import { languagesTabVisible } from '../i18n/index';
import { StudioRatingPicker } from '../safety/RatingPicker';
import { FOCUS_RING } from '../../chat/studioDesign';
import { BoardHead, BoardPage, BoardSplit, Fact, FactList, PageThumb } from './boardLayout';
import { KIND_LABEL, plural } from './boardModel';
import { pagesLine } from './SubjectPage';
import { Chip, InlineField, cx } from './ui';

const SCRIPT_PREVIEW_LINES = 14;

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
            <li key={`${i}-${note}`} className="group -mx-2 flex items-start gap-2 rounded-lg px-2 py-1 hover:bg-[var(--ds-hover)]">
              <span className="min-w-0 flex-1 text-[14px] leading-relaxed text-[var(--ds-ink)] [overflow-wrap:anywhere]">{note}</span>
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
        <p className="text-[13px] leading-relaxed text-[var(--ds-muted)]">Say “no gore” or “it ends on a cliffhanger” in the chat and it is kept here, for every page.</p>
      )}
      <form
        className="mt-2 flex max-w-[30rem] items-center gap-2"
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
          placeholder="Add a rule"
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

/** "English · Telugu, Hindi": the comic's language, then its editions, each named in the app's language. */
export const languageChipText = (doc: ComicDoc): { label: string; title: string } => {
  const source = doc.format.language || 'en';
  const name = languageName(source);
  const editions = Object.keys(i18nOf(doc).editions)
    .filter((code) => !sameLanguage(code, source) && !!languageSpec(code))
    .map((code) => languageName(code));
  if (!editions.length) return { label: name, title: `Written in ${name}` };
  return { label: `${name} · ${editions.join(', ')}`, title: `Written in ${name}; editions: ${editions.join(', ')}` };
};

/** The book in one line of words; the language opens its page. */
const FormatLine: React.FC<{ doc: ComicDoc; onLanguages?: () => void }> = ({ doc, onLanguages }) => {
  const f = doc.format;
  const tier = TIER_PRESETS[doc.settings.quality] || TIER_PRESETS.standard;
  const lang = languageChipText(doc);
  const facts = [
    KIND_LABEL[f.kind] || f.kind,
    plural(f.pageCount, 'page'),
    f.pageAspect,
    f.panelsPerPage === 'auto' ? '' : `${f.panelsPerPage} panels a page`,
    f.readingDirection === 'rtl' ? 'right to left' : 'left to right',
    f.colorMode === 'bw' ? 'black and white' : f.colorMode === 'limited' ? 'limited palette' : 'full color',
    f.lettering === 'overlay' ? 'editable lettering' : 'lettering drawn in the art',
    `${tier.label.toLowerCase()} quality`
  ].filter(Boolean);
  return (
    <div className="px-2 py-1 text-[13.5px] leading-relaxed text-[var(--ds-ink)]" aria-label="Format summary" role="group">
      <span className="inline-block first-letter:uppercase">{facts.join(', ')}</span>
      {onLanguages ? (
        <button
          type="button"
          onClick={onLanguages}
          aria-label={`Language: ${lang.label}. Open Languages`}
          data-testid="language-chip"
          className={cx('tap-target block max-w-full truncate rounded text-left underline decoration-[var(--ds-hairline)] underline-offset-4 can-hover:hover:decoration-current', FOCUS_RING)}
        >
          {lang.label}
        </button>
      ) : (
        <span title={lang.title} data-testid="language-chip" className="block truncate">
          {lang.label}
        </span>
      )}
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

/** The pages in book order, under the acts they belong to (a page with a chapter title starts one). */
const actsOf = (doc: ComicDoc): { start?: Page; pages: Page[] }[] => {
  const acts: { start?: Page; pages: Page[] }[] = [];
  for (const page of doc.pages) {
    if (page.chapterTitle || !acts.length) acts.push({ ...(page.chapterTitle ? { start: page } : {}), pages: [] });
    acts[acts.length - 1].pages.push(page);
  }
  return acts;
};

/** What a page is about, in the words of its plan. */
const pageWords = (page: Page): string => page.summary || page.panels.find((p) => p.action)?.action || '';

const Outline: React.FC<{ studio: StudioController; doc: ComicDoc }> = ({ studio, doc }) => {
  const acts = actsOf(doc);
  const named = acts.filter((act) => act.start).length;
  return (
    <div className="space-y-5" data-story-pages>
      <BoardHead title={named ? 'Acts and pages' : 'Pages'} note={named ? `${plural(named, 'act')}, ${plural(doc.pages.length, 'page')}` : plural(doc.pages.length, 'page')} />
      {acts.map((act) => (
        <section key={act.start?.id ?? 'opening'} aria-label={act.start?.chapterTitle || 'Opening'} className="min-w-0 space-y-1.5">
          {act.start && (
            <div className="flex min-w-0 items-baseline gap-2 border-b border-[var(--ds-hairline-soft)] pb-0.5">
              <InlineField
                className="-ml-2 min-w-0 flex-1"
                label={`Title of the act that starts on page ${act.start.n}`}
                value={act.start.chapterTitle || ''}
                maxLength={60}
                onCommit={(chapterTitle) => void studio.patch([{ op: 'page', id: act.start!.id, patch: { chapterTitle } }])}
                inputClassName="text-[13.5px] font-semibold"
              />
              <span className="shrink-0 text-[12px] tabular-nums text-[var(--ds-muted)]">{pagesLine(act.pages)}</span>
            </div>
          )}
          <ul className="grid min-w-0 grid-cols-1 gap-x-6 [@container(min-width:1240px)]:grid-cols-2">
            {act.pages.map((page) => (
              <li key={page.id} className="min-w-0 [contain-intrinsic-size:auto_84px] [content-visibility:auto]">
                <button
                  type="button"
                  onClick={() => studio.openPage(page.id)}
                  aria-label={`Open page ${page.n}`}
                  className={cx('flex w-full min-w-0 items-start gap-3 rounded-lg p-1.5 text-left can-hover:hover:bg-[var(--ds-hover)]', FOCUS_RING)}
                >
                  <span className="w-14 shrink-0 [@container(min-width:1500px)]:w-20">
                    <PageThumb doc={doc} page={page} urlFor={studio.urlFor} />
                  </span>
                  <span className="min-w-0 flex-1 pt-0.5">
                    <span className="block text-[12px] font-medium tabular-nums text-[var(--ds-muted)]">Page {page.n}</span>
                    <span data-user-content className="line-clamp-3 text-[13.5px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
                      {pageWords(page) || 'Not planned yet'}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};

export const StoryTab: React.FC<{ studio: StudioController; doc: ComicDoc }> = ({ studio, doc }) => {
  const brief = doc.brief;
  const setBrief = (patch: Partial<Brief>) => void studio.patch([{ op: 'brief', patch }]);
  let showLanguages = false;
  try {
    showLanguages = languagesTabVisible(doc);
  } catch {
    showLanguages = false;
  }
  return (
    <BoardPage label="Story">
      <BoardSplit
        reading
        asideLabel="Pages"
        aside={
          doc.pages.length ? (
            <Outline studio={studio} doc={doc} />
          ) : (
            <p className="rounded-xl border border-dashed border-[var(--ds-hairline)] px-4 py-6 text-center text-[13px] leading-relaxed text-[var(--ds-muted)]">
              The pages land here once the story is planned, one line for each.
            </p>
          )
        }
      >
        <section aria-label="Brief" className="min-w-0 space-y-2">
          {briefIsEmpty(doc) && (
            <p className="rounded-xl bg-[var(--ds-well)] px-4 py-3 text-[13px] leading-relaxed text-[var(--ds-muted)]">
              Tell the chat what your comic is about and this page writes itself as you talk. You can also type straight into it.
            </p>
          )}
          <div className="-mx-2">
            <InlineField
              label="Title"
              value={brief.title}
              placeholder="Untitled comic"
              onCommit={(title) => setBrief({ title })}
              allowEmpty={false}
              multiline
              rows={1}
              submitOnEnter
              inputClassName="text-[28px] font-semibold leading-tight tracking-tight"
              maxLength={200}
            />
            <InlineField
              label="Logline"
              multiline
              rows={1}
              value={brief.logline || ''}
              placeholder="One sentence: who wants what, and what stands in the way."
              onCommit={(logline) => setBrief({ logline })}
              inputClassName="text-[17px] text-[var(--ds-muted)]"
              maxLength={600}
            />
            <InlineField
              className="mt-2"
              label="Premise"
              multiline
              rows={2}
              value={brief.premise || ''}
              placeholder="What happens, what is at stake, and how it unfolds."
              onCommit={(premise) => setBrief({ premise })}
              inputClassName="text-[15px] leading-7"
            />
          </div>
        </section>

        <FactList label="About the story">
          <Fact label="Setting">
            <InlineField label="Setting" multiline rows={1} value={brief.setting || ''} placeholder="Where and when" onCommit={(setting) => setBrief({ setting })} />
          </Fact>
          <Fact label="Genre">
            <InlineField label="Genre" value={brief.genre || ''} placeholder="Crime drama" onCommit={(genre) => setBrief({ genre })} />
          </Fact>
          <Fact label="Tone">
            <InlineField label="Tone" value={brief.tone || ''} placeholder="Warm, tense" onCommit={(tone) => setBrief({ tone })} />
          </Fact>
          <Fact label="Audience">
            <InlineField label="Audience" value={brief.audience || ''} placeholder="Teens and up" onCommit={(audience) => setBrief({ audience })} />
          </Fact>
          <Fact label="Rating">
            <div className="max-w-[22rem] py-1.5 pl-2" data-testid="rating-picker">
              <StudioRatingPicker studio={studio} hideLabel />
            </div>
          </Fact>
          <Fact label="Themes">
            <div className="py-1.5">
              <TagEditor label="Themes" values={brief.themes || []} placeholder="Add a theme" onChange={(themes) => setBrief({ themes })} />
            </div>
          </Fact>
          <Fact label="Book">
            <FormatLine doc={doc} onLanguages={showLanguages ? () => studio.setTab('languages') : undefined} />
          </Fact>
        </FactList>

        <section aria-label="Notes" className="min-w-0 space-y-2">
          <BoardHead title="Rules it follows" />
          <NotesList studio={studio} doc={doc} />
        </section>

        {doc.source.script && (
          <section aria-label="Your script" className="min-w-0 space-y-2">
            <BoardHead title="Your script" note={`${doc.source.script.length.toLocaleString()} characters`} />
            <SourceViewer script={doc.source.script} />
          </section>
        )}
      </BoardSplit>
    </BoardPage>
  );
};
