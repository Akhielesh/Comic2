// The published moment (PUB-1): the first publish ends on the book itself. The cover settles onto a simple drawn shelf in
// its art's own colour (the style palette's first colour; a fade under reduced motion), then the ways to send it: Copy link (the
// one filled button), Share…, the QR code, WhatsApp and Email. Done returns to the live sheet. Nothing here spends.
//
// A scheduled first publish (PUB-5) says so instead: "Scheduled · Fri 18 Dec, 6:00 pm" in this device's zone, and that
// until then the link shows a Coming soon page (it is not in the Library, nor readable, before its time). The link can be
// shared now all the same.

import React, { useMemo, useState } from 'react';
import { Check, Copy, Mail, MessageCircle, Printer, QrCode as QrIcon, Share2 } from 'lucide-react';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { QrCode } from '../share/QrCode';
import { useShareCapabilities } from '../share/useShareCapabilities';
import { intentUrl, shareLinkFor } from '../share/shareModel';
import { withVia } from '../share/shareTargets';
import { deviceZone, isUnreleased, scheduledFull, spokenWhen } from '../../../shared/comic/release/schedule';

export interface PublishedMomentProps {
  view: PublicationOwnerView;
  title: string;
  /** The cover (or page 1) to set on the shelf. */
  coverUrl?: string;
  /** The shelf's colour: the art's own (its style palette's first colour); a neutral grey without one. */
  shelfColour?: string;
  /** "Sent to your family" for a family link, "It's live" otherwise. */
  family?: boolean;
  /** Copy link, Share… and the QR code here (the Gallery); the Share sheet keeps its own link card below instead. */
  linkButtons?: boolean;
  onDone(): void;
  /** PUB-4: open Print & keep (a booklet, a print-shop PDF, the family keepsake). */
  onPrint?: () => void;
  /** Kids' words ("Print my book"). */
  kids?: boolean;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

export const PublishedMoment: React.FC<PublishedMomentProps> = ({ view, title, coverUrl, shelfColour, family, linkButtons = true, onDone, onPrint, kids }) => {
  const caps = useShareCapabilities();
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState(false);
  // When the moment opened, in this device's zone: a link still to come says when, never that it is readable now.
  const [shownAt] = useState(Date.now);
  const zone = useMemo(deviceZone, []);
  const scheduled = view.released !== true && isUnreleased(view.releaseAt, shownAt) ? (view.releaseAt as number) : null;
  const url = shareLinkFor(view) || '';
  const shelf = HEX.test(shelfColour || '') ? (shelfColour as string) : '#6b6b6b';
  const heading =
    scheduled !== null
      ? scheduledFull(scheduled, zone)
      : family
        ? 'Sent to your family'
        : view.visibility === 'public'
          ? 'It’s in the Library'
          : 'It’s live';
  const links = useMemo(
    () => ({ whatsapp: intentUrl('whatsapp', withVia(url, 'whatsapp'), title), email: intentUrl('email', withVia(url, 'email'), title) }),
    [url, title]
  );
  if (!url) return null;
  const copy = async () => {
    const ok = await caps.copy(shareLinkFor(view, { via: 'copy' }) || url);
    setCopied(ok);
  };
  const share = async () => {
    const r = await caps.share({ title, url: shareLinkFor(view, { via: 'native' }) || url });
    if (r === 'fallback') void copy();
  };
  const chip = cn('inline-flex min-h-[44px] items-center gap-1.5 border border-[var(--ds-hairline)] px-3 text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING);

  return (
    <section aria-label="Published" className="min-w-0 space-y-4" data-testid="published-moment">
      <div className="relative mx-auto h-[220px] w-full max-w-[320px]" aria-hidden>
        {/* The shelf: drawn content in the art's own colour (never a UI token). */}
        <svg viewBox="0 0 320 220" className="absolute inset-0 h-full w-full">
          <rect x="20" y="186" width="280" height="12" rx="3" fill={shelf} />
          <rect x="34" y="198" width="10" height="16" fill={shelf} opacity="0.7" />
          <rect x="276" y="198" width="10" height="16" fill={shelf} opacity="0.7" />
        </svg>
        {coverUrl && (
          <img
            src={coverUrl}
            alt=""
            className="absolute inset-x-0 bottom-[34px] mx-auto h-[150px] w-auto rounded-[var(--ds-radius-sm)] shadow-[shadow:var(--ds-shadow-lift)] ds-rise-in"
          />
        )}
      </div>
      <div className="text-center">
        <h3 className="m-0 text-[18px] font-semibold text-[var(--ds-ink)] tabular-nums">
          {heading}
          {scheduled !== null && <span className="sr-only">: it comes out {spokenWhen(scheduled, zone)}</span>}
        </h3>
        <p className="m-0 mt-1 text-[13px] text-[var(--ds-muted)]">
          {scheduled !== null
            ? `Until then the link shows a Coming soon page with the cover and the date${view.visibility === 'public' ? ', and it joins the Library when it comes out' : ''}. Share it now.`
            : 'Anyone you send the link to can read it. They can’t change it.'}
        </p>
      </div>
      <div className="flex min-w-0 flex-wrap justify-center gap-2">
        {linkButtons && (
          <Button onClick={copy}>
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? 'Copied' : 'Copy link'}
          </Button>
        )}
        {linkButtons && caps.canShare && (
          <button type="button" onClick={share} className={chip}>
            <Share2 className="h-4 w-4" aria-hidden /> Share…
          </button>
        )}
        {linkButtons && (
          <button type="button" onClick={() => setQr((v) => !v)} aria-expanded={qr} className={chip}>
            <QrIcon className="h-4 w-4" aria-hidden /> QR code
          </button>
        )}
        <a href={links.whatsapp} target="_blank" rel="noopener noreferrer" className={chip}>
          <MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp
        </a>
        <a href={links.email} className={chip}>
          <Mail className="h-4 w-4" aria-hidden /> Email
        </a>
      </div>
      {linkButtons && qr && (
        <div className="mx-auto w-fit">
          <QrCode value={shareLinkFor(view, { via: 'qr' }) || url} title={title} size={168} downloadable />
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {copied ? 'Link copied' : ''}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {onPrint && (
          <Button variant="outline" onClick={onPrint} data-part="moment-print">
            <Printer aria-hidden /> {kids ? 'Print my book' : 'Print & keep'}
          </Button>
        )}
        <Button variant="ghost" onClick={onDone}>
          Done
        </Button>
      </div>
    </section>
  );
};

export default PublishedMoment;
