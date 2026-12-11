// Conversation card "publish" (sharing.md §9): the director only ever SHOWS this card; the
// user's tap sends the action. Modes: publish / update / unpublish / regenerate. Destructive
// modes need a second tap. Running → honest progress; done → the link with Copy / Share… / Open
// Share sheet; failed → the reason, Retry, and "Publish without page N" for safety blocks.
//
// A handmade book (doc.handmade) gets the same check the Share sheet runs before any share: "Names in this story" in the
// card, and Publish held (in words) until there is a box over the artist's name and, when the name is in the words, an
// explicit "Share with the name in it". The box itself is drawn in the Share sheet ("Open the Share sheet"). The link
// reads "Family link".
//
// A young creator (caps.youngCreator; KID-4, simple-creation.md § Sharing) reads the same defaults as the Share sheet
// (publishDefaultsFor): the link is the "Family link", a Library card asks the Share sheet's one extra step first
// (GrownUpConfirm: "Everyone can read this. Check with a grown-up first."), "Keep the family link" turns this card into a
// family link, and their name never goes on it (the server forces that too).

import React, { useEffect, useId, useMemo, useState } from 'react';
import { CheckCircle2, Globe2, Link2, Loader2, Share2 } from 'lucide-react';
import type { Card } from '../../../shared/comic/doc';
import type { CardProps } from '../extensions';
import { DANGER_FILL, DANGER_FILL_HOVER, FOCUS_RING, STATUS_DOT, STATUS_SURFACE, TONE_TEXT } from '../../chat/studioDesign';
import { CardShell, GhostButton, PrimaryButton, cx } from '../conversation/ui';
import { useAction } from '../conversation/cards/useAction';
import { readinessRows } from './PublishPanel';
import { GrownUpConfirm, ShareSheet, publishDefaultsFor } from './ShareSheet';
import { comicTitle, liveShareTarget, shareLinkFor } from './shareModel';
import { useShareCapabilities } from './useShareCapabilities';
import { NamesCheck } from '../handmade/NamesCheck';
import { bylineViewOf, handmadeShareHold } from '../handmade/bylineModel';
import { namesCheck } from '../../../shared/comic/handmade/privacy';
import type { PublishRequest } from '../../../shared/comic/publication';
import { deviceZone, isUnreleased, outLine, RELEASE_LIMITS, safeZone, scheduleButton, zonePlace } from '../../../shared/comic/release/schedule';

type PublishCardData = Extract<Card, { type: 'publish' }>;

const big = 'min-h-[44px] px-4';

export const PublishCard: React.FC<CardProps<PublishCardData>> = ({ card, studio }) => {
  const { run, isPending } = useAction(studio.act);
  const caps = useShareCapabilities();
  const [armed, setArmed] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [copied, setCopied] = useState(false);
  // A handmade book: the family said "Share with the name in it" on this card.
  const [nameOk, setNameOk] = useState(false);
  // A young creator's Library card: the grown-up step is open (with the pages a retry leaves out), or a grown-up said
  // yes, or they kept the family link instead.
  const [askGrownUp, setAskGrownUp] = useState<{ exclude?: string[] } | null>(null);
  const [grownUpOk, setGrownUpOk] = useState(false);
  const [keptFamily, setKeptFamily] = useState(false);
  const holdId = useId();
  const doc = studio.doc;
  const handmadeCheck = useMemo(() => (doc?.handmade ? namesCheck(doc) : null), [doc]);
  const handmadeByline = useMemo(() => (doc?.handmade ? bylineViewOf(doc) : null), [doc]);
  const title = comicTitle(doc);
  const destructive = card.mode === 'unpublish' || card.mode === 'regenerate';
  const defaults = publishDefaultsFor(doc, studio.caps);
  const asked = card.request?.visibility ?? doc?.publication?.visibility ?? 'unlisted';
  const visibility = keptFamily && asked === 'public' ? 'unlisted' : asked;
  // Already in the Library (a settings update): nothing new to check with a grown-up.
  const inLibrary = doc?.publication?.status === 'live' && doc.publication.visibility === 'public';
  const needsGrownUp = defaults.grownUpFirst && !destructive && visibility === 'public' && !inLibrary && !grownUpOk;

  useEffect(() => {
    if (card.status === 'pending' && !studio.publication && !destructive) studio.refreshPublication().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.status]);

  // PUB-5: a card the Director made for a day and time ("send it to grandma Sunday morning"), or to release a scheduled
  // link now (the card's request carries releaseAt null: "release it now"). The asked time is kept only while it is still
  // at least five minutes ahead, the server's own limit; that is decided again at the tap, so a card tapped late never
  // sends a time the server would refuse. When the time slipped while the card waited, the tap first re-words the card
  // ("goes out as soon as you publish") and the next tap publishes now: nothing goes out that the card did not say.
  const askedAt = typeof card.request?.releaseAt === 'number' ? card.request.releaseAt : null;
  const releaseNow = card.request?.releaseAt === null;
  const [clock, setClock] = useState(Date.now);
  const keepable = (at: number) => askedAt !== null && askedAt >= at + RELEASE_LIMITS.minLeadMs;
  const scheduled = keepable(clock) ? askedAt : null;
  const zone = card.request?.releaseTz ? safeZone(card.request.releaseTz) : deviceZone();
  // Coming back to the chat re-reads the clock (no timer: the words are checked again at the tap anyway).
  useEffect(() => {
    if (askedAt === null || typeof document === 'undefined') return;
    const look = () => document.visibilityState !== 'hidden' && setClock(Date.now());
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    return () => {
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
    };
  }, [askedAt]);
  // The live link is still a Coming soon page, and this card releases it now.
  const releasingNow = releaseNow && isUnreleased(doc?.publication?.releaseAt, clock);
  const heading =
    card.mode === 'unpublish'
      ? `Unpublish “${title}”?`
      : card.mode === 'regenerate'
        ? 'Get a new link?'
        : releasingNow
          ? `Release “${title}” now?`
          : card.mode === 'update'
            ? 'Update the published version?'
            : scheduled !== null
              ? `Schedule “${title}”?`
              : `Publish “${title}”?`;

  const actionFor = (excludePageIds: string[] | undefined, at: number) => {
    if (card.mode === 'unpublish') return { type: 'unpublish' as const, cardId: card.id };
    if (card.mode === 'regenerate') return { type: 'regenerate_link' as const, cardId: card.id };
    const rest: PublishRequest = { ...(card.request || { visibility }) };
    delete rest.releaseAt;
    delete rest.releaseTz;
    const request = {
      ...rest,
      // A time still far enough ahead schedules it; "release it now" (or an asked time that has slipped) releases it now;
      // no time at all keeps whatever the link has.
      ...(keepable(at) ? { releaseAt: askedAt as number, releaseTz: zone } : releaseNow || askedAt !== null ? { releaseAt: null } : {}),
      visibility,
      ...(defaults.bylineOff ? { showCreator: false } : {}),
      ...(excludePageIds?.length ? { excludePageIds } : {})
    };
    return { type: 'publish' as const, cardId: card.id, request };
  };

  /** Sends the card's action as it reads now; when the asked time slipped since it was drawn, re-words the card instead. */
  const send = (excludePageIds?: string[]) => {
    const at = Date.now();
    if (askedAt !== null && keepable(at) !== (scheduled !== null)) {
      setClock(at);
      return;
    }
    void run('go', actionFor(excludePageIds, at));
  };

  const go = (excludePageIds?: string[]) => {
    if (destructive && !armed) {
      setArmed(true);
      return;
    }
    if (needsGrownUp) {
      setAskGrownUp({ ...(excludePageIds?.length ? { exclude: excludePageIds } : {}) });
      return;
    }
    setArmed(false);
    send(excludePageIds);
  };

  if (!doc) return null;
  const running = card.status === 'running' || isPending('go');
  const target = card.result?.url ? liveShareTarget(studio.publication, doc.publication) : null;
  const url = target?.url;
  const blockers = (card.result?.blockers || []).filter((b) => b.target.kind === 'page');
  const blockedIds = blockers.map((b) => (b.target as { id: string }).id);
  const blockedNs = (doc?.pages || []).filter((p) => blockedIds.includes(p.id)).map((p) => p.n);
  // What holds a handmade book's Publish (never Unpublish or a new link).
  const hold = handmadeCheck && !destructive ? handmadeShareHold(handmadeByline, handmadeCheck, nameOk) : null;
  // The box is drawn in the Share sheet: a hold that needs it offers the sheet instead of Publish.
  const needsSheet = !!hold && !!handmadeByline?.hide && !handmadeByline.box;
  const linkLabel = visibility === 'public' ? 'Library + link' : defaults.familyLink ? 'Family link' : 'Link only';

  return (
    <CardShell
      title={heading}
      icon={visibility === 'public' ? <Globe2 className="h-4 w-4" aria-hidden /> : <Link2 className="h-4 w-4" aria-hidden />}
      right={!destructive ? linkLabel : undefined}
      aria-label={heading}
    >
      {card.status === 'pending' && !destructive && (
        <ul className="m-0 mb-3 list-none space-y-1 p-0 text-[13px] text-[var(--ds-ink)]">
          {readinessRows(studio.publication?.readiness, doc!).map((r, i) => (
            <li key={i} className="flex min-w-0 items-start gap-2">
              <span aria-hidden className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', r.ok === true ? STATUS_DOT.healthy : r.ok === 'warn' ? STATUS_DOT.attention : 'bg-[var(--ds-hairline)]')} />
              <span className="min-w-0">{r.text}</span>
            </li>
          ))}
          {card.mode === 'update' && (
            <li className="text-[13px] text-[var(--ds-ink)]">
              {studio.publication?.behind === false
                ? 'Your published pages stay the same — only these settings change.'
                : 'Readers will see the current version, including any edits since you published (after a quick safety check).'}
            </li>
          )}
          {scheduled !== null && (
            <li className="text-[13px] text-[var(--ds-ink)]">
              {outLine(scheduled, zone)} ({zonePlace(zone)} time). Until then the link shows a Coming soon page with the cover and the date.
            </li>
          )}
          {askedAt !== null && scheduled === null && <li className="text-[13px] text-[var(--ds-ink)]">The time you picked has passed, so it goes out as soon as you publish.</li>}
          {releasingNow && <li className="text-[13px] text-[var(--ds-ink)]">Readers get the comic straight away instead of the Coming soon page.</li>}
          <li className="text-[12px] text-[var(--ds-muted)]">Read-only link{card.request?.allowDownload === false ? '' : ' · readers can download'} · free</li>
        </ul>
      )}
      {card.status === 'pending' && handmadeCheck && !destructive && (
        <div className="mb-3 border-t border-[var(--ds-hairline-soft)] pt-3">
          <NamesCheck check={handmadeCheck} acknowledged={nameOk} onAcknowledge={() => setNameOk(true)} />
        </div>
      )}
      {card.status === 'pending' && destructive && (
        <p className="m-0 mb-3 text-[13px] text-[var(--ds-ink)]">
          {card.mode === 'unpublish' ? 'The link stops working for everyone. Publishing again creates a new link.' : 'The current link stops working for everyone right away.'}
        </p>
      )}
      {running && (
        <p role="status" className="m-0 mb-3 flex items-center gap-2 text-[13px] text-[var(--ds-muted)]">
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
          {card.mode === 'unpublish' ? 'Turning the link off…' : card.mode === 'regenerate' ? 'Making a new link…' : 'Publishing… copying pages and making the preview image'}
        </p>
      )}
      {card.status === 'done' && (
        <div className="space-y-2">
          <p className="m-0 flex items-center gap-2 text-[13px] text-[var(--ds-ink)]">
            <CheckCircle2 className={cx('h-4 w-4', TONE_TEXT.success)} aria-hidden />
            {card.mode === 'unpublish' ? 'Unpublished.' : card.mode === 'regenerate' ? 'New link ready — the old one no longer works.' : 'Published.'}
          </p>
          {card.result?.url && !url && (
            <GhostButton className={big} onClick={() => setSheet(true)}>Check current sharing options</GhostButton>
          )}
          {url && (
            <>
              <input readOnly value={url} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} className="h-11 w-full min-w-0 rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-well)] px-3 font-mono text-[12px] text-[var(--ds-ink)]" />
              <div className="flex flex-wrap gap-2">
                <GhostButton className={big} onClick={async () => setCopied(await caps.copy(shareLinkFor(target, { via: 'copy' }) || url))}>
                  {copied ? 'Copied' : 'Copy'}
                </GhostButton>
                <GhostButton className={big} onClick={() => void caps.share({ title: target!.title, url: shareLinkFor(target, { via: 'native' }) || url }).then((r) => r === 'fallback' && setSheet(true))}>
                  <Share2 className="h-4 w-4" aria-hidden /> Share…
                </GhostButton>
                <PrimaryButton className={big} onClick={() => setSheet(true)}>
                  Open Share sheet
                </PrimaryButton>
              </div>
              <span className="sr-only" aria-live="polite">
                {copied ? 'Link copied' : ''}
              </span>
            </>
          )}
        </div>
      )}
      {card.status === 'failed' && (
        <p role="alert" className={`m-0 mb-3 rounded-xl border ${STATUS_SURFACE.error} px-3 py-2 text-[13px] text-[var(--ds-ink)]`}>
          {card.result?.error || 'That didn’t work. Nothing changed.'}
        </p>
      )}
      {card.status === 'declined' && <p className="m-0 text-[13px] text-[var(--ds-muted)]">Not published — nothing changed.</p>}
      {askGrownUp && (card.status === 'pending' || card.status === 'failed') && !running ? (
        <GrownUpConfirm
          busy={running}
          onKeep={() => {
            setAskGrownUp(null);
            setKeptFamily(true);
          }}
          onYes={() => {
            const exclude = askGrownUp.exclude;
            setAskGrownUp(null);
            setGrownUpOk(true);
            send(exclude);
          }}
        />
      ) : (card.status === 'pending' || card.status === 'failed') && !running && (
        <div className="flex flex-wrap items-center gap-2">
          {card.status === 'failed' && blockedIds.length > 0 && card.mode !== 'unpublish' && card.mode !== 'regenerate' && (
            <GhostButton className={big} onClick={() => go(blockedIds)}>
              Publish without page {blockedNs.join(', ') || blockedIds.length}
            </GhostButton>
          )}
          {destructive ? (
            <button
              type="button"
              onClick={() => go()}
              className={cx(big, 'inline-flex items-center justify-center rounded-xl text-[13px] font-semibold', DANGER_FILL, DANGER_FILL_HOVER, FOCUS_RING)}
            >
              {armed ? 'Tap again to confirm' : card.status === 'failed' ? 'Retry' : card.mode === 'unpublish' ? 'Unpublish' : 'Get new link'}
            </button>
          ) : needsSheet ? (
            <PrimaryButton className={big} onClick={() => setSheet(true)}>
              Open the Share sheet
            </PrimaryButton>
          ) : (
            <PrimaryButton className={big} disabled={!!hold} aria-describedby={hold ? holdId : undefined} onClick={() => go()}>
              {card.status === 'failed' ? 'Retry' : releasingNow ? 'Release now' : card.mode === 'update' ? 'Update' : scheduled !== null ? scheduleButton(scheduled, zone) : 'Publish'}
            </PrimaryButton>
          )}
          {card.status === 'pending' && (
            <GhostButton className={big} onClick={() => void run('decline', { type: 'decline_publish', cardId: card.id })} busy={isPending('decline')}>
              Not now
            </GhostButton>
          )}
        </div>
      )}
      {hold && (card.status === 'pending' || card.status === 'failed') && !running && (
        <p id={holdId} className="m-0 mt-2 text-[12px] text-[var(--ds-ink)]" role="status">
          {hold}
        </p>
      )}
      {sheet && <ShareSheet studio={studio} open={sheet} onClose={() => setSheet(false)} />}
    </CardShell>
  );
};

export default PublishCard;
