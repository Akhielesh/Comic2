// The search box of the chat studio (Command K): chats, what can be done, every board and comic by name, and a new
// chat with whatever was typed. Arrow keys move, Enter opens, and the best match is always first.

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { MessageSquare, MessageSquarePlus, Search, type LucideIcon } from 'lucide-react';
import type { ChatSession } from '../../services/chatStorage';
import { cn } from '../../lib/utils';
import { Dialog, DialogContent, DialogTitle } from '../ds/Dialog';
import { isImeComposing } from '../ds/enterKey';
import { commandActions, matchRank, type CommandContext, type CommandGroup } from './commandActions';
import { CLIP_TEXT, DENSITY, INK, MUTED, OVERLINE, RADIUS_CONTROL } from './studioDesign';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  sessions: ChatSession[];
  onResume: (id: string) => void;
  /** Start a new chat with the typed words. */
  onAsk: (text: string) => void;
  commands: CommandContext;
}

interface Row {
  id: string;
  label: string;
  note?: string;
  Icon: LucideIcon;
  run: () => void;
}
interface Group {
  label: string;
  best: number;
  rows: Row[];
}

const when = (ts: number): string => {
  const mins = Math.floor((Date.now() - ts) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  return days < 7 ? `${days} days ago` : new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

const PER_GROUP = 6;
const GROUPS: readonly CommandGroup[] = ['Actions', 'Go to', 'Boards', 'Comics'];

const PaletteBody: React.FC<Omit<CommandPaletteProps, 'open'>> = ({ onClose, sessions, onResume, onAsk, commands }) => {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  // The first and last words of each chat, so a chat is found by what was said in it, not only by its title.
  const said = useMemo(() => new Map(sessions.map((s) => {
    const turns = s.turns || [];
    return [s.id, `${(turns[0]?.content || '').slice(0, 200)} ${(turns[turns.length - 1]?.content || '').slice(0, 200)}`] as const;
  })), [sessions]);

  const groups = useMemo<Group[]>(() => {
    const typed = query.trim();
    const q = typed.replace(/^\//, '').toLowerCase();
    const ranked = <T,>(items: readonly T[], score: (item: T) => number): { item: T; rank: number }[] =>
      items.map((item) => ({ item, rank: score(item) })).filter((x) => x.rank > 0).sort((a, b) => b.rank - a.rank).slice(0, PER_GROUP);

    const chats = q
      ? ranked(sessions, (s) => matchRank(q, s.title, said.get(s.id)))
      : sessions.filter((s) => (s.turns?.length || 0) > 0).slice(0, 5).map((item) => ({ item, rank: 1 }));
    const out: Group[] = [{
      label: q ? 'Chats' : 'Recent chats',
      best: chats[0]?.rank ?? 0,
      rows: chats.map(({ item }) => ({ id: `chat:${item.id}`, label: item.title, note: when(item.updatedAt), Icon: MessageSquare, run: () => onResume(item.id) }))
    }];
    const actions = commandActions(commands);
    for (const label of GROUPS) {
      const hits = ranked(actions.filter((a) => a.group === label && (q || a.upFront)), (a) => matchRank(q, a.label, a.keywords));
      out.push({ label, best: hits[0]?.rank ?? 0, rows: hits.map(({ item }) => ({ id: item.id, label: item.label, Icon: item.Icon, run: () => item.run(commands) })) });
    }
    const shown = out.filter((g) => g.rows.length);
    if (q) shown.sort((a, b) => b.best - a.best);
    // Always last: what was typed can be asked instead, and with no match it is the only row.
    if (typed) shown.push({ label: 'Ask', best: 0, rows: [{ id: 'ask', label: `Ask “${typed}” in a new chat`, Icon: MessageSquarePlus, run: () => onAsk(typed) }] });
    return shown;
  }, [query, sessions, said, commands, onResume, onAsk]);

  const rows = groups.flatMap((g) => g.rows);
  const at = Math.min(active, Math.max(0, rows.length - 1));
  const optionId = (row: Row | undefined) => (row ? `${listId}-${row.id}` : undefined);
  const choose = (row: Row | undefined) => {
    if (!row) return;
    onClose();
    row.run();
  };

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [at]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (isImeComposing(e)) return;
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (step && rows.length) {
      e.preventDefault();
      setActive((at + step + rows.length) % rows.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(rows[at]);
    }
  };

  let index = -1;
  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-[var(--ds-hairline)] px-4">
        <Search aria-hidden className={cn('size-4 shrink-0', MUTED)} />
        <input
          autoFocus
          type="text" role="combobox" aria-label="Search chats, boards, comics and actions"
          aria-expanded="true" aria-controls={listId} aria-activedescendant={optionId(rows[at])} aria-autocomplete="list"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={onKeyDown}
          placeholder="Search or do something"
          spellCheck={false} autoComplete="off"
          className={cn('h-12 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-[var(--ds-muted)] sm:text-[length:var(--ds-text-md)]', INK)}
        />
      </div>
      <div ref={listRef} id={listId} role="listbox" aria-label="Results" className="max-h-[min(60vh,26rem)] overflow-y-auto overscroll-contain p-2">
        {groups.map((group) => (
          <div key={group.label} role="group" aria-label={group.label} className="pb-1">
            <div aria-hidden className={cn('px-2.5 pb-1 pt-2', OVERLINE)}>{group.label}</div>
            {group.rows.map((row) => {
              index += 1;
              const i = index;
              return (
                <div
                  key={row.id} id={optionId(row)} role="option" aria-selected={i === at}
                  onClick={() => choose(row)}
                  onMouseMove={() => { if (i !== at) setActive(i); }}
                  className={cn('flex cursor-pointer items-center gap-3 px-2.5 py-2 text-[length:var(--ds-text-base)]', RADIUS_CONTROL, INK, DENSITY.coarse, i === at && 'bg-[var(--ds-overlay-hover)]')}
                >
                  <row.Icon aria-hidden className={cn('size-4 shrink-0', MUTED)} />
                  <span className={cn('flex-1', CLIP_TEXT)}>{row.label}</span>
                  {row.note ? <span className={cn('shrink-0 text-[length:var(--ds-text-sm)]', MUTED)}>{row.note}</span> : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
};

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onClose, ...rest }) => (
  <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
    <DialogContent hideClose aria-describedby={undefined} className="flex max-w-xl flex-col gap-0 self-start overflow-hidden p-0 sm:mt-[12vh]">
      <DialogTitle className="sr-only">Search and actions</DialogTitle>
      <PaletteBody onClose={onClose} {...rest} />
    </DialogContent>
  </Dialog>
);
