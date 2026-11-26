// One word to check, in a popover beside it: the handwriting of just that word, zoomed; the best guess; the other
// readings; and a field to type it. Enter takes what is in the field and moves on; Esc closes. Screen readers hear
// "Word 2 of 4 to check". The word stays as the child wrote it unless the family types another: "It's right" keeps
// it and only takes the question away.

import React, { useEffect, useId, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { ReadLine, UnclearWord } from '../../../shared/comic/handmade/types';
import { Button } from '../../ds/Button';
import { Input } from '../../ds/Input';
import { Popover, PopoverAnchor, PopoverContent } from '../../ds/Popover';
import { CHIP, CHIP_VARIANT, FOCUS_RING, MUTED } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { Handwriting } from './PhotoPane';
import { wordBoxOf } from './readModel';

export interface WordFixProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  line: ReadLine;
  /** The unclear word, or a synthetic one for a cut-off line with no unclear word. */
  word: UnclearWord;
  /** "Word 2 of 4 to check". */
  position: string;
  url: string | undefined;
  w?: number;
  h?: number;
  /** The family's answer: the word as it should read (null: it is right as written). */
  onAnswer(value: string | null): void;
  children: React.ReactNode;
}

export function WordFix({ open, onOpenChange, line, word, position, url, w, h, onAnswer, children }: WordFixProps) {
  const written = line.text.slice(word.start, word.end);
  const [value, setValue] = useState(word.guess || written);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    if (open) setValue(word.guess || written);
  }, [open, word.guess, written]);
  const answer = (v: string) => {
    const t = v.trim();
    onAnswer(!t || t === written ? null : t);
    onOpenChange(false);
  };
  const choices = [...new Set([word.guess, ...(word.alts ?? [])].filter((x) => x && x !== written))];
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor asChild>{children}</PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-80"
        aria-labelledby={id}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          field.current?.focus();
          field.current?.select();
        }}
      >
        <div className="flex flex-col gap-3">
          <p id={id} className="m-0 text-[13px] font-medium text-[var(--ds-ink)]">
            {position}
            <span className={cn('ml-2 font-normal', MUTED)}>{word.why === 'cut_off' ? 'cut off at the edge' : word.why === 'smudged' ? 'smudged' : 'faint'}</span>
          </p>
          <Handwriting url={url} box={wordBoxOf(line, word.start, word.end)} w={w} h={h} label={`The handwriting of “${written}”`} />
          <p className={cn('m-0 text-[13px] leading-5', MUTED)}>
            Written: <span className="text-[var(--ds-ink)]">{written}</span>
          </p>
          {choices.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Other readings">
              {choices.map((c) => (
                <button key={c} type="button" className={cn(CHIP, CHIP_VARIANT.filled, 'min-h-8 text-[13px]', FOCUS_RING)} onClick={() => answer(c)}>
                  {c}
                </button>
              ))}
            </div>
          )}
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              answer(value);
            }}
          >
            <Input ref={field} value={value} onChange={(e) => setValue(e.target.value)} aria-label="The word as it should read" maxLength={60} />
            <Button type="submit" size="sm">
              Use
            </Button>
          </form>
          <Button variant="ghost" size="sm" className="self-start" onClick={() => answer(written)}>
            <Check aria-hidden />
            It’s right as written
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
