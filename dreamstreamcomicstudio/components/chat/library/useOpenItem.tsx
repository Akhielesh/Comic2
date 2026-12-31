import React, { lazy, Suspense, useCallback, useState } from 'react';
import { requestOpenItem, type OpenItemRequest } from '../../../services/library/openItem';

const ItemViewer = lazy(() => import('./ItemViewer').then((m) => ({ default: m.ItemViewer })));

/** Open an item to read it: the full-screen reader when one listens, else the small viewer, drawn where this hook is used. */
export const useOpenItem = (): [(request: OpenItemRequest) => void, React.ReactNode] => {
  const [open, setOpen] = useState<OpenItemRequest | null>(null);
  const ask = useCallback((request: OpenItemRequest) => {
    if (!requestOpenItem(request)) setOpen(request);
  }, []);
  return [ask, open ? <Suspense fallback={null}><ItemViewer id={open.id} at={open.at} onClose={() => setOpen(null)} /></Suspense> : null];
};
