// Mounted once by the app shell: `openInvite(nid, tab?)` from anywhere opens
// the Invite sheet. The sheet itself (and its QR encoder) loads on demand, so
// stream viewers never download it. Focus goes back to whatever opened it.
// It sits outside the shell's screens (a call or a camera may be running), so one
// that can't load says so in a toast and leaves everything else as it was.
import React, { Suspense, useEffect, useState } from 'react';
import { registerInviteOpener, type InviteTab } from '../../monitor/invite';
import { lazyScreen } from '../../ui/lazyScreen';
import type { PushToast } from '../../ui/primitives';

const InviteSheet = lazyScreen(() => import('./InviteSheet').then((m) => m.InviteSheet));

class SheetBoundary extends React.Component<{ onFail: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.error('[stream] the invite sheet could not open', error);
    this.props.onFail();
  }

  render(): React.ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

export function InviteHost({ push }: { push: PushToast }) {
  const [open, setOpen] = useState<{ nid: string; tab?: InviteTab; from: HTMLElement | null; n: number } | null>(null);

  useEffect(() => {
    registerInviteOpener((nid, tab, from) =>
      // Opening again while open (another tab, say) keeps the original return point.
      setOpen((o) => (o && o.nid === nid ? { ...o, tab, n: o.n + 1 } : { nid, tab, from, n: 0 })),
    );
    return () => registerInviteOpener(null);
  }, []);

  if (!open) return null;
  const close = () => {
    const from = open.from;
    setOpen(null);
    window.setTimeout(() => {
      if (from?.isConnected) from.focus();
    }, 0);
  };
  return (
    <SheetBoundary
      onFail={() => {
        close();
        push('Invite didn’t open. Check your connection, then reload the page.', { icon: 'alert', duration: 6000 });
      }}
    >
      <Suspense fallback={null}>
        <InviteSheet key={open.nid} nid={open.nid} initialTab={open.tab} tabRequest={open.n} onClose={close} push={push} />
      </Suspense>
    </SheetBoundary>
  );
}
