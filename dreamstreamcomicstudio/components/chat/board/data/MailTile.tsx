// The few emails worth opening, picked on this device from the inbox the person already connected, each with its reason.
// What is read stays in memory for this visit; only the ids and times of snoozed mail are kept.
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, Clock3, Mail, RefreshCw } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { useAuth } from '../../../../contexts/AuthContext';
import { mayBeLinked, onSignInReturned, openSignIn, stillOpen, type SignInAttempt } from '../../../../services/connectorSignIn';
import { connectGoogleServices, fetchConnections } from '../../../../services/connectorsApi';
import { fetchEmails } from '../../../../services/emailApi';
import type { EmailMessage } from '../../../../apiTypes';
import { rankMail, type MailSnooze, type RankedMail } from '../../../../shared/board/mailRank';
import { addDays, atNoon, clock, dayOf, relativeDay } from '../../../../shared/board/data/dates';
import { Button, IconButton, type ToastHandle } from '../../../ds';
import { CLIP_TEXT, FOCUS_ITEM, INK, MUTED, RADIUS_CONTROL, TRANSITION } from '../../studioDesign';
import { safeHref } from '../../artifacts/kit/format';
import { toast } from '../accountToast';
import type { PersonalTileProps } from '../slots';
import { useTileSays } from './tileSays';
import { Figure, FormButton, Quiet, TileCard, TileHead, TileLoading, TileScroll, TileSmall, hhmm, isTall, useNow } from './parts';

type MailState = { status: 'loading' | 'ready' | 'none' | 'expired' | 'failed'; mails: EmailMessage[]; me: string[]; at: number };
const STALE = 5 * 60_000;
const SNOOZE_KEY = 'ds.board.mailSnooze.v1';
const FIRST: MailState = { status: 'loading', mails: [], me: [], at: 0 };

let held: { who: string; state: MailState } | null = null;
let running: { who: string; read: Promise<MailState> } | null = null;

const readMail = async (): Promise<MailState> => {
  const gmails = (await fetchConnections()).filter((c) => c.connectorId === 'gmail');
  const usable = gmails.filter((c) => c.status === 'connected' || c.status === 'syncing');
  if (!usable.length) return { ...FIRST, status: gmails.length ? 'expired' : 'none', at: Date.now() };
  const pages = await Promise.allSettled(usable.map((g) => fetchEmails(g.id, { box: 'inbox', q: 'newer_than:14d', max: 40 }).then((r) => r.emails.map((e) => ({ ...e, connectionId: g.id, account: g.accountIdentifier })))));
  if (pages.every((p) => p.status === 'rejected')) throw new Error('No inbox answered');
  return { status: 'ready', mails: pages.flatMap((p) => (p.status === 'fulfilled' ? p.value : [])), me: usable.map((g) => g.accountIdentifier ?? '').filter(Boolean), at: Date.now() };
};
const readOnce = (who: string): Promise<MailState> => {
  if (running?.who === who) return running.read;
  const read = readMail().then((state) => { held = { who, state }; return state; }).finally(() => { if (running?.read === read) running = null; });
  running = { who, read };
  return read;
};

const readSnoozed = (): MailSnooze[] => {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(SNOOZE_KEY) ?? '[]');
    return Array.isArray(raw) ? (raw as MailSnooze[]).filter((s) => s && typeof s.id === 'string' && Date.parse(s.until) > Date.now()).slice(-300) : [];
  } catch { return []; }
};

/** Emails for the gallery, so the tile can be seen without an inbox. */
export const MailPreviewContext = React.createContext<{ mails: EmailMessage[]; me: string[] } | null>(null);

const Live: React.FC<PersonalTileProps> = (props) => {
  const { user } = useAuth();
  const who = user?.id ?? '';
  const [state, setState] = useState<MailState>(() => (held?.who === who ? held.state : FIRST));
  const [busy, setBusy] = useState(false);
  /** Resolves with whether the inbox could be read. */
  const load = useCallback((force: boolean): Promise<boolean> | void => {
    if (!who) return setState({ ...FIRST, status: 'none' });
    if (!force && held?.who === who && Date.now() - held.state.at < STALE) return setState(held.state);
    setBusy(true);
    return readOnce(who)
      .then((read) => (setState(read), read.status === 'ready'))
      .catch(() => (setState((s) => ({ ...s, status: s.mails.length ? 'ready' : 'failed' })), false))
      .finally(() => setBusy(false));
  }, [who]);
  useEffect(() => {
    if (held && held.who !== who) { held = null; setState(FIRST); }
    load(false);
    // Coming back to the tab is a reason to look again; a clock is not.
    const back = () => { if (!document.hidden) load(false); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [load, who]);
  // A sign-in the tile no longer waits for (services/connectorSignIn.ts) has linked an account.
  useEffect(() => onSignInReturned(({ provider, linked }) => void (provider === 'google' && linked && load(true))), [load]);
  const connect = useConnectGmail(() => load(true));
  return <MailView {...props} state={state} busy={busy || connect.busy} onRead={() => load(true)} onConnect={connect.start} />;
};

/** Google's own consent page in a small window (services/connectorSignIn.ts); the tile reads the inbox after it (`onDone`). */
const useConnectGmail = (onDone: () => Promise<boolean> | void) => {
  const [busy, setBusy] = useState(false);
  const attempt = useRef<SignInAttempt | null>(null);
  const stillOpenNote = useRef<ToastHandle | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => () => attempt.current?.leave(), []);
  const unreachable = () => toast({ title: 'Gmail could not be reached', message: 'Try again in a moment.', tone: 'error' });
  const start = async () => {
    const mine = openSignIn('google');
    attempt.current = mine;
    stillOpenNote.current?.dismiss();
    setBusy(true);
    try {
      mine.go((await connectGoogleServices(['gmail'], await mine.start())).authorizationUrl);
      const end = await mine.result;
      if (end.kind === 'cancelled') return;
      // Then only the inbox knows whether it is connected.
      const unsure = end.kind === 'answered' && mayBeLinked(end.error);
      if (end.kind === 'timed_out') {
        const note = (stillOpenNote.current = toast({ title: 'Gmail is not connected yet', message: stillOpen('google'), tone: 'attention', duration: 0 }));
        const stop = onSignInReturned(({ provider }) => void (provider === 'google' && (stop(), note.dismiss())));
      } else if (end.kind === 'answered' && end.error && !unsure) toast({ title: 'Gmail was not connected', message: 'Nothing was changed. You can try again.', tone: 'attention' });
      if (!(await done.current()) && unsure) unreachable();
    } catch {
      mine.cancel();
      unreachable();
    } finally {
      setBusy(false);
    }
  };
  return { busy, start: () => void start() };
};

const MailView: React.FC<PersonalTileProps & { state: MailState; busy: boolean; onRead: () => void; onConnect: () => void }> = ({ tile, size, state, busy, onRead, onConnect }) => {
  const now = useNow();
  const today = dayOf(now);
  const [snoozed, setSnoozed] = useState(readSnoozed);
  const keep = (next: MailSnooze[]) => { setSnoozed(next); try { localStorage.setItem(SNOOZE_KEY, JSON.stringify(next)); } catch { /* until the page closes */ } };
  const put = (id: string, until: Date, said: string) => {
    const before = snoozed;
    keep([...before.filter((s) => s.id !== id), { id, until: until.toISOString() }]);
    toast({ title: said, action: { label: 'Undo', onClick: () => keep(before) } });
  };
  const list = useMemo(() => rankMail(state.mails, { now, me: state.me, snoozed, limit: 12 }), [state.mails, state.me, snoozed, now]);
  const first = list[0];
  useTileSays(tile.id, state.status !== 'ready' ? null : {
    headline: first ? `${list.length} ${list.length === 1 ? 'email needs' : 'emails need'} you, first ${sender(first)}: ${first.mail.subject}` : 'No email is waiting on you',
    value: list.length, state: 'ok', urgency: list.length ? 1 : 0
  });
  if (state.status === 'loading') return <TileLoading size={size} label="Mail" />;
  const title = 'Mail that needs you';
  if (state.status !== 'ready') {
    const words = { none: { t: 'See the few emails that matter', l: 'Connect Gmail and the ones that need an answer come first. Sorting happens on this device.', b: 'Connect Gmail' }, expired: { t: 'Gmail needs you to sign in again', l: 'Google ended the connection. Your mail shows again once you reconnect.', b: 'Reconnect' }, failed: navigator.onLine === false ? { t: 'You are offline', l: 'Your mail shows again once you are connected.', b: 'Try again' } : { t: 'Your inbox did not answer', l: 'Nothing is lost. Try again in a moment.', b: 'Try again' } }[state.status];
    const act = <Button size="sm" variant={state.status === 'none' ? 'default' : 'outline'} disabled={busy} onClick={state.status === 'failed' ? onRead : onConnect}>{busy && state.status !== 'failed' ? 'Waiting for Google' : words.b}</Button>;
    return (
      <TileCard label={title}>
        <div className={cn('flex min-h-0 flex-1 flex-col justify-center gap-2 overflow-y-auto px-4 py-3', isTall(size) && 'mx-auto w-full max-w-md gap-4')}>
          {size !== 's' && <Mail aria-hidden="true" className={cn(MUTED, 'size-5', !isTall(size) && 'hidden')} />}
          <div className="min-w-0"><h3 className={cn(INK, 'm-0 text-[13px] font-medium leading-5')}>{words.t}</h3><p className={cn(MUTED, 'm-0 text-[12px] leading-4', isTall(size) ? '' : 'line-clamp-2')}>{words.l}</p></div>
          <div>{act}</div>
        </div>
      </TileCard>
    );
  }
  if (size === 's') return <TileSmall label={title} over="Needs you" figure={list.length || 'Clear'} line={first ? `${sender(first)}: ${first.mail.subject}` : 'Nothing is waiting on you'} />;
  const tall = isTall(size);
  return (
    <TileCard label={title}>
      <TileHead title={title} meta={list.length ? `${list.length} of ${state.mails.length} recent` : undefined}><IconButton size="sm" label="Check again" disabled={busy} onClick={onRead}><RefreshCw className={busy ? 'motion-safe:animate-spin' : undefined} /></IconButton></TileHead>
      <TileScroll className={tall ? 'px-2' : 'px-2 pb-1'}>
        {!list.length && <div className="px-1.5"><Quiet className="leading-5">{`Nothing is waiting on you. ${state.mails.length} recent emails looked at.`}</Quiet></div>}
        <ul className="m-0 list-none p-0">{(tall ? list : list.slice(0, 2)).map((r) => <MailRow key={r.mail.id} r={r} now={now} today={today} tall={tall} put={put} />)}</ul>
      </TileScroll>
    </TileCard>
  );
};
const sender = (r: RankedMail<EmailMessage>): string => r.mail.from?.name || r.mail.from?.email || 'Someone';
const MailRow: React.FC<{ r: RankedMail<EmailMessage>; now: Date; today: string; tall: boolean; put: (id: string, until: Date, said: string) => void }> = ({ r, now, today, tall, put }) => {
  const { mail } = r;
  const sent = mail.date ? new Date(mail.date) : null;
  const day = sent && !Number.isNaN(sent.getTime()) ? dayOf(sent) : null;
  const at = (d: string, hour: number) => { const x = atNoon(d); x.setHours(hour, 0, 0, 0); return x; };
  const later: [string, Date][] = [...(now.getHours() < 17 ? [['This evening', at(today, 18)] as [string, Date]] : []), ['Tomorrow morning', at(addDays(today, 1), 8)], ['Next week', at(addDays(today, 7), 8)]];
  const body = (
    <>
      <span className="flex min-w-0 items-baseline gap-2 text-[13px] leading-5">
        <span className={cn(INK, 'max-w-[45%] shrink-0 truncate', mail.unread && 'font-semibold')}>{sender(r)}</span>
        <span className={cn(INK, CLIP_TEXT)}>{mail.subject}</span>
        {day && <Quiet className="ml-auto shrink-0">{day === today ? clock(hhmm(sent!)) : relativeDay(day, today)}</Quiet>}
      </span>
      <span className="flex min-w-0 items-baseline gap-2 text-[12px] leading-4"><span className={cn(INK, 'shrink-0 font-medium')}>{r.reason}</span>{mail.snippet && <span className={cn(MUTED, CLIP_TEXT)}>{mail.snippet}</span>}</span>
    </>
  );
  const href = safeHref(mail.url);
  const box = cn(RADIUS_CONTROL, 'block min-w-0 flex-1 px-1.5 no-underline', tall ? 'py-1.5' : 'py-1');
  return (
    <li className="flex min-w-0 items-center gap-0.5">
      {href ? <a href={href} target="_blank" rel="noopener noreferrer" className={cn(box, TRANSITION, FOCUS_ITEM, 'hover:bg-[var(--ds-hover)]')}>{body}<span className="sr-only"> Opens in Gmail<ArrowUpRight aria-hidden="true" /></span></a> : <div className={box}>{body}</div>}
      <FormButton label={`Snooze ${mail.subject}`} icon={<Clock3 />} form={(close) => (
        <div className="flex flex-col"><Quiet className="px-2 pb-1">Show it again</Quiet>{later.map(([label, until]) => <Button key={label} size="sm" variant="ghost" className="justify-start" onClick={() => { put(mail.id, until, `Hidden until ${label.toLowerCase()}`); close(); }}>{label}</Button>)}</div>
      )} />
      <IconButton size="sm" label={`Done with ${mail.subject}`} onClick={() => put(mail.id, new Date(now.getTime() + 60 * 86_400_000), 'Taken off this list. It is still in your inbox.')}><Check /></IconButton>
    </li>
  );
};

export const MailTile: React.FC<PersonalTileProps & { view: string }> = (props) => {
  const sample = useContext(MailPreviewContext);
  return sample ? <MailView {...props} state={{ status: 'ready', at: 0, ...sample }} busy={false} onRead={() => undefined} onConnect={() => undefined} /> : <Live {...props} />;
};
/** Tests only. */
export const resetMailForTests = (): void => { held = null; running = null; };
