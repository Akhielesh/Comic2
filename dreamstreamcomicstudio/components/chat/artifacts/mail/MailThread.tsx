// A conversation, opened in its place in the list: the newest mail in full, the ones before it as one line each, its
// files, and what to do with it. Everything that would send or change something says so on its own button.
import React, { useContext, useEffect, useMemo, useState } from 'react';
import type { EmailAttachment, EmailMessage } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { senderName } from '../../../../shared/mail/needs';
import { fetchAttachment, fetchEmailBody, fetchEmailThread } from '../../../../services/emailApi';
import { openInReader } from '../../../../services/reader/openFile';
import { Button, IconButton, toast } from '../../../ds';
import { Icon, iconForFile } from '../../../icons';
import { TurnPlaceContext } from '../../files/turnFiles';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_MEASURE, WIDGET_OPENS, WIDGET_TITLE } from '../../studioDesign';
import { useAskChat } from '../../trip/askChat';
import { EmailHtmlView, b64urlToDataUrl, hasRemoteImages } from '../EmailHtmlView';
import { dayWords, fullWhen, nameToAsk, size, whenCame, type SortedMail } from './words';

const MAX_INLINE_IMAGES = 24;
const LINK = cn('underline decoration-[var(--ds-hairline)] underline-offset-2 can-hover:hover:decoration-current', 'rounded-[2px]', FOCUS_RING);

type Read = { state: 'reading' | 'here' | 'failed'; mails: EmailMessage[] };

/** The conversation as it is in the mailbox now. A mail that already carries its words is shown at once. */
const useConversation = (connectionId: string, mail: EmailMessage): Read & { again(): void } => {
  const known = mail.conversation?.length ? mail.conversation : typeof mail.html === 'string' || typeof (mail.text ?? mail.body) === 'string' ? [mail] : null;
  const [read, setRead] = useState<Read>(() => (known ? { state: 'here', mails: known } : { state: 'reading', mails: [] }));
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (known) return;
    let here = true;
    setRead({ state: 'reading', mails: [] });
    const all = mail.threadId ? fetchEmailThread(connectionId, mail.threadId).then((t) => t.emails) : fetchEmailBody(connectionId, mail.id).then((full) => [full]);
    all.then(
      (mails) => here && setRead(mails.length ? { state: 'here', mails } : { state: 'failed', mails: [] }),
      () => here && setRead({ state: 'failed', mails: [] })
    );
    return () => {
      here = false;
    };
  }, [connectionId, mail.id, round]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...read, again: () => setRound((n) => n + 1) };
};

const FileRow: React.FC<{ connectionId: string; messageId: string; file: EmailAttachment }> = ({ connectionId, messageId, file }) => {
  const [busy, setBusy] = useState(false);
  const chat = useContext(TurnPlaceContext);
  const name = file.filename || 'attachment';
  const download = async () => {
    setBusy(true);
    try {
      const res = await fetchAttachment(connectionId, messageId, file.attachmentId);
      const a = document.createElement('a');
      a.href = b64urlToDataUrl(res.data, file.mimeType);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      toast({ title: `${name} was not downloaded`, message: 'It could not be fetched from your mail. Try again in a moment, or open the mail itself.', tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const open = () =>
    void openInReader({
      name,
      source: { from: 'email', connectionId, messageId, attachmentId: file.attachmentId },
      connected: true,
      ...(file.mimeType ? { mime: file.mimeType } : {}),
      ...(chat ? { chatId: chat.chatId } : {})
    }).then((taken) => {
      if (!taken) void download();
    });
  const words = (
    <>
      <Icon name={iconForFile(name, iconForFile(file.mimeType))} size={20} className={MUTED} />
      <span className="truncate" dir="auto">{name}</span>
      {file.size ? <span className={cn('shrink-0', WIDGET_CAPTION)}>{size(file.size)}</span> : null}
    </>
  );
  // Nothing to fetch it by (the mail of a sample): its name, and no button that could only fail.
  if (!file.attachmentId) return <li className={cn('flex min-h-8 min-w-0 items-center gap-2', WIDGET_BODY)}>{words}</li>;
  return (
    <li className="flex min-w-0 items-center gap-1">
      <button type="button" onClick={open} aria-label={`Open ${name}`} title={name} className={cn('-ms-2 flex min-h-8 min-w-0 items-center gap-2 px-2 text-start can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, TRANSITION, FOCUS_RING, WIDGET_BODY)}>
        {words}
      </button>
      <IconButton size="sm" label={`Download ${name}`} disabled={busy} onClick={() => void download()} className={MUTED}>
        <Icon name={busy ? 'loading' : 'download'} size={16} motion={busy ? 'working' : 'none'} />
      </IconButton>
    </li>
  );
};

/** The words of the person, and the older mail quoted under them. */
const splitQuote = (text: string): [string, string] => {
  const at = text.search(/^(?:>|(?:On|Am|Le|El|Il|Em|Op) .{8,160}(?:wrote|schrieb|a écrit|escribió|ha scritto|escreveu|schreef).{0,60}:\s*$|-{2,}\s?(?:Original Message|Ursprüngliche Nachricht|Message d'origine)\s?-{2,})/m);
  return at > 0 && text.slice(0, at).trim() ? [text.slice(0, at).trim(), text.slice(at).trim()] : [text.trim(), ''];
};

const MailBody: React.FC<{ connectionId: string; mail: EmailMessage }> = ({ connectionId, mail }) => {
  const [remote, setRemote] = useState(false);
  const [quoted, setQuoted] = useState(false);
  const [cidMap, setCidMap] = useState<Record<string, string>>({});
  const html = mail.html || null;
  const files = (mail.attachments ?? []).filter((a) => !a.inline);
  // Pictures that belong to the mail itself. Pictures from elsewhere tell the sender that it was opened, so they wait for a press.
  useEffect(() => {
    const inline = (mail.attachments ?? []).filter((a) => a.inline && a.contentId).slice(0, MAX_INLINE_IMAGES);
    if (!html || !inline.length) return;
    let here = true;
    void Promise.all(inline.map((a) => fetchAttachment(connectionId, mail.id, a.attachmentId).then((res) => [a.contentId as string, b64urlToDataUrl(res.data, a.mimeType)] as const, () => null)))
      .then((pairs) => here && setCidMap(Object.fromEntries(pairs.filter((p): p is readonly [string, string] => p !== null))));
    return () => {
      here = false;
    };
  }, [connectionId, mail.id, html]); // eslint-disable-line react-hooks/exhaustive-deps
  const [own, quote] = useMemo(() => splitQuote(mail.text || mail.body || ''), [mail.text, mail.body]);
  return (
    <div className="grid min-w-0 gap-3">
      {html ? (
        <div className="grid min-w-0 gap-2">
          <EmailHtmlView html={html} cidMap={cidMap} showRemote={remote} />
          {hasRemoteImages(html) ? (
            <p className={cn('m-0', WIDGET_CAPTION)}>
              {remote ? 'Pictures from the web are shown. ' : 'Pictures from the web are held back: loading them tells the sender that you opened this. '}
              <button type="button" onClick={() => setRemote((v) => !v)} className={cn(LINK, 'text-[var(--ds-ink)]')}>{remote ? 'Hide them' : 'Show them'}</button>
            </p>
          ) : null}
        </div>
      ) : own ? (
        <div className={WIDGET_MEASURE}>
          <p dir="auto" className={cn('m-0 whitespace-pre-wrap', WIDGET_BODY)}>{own}</p>
          {quote ? (
            <>
              <button type="button" aria-expanded={quoted} onClick={() => setQuoted((v) => !v)} className={cn('mt-2', WIDGET_LABEL, LINK)}>{quoted ? 'Hide the mail before' : 'Show the mail before'}</button>
              {quoted ? <p dir="auto" className={cn('m-0 mt-2 whitespace-pre-wrap', WIDGET_LABEL)}>{quote}</p> : null}
            </>
          ) : null}
        </div>
      ) : (
        <p className={cn('m-0', WIDGET_LABEL)}>{files.length ? 'This mail has no words, only files.' : 'This mail has no words.'}</p>
      )}
      {files.length ? <ul className="m-0 grid min-w-0 list-none gap-0.5 p-0">{files.map((f, i) => <FileRow key={f.attachmentId || i} connectionId={connectionId} messageId={mail.id} file={f} />)}</ul> : null}
    </div>
  );
};

const Earlier: React.FC<{ connectionId: string; mail: EmailMessage; now: number }> = ({ connectionId, mail, now }) => {
  const [open, setOpen] = useState(false);
  return (
    <li className="min-w-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn('-mx-2 flex min-h-8 w-[calc(100%+1rem)] min-w-0 items-baseline gap-2 px-2 py-1 text-start can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', WIDGET_LABEL, RADIUS_CONTROL, TRANSITION, FOCUS_RING)}>
        <span className="shrink-0 text-[var(--ds-ink)]">{senderName(mail.from)}</span>
        <span className="min-w-0 flex-1 truncate" dir="auto">{open ? '' : mail.snippet || mail.text}</span>
        <span className="shrink-0">{whenCame(mail.date, now)}</span>
      </button>
      {open ? <div className="pb-3 pt-1"><MailBody connectionId={connectionId} mail={mail} /></div> : null}
    </li>
  );
};

export type MailAction = 'archive' | 'read' | 'unread' | 'star' | 'unstar';

export const MailThread: React.FC<{
  item: SortedMail;
  connectionId: string;
  now: number;
  /** Changes the mail in the mailbox. Missing while the app may only read it. */
  onChange?: (action: MailAction) => void;
  onAside: () => void;
}> = ({ item, connectionId, now, onChange, onAside }) => {
  const { mail, sort, who } = item;
  const { state, mails, again } = useConversation(connectionId, mail);
  const { ask, said } = useAskChat();
  const newest = mails[mails.length - 1];
  const before = mails.slice(0, -1);
  const name = nameToAsk(who);
  const came = fullWhen(mail.date);
  const about = `the mail from ${name}${came ? ` of ${came}` : ''}`;
  const address = newest?.from?.email ?? mail.from?.email;
  const to = newest?.to ?? mail.to;
  const asks: { label: string; text: string }[] =
    sort.need === 'pay'
      ? sort.due ? [{ label: 'Put the day in my calendar', text: `Put a reminder in my calendar for ${dayWords(sort.due, now)}: the bill from ${name} is due.` }] : []
      : sort.need === 'wait'
        ? [{ label: 'Draft a reminder', text: `Draft a short, friendly reminder for ${name}: I have had no answer to my mail${came ? ` of ${came}` : ''}.` }]
        : [
            { label: 'Draft an answer', text: `Draft an answer to ${about}.` },
            ...(sort.need === 'answer'
              ? [
                  { label: 'Say yes', text: `Draft an answer to ${about} that says yes.` },
                  { label: 'Say no', text: `Draft a kind answer to ${about} that says no.` },
                  { label: 'Ask for time', text: `Draft an answer to ${about} that asks for a little more time.` }
                ]
              : [])
          ];
  return (
    <div className="grid min-w-0 gap-3 pb-5 pt-2">
      <div className="min-w-0">
        <h4 dir="auto" className={cn(WIDGET_TITLE, 'line-clamp-none')}>{mail.subject}</h4>
        <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>
          {mail.lastFromMe ? `You wrote to ${to || who}` : `From ${senderName(mail.from)}${address ? `, ${address}` : ''}${to ? `, to ${to}` : ''}`}
          {came ? `. ${came}` : ''}{mail.account ? `. In ${mail.account}` : ''}
        </p>
      </div>
      {before.length ? <ul className="m-0 min-w-0 list-none p-0">{before.map((m) => <Earlier key={m.id} connectionId={connectionId} mail={m} now={now} />)}</ul> : null}
      {state === 'here' && newest ? (
        <MailBody connectionId={connectionId} mail={newest} />
      ) : state === 'reading' ? (
        <div role="status" className={WIDGET_MEASURE}>
          {mail.snippet ? <p dir="auto" className={cn('m-0', WIDGET_BODY)}>{mail.snippet}</p> : null}
          <p className={cn('m-0 mt-1 flex items-center gap-1.5', WIDGET_LABEL)}><Icon name="loading" size={16} motion="working" />Reading the whole mail</p>
        </div>
      ) : (
        <div className={WIDGET_MEASURE}>
          {mail.snippet ? <p dir="auto" className={cn('m-0', WIDGET_BODY)}>{mail.snippet}</p> : null}
          <p className={cn('m-0 mt-1', WIDGET_LABEL)}>
            Only the first lines are here: the whole mail could not be read just now. <button type="button" onClick={again} className={cn(LINK, 'text-[var(--ds-ink)]')}>Try again</button>
          </p>
        </div>
      )}
      {sort.need === 'pay' && address ? <p className={cn('m-0', WIDGET_LABEL)}>Before you pay, check that {address} is really theirs.</p> : null}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {asks.map((a, i) => (
          <Button key={a.label} size="sm" variant={i === 0 ? 'outline' : 'ghost'} onClick={() => ask(a.text)}>
            {i === 0 ? <Icon name={sort.need === 'pay' ? 'calendar-add' : 'pencil'} size={16} /> : null}
            {a.label}
          </Button>
        ))}
        <a href={mail.url} target="_blank" rel="noopener noreferrer" className={cn('inline-flex h-8 items-center gap-1.5 px-2 coarse:h-11', WIDGET_LABEL, RADIUS_CONTROL, WIDGET_OPENS)}>
          Open in Gmail<Icon name="open-out" size={16} />
        </a>
        <span className="ms-auto flex items-center gap-1">
          {said ? <span className={WIDGET_LABEL}>{said}</span> : null}
          {onChange && !mail.lastFromMe ? (
            <>
              <IconButton label={mail.unread ? 'Mark as read in Gmail' : 'Mark as unread in Gmail'} onClick={() => onChange(mail.unread ? 'read' : 'unread')}><Icon name={mail.unread ? 'mail-open' : 'mail'} size={20} /></IconButton>
              <IconButton label={mail.starred ? 'Take the star off in Gmail' : 'Put a star on it in Gmail'} aria-pressed={Boolean(mail.starred)} onClick={() => onChange(mail.starred ? 'unstar' : 'star')}><Icon name="star" size={20} tone={Boolean(mail.starred)} /></IconButton>
              <IconButton label="Archive in Gmail" onClick={() => onChange('archive')}><Icon name="archive" size={20} /></IconButton>
            </>
          ) : (
            <Button size="sm" variant="ghost" onClick={onAside}>Set aside</Button>
          )}
        </span>
      </div>
    </div>
  );
};
