// The mail a card shows: what came with the answer, and what the person asks for afterwards (a search, another part of
// the inbox, older mail), read again through their own connection. While that is under way, and when it fails, the mails
// that are already here are filtered in the browser, so a press always changes something at once.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EmailCategory, EmailInboxArtifact, EmailMessage } from '../../../../apiTypes';
import { fetchEmails } from '../../../../services/emailApi';
import { useWidgetView } from '../kit';

const PAGE = 25;

export interface MailView {
  category: EmailCategory | 'all';
  unread: boolean;
  starred: boolean;
  files: boolean;
  query: string;
  /** One connection, or all of them. */
  account: string;
}

export const mailQuery = (v: MailView): string => {
  const q = v.query.trim();
  return [
    // Words are looked for in all the mail there is, whatever part of the inbox is open.
    q || (v.category === 'all' ? '' : `category:${v.category}`),
    v.unread ? 'is:unread' : '', v.starred ? 'is:starred' : '', v.files ? 'has:attachment' : ''
  ].filter(Boolean).join(' ');
};

const fold = (s: string | null | undefined): string => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
/** The same question asked of the mails that are already here. */
export const matches = (v: MailView, e: EmailMessage): boolean => {
  const words = fold(v.query).split(/\s+/).filter(Boolean);
  const text = fold([e.subject, e.from?.name, e.from?.email, e.snippet].filter(Boolean).join(' '));
  return (
    (!v.unread || Boolean(e.unread)) && (!v.starred || Boolean(e.starred)) && (!v.files || Boolean(e.hasAttachments || e.attachments?.length)) &&
    (v.account === 'all' || !e.connectionId || e.connectionId === v.account) &&
    (words.length ? words.every((w) => text.includes(w)) : v.category === 'all' || !e.category || e.category === v.category)
  );
};

/** One row for a conversation: its newest mail. */
export const byConversation = (emails: readonly EmailMessage[]): EmailMessage[] => {
  const seen = new Map<string, EmailMessage>();
  for (const e of emails) {
    const key = `${e.connectionId ?? ''}:${e.threadId || e.id}`;
    const kept = seen.get(key);
    if (!kept) seen.set(key, e);
    else if ((e.date ?? '') > (kept.date ?? '')) seen.set(key, { ...e, unread: Boolean(e.unread || kept.unread) });
  }
  return [...seen.values()];
};

export type MailState = 'here' | 'reading' | 'failed';

export const useMailbox = (data: EmailInboxArtifact) => {
  const accounts = useMemo(
    () => (data.aggregated && data.accounts?.length ? data.accounts : [{ connectionId: data.connectionId, account: data.account || '', label: data.accountLabel }]),
    [data]
  );
  const first = useMemo<MailView>(
    () => ({ category: data.category ?? (data.query ? 'all' : 'primary'), unread: data.box === 'unread', starred: false, files: false, query: '', account: 'all' }),
    [data]
  );
  const [view, setView] = useWidgetView<MailView>('mail-view', first);
  const [fetched, setFetched] = useState<{ key: string; emails: EmailMessage[]; cursor: string | null } | null>(null);
  const [older, setOlder] = useState<{ emails: EmailMessage[]; cursor: string | null } | null>(null);
  const [state, setState] = useState<MailState>('here');
  const [readingOlder, setReadingOlder] = useState(false);
  const turn = useRef(0);

  const key = `${mailQuery(view)}|${view.account}`;
  const atStart = key === `${mailQuery(first)}|${first.account}`;
  const one = accounts.length === 1 ? accounts[0] : accounts.find((a) => a.connectionId === view.account);

  const read = async (cursor: string | null): Promise<{ emails: EmailMessage[]; cursor: string | null }> => {
    // The words the answer searched for still hold while the person has not asked for something else.
    const q = [atStart && data.query ? data.query : mailQuery(view)].filter(Boolean).join(' ');
    const targets = one ? [one] : accounts;
    const box = atStart ? data.box : view.query.trim() ? 'search' : 'inbox';
    const pages = await Promise.allSettled(targets.map((t) => fetchEmails(t.connectionId, { box, q, max: PAGE, cursor })));
    const good = pages.flatMap((p, i) => (p.status === 'fulfilled' ? [{ at: targets[i], page: p.value }] : []));
    if (!good.length) throw new Error('unread');
    const emails = good.flatMap(({ at, page }) => (page.emails ?? []).map((e) => ({ ...e, connectionId: at.connectionId, account: accounts.length > 1 ? at.account || at.label || '' : e.account })));
    // Pages of several accounts cannot be laid end to end, so only one account goes further back.
    return { emails: one ? emails : emails.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')), cursor: one ? good[0].page.nextCursor ?? null : null };
  };

  useEffect(() => {
    const mine = ++turn.current;
    if (atStart) {
      setState('here');
      return;
    }
    if (fetched?.key === key) return;
    setState('reading');
    const timer = setTimeout(() => {
      read(null).then(
        (page) => {
          if (mine !== turn.current) return;
          setFetched({ key, ...page });
          setState('here');
        },
        () => mine === turn.current && setState('failed')
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [key, atStart]); // eslint-disable-line react-hooks/exhaustive-deps

  const base = useMemo(() => [...(data.emails ?? []), ...(older?.emails ?? [])], [data.emails, older]);
  const answered = !atStart && fetched?.key === key;
  const emails = useMemo(() => byConversation(atStart ? base : answered ? fetched!.emails : base.filter((e) => matches(view, e))), [atStart, base, answered, fetched, view]);
  const cursor = atStart ? (older ? older.cursor : accounts.length === 1 ? data.nextCursor ?? null : null) : answered ? fetched!.cursor : null;

  const readOlder = () => {
    if (!cursor || readingOlder) return;
    setReadingOlder(true);
    read(cursor)
      .then((page) => {
        if (atStart) setOlder((prev) => ({ emails: [...(prev?.emails ?? []), ...page.emails], cursor: page.cursor }));
        else setFetched((prev) => (prev?.key === key ? { key, emails: [...prev.emails, ...page.emails], cursor: page.cursor } : prev));
      })
      .catch(() => setState('failed'))
      .finally(() => setReadingOlder(false));
  };

  return { accounts, view, setView, first, atStart, emails, state, cursor, readOlder, readingOlder };
};
export type Mailbox = ReturnType<typeof useMailbox>;
