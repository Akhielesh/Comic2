// The conversation of a comic that is already under way but has no messages in it (a copied or handmade comic, or one
// made before the conversation was kept). It never asks what the comic is about again: it names the comic and offers
// three things that fit where it stands. A tap fills the box and sends nothing, so the words can be changed first.

import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { FOCUS_RING, HAIRLINE, RADIUS_CONTROL, TRANSITION, WRAP_TEXT } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { composeInStudio } from './composerBus';
import { DirectorMark } from './MessageItem';

/** True once the comic has a story or a page: the "what is it about" start is over. */
export const comicUnderWay = (doc: ComicDoc): boolean => doc.pages.length > 0 || !!doc.brief.logline?.trim();

/** Three things to ask for, by where the comic stands. */
export function nextAsks(doc: ComicDoc): string[] {
  const last = doc.pages.length;
  if (!last) return ['Plan the pages', 'Suggest a stronger ending', 'Tell me more about the lead'];
  const drawn = doc.pages.some((page) => page.render.status === 'ready' || page.render.status === 'stale');
  if (!drawn) return ['Read the plan and tell me what is weak', 'Open page 1 with one big picture', `Add a page after page ${last}`];
  return ['Read it through and tell me what to fix', `Make page ${Math.min(last, 2)} feel quieter`, `Add a page after page ${last}`];
}

export const StartedConversation: React.FC<{ doc: ComicDoc; disabled?: boolean }> = ({ doc, disabled }) => (
  <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-[safe_end] px-2 pb-4 pt-6" data-conversation-under-way>
    <DirectorMark className="mb-3 h-8 w-8" />
    <h2 className={cn('text-lg font-semibold leading-snug text-[var(--ds-ink)]', WRAP_TEXT)}>{doc.brief.title?.trim() || 'Your comic'}</h2>
    <p className="mt-1 text-sm leading-relaxed text-[var(--ds-muted)]">Ask for any change in your own words.</p>
    <div className="mt-4 flex flex-col gap-2" role="group" aria-label="Things to ask for">
      {nextAsks(doc).map((ask) => (
        <button
          key={ask}
          type="button"
          disabled={disabled}
          onClick={() => composeInStudio({ text: ask })}
          className={cn(
            'flex min-h-11 items-center justify-between gap-3 border bg-[var(--ds-surface)] px-3.5 py-2 text-left text-sm text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] disabled:opacity-50',
            HAIRLINE,
            RADIUS_CONTROL,
            TRANSITION,
            FOCUS_RING
          )}
        >
          <span>{ask}</span>
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--ds-muted)]" aria-hidden />
        </button>
      ))}
    </div>
  </div>
);
