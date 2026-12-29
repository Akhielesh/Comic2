// One view stopping must not take the page with it: the header, the menus and Back keep working around this.
// It sits inside the views' Suspense, so a view still loading is the skeleton's business.

import React, { useEffect } from 'react';
import { cn } from '../../lib/utils';
import { isChunkLoadFailure, noteViewShown } from '../../services/lazyImportWithRetry';
import { loadPageAgain } from '../../services/newVersion';
import { CANVAS_BG, INK } from '../chat/studioDesign';
import { reportAppCrash } from '../common/ErrorBoundary';
import { Button } from '../ds/Button';
import { ErrorBoundary } from '../ds/ErrorBoundary';
import { ErrorState } from '../ds/ErrorState';

interface ViewBoundaryProps {
  /** What is on screen: a change clears the error. */
  resetKeys: readonly unknown[];
  /** Everything the person made here has reached the server. */
  workIsSaved: boolean;
  /** "Back to My comics", or home when signed out. Left out on that page itself. */
  back?: { label: string; onClick(): void };
  children: React.ReactNode;
}

function ViewStopped({ error, reset, workIsSaved, back }: { error: Error; reset(): void } & Pick<ViewBoundaryProps, 'workIsSaved' | 'back'>) {
  const missing = isChunkLoadFailure(error);
  return (
    <div data-slot="view-stopped" className={cn('flex min-h-[70vh] items-center justify-center p-4', CANVAS_BG, INK)}>
      <div className="flex w-full max-w-md flex-col items-center gap-3">
        <ErrorState
          as="h2"
          className="w-full"
          title={missing ? 'This page did not load' : 'This part stopped working'}
          description={missing
            ? 'Your connection dropped, or a new version is out. Refresh to open it.'
            : workIsSaved ? 'Your saved work is safe.' : 'Your last changes may not be saved yet.'}
          retryLabel={missing ? 'Refresh' : 'Try again'}
          onRetry={missing ? loadPageAgain : reset}
        />
        {back && <Button variant="ghost" onClick={back.onClick}>{back.label}</Button>}
      </div>
    </div>
  );
}

const Shown = ({ children }: { children: React.ReactNode }) => {
  useEffect(noteViewShown, []);
  return <>{children}</>;
};

export function ViewBoundary({ resetKeys, workIsSaved, back, children }: ViewBoundaryProps) {
  return (
    <ErrorBoundary resetKeys={resetKeys} onError={reportAppCrash} fallback={({ error, reset }) => <ViewStopped error={error} reset={reset} workIsSaved={workIsSaved} back={back} />}>
      <Shown>{children}</Shown>
    </ErrorBoundary>
  );
}
