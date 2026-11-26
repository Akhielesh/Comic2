// One line of the book in the Check step: (on a phone) its strip of handwriting right above it, then the line as
// typed. An unclear word has a dotted ink underline and a "?" (never colour alone) and opens WordFix; a word cut off at
// the edge shows a "…" chip with the guess (one tap takes it). A quote carries its speaker chip ("Who is speaking?",
// flagged when unsure). A page turn is a divider that can be removed; a title line says it goes on the title page;
// "The End" is marked. Edit types the line anew (Enter keeps it, Esc puts it back); "Looks right" checks it.

import React, { useMemo, useState } from 'react';
import { Check, CircleHelp, MoreHorizontal, Pencil, Scissors } from 'lucide-react';
import type { LinePatch } from '../../../shared/comic/handmade/ops';
import { NARRATOR_ID } from '../../../shared/comic/handmade/reading';
import type { SourceQuote } from '../../../shared/comic/handmade/source';
import type { UnclearWord } from '../../../shared/comic/handmade/types';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { Input } from '../../ds/Input';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../ds/Menu';
import { CHIP, CHIP_VARIANT, FOCUS_RING, MUTED, RADIUS_CONTROL } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { Handwriting } from './PhotoPane';
import { speakerName, type CheckLine } from './readModel';
import { WordFix } from './WordFix';

export interface LineStripProps {
  item: CheckLine;
  url: string | undefined;
  w?: number;
  h?: number;
  /** Show the handwriting strip above the line (the phone's one-column layout). */
  showStrip: boolean;
  quotes: SourceQuote[];
  names: { id: string; name: string }[];
  narratorId?: string;
  focused: boolean;
  /** "Word 2 of 4 to check" for each of this line's words to check (by unclear index; -1 the cut-off chip). */
  positions: Map<number, string>;
  /** The word whose WordFix is open (its unclear index), or null. */
  openWord: number | null;
  onOpenWord(index: number | null): void;
  onFocus(): void;
  onPatch(patch: LinePatch, label: string): void;
  /** After an answer: go on to the next word to check. */
  onAnswered(): void;
}

const CHIP_BUTTON = cn(CHIP, CHIP_VARIANT.outline, 'min-h-7 cursor-pointer text-[12px] hover:bg-[var(--ds-hover)]', FOCUS_RING);

export function LineStrip({ item, url, w, h, showStrip, quotes, names, narratorId, focused, positions, openWord, onOpenWord, onFocus, onPatch, onAnswered }: LineStripProps) {
  const { line } = item;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(line.text);
  const unclear = line.unclear ?? [];
  // A cut line whose cut-off word is not among the unclear words: its last (or first) word is the "…" chip.
  const cutWord = useMemo<UnclearWord | null>(() => {
    if (!line.cut || unclear.some((u) => u.why === 'cut_off')) return null;
    const ws = [...line.text.matchAll(/\S+/g)];
    const m = line.cut === 'end' ? ws[ws.length - 1] : ws[0];
    return m?.index !== undefined ? { start: m.index, end: m.index + m[0].length, guess: m[0], why: 'cut_off' } : null;
  }, [line.cut, line.text, unclear]);
  const starts = useMemo(() => new Map(quotes.filter((q) => q.at.lineId === line.id && q.at.photoId === item.photoId).map((q) => [q.at.start, q])), [quotes, line.id, item.photoId]);

  if (item.breakLine) {
    return (
      <div className="flex items-center gap-3 py-1" data-slot="page-turn">
        <span className="h-px flex-1 bg-[var(--ds-hairline)]" aria-hidden />
        <span className={cn('text-[12px] font-medium', MUTED)}>Page turn</span>
        <Button size="sm" variant="ghost" onClick={() => onPatch({ kind: 'text' }, 'remove a page turn')}>
          Remove
        </Button>
        <span className="h-px flex-1 bg-[var(--ds-hairline)]" aria-hidden />
      </div>
    );
  }

  const answer = (index: number, word: UnclearWord, value: string | null) => {
    if (value === null) onPatch({ resolve: index }, 'keep a word as written');
    else onPatch({ text: `${line.text.slice(0, word.start)}${value}${line.text.slice(word.end)}` }, 'fix a word');
    onAnswered();
  };

  // The line in pieces: plain text, unclear words (with their WordFix), the cut-off chip, speaker chips at quote starts.
  const marks = [...unclear.map((u, i) => ({ ...u, index: i })), ...(cutWord ? [{ ...cutWord, index: unclear.length }] : [])].sort((a, b) => a.start - b.start);
  const pieces: React.ReactNode[] = [];
  let at = 0;
  const speakerChip = (q: SourceQuote) => {
    const who = speakerName(q.speakerId ?? q.suggested, names, narratorId);
    const unsure = !q.speakerId || q.unsure;
    return (
      <Menu key={`q${q.id}`}>
        <MenuTrigger asChild>
          <button type="button" className={cn(CHIP_BUTTON, 'mx-1 align-baseline')} aria-label={who ? `Said by ${who}${unsure ? ', not sure' : ''}. Change who is speaking` : 'Who is speaking?'}>
            {unsure && <CircleHelp className="size-3.5" aria-hidden />}
            {who ?? 'Who?'}
          </button>
        </MenuTrigger>
        <MenuContent align="start">
          {names.map((n) => (
            <MenuItem key={n.id} onSelect={() => onPatch({ speaker: { at: q.at.start, speakerId: n.id } }, 'say who is speaking')}>
              {n.name}
            </MenuItem>
          ))}
          <MenuItem onSelect={() => onPatch({ speaker: { at: q.at.start, speakerId: NARRATOR_ID } }, 'say who is speaking')}>The storyteller (“I”)</MenuItem>
          <MenuItem onSelect={() => onPatch({ speaker: { at: q.at.start, speakerId: null, unsure: true } }, 'say who is speaking')}>Not sure</MenuItem>
        </MenuContent>
      </Menu>
    );
  };
  const plain = (from: number, to: number) => {
    let k = from;
    for (let i = from; i < to; i += 1) {
      const q = starts.get(i);
      if (!q) continue;
      if (i > k) pieces.push(line.text.slice(k, i));
      pieces.push(speakerChip(q));
      k = i;
    }
    if (to > k) pieces.push(line.text.slice(k, to));
  };
  for (const m of marks) {
    if (m.start < at) continue;
    plain(at, m.start);
    const word = line.text.slice(m.start, m.end);
    const pos = positions.get(m.index === unclear.length ? -1 : m.index);
    const cut = m.why === 'cut_off';
    const open = openWord === m.index;
    pieces.push(
      <WordFix
        key={`w${m.index}`}
        open={open}
        onOpenChange={(o) => onOpenWord(o ? m.index : null)}
        line={line}
        word={m}
        position={pos ?? 'A word to check'}
        url={url}
        w={w}
        h={h}
        onAnswer={(v) => answer(m.index, m, v)}
      >
        <button
          type="button"
          data-slot={cut ? 'cut-word' : 'unclear-word'}
          className={cn('inline cursor-pointer rounded-[var(--ds-radius-sm)] px-0.5 text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', FOCUS_RING, !cut && 'underline decoration-dotted decoration-2 underline-offset-4')}
          aria-label={`${pos ? `${pos}: ` : ''}“${word}”${cut ? `, cut off; the guess is “${m.guess}”` : m.guess && m.guess !== word ? `, maybe “${m.guess}”` : ''}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => onOpenWord(m.index)}
        >
          {word}
          {cut ? (
            <span className={cn(CHIP, CHIP_VARIANT.dashed, 'ml-1 align-baseline')}>
              <Scissors className="size-3" aria-hidden />…{m.guess !== word ? ` ${m.guess}` : ''}
            </span>
          ) : (
            <CircleHelp className="ml-0.5 inline size-3.5 align-text-top" aria-hidden />
          )}
        </button>
      </WordFix>
    );
    at = m.end;
  }
  plain(at, line.text.length);

  return (
    <div
      data-slot="handmade-line"
      data-focused={focused || undefined}
      tabIndex={-1}
      onFocus={onFocus}
      onPointerDown={onFocus}
      className={cn('flex min-w-0 flex-col gap-1.5 rounded-[var(--ds-radius-control)] px-2 py-2', focused && 'bg-[var(--ds-surface-soft)]')}
    >
      {showStrip && <Handwriting url={url} box={line.box} w={w} h={h} label="The handwriting of this line" />}
      {item.title && <span className={cn(CHIP, CHIP_VARIANT.filled, 'self-start')}>Title, goes on the title page</span>}
      {editing ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setEditing(false);
            if (draft !== line.text) onPatch({ text: draft, checked: true }, 'fix a line of the book');
          }}
        >
          <Input
            autoFocus
            value={draft}
            maxLength={400}
            aria-label="The line as it should read"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setEditing(false);
                setDraft(line.text);
              }
            }}
          />
          <Button type="submit" size="sm">
            Keep
          </Button>
        </form>
      ) : (
        <div className="flex min-w-0 items-start gap-2">
          <p className="m-0 min-w-0 flex-1 text-[15px] leading-7 text-[var(--ds-ink)] [overflow-wrap:anywhere]">
            {pieces}
            {item.theEnd && <span className={cn(CHIP, CHIP_VARIANT.filled, 'ml-2 align-baseline')}>The End</span>}
          </p>
          <div className="flex shrink-0 items-center gap-0.5">
            <IconButton size="sm" label={line.checked ? 'Checked. Mark as not checked' : 'Looks right'} aria-pressed={!!line.checked} onClick={() => onPatch({ checked: !line.checked }, 'check a line of the book')}>
              <Check className={cn(!line.checked && 'opacity-40')} />
            </IconButton>
            <IconButton
              size="sm"
              label="Edit this line"
              onClick={() => {
                setDraft(line.text);
                setEditing(true);
              }}
            >
              <Pencil />
            </IconButton>
            <Menu>
              <MenuTrigger asChild>
                <IconButton size="sm" label="More for this line">
                  <MoreHorizontal />
                </IconButton>
              </MenuTrigger>
              <MenuContent align="end">
                <MenuItem onSelect={() => onPatch({ breakAfter: !line.breakAfter }, line.breakAfter ? 'remove a page turn' : 'add a page turn')}>{line.breakAfter ? 'No page turn after this line' : 'Page turn after this line'}</MenuItem>
                {item.title ? (
                  <MenuItem onSelect={() => onPatch({ kind: 'text', story: true }, 'keep a line in the story')}>It’s part of the story</MenuItem>
                ) : (
                  <MenuItem onSelect={() => onPatch({ kind: 'title', story: false }, 'make a line the title')}>This is the title</MenuItem>
                )}
              </MenuContent>
            </Menu>
          </div>
        </div>
      )}
      {line.breakAfter && (
        <div className="flex items-center gap-3" data-slot="page-turn">
          <span className="h-px flex-1 bg-[var(--ds-hairline)]" aria-hidden />
          <span className={cn('text-[12px] font-medium', MUTED)}>Page turn</span>
          <Button size="sm" variant="ghost" onClick={() => onPatch({ breakAfter: false }, 'remove a page turn')}>
            Remove
          </Button>
          <span className="h-px flex-1 bg-[var(--ds-hairline)]" aria-hidden />
        </div>
      )}
    </div>
  );
}

/** A visually quiet frame for a page's lines (used by ReadThrough). */
export const LINES_FRAME = cn('flex min-w-0 flex-col gap-1 border border-[var(--ds-hairline)] p-2', RADIUS_CONTROL);
