// A letter to go over: who it is for, what it is about, and the words, written straight on the card. It says what is
// still missing, has another version written in the chat, and hands over to the person's own mail. It never sends.
import React, { useMemo, useRef } from 'react';
import { emailComposeLinks, type EmailComposeArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { addressesOf, checkDraft, wordCount } from '../../../shared/mail/draft';
import { Button, buttonClasses } from '../../ds';
import { Icon } from '../../icons';
import { FOCUS_RING, HAIRLINE, MUTED, RADIUS_PANEL, STATUS_INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_TITLE, WRAP_TEXT } from '../studioDesign';
import { useMinute } from './clocks/useMinute';
import { DraftNotes, DraftWays, HandOver, TooLong } from './mail/DraftParts';
import { Glance, GlanceMeta, Surface, SurfaceBody, useCardFrame, useCompact, useWidgetView } from './kit';
import './mail/mail.css';

interface Draft {
  to: string;
  cc: string;
  subject: string;
  body: string;
}

const Line: React.FC<{ label: string; value: string; onChange(v: string): void; placeholder?: string; type?: string; strong?: boolean; children?: React.ReactNode }> = ({ label, value, onChange, placeholder, type = 'text', strong, children }) => (
  <label className="mail-line">
    <span className={WIDGET_LABEL}>{label}</span>
    <input
      dir="auto" type={type} value={value} placeholder={placeholder} spellCheck={type === 'text'} autoComplete="off" onChange={(e) => onChange(e.target.value)}
      className={cn('min-w-0 flex-1 bg-transparent text-base leading-6 text-[var(--ds-ink)] outline-none placeholder:text-[var(--ds-muted)] md:text-[length:var(--ds-text-base)]', strong && 'font-semibold')}
    />
    {children}
  </label>
);

export const EmailCompose: React.FC<{ data: EmailComposeArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll, expand } = useCardFrame();
  const now = useMinute();
  const first = useMemo<Draft>(() => ({ to: data.to || '', cc: data.cc || '', subject: data.subject || '', body: data.body || '' }), [data]);
  const [draft, setDraft] = useWidgetView<Draft>('draft', first);
  const [showCc, setShowCc] = useWidgetView('draft-cc', Boolean(first.cc));
  const words = useRef<HTMLTextAreaElement>(null);
  const set = (part: keyof Draft) => (value: string) => setDraft((d) => ({ ...d, [part]: value }));
  const changed = (Object.keys(first) as (keyof Draft)[]).some((k) => draft[k] !== first[k]);
  const links = useMemo(() => emailComposeLinks({ to: addressesOf(draft.to), cc: addressesOf(draft.cc), subject: draft.subject, body: draft.body }), [draft]);
  const notes = useMemo(() => checkDraft(draft, now), [draft, now]);
  const count = wordCount(draft.body);
  const text = `${draft.to ? `To: ${draft.to}\n` : ''}${draft.cc ? `Cc: ${draft.cc}\n` : ''}Subject: ${draft.subject}\n\n${draft.body}`;
  const open = showAll ?? expand;
  const show = (at: [number, number]) => {
    words.current?.focus();
    words.current?.setSelectionRange(at[0], at[1]);
  };

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <div className="grid min-w-0 gap-1">
              <p className={cn('m-0', WIDGET_LABEL, WRAP_TEXT)}>To <span className="text-[var(--ds-ink)]" dir="auto">{draft.to || 'nobody yet'}</span>{data.account ? `, from ${data.account}` : ''}</p>
              <h3 className={WIDGET_TITLE} dir="auto">{draft.subject || 'No subject yet'}</h3>
              <p className={cn('m-0 line-clamp-3 whitespace-pre-line', WIDGET_BODY)} dir="auto">{draft.body.replace(/\n{2,}/g, '\n').trim() || 'No words yet.'}</p>
              {notes[0] ? <p className={cn('m-0 flex items-start gap-1.5', WIDGET_LABEL_SIZE, STATUS_INK.attention)}><Icon name="warning" size={16} className="mt-px" /><span className="min-w-0">{notes[0].say}</span></p> : null}
              <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-2">
                <a href={links.gmailUrl} target="_blank" rel="noopener noreferrer" className={buttonClasses({ size: 'sm' })}><Icon name="open-out" size={16} />Open in Gmail</a>
                {open ? <Button size="sm" variant="outline" onClick={open}><Icon name="pencil" size={16} />Change it</Button> : null}
                <GlanceMeta className="ms-auto" items={[`${count} ${count === 1 ? 'word' : 'words'}`, 'You send it, in Gmail']} />
              </div>
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <div className="grid min-w-0 gap-3">
            <div className={cn('mail-paper min-w-0 overflow-hidden bg-[var(--ds-surface)]', HAIRLINE, RADIUS_PANEL)}>
              <Line label="To" value={draft.to} onChange={set('to')} placeholder="name@example.org" type="text">
                {showCc ? null : <button type="button" onClick={() => setShowCc(true)} className={cn('shrink-0 rounded-[2px] coarse:min-h-11 coarse:min-w-11', WIDGET_LABEL, FOCUS_RING)} aria-label="Add somebody who gets a copy">Cc</button>}
              </Line>
              {showCc ? <Line label="Cc" value={draft.cc} onChange={set('cc')} placeholder="name@example.org" /> : null}
              <Line label="Subject" value={draft.subject} onChange={set('subject')} placeholder="What it is about" strong />
              <textarea
                ref={words} aria-label="The words of the mail" dir="auto" value={draft.body} onChange={(e) => set('body')(e.target.value)} placeholder="Write here"
                rows={Math.min(24, Math.max(6, draft.body.split('\n').length + 2))}
                className="mail-words block w-full resize-y bg-transparent text-base leading-7 text-[var(--ds-ink)] outline-none placeholder:text-[var(--ds-muted)] md:text-[length:var(--ds-text-md)]"
              />
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 px-4 pb-2.5">
                <p className={cn('m-0', WIDGET_CAPTION)}>
                  {count} {count === 1 ? 'word' : 'words'}{count >= 40 ? `, about ${count < 300 ? `${Math.max(10, Math.round(count / 38) * 10)} seconds` : `${Math.round(count / 230)} minutes`} to read` : ''}{data.account ? `. From ${data.account}` : ''}
                </p>
                {changed ? <button type="button" onClick={() => setDraft(first)} className={cn('flex items-center gap-1 rounded-[2px] coarse:min-h-11', WIDGET_CAPTION, FOCUS_RING, 'can-hover:hover:text-[var(--ds-ink)]')}><Icon name="undo" size={16} />Back to the first version</button> : null}
              </div>
            </div>
            <DraftWays now={changed ? draft.body : undefined} />
            <DraftNotes notes={notes} onShow={show} />
            <div className="grid min-w-0 gap-1.5">
              <HandOver links={links} copyText={text} />
              <TooLong links={links} />
              <p className={cn('m-0', WIDGET_CAPTION, MUTED)}>Nothing is sent from here. Your mail opens with this filled in, and you press send there.</p>
            </div>
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
