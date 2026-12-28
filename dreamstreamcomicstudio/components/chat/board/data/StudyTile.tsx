// Study: the one thing to do now, what is due, the cards that are due today, and the time put in.
import React, { useMemo, useRef, useState } from 'react';
import { GraduationCap, Layers, Pencil, Settings2 } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { Button, announce } from '../../../ds';
import { CLIP_TEXT, HEADING, INK, MUTED, TRANSITION, WRAP_TEXT } from '../../studioDesign';
import type { Deadline, Deck, StudyData } from '../../../../shared/board/data/types';
import { clock, dayWords, daysBetween, inDays, relativeDay, weekdayName } from '../../../../shared/board/data/dates';
import { parseAmount } from '../../../../shared/board/data/money';
import { GRADES, courseName, dueCards, gradeCard, knownCount, minutesWords, newCard, nextInterval, nextUp, openDeadlines, parseQuickDeadline, parseSession, studyWeek, type Grade, type NextUp } from '../../../../shared/board/data/study';
import { newRowId } from '../../../../services/board/datasets';
import type { PersonalTileProps } from '../slots';
import { AddBar, EditableRow, Figure, FormButton, HeadWithAdd, Meter, Quiet, RowForm, Tick, TileCard, TileEmpty, TileLoading, TileScroll, isTall, usePersonalData, type AddSpec, type PersonalData } from './parts';

type Study = PersonalData<'study'> & { data: StudyData };
const GRADE_WORDS: Record<Grade, string> = { again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy' };

// ------------------------------------------------------------------- adds ------

const dueAdd = (s: PersonalData<'study'>): AddSpec => ({
  label: 'Add a deadline', placeholder: 'Bio essay fri 20%', hint: 'Add what is due and when, like Bio essay friday', onMany: s.openImport,
  preview: (text) => { const d = parseQuickDeadline(text, { today: s.today, courses: s.data?.courses ?? [] }); return d && `Due ${dayWords(d.due, s.today)}${d.weight ? `, ${d.weight}%` : ''}`; },
  add: (text) => {
    const d = parseQuickDeadline(text, { today: s.today, courses: s.data?.courses ?? [] });
    if (d) s.edit((x) => ({ ...x, deadlines: [...x.deadlines, { id: newRowId('d'), done: false, ...d }] }), `Added ${d.title}`, { say: `Added ${d.title}, due ${dayWords(d.due, s.today)}` });
  }
});
const splitCard = (text: string): [string, string] | null => {
  const m = /^(.+?)\s*(?:=|\t|::|\s-\s)\s*(.+)$/s.exec(text.trim());
  return m ? [m[1].trim(), m[2].trim()] : null;
};
const cardAdd = (s: PersonalData<'study'>, deckId?: string): AddSpec => ({
  label: 'Add a card', placeholder: 'mitosis = cell division', hint: 'Put = between the front and the back', onMany: s.openImport,
  preview: (text) => (splitCard(text) ? 'New card' : null),
  add: (text) => {
    const c = splitCard(text);
    if (c) s.edit((x) => {
      const card = newCard(newRowId('c'), c[0].slice(0, 400), c[1].slice(0, 1000), s.today);
      const at = x.decks.find((k) => k.id === deckId) ?? x.decks[0];
      return at ? { ...x, decks: x.decks.map((k) => (k.id === at.id ? { ...k, cards: [...k.cards, card] } : k)) } : { ...x, decks: [{ id: newRowId('k'), title: 'My cards', cards: [card] }] };
    }, 'Added a card', { say: `Added ${c[0].slice(0, 40)}` });
  }
});
const timeAdd = (s: Study): AddSpec => ({
  label: 'Add study time', placeholder: '45 bio', hint: 'Say how long, like 45 bio or 1.5h maths',
  preview: (text) => { const t = parseSession(text, s.data.courses); return t && [minutesWords(t.minutes), courseName(s.data, t.courseId) ?? t.label].filter(Boolean).join(', '); },
  add: (text) => { const t = parseSession(text, s.data.courses); if (t) s.edit((x) => ({ ...x, sessions: [...x.sessions, { id: newRowId('t'), date: s.today, ...t }] }), `Added ${minutesWords(t.minutes)}`, { say: `Added ${minutesWords(t.minutes)}` }); }
});

// -------------------------------------------------------------- deadlines ------

const setDone = (s: Study, d: Deadline, done: boolean) => s.edit((x) => ({ ...x, deadlines: x.deadlines.map((i) => (i.id === d.id ? { ...i, done } : i)) }), `${done ? 'Finished' : 'Reopened'} ${d.title}`, done ? { say: `Finished ${d.title}` } : {});
const DeadlineForm: React.FC<{ s: Study; d: Deadline; close: () => void }> = ({ s, d, close }) => (
  <RowForm onDone={close}
    fields={[{ key: 'title', label: 'What' }, { key: 'due', label: 'Due', type: 'date', half: true }, { key: 'time', label: 'Time', type: 'time', half: true, optional: true }, { key: 'course', label: 'Course', half: true, optional: true }, { key: 'weight', label: 'Worth, %', type: 'number', half: true, optional: true }]}
    values={{ title: d.title, due: d.due, time: d.time ?? '', course: courseName(s.data, d.courseId) ?? '', weight: d.weight === undefined ? '' : String(d.weight) }}
    onSave={(v) => s.edit((x) => {
      const name = v.course.trim();
      const known = x.courses.find((c) => c.name.toLowerCase() === name.toLowerCase());
      const course = !name ? undefined : (known ?? { id: newRowId('c'), name: name.slice(0, 60) });
      const weight = parseAmount(v.weight);
      return { ...x, courses: course && !known ? [...x.courses, course] : x.courses, deadlines: x.deadlines.map((i) => (i.id === d.id ? { ...i, title: v.title.trim(), due: v.due, time: v.time || undefined, courseId: course?.id, weight: weight !== null && weight > 0 && weight <= 100 ? weight : undefined } : i)) };
    }, `Changed ${d.title}`, { say: 'Saved' })}
    onRemove={() => s.edit((x) => ({ ...x, deadlines: x.deadlines.filter((i) => i.id !== d.id) }), `Removed ${d.title}`, { say: `Removed ${d.title}` })} />
);
const DeadlineRow: React.FC<{ s: Study; d: Deadline }> = ({ s, d }) => {
  const late = !d.done && d.due < s.today;
  const soon = !d.done && daysBetween(s.today, d.due) <= 2;
  return (
    <li className="flex min-w-0 items-center gap-1.5">
      <Tick on={d.done} label={`${d.title} is done`} onChange={(on) => setDone(s, d, on)} className="-ml-1.5" />
      <EditableRow label={`${d.title}, due ${dayWords(d.due, s.today)}. Edit`} className="flex min-h-7 items-center gap-2 text-[13px] leading-5" form={(close) => <DeadlineForm s={s} d={d} close={close} />}>
        <span className={cn(CLIP_TEXT, d.done ? cn(MUTED, 'line-through') : INK)}>{d.title}</span>
        <Quiet className="hidden min-w-0 truncate [@container(min-width:26rem)]:inline">{[courseName(s.data, d.courseId), d.weight && `${d.weight}%`].filter(Boolean).join(' \u00b7 ')}</Quiet>
        <span className={cn('ml-auto shrink-0 text-[12px]', late || soon ? cn(INK, 'font-medium') : MUTED)}>{late ? `Late, ${relativeDay(d.due, s.today)}` : relativeDay(d.due, s.today)}{d.time && soon && !late ? `, ${clock(d.time)}` : ''}</span>
      </EditableRow>
    </li>
  );
};
const Deadlines: React.FC<{ s: Study }> = ({ s }) => {
  const [old, setOld] = useState(false);
  const open = useMemo(() => openDeadlines(s.data), [s.data]);
  const done = s.data.deadlines.filter((d) => d.done);
  const week = open.filter((d) => daysBetween(s.today, d.due) <= 7).length;
  if (s.size === 's') return <Small s={s} label="Deadlines" over="Next due" figure={open[0] ? relativeDay(open[0].due, s.today) : 'Clear'} line={open[0]?.title ?? 'Nothing due'} />;
  return (
    <TileCard label="Deadlines" unsaved={s.unsaved}>
      <HeadWithAdd title="Deadlines" meta={open.length ? `${week} in the next 7 days` : undefined} add={isTall(s.size) ? undefined : dueAdd(s)} />
      <TileScroll className={isTall(s.size) ? '' : 'pb-1'}>
        <ul className="m-0 list-none p-0">{(isTall(s.size) ? open : open.slice(0, 4)).map((d) => <DeadlineRow key={d.id} s={s} d={d} />)}</ul>
        {!open.length && <Quiet className="block leading-5">Nothing due. Add the next one, or paste a syllabus.</Quiet>}
        {isTall(s.size) && done.length > 0 && (
          <>
            <button type="button" aria-expanded={old} onClick={() => setOld(!old)} className={cn(MUTED, TRANSITION, 'mt-1 text-[12px] leading-5 hover:text-[var(--ds-ink)] coarse:min-h-11')}>{old ? 'Hide finished' : `${done.length} finished`}</button>
            {old && <ul className="m-0 list-none p-0">{done.map((d) => <DeadlineRow key={d.id} s={s} d={d} />)}</ul>}
          </>
        )}
      </TileScroll>
      {isTall(s.size) && <AddBar spec={dueAdd(s)} onImport={() => s.openImport()} importLabel="Paste a syllabus" />}
    </TileCard>
  );
};

// ------------------------------------------------------------------- next ------

const Small: React.FC<{ s: Study; label: string; over: string; figure: string; line: string; children?: React.ReactNode }> = ({ s, label, over, figure, line, children }) => (
  <TileCard label={label} unsaved={s.unsaved}><div className="flex min-h-0 flex-1 flex-col justify-between p-3.5"><Quiet>{over}</Quiet><div className="min-w-0"><Figure className="block truncate">{figure}</Figure><Quiet className="line-clamp-2">{line}</Quiet></div>{children}</div></TileCard>
);
const nextWords = (s: Study, n: NextUp): { title: string; line: string } => {
  if (n.kind === 'cards') return { title: `${n.count} ${n.count === 1 ? 'card' : 'cards'} to review`, line: `About ${Math.max(1, Math.round(n.count / 6))} min` };
  if (n.kind === 'exam') return { title: `${n.course.name} exam`, line: `${relativeDay(n.course.exam!, s.today)}, ${inDays(n.course.exam!, s.today)}` };
  const d = n.deadline;
  return { title: d.title, line: [n.days < 0 ? `Was due ${dayWords(d.due, s.today)}` : `Due ${dayWords(d.due, s.today)}${d.time ? `, ${clock(d.time)}` : ''}`, courseName(s.data, d.courseId), d.weight && `${d.weight}% of the grade`].filter(Boolean).join(' \u00b7 ') };
};
const Next: React.FC<{ s: Study }> = ({ s }) => {
  const [review, setReview] = useState(false);
  const list = useMemo(() => nextUp(s.data, s.today), [s.data, s.today]);
  if (review) return <Cards s={s} onBack={() => setReview(false)} />;
  const first = list[0];
  if (!first) return <Small s={s} label="Up next" over="Up next" figure="All clear" line="Nothing due and no cards to review" />;
  const w = nextWords(s, first);
  if (s.size === 's') return <TileCard label="Up next" unsaved={s.unsaved}><div className="flex flex-1 flex-col justify-between p-3.5"><Quiet>Up next</Quiet><div className="min-w-0"><span className={cn(HEADING, 'line-clamp-2 text-base leading-5 [overflow-wrap:anywhere]')}>{w.title}</span><Quiet className="line-clamp-1">{w.line}</Quiet></div></div></TileCard>;
  const act = first.kind === 'cards' ? <Button size="sm" onClick={() => setReview(true)}><Layers />Review</Button> : first.kind === 'deadline' ? <Button size="sm" variant="outline" onClick={() => setDone(s, first.deadline, true)}>Mark done</Button> : null;
  return (
    <TileCard label="Up next" unsaved={s.unsaved}>
      <HeadWithAdd title="Up next" add={isTall(s.size) ? undefined : dueAdd(s)} />
      <div className={cn('flex min-w-0 items-end gap-3 px-3.5 pb-3', !isTall(s.size) && 'flex-1')}>
        <div className="min-w-0 flex-1"><span className={cn(HEADING, 'line-clamp-2 text-lg leading-6 [overflow-wrap:anywhere]')}>{w.title}</span><Quiet className="line-clamp-2">{w.line}</Quiet></div>
        {act}
      </div>
      {isTall(s.size) && (
        <>
          <TileScroll>
            <Quiet className="block border-t border-[var(--ds-hairline)] pt-2">Then</Quiet>
            <ul className="m-0 list-none p-0">
              {list.slice(1, 9).map((n) => {
                const x = nextWords(s, n);
                return <li key={n.kind === 'deadline' ? n.deadline.id : n.kind === 'exam' ? n.course.id : 'cards'} className="flex min-w-0 items-baseline gap-2 py-1 text-[13px] leading-5"><span className={cn(INK, CLIP_TEXT)}>{x.title}</span><Quiet className="ml-auto max-w-[60%] shrink-0 truncate">{x.line}</Quiet></li>;
              })}
            </ul>
          </TileScroll>
          <AddBar spec={dueAdd(s)} onImport={() => s.openImport()} importLabel="Paste a syllabus" />
        </>
      )}
    </TileCard>
  );
};

// ------------------------------------------------------------------ cards ------

const Cards: React.FC<{ s: Study; onBack?: () => void }> = ({ s, onBack }) => {
  const { data: d, today } = s;
  const [deckId, setDeckId] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [later, setLater] = useState<string[]>([]);
  const [count, setCount] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const decks = deckId ? d.decks.filter((k) => k.id === deckId) : d.decks;
  const due = useMemo(() => dueCards(decks, today), [decks, today]);
  const total = d.decks.reduce((n, k) => n + k.cards.length, 0);
  // A missed card comes round again at the end, not straight away.
  const at = due.find((x) => !later.includes(x.card.id)) ?? due.find((x) => x.card.id === later[0]);
  const grade = (g: Grade) => {
    if (!at || !shown) return;
    const { deckId: inDeck, card } = at;
    s.edit((x) => ({ ...x, decks: x.decks.map((k) => (k.id === inDeck ? { ...k, cards: k.cards.map((c) => (c.id === card.id ? gradeCard(c, g, today) : c)) } : k)) }), `Reviewed ${card.front.slice(0, 40)}`);
    setLater((l) => (g === 'again' ? [...l.filter((i) => i !== card.id), card.id] : l.filter((i) => i !== card.id)));
    setShown(false);
    setCount((n) => n + (g === 'again' ? 0 : 1));
    box.current?.focus({ preventScroll: true });
  };
  const show = () => { setShown(true); if (at) announce(at.card.back); };
  if (s.size === 's') return <Small s={s} label="Flashcards" over="Cards today" figure={due.length ? String(due.length) : 'Done'} line={due.length ? 'to review' : `${total} cards, none due`} />;
  const title = at ? d.decks.find((k) => k.id === at.deckId)?.title : 'Flashcards';
  const deckForm = d.decks.length > 0 && <FormButton label="Decks" icon={<Settings2 />} form={(close) => <DeckList s={s} deckId={deckId} onPick={(id) => { setDeckId(id); close(); }} />} />;
  const tall = isTall(s.size);
  return (
    <TileCard label="Flashcards" unsaved={s.unsaved}>
      <HeadWithAdd title={title ?? 'Flashcards'} meta={due.length ? `${due.length} left today` : undefined} add={tall ? undefined : cardAdd(s, deckId ?? undefined)}>
        {onBack && <Button size="sm" variant="ghost" onClick={onBack}>Back</Button>}
        {tall && deckForm}
      </HeadWithAdd>
      {at ? (
        <div ref={box} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none"
          onKeyDown={(e) => {
            if (e.target instanceof HTMLInputElement) return;
            if (!shown && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); show(); }
            const g = GRADES[Number(e.key) - 1];
            if (shown && g) { e.preventDefault(); grade(g); }
          }}>
          <div key={at.card.id} className={cn('ds-rise-in flex min-h-0 flex-1 flex-col overflow-y-auto px-3.5 pb-2', tall ? 'items-center justify-center gap-3 text-center' : 'justify-center gap-0.5')}>
            <p className={cn(HEADING, WRAP_TEXT, 'm-0 text-pretty', tall ? 'text-xl leading-7' : cn('text-[15px] leading-5', shown && 'line-clamp-1'))}>{at.card.front}</p>
            {shown && <p className={cn(INK, WRAP_TEXT, 'm-0 whitespace-pre-wrap text-pretty', tall ? 'border-t border-[var(--ds-hairline)] pt-3 text-base leading-6' : 'line-clamp-2 text-[13px] leading-[18px]')}>{at.card.back}</p>}
          </div>
          <div className={cn('shrink-0 px-3', tall ? 'pb-3' : 'pb-2')}>
            {shown ? (
              <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="How well did you know it?">
                {GRADES.map((g) => <Button key={g} size="sm" variant={g === 'good' ? 'secondary' : 'outline'} className={cn('min-w-0 gap-1.5 px-1', tall && 'h-11 flex-col gap-0')} onClick={() => grade(g)}><span>{GRADE_WORDS[g]}</span><span className={cn(MUTED, 'truncate text-[11px] font-normal leading-4')}>{nextInterval(at.card, g, today)}</span></Button>)}
              </div>
            ) : <Button size={tall ? 'default' : 'sm'} variant="outline" className="w-full" onClick={show}>Show the answer</Button>}
          </div>
        </div>
      ) : (
        <div className={cn('flex min-h-0 flex-1 flex-col justify-center gap-1 px-3.5 pb-3', tall && 'items-center text-center')}>
          <Figure>{total ? 'All done' : 'No cards yet'}</Figure>
          <Quiet className="leading-5">{total ? `${count ? `${count} reviewed. ` : ''}${d.decks.reduce((n, k) => n + knownCount(k), 0)} of ${total} are well known. The next ones come back when they are due.` : 'Type a front and a back with = between them, or paste a whole list.'}</Quiet>
        </div>
      )}
      {tall && !shown && <AddBar spec={cardAdd(s, deckId ?? undefined)} onImport={() => s.openImport()} importLabel="Paste cards" />}
    </TileCard>
  );
};
const DeckList: React.FC<{ s: Study; deckId: string | null; onPick: (id: string | null) => void }> = ({ s, deckId, onPick }) => {
  const [open, setOpen] = useState<string | null>(null);
  const deck = s.data.decks.find((k) => k.id === open);
  if (deck) return (
    <RowForm onDone={() => setOpen(null)} fields={[{ key: 'title', label: 'Deck' }, { key: 'cards', label: 'Cards, front = back, one a line', type: 'area' }]} values={{ title: deck.title, cards: deck.cards.map((c) => `${c.front.replace(/\n/g, ' ')} = ${c.back.replace(/\n/g, ' ')}`).join('\n') }}
      onSave={(v) => s.edit((x) => ({ ...x, decks: x.decks.map((k): Deck => (k.id === deck.id ? { ...k, title: v.title.trim(), cards: v.cards.split('\n').map(splitCard).filter((c): c is [string, string] => !!c).map(([f, b]) => { const was = k.cards.find((c) => c.front.replace(/\n/g, ' ') === f); return was ? (was.back.replace(/\n/g, ' ') === b ? was : { ...was, back: b }) : newCard(newRowId('c'), f, b, s.today); }) } : k)) }), `Changed ${deck.title}`, { say: 'Saved' })}
      onRemove={() => s.edit((x) => ({ ...x, decks: x.decks.filter((k) => k.id !== deck.id) }), `Removed ${deck.title}`, { say: `Removed ${deck.title}` })} removeLabel="Remove deck" />
  );
  return (
    <ul className="m-0 max-h-72 list-none overflow-y-auto p-0" aria-label="Decks">
      <li><Button size="sm" variant={deckId === null ? 'secondary' : 'ghost'} className="w-full justify-start" onClick={() => onPick(null)}>All decks</Button></li>
      {s.data.decks.map((k) => (
        <li key={k.id} className="flex items-center gap-1">
          <Button size="sm" variant={deckId === k.id ? 'secondary' : 'ghost'} className="min-w-0 flex-1 justify-between gap-3" onClick={() => onPick(k.id)}><span className="truncate">{k.title}</span><span className={cn(MUTED, 'shrink-0 text-[12px]')}>{`${knownCount(k)} of ${k.cards.length} known`}</span></Button>
          <Button size="sm" variant="ghost" aria-label={`Edit ${k.title}`} className="px-2" onClick={() => setOpen(k.id)}><Pencil /></Button>
        </li>
      ))}
    </ul>
  );
};

// ------------------------------------------------------------------- week ------

const Week: React.FC<{ s: Study }> = ({ s }) => {
  const { data: d, today } = s;
  const w = useMemo(() => studyWeek(d.sessions, today), [d.sessions, today]);
  const goal = d.weeklyGoalMinutes;
  const line = goal ? (w.total >= goal ? `Goal of ${minutesWords(goal)} met` : `${minutesWords(goal - w.total)} to your goal`) : 'this week';
  const meter = goal ? <Meter share={w.total / goal} mark="fill-[var(--ds-ink)]" label={`${Math.round((w.total / goal) * 100)}% of the goal`} /> : null;
  if (s.size === 's') return <Small s={s} label="Study time" over="This week" figure={minutesWords(w.total)} line={line}>{meter}</Small>;
  const top = Math.max(...w.days.map((x) => x.minutes), 30);
  const byCourse = d.courses.map((c) => ({ name: c.name, minutes: d.sessions.filter((x) => x.courseId === c.id && x.date >= w.days[0].day && x.date <= w.days[6].day).reduce((n, x) => n + x.minutes, 0) })).filter((c) => c.minutes).sort((a, b) => b.minutes - a.minutes);
  return (
    <TileCard label="Study time" unsaved={s.unsaved}>
      <HeadWithAdd title="Study time" meta={w.streak > 1 ? `${w.streak} days in a row` : undefined} add={isTall(s.size) ? undefined : timeAdd(s)}>
        <FormButton label="Weekly goal" icon={<Settings2 />} form={(close) => <RowForm onDone={close} fields={[{ key: 'goal', label: 'Hours a week', type: 'number', optional: true }]} values={{ goal: goal ? String(goal / 60) : '' }} onSave={(v) => { const h = parseAmount(v.goal); s.edit((x) => ({ ...x, weeklyGoalMinutes: h && h > 0 ? Math.min(6000, Math.round(h * 60)) : undefined }), 'Changed the goal', { say: 'Saved' }); }} />} />
      </HeadWithAdd>
      <div className={cn('grid min-h-0 flex-1 gap-4 px-3.5 pb-3', isTall(s.size) ? 'grid-rows-[auto_1fr_auto]' : 'grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-end')}>
        <div className="min-w-0"><Figure className="block truncate">{minutesWords(w.total)}</Figure><Quiet className="block">{line}</Quiet>{meter && <div className="pt-1.5">{meter}</div>}</div>
        <ol className="m-0 flex h-full min-h-0 list-none items-end gap-1.5 p-0" aria-label="Minutes each day">
          {w.days.map((x) => (
            <li key={x.day} aria-label={`${weekdayName(x.day, 'long')}, ${minutesWords(x.minutes)}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
              {isTall(s.size) && x.minutes > 0 && <span className={cn(MUTED, 'text-[11px] leading-3 tabular-nums')}>{x.minutes}</span>}
              <svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 10 100" className="min-h-0 w-full flex-1"><rect x="1" width="8" rx="0" y={100 - Math.max(2, (x.minutes / top) * 100)} height={Math.max(2, (x.minutes / top) * 100)} className={x.minutes ? 'fill-[var(--ds-hue-6)]' : 'fill-[var(--ds-hairline)]'} /></svg>
              <span className={cn('text-[11px] leading-3', x.day === today ? cn(INK, 'font-medium') : MUTED)}>{weekdayName(x.day, 'narrow')}</span>
            </li>
          ))}
        </ol>
        {isTall(s.size) && byCourse.length > 0 && <Quiet className="truncate">{byCourse.slice(0, 4).map((c) => `${c.name} ${minutesWords(c.minutes)}`).join(', ')}</Quiet>}
      </div>
      {isTall(s.size) && <AddBar spec={timeAdd(s)} />}
    </TileCard>
  );
};

// ------------------------------------------------------------------- tile ------

export const StudyTile: React.FC<PersonalTileProps & { view: string }> = (props) => {
  const s = usePersonalData('study', props);
  if (s.status === 'loading') return <TileLoading size={s.size} label="Study" />;
  if (s.empty || !s.data) {
    const cards = props.view === 'cards';
    return <TileEmpty size={s.size} label="Study" icon={cards ? <Layers /> : <GraduationCap />} waiting={s.waiting} unsaved={s.unsaved}
      title={cards ? 'Cards that come back before you forget' : 'What is due next?'} line={cards ? 'Type a front and a back, or paste a list. A few each day is enough.' : 'Type one deadline, or paste a syllabus and every date is picked out.'}
      add={cards ? cardAdd(s) : dueAdd(s)} onImport={() => s.openImport()} importLabel={cards ? 'Paste a list of cards' : 'Paste a syllabus'} />;
  }
  const study = s as Study;
  if (props.view === 'deadlines') return <Deadlines s={study} />;
  if (props.view === 'cards') return <Cards s={study} />;
  if (props.view === 'week') return <Week s={study} />;
  return <Next s={study} />;
};
