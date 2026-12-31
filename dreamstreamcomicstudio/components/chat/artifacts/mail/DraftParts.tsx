// What the two draft cards share: what is still missing, the ways to have it written differently, and the hand over to
// the person's own mail. Nothing here sends a mail: the last press is always theirs, in their own mail program.
import React, { useEffect, useRef, useState } from 'react';
import type { EmailComposeLinks } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import type { DraftNote } from '../../../../shared/mail/draft';
import { Button, IconButton, announce, buttonClasses } from '../../../ds';
import { Icon } from '../../../icons';
import { FOCUS_RING, STATUS_INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL } from '../../studioDesign';
import { useAskChat } from '../../trip/askChat';

export const NoteLine: React.FC<{ children: React.ReactNode; onShow?: () => void }> = ({ children, onShow }) => (
  <li className={cn('flex min-w-0 items-start gap-2', WIDGET_BODY)}>
    <Icon name="warning" size={20} className={STATUS_INK.attention} />
    <span className="min-w-0">
      {children}
      {onShow ? <> <button type="button" onClick={onShow} className={cn('rounded-[2px] underline decoration-[var(--ds-hairline)] underline-offset-2 can-hover:hover:decoration-current', FOCUS_RING)}>Show me</button></> : null}
    </span>
  </li>
);

/** What to look at before it goes. Nothing at all when there is nothing. */
export const DraftNotes: React.FC<{ notes: readonly DraftNote[]; onShow?: (at: [number, number]) => void }> = ({ notes, onShow }) =>
  notes.length ? (
    <ul aria-label="Before you send" className="m-0 grid min-w-0 list-none gap-1.5 p-0">
      {notes.map((n) => <NoteLine key={n.code} onShow={n.at && onShow ? () => onShow(n.at!) : undefined}>{n.say}</NoteLine>)}
    </ul>
  ) : null;

const WAYS: readonly { label: string; how: string }[] = [
  { label: 'Shorter', how: 'shorter, with nothing important left out' },
  { label: 'Longer', how: 'a little longer, with more detail' },
  { label: 'Warmer', how: 'warmer and more personal' },
  { label: 'More formal', how: 'more formal' },
  { label: 'Simpler words', how: 'simpler, in plain words' }
];

/** Asks the chat for another version. `now` is the text as the person has changed it, so their changes are not lost. */
export const DraftWays: React.FC<{ now?: string }> = ({ now }) => {
  const { ask, said } = useAskChat();
  return (
    <div role="group" aria-label="Have it written differently" className="-mx-2.5 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1">
      {WAYS.map((w) => (
        <Button key={w.label} size="sm" variant="ghost" onClick={() => ask(now ? `Make this email ${w.how}. This is how it reads now:\n\n${now}` : `Make that email ${w.how}.`)}>{w.label}</Button>
      ))}
      <span aria-live="polite" className={cn('px-2.5', WIDGET_LABEL)}>{said ?? ''}</span>
    </div>
  );
};

/** The person's own mail program, with the words filled in; or the words, to paste. */
export const HandOver: React.FC<{ links: EmailComposeLinks; copyText: string; small?: boolean; gmailLabel?: string }> = ({ links, copyText, small, gmailLabel = 'Open in Gmail' }) => {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    let done: 'yes' | 'no' = 'yes';
    try {
      await navigator.clipboard.writeText(copyText);
    } catch {
      done = 'no';
    }
    setCopied(done);
    announce(done === 'yes' ? 'Copied' : 'It could not be copied');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(null), 1800);
  };
  const size = small ? 'sm' : 'default';
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <a href={links.gmailUrl} target="_blank" rel="noopener noreferrer" className={buttonClasses({ size })}><Icon name="open-out" size={16} />{gmailLabel}</a>
      <a href={links.mailto} className={buttonClasses({ size, variant: 'outline' })}><Icon name="mail" size={16} />Open in mail app</a>
      {small ? <IconButton size="sm" label={copied === 'yes' ? 'Copied' : copied === 'no' ? 'Copy failed' : 'Copy text'} onClick={() => void copy()}><Icon name={copied === 'yes' ? 'check' : 'copy'} size={16} /></IconButton> : <Button variant="ghost" onClick={() => void copy()}><Icon name={copied === 'yes' ? 'check' : 'copy'} size={16} />{copied === 'yes' ? 'Copied' : copied === 'no' ? 'Copy failed' : 'Copy text'}</Button>}
    </div>
  );
};

export const TooLong: React.FC<{ links: EmailComposeLinks }> = ({ links }) =>
  links.bodyInGmail && links.bodyInMailto ? null : (
    <p className={cn('m-0', WIDGET_CAPTION)}>The text is too long to travel in {links.bodyInGmail ? 'a link to the mail app' : 'a link'}: copy it here and paste it into the mail.</p>
  );
