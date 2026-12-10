import { useEffect, useState } from 'react';

/**
 * Whether composed pages are on for this signed-in reader (LAY-5's "Use this page design" shows only then). The studio
 * API loads on demand (never in the Library's or the reader's first load) and asks GET /api/comic/caps once per account
 * per page session (studioApi fetchCaps keeps the answer); never on a timer, so the backend stays sleepable. False while
 * unknown, signed out, off, or when the read fails.
 */
export function useComposedPagesCaps(accountId: string | null | undefined, wanted = true): boolean {
  const [on, setOn] = useState<{ id: string; on: boolean } | null>(null);
  useEffect(() => {
    if (!accountId || !wanted) return;
    let live = true;
    import('../studioApi')
      .then((m) => m.fetchCaps(accountId))
      .then((caps) => { if (live) setOn({ id: accountId, on: caps?.composedPages === true }); })
      .catch(() => { if (live) setOn({ id: accountId, on: false }); });
    return () => { live = false; };
  }, [accountId, wanted]);
  return !!accountId && wanted && on?.id === accountId && on.on;
}
