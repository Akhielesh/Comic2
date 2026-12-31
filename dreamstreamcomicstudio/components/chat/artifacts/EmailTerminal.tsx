// The mail as a list of what to do: who wants an answer and what they ask, what is due, what is still open on the other
// side, and the rest to read. The small view names the people who wait. The full one opens a conversation in its place,
// drafts the answer in the chat, and searches all the mail there is. The sorting is done here, from the words of each mail
// (shared/mail/needs.ts), and every group shows the words it went by.
import React, { useMemo, useRef, useState } from 'react';
import type { EmailCategory, EmailInboxArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { clip, dueWords, mailLead, type MailNeed } from '../../../shared/mail/needs';
import { changeEmail } from '../../../services/emailApi';
import { Button, Collapse, Menu, MenuCheckboxItem, MenuContent, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger, SearchField, toast } from '../../ds';
import { Icon } from '../../icons';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { useMinute } from './clocks/useMinute';
import { Glance, GlanceMeta, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCompact, useWidgetView } from './kit';
import { MailThread, type MailAction } from './mail/MailThread';
import { useMailbox, type Mailbox } from './mail/useMailbox';
import { howLong, inOrder, sortedMail, today, whenCame, type SortedMail } from './mail/words';
import './mail/mail.css';

const GROUPS: readonly { need: MailNeed; title: string }[] = [
  { need: 'answer', title: 'To answer' },
  { need: 'pay', title: 'To pay' },
  { need: 'wait', title: 'Waiting for others' },
  { need: 'read', title: 'To read' }
];
const PLACES: readonly { id: EmailCategory | 'all'; label: string }[] = [
  { id: 'primary', label: 'Main inbox' }, { id: 'updates', label: 'Updates' }, { id: 'social', label: 'Social' }, { id: 'promotions', label: 'Offers' }, { id: 'forums', label: 'Forums' }, { id: 'all', label: 'All mail' }
];
/** So many rows of a long group stand at once. */
const FIRST = 8;

const keyOf = (m: SortedMail): string => `${m.mail.connectionId ?? ''}:${m.mail.id}`;
const waits = (need: MailNeed): boolean => need === 'answer' || need === 'wait';

/** What the row says beside the name: the question, the amount and its day, or the subject. */
const Says: React.FC<{ item: SortedMail; now: number; short?: boolean }> = ({ item: { mail, sort }, now, short }) => {
  if (sort.need === 'pay') {
    return (
      <span className="block truncate" dir="auto">
        {sort.amount ? <span className="font-semibold tabular-nums">{sort.amount}</span> : null}
        {sort.due ? `${sort.amount ? ', ' : ''}${dueWords(sort.due, today(now))}` : ''}
        {short ? null : <span className={cn('ms-2', MUTED)}>{mail.subject}</span>}
      </span>
    );
  }
  if (sort.words) return <span className={cn('block', short ? 'truncate' : 'line-clamp-2')} dir="auto">{sort.words}</span>;
  return (
    <span className="block truncate" dir="auto">
      {mail.subject}
      {mail.snippet && !short ? <span className={cn('ms-2', MUTED)}>{mail.snippet}</span> : null}
    </span>
  );
};

const when = ({ mail, sort }: SortedMail, now: number): string => (waits(sort.need) ? howLong(mail.date, now) : whenCame(mail.date, now));

const RowInside: React.FC<{ item: SortedMail; now: number; share?: number; short?: boolean }> = ({ item, now, share, short }) => (
  <>
    <span className={cn('mail-who flex min-w-0 items-center gap-1.5', WIDGET_BODY, item.mail.unread && 'font-semibold')}>
      <span className="truncate" dir="auto">{item.who}</span>
      {item.mail.unread ? <span className="sr-only">, not read yet</span> : null}
      {item.mail.hasAttachments ? <Icon name="attachment" size={16} title="with files" className={MUTED} /> : null}
    </span>
    <span className={cn('mail-says', WIDGET_BODY)}><Says item={item} now={now} short={short} /></span>
    {share !== undefined ? <span aria-hidden="true" className="mail-wait"><span style={{ width: `${Math.round(share * 100)}%` }} /></span> : null}
    <span className={cn('mail-when', WIDGET_LABEL)}>{when(item, now)}</span>
  </>
);

const useSorted = (data: EmailInboxArtifact, box: Mailbox, aside: readonly string[]) =>
  useMemo(() => {
    const waiting = box.atStart ? (data.waiting ?? []).map((m) => ({ ...m, lastFromMe: true })) : [];
    // A conversation of one's own that somebody still owes an answer stands once, among the ones that wait.
    const own = new Set(waiting.map((m) => m.threadId).filter(Boolean));
    const all = [...box.emails.filter((m) => !m.threadId || !own.has(m.threadId)), ...waiting.map(sortedMail).filter((m) => m.sort.need === 'wait').map((m) => m.mail)].map(sortedMail);
    return { all, shown: all.filter((m) => !aside.includes(keyOf(m))).sort(inOrder) };
  }, [data.waiting, box.emails, box.atStart, aside]);

const Glimpse: React.FC<{ data: EmailInboxArtifact; box: Mailbox; items: readonly SortedMail[]; now: number }> = ({ data, box, items, now }) => {
  const { showAll, expand } = useCardFrame();
  const [, setOpen] = useWidgetView<string | null>('mail-open', null);
  const open = showAll ?? expand;
  const answers = items.filter((m) => m.sort.need === 'answer');
  const doing = items.filter((m) => m.sort.need === 'answer' || m.sort.need === 'pay');
  const rows = (doing.length ? doing : items).slice(0, 3);
  const bills = items.filter((m) => m.sort.need === 'pay' && !rows.includes(m));
  const more = answers.length - rows.filter((m) => m.sort.need === 'answer').length;
  const reading = items.filter((m) => m.sort.need === 'read' && !rows.includes(m)).length;
  const third = rows[2]?.sort.need === 'answer' ? 1 : 0;
  return (
    <div className="mail-glance">
      {answers.length ? <SurfaceTitle>Waiting for your answer</SurfaceTitle> : <p className={WIDGET_LEAD}>{mailLead(items.map((m) => ({ need: m.sort.need, name: m.who })), data.box)}</p>}
      {rows.length ? (
        <ul className="mail-list">
          {rows.map((item) => (
            <li key={keyOf(item)} className="min-w-0">
              {open ? (
                <button type="button" onClick={() => { setOpen(keyOf(item)); open(); }} className={cn('mail-row', RADIUS_CONTROL, FOCUS_RING)}><RowInside item={item} now={now} short /></button>
              ) : (
                <a href={item.mail.url} target="_blank" rel="noopener noreferrer" className={cn('mail-row', RADIUS_CONTROL, FOCUS_RING)}><RowInside item={item} now={now} short /></a>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <GlanceMeta items={[
        // The third row stands only where there is room for it, and the line below counts what is not on show.
        more + third > 0 ? <><span className="mail-narrow">{more + third} more to answer</span>{more > 0 ? <span className="mail-wide">{more} more to answer</span> : null}</> : null,
        ...bills.slice(0, 1).map((m) => `${m.who}: ${[m.sort.amount, m.sort.due && dueWords(m.sort.due, today(now))].filter(Boolean).join(', ')}`),
        reading > 0 ? `${reading} to read` : null,
        box.accounts.length > 1 ? `${box.accounts.length} accounts` : null,
        data.fetchedAt ? `Read ${whenCame(data.fetchedAt, now) === 'Yesterday' ? 'yesterday' : `at ${whenCame(data.fetchedAt, now)}`}` : null
      ]} />
    </div>
  );
};

const Group: React.FC<{ title: string; items: readonly SortedMail[]; now: number; longest: number; open: string | null; onOpen(key: string | null): void; panel(item: SortedMail): React.ReactNode; bare?: boolean }> = ({ title, items, now, longest, open, onOpen, panel, bare }) => {
  const [all, setAll] = useState(false);
  const rows = all ? items : items.slice(0, FIRST);
  const scale = waits(items[0].sort.need) && longest > 0;
  return (
    <section className="min-w-0">
      {bare ? null : <h3 className={cn(WIDGET_TITLE, 'mb-1')}>{title}</h3>}
      <ul className="mail-list" data-waits={scale || undefined}>
        {rows.map((item) => {
          const key = keyOf(item);
          const on = open === key;
          return (
            <li key={key} className="min-w-0">
              <button type="button" data-mail-row="" aria-expanded={on} onClick={() => onOpen(on ? null : key)} className={cn('mail-row', RADIUS_CONTROL, FOCUS_RING)}>
                <RowInside item={item} now={now} share={scale ? Math.max(0.02, (now - Date.parse(item.mail.date ?? '')) / longest) : undefined} />
              </button>
              <Collapse open={on}>{panel(item)}</Collapse>
            </li>
          );
        })}
      </ul>
      {items.length > FIRST ? <Button size="sm" variant="ghost" className="-ms-2.5 mt-1" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? `Only the first ${FIRST}` : `Show all ${items.length}`}</Button> : null}
    </section>
  );
};

const FilterMenu: React.FC<{ box: Mailbox }> = ({ box }) => {
  const { view, setView, accounts } = box;
  const on = [view.unread && 'not read', view.starred && 'with a star', view.files && 'with files'].filter(Boolean);
  const place = PLACES.find((p) => p.id === view.category)?.label ?? 'Main inbox';
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="outline" size="default" aria-label={`What to show: ${[place, ...on].join(', ')}`} className="max-w-56">
          <Icon name="filter" size={16} />{[place, ...on].join(', ')}
        </Button>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuRadioGroup value={view.category} onValueChange={(category) => setView((v) => ({ ...v, query: '', category: category as EmailCategory | 'all' }))}>
          {PLACES.map((p) => <MenuRadioItem key={p.id} value={p.id}>{p.label}</MenuRadioItem>)}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuCheckboxItem checked={view.unread} onCheckedChange={(v) => setView((s) => ({ ...s, unread: Boolean(v) }))}>Not read yet</MenuCheckboxItem>
        <MenuCheckboxItem checked={view.starred} onCheckedChange={(v) => setView((s) => ({ ...s, starred: Boolean(v) }))}>With a star</MenuCheckboxItem>
        <MenuCheckboxItem checked={view.files} onCheckedChange={(v) => setView((s) => ({ ...s, files: Boolean(v) }))}>With files</MenuCheckboxItem>
        {accounts.length > 1 ? (
          <>
            <MenuSeparator />
            <MenuLabel>Account</MenuLabel>
            <MenuRadioGroup value={view.account} onValueChange={(account) => setView((v) => ({ ...v, account }))}>
              <MenuRadioItem value="all">All accounts</MenuRadioItem>
              {accounts.map((a) => <MenuRadioItem key={a.connectionId} value={a.connectionId}>{a.account || a.label || 'Account'}</MenuRadioItem>)}
            </MenuRadioGroup>
          </>
        ) : null}
      </MenuContent>
    </Menu>
  );
};

/** What an action did, and the one that takes it back. */
const DONE: Record<MailAction, { said: string; back: Parameters<typeof changeEmail>[1] }> = {
  archive: { said: 'Archived in Gmail', back: 'unarchive' },
  read: { said: 'Marked as read in Gmail', back: 'unread' },
  unread: { said: 'Marked as unread in Gmail', back: 'read' },
  star: { said: 'Star put on it in Gmail', back: 'unstar' },
  unstar: { said: 'Star taken off in Gmail', back: 'star' }
};

const Desk: React.FC<{ data: EmailInboxArtifact; box: Mailbox; all: readonly SortedMail[]; items: readonly SortedMail[]; now: number; aside: readonly string[]; setAside(next: (prev: string[]) => string[]): void }> = ({ data, box, all, items, now, aside, setAside }) => {
  const { view, setView, state, atStart } = box;
  const [open, setOpen] = useWidgetView<string | null>('mail-open', null);
  const [changed, setChanged] = useWidgetView<Record<string, Partial<SortedMail['mail']>>>('mail-changed', {});
  const list = useRef<HTMLDivElement>(null);
  const searching = Boolean(view.query.trim());
  const shown = items.map((m) => (changed[keyOf(m)] ? { ...m, mail: { ...m.mail, ...changed[keyOf(m)] } } : m));
  // One mail alone needs no press to be read.
  const at = open ?? (all.length === 1 ? keyOf(all[0]) : null);
  // One bar alone says nothing, so the scale is there from two on.
  const waited = shown.filter((m) => waits(m.sort.need)).map((m) => now - Date.parse(m.mail.date ?? '')).filter(Number.isFinite);
  const longest = waited.length > 1 ? Math.max(...waited) : 0;

  const putAside = (key: string, title: string, message?: string, undo?: () => void) => {
    setAside((prev) => [...prev, key]);
    if (at === key) setOpen(null);
    toast({ title, message, action: { label: 'Undo', onClick: () => { setAside((prev) => prev.filter((k) => k !== key)); undo?.(); } } });
  };
  const change = (item: SortedMail) => (action: MailAction) => {
    const key = keyOf(item);
    const id = item.mail.id;
    const conn = item.mail.connectionId || data.connectionId;
    const apply = (a: string) => {
      if (a === 'read' || a === 'unread') setChanged((c) => ({ ...c, [key]: { ...c[key], unread: a === 'unread' } }));
      if (a === 'star' || a === 'unstar') setChanged((c) => ({ ...c, [key]: { ...c[key], starred: a === 'star' } }));
    };
    const failed = () => toast({ title: 'Nothing was changed', message: 'Gmail did not take it just now. Try again in a moment.', tone: 'error' });
    changeEmail(conn, action, id).then(() => {
      const { said, back } = DONE[action];
      const undo = () => void changeEmail(conn, back, id).then(() => apply(back), failed);
      if (action === 'archive') putAside(key, said, undefined, undo);
      else {
        apply(action);
        toast({ title: said, action: { label: 'Undo', onClick: undo } });
      }
    }, failed);
  };
  const panel = (item: SortedMail) => (
    <MailThread item={item} connectionId={item.mail.connectionId || data.connectionId} now={now} onChange={data.canModify ? change(item) : undefined} onAside={() => putAside(keyOf(item), 'Set aside here', 'It stays in your mail.')} />
  );
  /** Up and down go from mail to mail. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-mail-row]') ?? [])];
    const i = rows.indexOf(document.activeElement as HTMLElement);
    const next = rows[i + (e.key === 'ArrowDown' ? 1 : -1)];
    if (i < 0 || !next) return;
    e.preventDefault();
    next.focus();
  };
  const groups = GROUPS.map((g) => ({ ...g, items: shown.filter((m) => m.sort.need === g.need) })).filter((g) => g.items.length);
  const place = PLACES.find((p) => p.id === view.category)?.label.toLocaleLowerCase();
  const lead = searching
    ? shown.length ? `${shown.length}${box.cursor ? ' or more' : ''} ${shown.length === 1 ? 'mail' : 'mails'} with “${clip(view.query.trim(), 40)}”.` : state === 'reading' ? `Looking for “${clip(view.query.trim(), 40)}”.` : `No mail with “${clip(view.query.trim(), 40)}”.`
    : atStart || shown.length ? mailLead(shown.map((m) => ({ need: m.sort.need, name: m.who })), data.box) : state === 'reading' ? 'Reading your mail.' : `Nothing here in ${place}.`;
  return (
    <div className="grid min-w-0 gap-5">
      <div className="grid min-w-0 gap-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <SurfaceTitle>{data.box === 'unread' ? 'Unread mail' : 'Your mail'}</SurfaceTitle>
          <div className="mail-tools flex min-w-0 flex-1 items-center justify-end gap-2">
            <SearchField className="mail-search min-w-0 flex-1" label="Search all your mail" placeholder="Search all mail" value={view.query} onChange={(query) => setView((v) => ({ ...v, query }))} maxLength={120} />
            <FilterMenu box={box} />
          </div>
        </div>
        <p className={WIDGET_LEAD} aria-live="polite">{lead}</p>
        {state === 'failed' ? <p className={cn('m-0', WIDGET_LABEL)}>Your mail did not answer just now, so this is only what was read before.</p> : null}
      </div>
      <div ref={list} onKeyDown={onKeyDown} className="grid min-w-0 gap-5">
        {searching && shown.length ? <Group bare title="Found" items={[...shown].sort((a, b) => (b.mail.date ?? '').localeCompare(a.mail.date ?? ''))} now={now} longest={0} open={at} onOpen={setOpen} panel={panel} /> : null}
        {searching ? null : groups.map((g) => <Group key={g.need} title={g.title} items={g.items} now={now} longest={longest} open={at} onOpen={setOpen} panel={panel} />)}
      </div>
      <div className="grid min-w-0 gap-1">
        {box.cursor ? <Button size="sm" variant="outline" className="mb-2 justify-self-start" loading={box.readingOlder} onClick={box.readOlder}>Older mail</Button> : null}
        {aside.length ? <p className={cn('m-0', WIDGET_LABEL)}>{aside.length} set aside. <button type="button" onClick={() => setAside(() => [])} className={cn('underline underline-offset-2', INK, RADIUS_CONTROL, FOCUS_RING)}>Show {aside.length === 1 ? 'it' : 'them'} again</button></p> : null}
        <p className={cn('m-0', WIDGET_CAPTION)}>
          {data.fetchedAt ? `Read ${whenCame(data.fetchedAt, now) === 'Yesterday' ? 'yesterday' : `at ${whenCame(data.fetchedAt, now)}`} from ` : 'From '}
          {box.accounts.length > 1 ? `${box.accounts.length} accounts` : box.accounts[0].account || box.accounts[0].label || 'your mail'}. Sorted by the words in each mail, so one can be in the wrong place.
          {data.canModify ? '' : ' DreamStream can only read your mail: answers are sent by you, in Gmail.'}
        </p>
      </div>
    </div>
  );
};

export const EmailTerminal: React.FC<{ data: EmailInboxArtifact }> = ({ data }) => {
  const compact = useCompact();
  const now = useMinute();
  const box = useMailbox(data);
  const [aside, setAside] = useWidgetView<string[]>('mail-aside', []);
  const { all, shown } = useSorted(data, box, aside);
  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>{compact ? <Glimpse data={data} box={box} items={shown} now={now} /> : <Desk data={data} box={box} all={all} items={shown} now={now} aside={aside} setAside={setAside} />}</Glance>
      </SurfaceBody>
    </Surface>
  );
};
