// A page to write on, a list to tick off, and a day to look forward to.
import React, { useEffect, useRef, useState } from 'react';
import { CalendarHeart, ChevronLeft, ChevronRight, ListChecks, NotebookPen, Plus, Trash2 } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { Button, IconButton } from '../../../ds';
import { CLIP_TEXT, INK, MUTED, TRANSITION } from '../../studioDesign';
import type { CheckItem, Countdown, PadData } from '../../../../shared/board/data/types';
import { clock, dayWords, findDate, relativeDay, without } from '../../../../shared/board/data/dates';
import { countdownLeft, parseCountdown } from '../../../../shared/board/data/life';
import { newRowId } from '../../../../services/board/datasets';
import type { PersonalTileProps } from '../slots';
import { AddBar, EditableRow, Figure, HeadWithAdd, Quiet, RowForm, Tick, TileCard, TileEmpty, TileHead, TileLoading, TileScroll, isTall, usePersonalData, type AddSpec, type PersonalData } from './parts';

type Pad = PersonalData<'pad'> & { data: PadData };

// ------------------------------------------------------------------- note ------

const SHOWN_KEY = 'ds.board.padNote.v1';
const shownNote = (tileId: string): string | undefined => { try { return (JSON.parse(localStorage.getItem(SHOWN_KEY) ?? '{}') as Record<string, string>)[tileId]; } catch { return undefined; } };
const rememberNote = (tileId: string, id: string) => { try { localStorage.setItem(SHOWN_KEY, JSON.stringify({ ...(JSON.parse(localStorage.getItem(SHOWN_KEY) ?? '{}') as object), [tileId]: id })); } catch { /* it opens on the newest */ } };

const NoteEditor: React.FC<{ value: string; onSave: (text: string) => void; label: string }> = ({ value, onSave, label }) => {
  const [text, setText] = useState(value);
  const dirty = useRef(false);
  const latest = useRef({ text, onSave });
  latest.current = { text, onSave };
  // A change from another tile or device shows here unless the person is in the middle of a sentence.
  useEffect(() => { if (!dirty.current) setText(value); }, [value]);
  const flush = useRef(() => { if (dirty.current) { dirty.current = false; latest.current.onSave(latest.current.text); } });
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(flush.current, 700);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => {
    const save = flush.current;
    const hide = () => { if (document.hidden) save(); };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); save(); };
  }, []);
  return (
    <textarea value={text} aria-label={label} placeholder="Write anything" onChange={(e) => { dirty.current = true; setText(e.target.value.slice(0, 20_000)); }} onBlur={() => flush.current()}
      className={cn(INK, 'min-h-0 w-full flex-1 resize-none border-0 bg-transparent px-3.5 pb-3 text-base leading-6 outline-none placeholder:text-[var(--ds-ink-faint)] focus-visible:shadow-[inset_0_0_0_2px_var(--ds-ring)] medium:text-sm')} />
  );
};
const Note: React.FC<{ p: PersonalData<'pad'>; tileId: string }> = ({ p, tileId }) => {
  const notes = p.data?.notes ?? [];
  const [id, setId] = useState(() => shownNote(tileId));
  const found = notes.findIndex((n) => n.id === id);
  const at = found >= 0 ? found : notes.length - 1;
  const note = notes[at];
  const show = (n: number) => { const next = notes[n]; if (next) { setId(next.id); rememberNote(tileId, next.id); } };
  const save = (text: string) => {
    if (note) return void p.edit((d) => ({ ...d, notes: d.notes.map((n) => (n.id === note.id ? { ...n, text } : n)) }), 'Wrote a note');
    if (!text.trim()) return;
    const made = newRowId('n');
    p.edit((d) => ({ ...d, notes: [...d.notes, { id: made, text }] }), 'Wrote a note');
    setId(made); rememberNote(tileId, made);
  };
  const add = () => { const made = newRowId('n'); p.edit((d) => ({ ...d, notes: [...d.notes, { id: made, text: '' }] }), 'Added a note'); setId(made); rememberNote(tileId, made); };
  const drop = () => { p.edit((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== note?.id) }), 'Removed a note', { say: 'Removed the note' }); setId(undefined); };
  const title = note?.text.split('\n').find((l) => l.trim())?.trim().slice(0, 60);
  return (
    <TileCard label="Note" unsaved={p.unsaved}>
      <TileHead title={p.size === 's' && notes.length > 1 ? `${at + 1} of ${notes.length}` : 'Note'} meta={notes.length > 1 && p.size !== 's' ? `${at + 1} of ${notes.length}` : undefined}>
        {notes.length > 1 && <><IconButton size="sm" label="Earlier note" disabled={at <= 0} onClick={() => show(at - 1)}><ChevronLeft /></IconButton><IconButton size="sm" label="Later note" disabled={at >= notes.length - 1} onClick={() => show(at + 1)}><ChevronRight /></IconButton></>}
        {p.size !== 's' && note && <IconButton size="sm" label="Remove this note" onClick={drop}><Trash2 /></IconButton>}
        {p.size !== 's' && note?.text.trim() && <IconButton size="sm" label="New note" onClick={add}><Plus /></IconButton>}
      </TileHead>
      <NoteEditor key={note?.id ?? 'new'} value={note?.text ?? ''} onSave={save} label={title ? `Note: ${title}` : 'Note'} />
    </TileCard>
  );
};

// -------------------------------------------------------------- checklist ------

const parseItem = (text: string, today: string): { text: string; due?: string } | null => {
  const date = findDate(text, { today, lean: 'future' });
  const words = without(text, [date]) || text.trim();
  return words ? { text: words[0].toUpperCase() + words.slice(1, 200), ...(date ? { due: date.day } : {}) } : null;
};
const itemAdd = (p: PersonalData<'pad'>): AddSpec => ({
  label: 'Add to the list', placeholder: 'Call the plumber tomorrow', hint: 'Type what to do', onMany: p.openImport,
  preview: (text) => { const i = parseItem(text, p.today); return i && (i.due ? relativeDay(i.due, p.today) : 'Add'); },
  add: (text) => { const i = parseItem(text, p.today); if (i) p.edit((d) => ({ ...d, checklist: [...d.checklist, { id: newRowId('i'), done: false, ...i }] }), `Added ${i.text}`); }
});
const ItemRow: React.FC<{ p: Pad; i: CheckItem }> = ({ p, i }) => (
  <li className="flex min-w-0 items-center gap-1.5">
    <Tick on={i.done} label={i.text} onChange={(done) => p.edit((d) => ({ ...d, checklist: d.checklist.map((x) => (x.id === i.id ? { ...x, done } : x)) }), `${done ? 'Finished' : 'Reopened'} ${i.text}`)} className="-ml-1.5" />
    <EditableRow label={`${i.text}${i.due ? `, ${dayWords(i.due, p.today)}` : ''}. Edit`} className="flex min-h-7 items-center gap-2 text-[13px] leading-5" form={(close) => (
      <RowForm onDone={close} fields={[{ key: 'text', label: 'What' }, { key: 'due', label: 'When', type: 'date', optional: true }]} values={{ text: i.text, due: i.due ?? '' }}
        onSave={(v) => p.edit((d) => ({ ...d, checklist: d.checklist.map((x) => (x.id === i.id ? { ...x, text: v.text.trim(), due: v.due || undefined } : x)) }), `Changed ${i.text}`)}
        onRemove={() => p.edit((d) => ({ ...d, checklist: d.checklist.filter((x) => x.id !== i.id) }), `Removed ${i.text}`, { say: `Removed ${i.text}` })} />
    )}>
      <span className={cn(CLIP_TEXT, TRANSITION, i.done ? cn(MUTED, 'line-through') : INK)}>{i.text}</span>
      {i.due && !i.done && <span className={cn('ml-auto shrink-0 text-[12px]', i.due <= p.today ? cn(INK, 'font-medium') : MUTED)}>{i.due < p.today ? `Late, ${relativeDay(i.due, p.today)}` : relativeDay(i.due, p.today)}</span>}
    </EditableRow>
  </li>
);
const Checklist: React.FC<{ p: Pad }> = ({ p }) => {
  const open = p.data.checklist.filter((i) => !i.done).map((i, n) => ({ i, n })).sort((a, b) => (a.i.due ?? '9999').localeCompare(b.i.due ?? '9999') || a.n - b.n).map((x) => x.i);
  const done = p.data.checklist.filter((i) => i.done);
  if (p.size === 's') return <TileCard label="Checklist" unsaved={p.unsaved}><div className="flex flex-1 flex-col justify-between p-3.5"><Quiet>To do</Quiet><div className="min-w-0"><Figure>{open.length || 'Done'}</Figure><Quiet className="line-clamp-2">{open[0]?.text ?? 'Nothing left'}</Quiet></div></div></TileCard>;
  return (
    <TileCard label="Checklist" unsaved={p.unsaved}>
      <HeadWithAdd title="Checklist" meta={open.length ? `${open.length} left` : p.data.checklist.length ? 'All done' : undefined} add={isTall(p.size) ? undefined : itemAdd(p)}>
        {done.length > 0 && <IconButton size="sm" label={`Clear ${done.length} finished`} onClick={() => p.edit((d) => ({ ...d, checklist: d.checklist.filter((i) => !i.done) }), 'Cleared what is done', { say: `Cleared ${done.length} finished` })}><Trash2 /></IconButton>}
      </HeadWithAdd>
      <TileScroll className={isTall(p.size) ? '' : 'pb-1'}>
        <ul className="m-0 list-none p-0">{(isTall(p.size) ? [...open, ...done] : [...open, ...done].slice(0, 12)).map((i) => <ItemRow key={i.id} p={p} i={i} />)}</ul>
        {!p.data.checklist.length && <Quiet className="block leading-5">Type the first thing. Add a day and it sorts itself.</Quiet>}
      </TileScroll>
      {isTall(p.size) && <AddBar spec={itemAdd(p)} onImport={() => p.openImport()} importLabel="Paste a list" />}
    </TileCard>
  );
};

// -------------------------------------------------------------- countdown ------

const countAdd = (p: PersonalData<'pad'>): AddSpec => ({
  label: 'Count down to', placeholder: 'Birthday 14 March', hint: 'Give it a name and a date, like Birthday 14 March',
  preview: (text) => { const c = parseCountdown(text, p.today); return c && relativeDay(c.date, p.today); },
  add: (text) => { const c = parseCountdown(text, p.today); if (c) p.edit((d) => ({ ...d, countdowns: [...d.countdowns, { id: newRowId('d'), ...c }] }), `Added ${c.title}`); }
});
const CountForm: React.FC<{ p: Pad; c: Countdown; close: () => void }> = ({ p, c, close }) => (
  <RowForm onDone={close} fields={[{ key: 'title', label: 'What' }, { key: 'date', label: 'Day', type: 'date', half: true }, { key: 'time', label: 'Time', type: 'time', half: true, optional: true }]} values={{ title: c.title, date: c.date, time: c.time ?? '' }}
    onSave={(v) => p.edit((d) => ({ ...d, countdowns: d.countdowns.map((x) => (x.id === c.id ? { ...x, title: v.title.trim(), date: v.date, time: v.time || undefined } : x)) }), `Changed ${c.title}`)}
    onRemove={() => p.edit((d) => ({ ...d, countdowns: d.countdowns.filter((x) => x.id !== c.id) }), `Removed ${c.title}`, { say: `Removed ${c.title}` })} />
);
const Countdowns: React.FC<{ p: Pad }> = ({ p }) => {
  const list = [...p.data.countdowns].sort((a, b) => Number(a.date < p.today) - Number(b.date < p.today) || a.date.localeCompare(b.date));
  const first = list[0];
  if (!first) return <PadEmpty p={p} view="countdown" />;
  const left = countdownLeft(first, p.now, p.today);
  const when = `${relativeDay(first.date, p.today)}${first.time ? `, ${clock(first.time)}` : ''}`;
  if (p.size === 's') {
    return (
      <TileCard label={first.title} unsaved={p.unsaved}>
        <div className="flex min-h-0 flex-1 flex-col p-3.5">
          <EditableRow label={`${first.title}, ${when}. Edit`} className="flex h-full min-w-0 flex-col justify-between" form={(close) => <CountForm p={p} c={first} close={close} />}>
            <Quiet className="block truncate">{first.title}</Quiet>
            <span className="block min-w-0"><Figure className="text-3xl leading-9">{left.big}</Figure>{left.unit && <Quiet className="pl-1.5">{left.past ? `${left.unit} ago` : left.unit}</Quiet>}<Quiet className="block truncate">{when}</Quiet></span>
          </EditableRow>
        </div>
      </TileCard>
    );
  }
  return (
    <TileCard label="Countdowns" unsaved={p.unsaved}>
      <HeadWithAdd title="Counting down" add={isTall(p.size) ? undefined : countAdd(p)} />
      {isTall(p.size) && <div className="min-w-0 shrink-0 px-3.5 pb-2"><EditableRow label={`${first.title}, ${when}. Edit`} className="block min-w-0" form={(close) => <CountForm p={p} c={first} close={close} />}><Figure className="text-4xl leading-[2.75rem]">{left.big}</Figure>{left.unit && <Quiet className="pl-2 text-sm">{left.past ? `${left.unit} ago` : left.unit}</Quiet>}<span className="block truncate text-[13px] leading-5"><span className={INK}>{first.title}</span>{' '}<Quiet className="pl-1">{when}</Quiet></span></EditableRow></div>}
      <TileScroll className={isTall(p.size) ? '' : 'pb-1.5'}>
        <ul className="m-0 list-none p-0">
          {(isTall(p.size) ? list.slice(1) : list.slice(0, 3)).map((c) => {
            const l = countdownLeft(c, p.now, p.today);
            return <li key={c.id}><EditableRow label={`${c.title}, ${relativeDay(c.date, p.today)}. Edit`} className="flex items-baseline gap-2 py-1 text-[13px] leading-5" form={(close) => <CountForm p={p} c={c} close={close} />}><span className={cn(INK, CLIP_TEXT)}>{c.title}</span><Quiet className="shrink-0">{relativeDay(c.date, p.today)}</Quiet><span className={cn('ml-auto shrink-0 tabular-nums', l.past ? MUTED : cn(INK, 'font-medium'))}>{[l.big, l.unit, l.past && l.unit && 'ago'].filter(Boolean).join(' ')}</span></EditableRow></li>;
          })}
        </ul>
      </TileScroll>
      {isTall(p.size) && <AddBar spec={countAdd(p)} />}
    </TileCard>
  );
};

// ------------------------------------------------------------------- tile ------

const PadEmpty: React.FC<{ p: PersonalData<'pad'>; view: string }> = ({ p, view }) => (view === 'countdown'
  ? <TileEmpty size={p.size} label="Countdown" icon={<CalendarHeart />} waiting={p.waiting} unsaved={p.unsaved} title="Something to look forward to" line="Give it a name and a date." add={countAdd(p)} />
  : <TileEmpty size={p.size} label="Checklist" icon={<ListChecks />} waiting={p.waiting} unsaved={p.unsaved} title="What needs doing?" line="Type one thing. Add a day and it sorts itself." add={itemAdd(p)} onImport={() => p.openImport()} importLabel="Paste a list" />);
export const PadTile: React.FC<PersonalTileProps & { view: string }> = (props) => {
  const p = usePersonalData('pad', props);
  if (p.status === 'loading') return <TileLoading size={p.size} label="Notes" />;
  if (props.view === 'note') {
    // An empty page is already an invitation; only data waiting to be claimed needs its own step.
    return p.empty && p.waiting.length > 0 ? <TileEmpty size={p.size} label="Note" icon={<NotebookPen />} title="A page to write on" line="You wrote notes here before signing in." waiting={p.waiting}><Button size="sm" variant="outline" className="self-start" onClick={() => p.edit((d) => ({ ...d, notes: [{ id: newRowId('n'), text: '' }] }), 'Started a note')}>Start a new note</Button></TileEmpty> : <Note p={p} tileId={props.tile.id} />;
  }
  if (p.empty || !p.data) return <PadEmpty p={p} view={props.view} />;
  return props.view === 'countdown' ? <Countdowns p={p as Pad} /> : <Checklist p={p as Pad} />;
};
