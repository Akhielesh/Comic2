// The book-wide choices in the Check step (all free): who is in the story, who the "I" telling it is, and how the
// words are kept. "Keep the spelling exactly as written" and "Keep every word" are on by default (the owner's
// decisions): turning the spelling off lists every tidied word before → after (a tidy changes a word by at most two
// letters and never the number of words); turning "every word" off leaves out only the lines that say who is talking.

import React from 'react';
import type { ChoicesPatch } from '../../../shared/comic/handmade/ops';
import type { BookText } from '../../../shared/comic/handmade/types';
import { Switch } from '../../ds/Switch';
import { CHIP, CHIP_VARIANT, FOCUS_RING, MUTED, OVERLINE } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';

export interface BookChoicesProps {
  names: { id: string; name: string }[];
  text: Pick<BookText, 'spelling' | 'tags' | 'narratorId'>;
  tidy: { before: string; after: string }[];
  tags: number;
  /** The story has quotes told by an "I". */
  hasI: boolean;
  onChange(patch: ChoicesPatch): void;
}

/** A pressed chip is the soft ink fill with an ink edge; the others are quiet outlines (never a hue). */
const chipButton = (on: boolean) => cn(CHIP, on ? cn(CHIP_VARIANT.filled, 'border-[var(--ds-ink)]') : CHIP_VARIANT.outline, 'min-h-9 cursor-pointer px-3 text-[13px]', FOCUS_RING);

export function BookChoices({ names, text, tidy, tags, hasI, onChange }: BookChoicesProps) {
  const asWritten = text.spelling !== 'tidy';
  const everyWord = text.tags !== 'drop';
  return (
    <section aria-label="How the words are kept" className="flex flex-col gap-5" data-slot="handmade-choices">
      {names.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className={OVERLINE}>Who’s in the story?</p>
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {names.map((n) => (
              <li key={n.id} className={cn(CHIP, CHIP_VARIANT.filled, 'text-[13px]')}>
                {n.name}
              </li>
            ))}
          </ul>
        </div>
      )}
      {(hasI || names.length > 0) && (
        <div className="flex flex-col gap-2" role="group" aria-label="Who is the “I” telling the story?">
          <p className="m-0 text-[14px] font-medium text-[var(--ds-ink)]">Who is the “I” telling the story?</p>
          <div className="flex flex-wrap gap-1.5">
            {names.map((n) => (
              <button key={n.id} type="button" aria-pressed={text.narratorId === n.id} className={chipButton(text.narratorId === n.id)} onClick={() => onChange({ narratorId: text.narratorId === n.id ? null : n.id })}>
                {n.name}
              </button>
            ))}
            <button type="button" aria-pressed={!text.narratorId} className={chipButton(!text.narratorId)} onClick={() => onChange({ narratorId: null })}>
              Not named
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <label className="flex items-start justify-between gap-4">
          <span className="flex min-w-0 flex-col">
            <span className="text-[14px] font-medium text-[var(--ds-ink)]">Keep the spelling exactly as written</span>
            <span className={cn('text-[13px] leading-5', MUTED)}>{asWritten ? 'Every word stays as the child spelled it.' : tidy.length ? `Tidy ${tidy.length === 1 ? '1 spelling' : `${tidy.length} spellings`}:` : 'Nothing to tidy.'}</span>
          </span>
          <Switch checked={asWritten} onCheckedChange={(on) => onChange({ spelling: on ? 'as_written' : 'tidy' })} />
        </label>
        {!asWritten && tidy.length > 0 && (
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Spellings tidied">
            {tidy.map((t, i) => (
              <li key={i} className={cn(CHIP, CHIP_VARIANT.filled, 'text-[13px]')}>
                <span className="line-through decoration-1">{t.before}</span>
                <span aria-hidden>→</span>
                <span className="sr-only">becomes</span>
                {t.after}
              </li>
            ))}
          </ul>
        )}
      </div>
      <label className="flex items-start justify-between gap-4">
        <span className="flex min-w-0 flex-col">
          <span className="text-[14px] font-medium text-[var(--ds-ink)]">Keep every word</span>
          <span className={cn('text-[13px] leading-5', MUTED)}>
            {tags === 0
              ? 'Every word goes into the comic.'
              : everyWord
                ? `${tags === 1 ? '1 line only says' : `${tags} lines only say`} who’s talking (“she said”). The balloons already show that. Turn this off to leave them out.`
                : `${tags === 1 ? '1 line that only says' : `${tags} lines that only say`} who’s talking ${tags === 1 ? 'is' : 'are'} left out.`}
          </span>
        </span>
        <Switch checked={everyWord} disabled={tags === 0 && everyWord} onCheckedChange={(on) => onChange({ tags: on ? 'keep' : 'drop' })} />
      </label>
    </section>
  );
}
