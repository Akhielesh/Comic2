// A designed mail the chat drafted (`email_draft`, server: ai/tools/platformTools.ts). Agents draft, people send: this
// card has no way to send and makes no call. It shows
//  • who it goes to: the addresses the person typed and, apart, every address the draft added on its own. Such an
//    address enters the compose links only when the person taps Add;
//  • the mail as it will look, in a `sandbox=""` srcdoc iframe under a CSP (no script, no network: data: images and
//    inline styles only), as wide as a computer or a phone, or as bare words; links inside it do not open;
//  • every link with its full address, and what to look at before it goes;
//  • Open in Gmail, Open in mail app (the person's own program, from the allowed recipients) and Copy text.
// No amount is shown: the draft is made of the chat turn's own output, already counted in this chat's usage (plan
// §5.5), so the usage line names no price, and governed people never see '$' here.
import React, { useMemo } from 'react';
import { emailComposeLinks, type EmailDraftArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import type { EmailBlock, FlaggedRecipient } from '../../../packages/platform-core/src/contract/email';
import { checkDraft, wordCount } from '../../../shared/mail/draft';
import { Button, Segmented } from '../../ds';
import { Icon } from '../../icons';
import { FOCUS_RING, HAIRLINE, RADIUS_PANEL, STATUS_INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_TITLE, WRAP_TEXT } from '../studioDesign';
import { useMinute } from './clocks/useMinute';
import { DraftNotes, DraftWays, HandOver, NoteLine, TooLong } from './mail/DraftParts';
import { Glance, GlanceMeta, Surface, SurfaceBody, useCompact, useMeasure, useWidgetView } from './kit';
import './mail/mail.css';

/** The preview's Content Security Policy (pw1-email note 3): nothing loads, only data: images and inline styles. */
export const EMAIL_PREVIEW_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'";

/** A meta refresh would navigate the sandboxed frame (navigation is not a resource the CSP can block). */
const META_REFRESH = /<meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh[^>]*>/gi;

/**
 * The rendered email as a srcdoc: the CSP first in <head>, links aimed at a blocked new tab (they stay inert), and no
 * meta refresh. renderEmail never writes one; this holds even for a stored artifact someone edited.
 */
export const emailPreviewSrcDoc = (html: string): string => {
  const guard = `<meta http-equiv="Content-Security-Policy" content="${EMAIL_PREVIEW_CSP}"><base target="_blank">`;
  const source = (typeof html === 'string' ? html : '').replace(META_REFRESH, '');
  const head = /<head(?:\s[^>]*)?>/i.exec(source); // <head> or <head …>, never <header>
  if (head) return source.slice(0, head.index + head[0].length) + guard + source.slice(head.index + head[0].length);
  return `<!DOCTYPE html><html><head>${guard}</head><body>${source}</body></html>`;
};

/**
 * The preview iframe's attributes (also what the platform conformance kit checks): `sandbox=""` (no scripts, no
 * same-origin, no forms, no popups, no top navigation), a srcdoc (never a src), and no referrer.
 */
export const emailPreviewAttributes = (html = ''): { sandbox: string; srcDoc: string; title: string; referrerPolicy: 'no-referrer' } => ({
  sandbox: '',
  srcDoc: emailPreviewSrcDoc(html),
  title: 'Email preview',
  referrerPolicy: 'no-referrer'
});

const MODE_LABEL: Record<string, string> = { compose: 'New mail', reply: 'An answer', 'reply-all': 'An answer to all', forward: 'Passed on' };
const FLAG_REASON: Record<string, string> = {
  'model-only': 'Suggested by the draft, not added',
  pasted: 'From a text you pasted, not added'
};
const FIELD_LABEL = { to: 'To', cc: 'Cc', bcc: 'Bcc' } as const;

type Field = 'to' | 'cc' | 'bcc';
interface Recipient {
  address: string;
  name?: string;
  field: Field;
  addedByYou?: boolean;
}

const key = (f: Pick<FlaggedRecipient, 'address' | 'field'>): string => `${f.field}:${f.address.toLowerCase()}`;

const OPENABLE = /^(https:\/\/|mailto:)/i;
/** The review lists only https: and mailto: links; anything else (an edited artifact) is shown as text, never linked. */
export const openableHref = (href: unknown): string | undefined => (typeof href === 'string' && OPENABLE.test(href) ? href : undefined);

/** About how tall the mail is when it is `width` wide: the frame is closed to us, so its words are counted instead. */
export const previewHeight = (doc: Partial<EmailDraftArtifact['doc']> | undefined, width: number): number => {
  const line = Math.max(20, Math.min(534, width - 48) / 7.6);
  const rows = (text: string, size = 1) => Math.max(1, Math.ceil((text.length * size) / line));
  const words = (runs: readonly { text: string }[] | undefined) => (runs ?? []).map((r) => r.text).join('');
  const of = (b: EmailBlock): number => {
    if (b.type === 'heading') return rows(words(b.runs), b.level === 1 ? 1.6 : 1.3) * (b.level === 1 ? 34 : 28) + 20;
    if (b.type === 'paragraph') return rows(words(b.runs)) * 24 + 16;
    if (b.type === 'quote') return rows(words(b.runs)) * 24 + 44;
    if (b.type === 'list') return b.items.reduce((sum, i) => sum + rows(words(i.runs)) * 24 + 6, 16);
    if (b.type === 'button') return 68;
    if (b.type === 'divider') return 33;
    if (b.type === 'image') return Math.min(b.width ?? 534, width - 48) * 0.66 + 16;
    if (b.type === 'columns') {
      const each = b.columns.map((c) => c.blocks.reduce((sum, x) => sum + of(x), 0));
      return width < 480 ? each.reduce((x, y) => x + y, 0) : Math.max(0, ...each) * 1.4;
    }
    return 40;
  };
  const inside = (doc?.blocks ?? []).reduce((sum, b) => sum + of(b), 0) + (doc?.signature ? doc.signature.split('\n').length * 22 + 24 : 0);
  return Math.round(Math.min(620, Math.max(240, inside + 96)));
};

const Address: React.FC<{ r: Recipient; last: boolean }> = ({ r, last }) => (
  <span className={WRAP_TEXT}>
    {r.name ? <>{r.name} <span className="text-[var(--ds-muted)]">{r.address}</span></> : r.address}
    {r.addedByYou ? <span className="text-[var(--ds-muted)]"> (added by you)</span> : null}{last ? '' : ', '}
  </span>
);

export const EmailDraftCard: React.FC<{ data: EmailDraftArtifact }> = ({ data }) => {
  const compact = useCompact();
  const now = useMinute();
  const [added, setAdded] = useWidgetView<string[]>('added', []);
  const [look, setLook] = useWidgetView<'wide' | 'phone' | 'words'>('look', 'wide');
  const [box, size] = useMeasure<HTMLDivElement>();
  const review = data.review || { prefill: { to: [], cc: [], bcc: [] }, flagged: [], links: [], warnings: [] };
  const doc = data.doc;
  const reply = doc?.mode === 'reply' || doc?.mode === 'reply-all';

  const recipients = useMemo<Recipient[]>(() => {
    const out: Recipient[] = [];
    const named = new Map([...(doc?.to ?? []), ...(doc?.cc ?? []), ...(doc?.bcc ?? [])].map((r) => [r.address.toLowerCase(), r.name]));
    for (const field of ['to', 'cc', 'bcc'] as Field[]) for (const r of review.prefill[field] || []) out.push({ address: r.address, name: r.name ?? named.get(r.address.toLowerCase()), field });
    for (const f of review.flagged || []) if (added.includes(key(f))) out.push({ address: f.address, field: f.field, addedByYou: true });
    return out;
  }, [review, doc, added]);
  const flagged = (review.flagged || []).filter((f) => !added.includes(key(f)));

  // Only the allowed recipients and the ones the person tapped ever reach a link.
  const links = useMemo(
    () =>
      emailComposeLinks({
        to: recipients.filter((r) => r.field === 'to').map((r) => r.address),
        cc: recipients.filter((r) => r.field === 'cc').map((r) => r.address),
        bcc: recipients.filter((r) => r.field === 'bcc').map((r) => r.address),
        subject: doc?.subject || '',
        body: data.text || ''
      }),
    [recipients, doc?.subject, data.text]
  );

  const subject = doc?.subject || 'No subject yet';
  const text = data.text || '';
  const notes = useMemo(
    () => checkDraft({ to: recipients.filter((r) => r.field === 'to').map((r) => r.address).join(', '), subject: doc?.subject ?? '', body: text }, now, { reply }).filter((n) => n.code !== 'to' || !(review.flagged?.length)),
    [recipients, doc?.subject, text, now, reply, review.flagged]
  );
  const count = wordCount(text);
  const files = doc?.attachments ?? [];

  if (compact) {
    const first = notes[0]?.say;
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <div className="grid min-w-0 gap-1">
              <p className={cn('m-0 line-clamp-2', WIDGET_LABEL, WRAP_TEXT)}>
                {reply ? 'Your mail app picks who gets this answer.' : recipients.length ? <>To <span className="text-[var(--ds-ink)]">{recipients.map((r) => r.name || r.address).join(', ')}</span></> : 'Nobody is filled in yet.'}
                {flagged.length ? `${reply || !recipients.length ? ' ' : '. '}${flagged.length === 1 ? 'One address is' : `${flagged.length} addresses are`} suggested, not added.` : ''}
              </p>
              <h3 className={WIDGET_TITLE} dir="auto">{subject}</h3>
              <p className={cn('m-0 line-clamp-2', WIDGET_BODY)} dir="auto">{doc?.preheader || text.replace(/\s+/g, ' ').trim()}</p>
              {first ? <p className={cn('m-0 flex items-start gap-1.5', WIDGET_LABEL_SIZE, STATUS_INK.attention)}><Icon name="warning" size={16} className="mt-px" /><span className="min-w-0">{first}</span></p> : null}
              <div className="mt-1.5"><HandOver links={links} copyText={text} small /></div>
              <GlanceMeta items={[`${count} ${count === 1 ? 'word' : 'words'}`, review.links?.length ? `${review.links.length} ${review.links.length === 1 ? 'link' : 'links'}` : null, 'It goes out from your own mail']} />
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const phone = look === 'phone' || (size.width > 0 && size.width < 480);
  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <div ref={box} className="grid min-w-0 gap-4">
            <div className="grid min-w-0 gap-1">
              <h3 className={WIDGET_TITLE} dir="auto">{subject}</h3>
              {doc?.preheader ? <p className={cn('m-0', WIDGET_LABEL, WRAP_TEXT)} dir="auto">{doc.preheader}</p> : null}
              <GlanceMeta items={[MODE_LABEL[doc?.mode || 'compose'] || 'Mail', `${count} ${count === 1 ? 'word' : 'words'}`]} />
            </div>

            <section aria-label="Recipients" className="grid min-w-0 gap-1.5">
              {reply ? (
                // The review's own 'reply-recipients' note says the same thing; say it once.
                (review.warnings || []).some((w) => w.code === 'reply-recipients') ? null : (
                  <p className={cn('m-0', WIDGET_BODY)}>In a reply your mail app chooses the recipients, so none are filled in.</p>
                )
              ) : recipients.length === 0 ? (
                <p className={cn('m-0', WIDGET_BODY)}>Nobody is filled in yet. Add them in your mail app{flagged.length ? ', or take one from below' : ''}.</p>
              ) : null}
              {recipients.length ? (
                <dl className="m-0 grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
                  {(['to', 'cc', 'bcc'] as Field[]).map((field) => {
                    const mine = recipients.filter((r) => r.field === field);
                    return mine.length ? (
                      <React.Fragment key={field}>
                        <dt className={cn('leading-5', WIDGET_LABEL)}>{FIELD_LABEL[field]}</dt>
                        <dd className={cn('m-0 min-w-0', WIDGET_BODY)}>{mine.map((r, i) => <Address key={r.address} r={r} last={i === mine.length - 1} />)}</dd>
                      </React.Fragment>
                    ) : null;
                  })}
                </dl>
              ) : null}
              {flagged.length ? (
                <ul className="m-0 grid min-w-0 list-none gap-1 p-0" aria-label="Suggested addresses, not added">
                  {flagged.map((f) => (
                    <li key={key(f)} className="flex min-w-0 items-center gap-2">
                      <Icon name="warning" size={20} className={STATUS_INK.attention} />
                      <span className={cn('min-w-0 flex-1', WIDGET_BODY, WRAP_TEXT)}>
                        <span>{FIELD_LABEL[f.field]}: {f.address}</span> <span className={WIDGET_LABEL}>{FLAG_REASON[f.reason] || 'Not added'}</span>
                      </span>
                      <Button size="sm" variant="outline" aria-label={`Add ${f.address}`} onClick={() => setAdded((xs) => (xs.includes(key(f)) ? xs : [...xs, key(f)]))}><Icon name="plus" size={16} />Add</Button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>

            <section aria-label="Preview" className="grid min-w-0 gap-2">
              <Segmented<'wide' | 'phone' | 'words'>
                size="sm" label="How to look at it" value={look} onChange={setLook} className="justify-self-start"
                options={[{ value: 'wide', label: 'Computer' }, { value: 'phone', label: 'Phone' }, { value: 'words', label: 'Words only' }]}
              />
              {look === 'words' ? (
                <p className={cn('m-0 max-h-[38rem] max-w-[70ch] overflow-y-auto whitespace-pre-wrap', WIDGET_BODY, WRAP_TEXT)} dir="auto" tabIndex={0} role="group" aria-label="The words of the mail">{text || 'No words yet.'}</p>
              ) : (
                <iframe
                  {...emailPreviewAttributes(data.html)}
                  className={cn('mail-preview block max-w-full bg-white', HAIRLINE, RADIUS_PANEL)}
                  style={{ width: look === 'phone' ? 375 : '100%', height: previewHeight(doc, phone ? Math.min(375, size.width || 375) : size.width || 640) }}
                />
              )}
            </section>

            {notes.length || review.warnings?.length ? (
              <div className="grid min-w-0 gap-1.5">
                <DraftNotes notes={notes} />
                {review.warnings?.length ? (
                  <ul className="m-0 grid min-w-0 list-none gap-1.5 p-0" aria-label="Review notes">
                    {review.warnings.map((w, i) => <NoteLine key={`${w.code}-${i}`}><span className="[overflow-wrap:anywhere]">{w.message}</span></NoteLine>)}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {files.length ? (
              <p className={cn('m-0 flex min-w-0 items-start gap-2', WIDGET_BODY)}><Icon name="attachment" size={20} /><span className={WRAP_TEXT}>To add in your mail app: {files.map((f) => `${f.name}.${f.kind}`).join(', ')}</span></p>
            ) : null}

            {review.links?.length ? (
              <section aria-label="Links" className="grid min-w-0 gap-1">
                <h4 className={cn('m-0 font-semibold', WIDGET_BODY)}>{review.links.length === 1 ? 'Its link' : 'Its links'}</h4>
                <ul className="m-0 grid min-w-0 list-none gap-1 p-0">
                  {review.links.map((l, i) => (
                    <li key={`${l.blockId}-${i}`} className={cn('mail-link min-w-0', WIDGET_BODY)}>
                      <span className={cn('min-w-0', WRAP_TEXT)}>{l.text || 'No words on it'}</span>
                      {openableHref(l.href) ? (
                        <a href={openableHref(l.href)} target="_blank" rel="noopener noreferrer" className={cn('min-w-0 break-all rounded-[2px] text-[var(--ds-muted)] underline decoration-[var(--ds-hairline)] underline-offset-2 can-hover:hover:text-[var(--ds-ink)] can-hover:hover:decoration-current', FOCUS_RING)}>{l.href}</a>
                      ) : (
                        <span className="min-w-0 break-all text-[var(--ds-muted)]">{String(l.href)}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <div className="grid min-w-0 gap-2">
              <DraftWays />
              <HandOver links={links} copyText={text} />
              <TooLong links={links} />
              <p className={cn('m-0', WIDGET_CAPTION)}>Included in this chat's usage. Nothing goes out from here: your mail opens with the words filled in, without the design. Links in the preview do not open, so each one is listed with its full address.</p>
            </div>
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
