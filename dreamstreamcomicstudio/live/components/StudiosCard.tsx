// "Your studios" — one account, every DreamStream studio: what you can use now and
// the one step to unlock the rest. The same answer the main app shows
// (GET /api/account/studios), so the two can never disagree.
import React, { useEffect, useState } from 'react';
import { fetchAccountAccess, onAccountAccessChange, type AccountAccess, type StudioAccess } from '@/services/studioAccessApi';
import { BrandMark } from '@/components/brand/BrandMark';
import { PRODUCT_MARK } from '@/components/nav/places';
import { openLiveApp, openMainApp } from '@/services/liveLink';
import { isStreamUrl } from '@/shared/streamHost';
import { useAccount } from '../account';
import { Icon } from '../ui/icons';
import { cx } from '../ui/primitives';

const BADGE: Record<StudioAccess['status'], { text: string; icon: string }> = {
  open: { text: 'Yours', icon: 'check' },
  needs_code: { text: 'One step', icon: 'lock' },
  locked: { text: 'Locked', icon: 'lock' },
};

export function useAccountAccess(): AccountAccess | null | undefined {
  const account = useAccount();
  const [data, setData] = useState<AccountAccess | null | undefined>(undefined);
  // Re-read when something on the account changes (e.g. a rename) — keeps showing the old answer meanwhile.
  const [version, setVersion] = useState(0);
  useEffect(() => onAccountAccessChange(() => setVersion((v) => v + 1)), []);
  useEffect(() => {
    if (account.status !== 'member' && account.status !== 'needs_code') {
      setData(null);
      return;
    }
    let alive = true;
    void fetchAccountAccess().then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [account.status, account.userId, version]);
  return data;
}

/**
 * Opens a studio — Stream Studio routes stay in this app ('/live#/monitor', or its own host's
 * 'https://stream.dreamstreamstudio.ai/#/monitor'); the rest open the main app, signed in when
 * Stream Studio is on its own host (services/liveLink.ts). mailto: and other links open as-is.
 */
export function go(href: string): void {
  if (href.startsWith('/live#')) {
    location.hash = href.slice('/live'.length);
    return;
  }
  if (isStreamUrl(href)) {
    const url = new URL(href);
    if (url.origin !== location.origin) void openLiveApp(href);
    else if (url.hash) location.hash = url.hash;
    else location.assign(href);
    return;
  }
  if (href.startsWith('/')) {
    void openMainApp(href);
    return;
  }
  location.assign(href);
}

export function StudiosCard() {
  const data = useAccountAccess();
  if (data === undefined) return <div className="skeleton" style={{ height: 180 }} aria-label="Loading your studios" />;
  if (data === null) return <p className="faint" style={{ fontSize: 13 }}>Couldn’t load your studios right now.</p>;
  return (
    <div className="studios-card" data-tour="your-studios">
      <div className="studios-head">
        <b>Your studios</b>
        <span className="faint">One DreamStream account{data.account.plan && data.account.plan !== 'free' ? ` · ${data.account.plan} plan` : ''}{data.account.admin ? ' · admin' : ''}</span>
      </div>
      <div className="studios-list">
        {data.studios.map((s) => (
          <div key={s.id} className={cx('studio-row', `st-${s.status}`)}>
            {/* A studio's mark is a tile of its own; the baby monitor is no studio and has a line icon in one. */}
            {s.id === 'baby_monitor' ? <span className="studio-ic"><Icon name="baby" size={18} /></span> : <BrandMark mark={PRODUCT_MARK[s.id]} size={38} />}
            <span className="studio-txt">
              <b>{s.label}</b>
              <small>{s.status === 'open' ? s.tagline : s.detail}</small>
              {s.status === 'open' && s.detail && <small className="studio-detail">{s.detail}</small>}
            </span>
            <span className={cx('studio-badge', `st-${s.status}`)}><Icon name={BADGE[s.status].icon} size={12} />{BADGE[s.status].text}</span>
            {s.status === 'open' ? (
              <button className="studio-go" onClick={() => go(s.action?.href ?? s.href)} aria-label={`Open ${s.label}`}><Icon name="arrowRight" size={16} /></button>
            ) : s.action ? (
              <button className="studio-act" onClick={() => go(s.action!.href)}>{s.action.label}</button>
            ) : null}
          </div>
        ))}
      </div>
      {data.confined && <p className="faint studios-note">An admin set which studios this account can use.</p>}
    </div>
  );
}
