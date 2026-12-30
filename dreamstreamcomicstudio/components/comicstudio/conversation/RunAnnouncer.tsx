// The start and the end of a run, for a screen reader (docs/features/comic-studio-v4.md § One calm reply). It sits beside
// the live line above the message box, which shows the count and is not read out page by page.

import React, { useEffect, useRef, useState } from 'react';
import type { ComicStudioController } from '../useStudio';
import { runningPlanOf } from './ActivityLine';
import { drawingRunOf, latestRunOf, runEnded, runStarted, type RunState } from './runNews';

/**
 * The start and the end of a run, each said once to a screen reader (the chat log reads out new messages only, and a run
 * that ends rewrites its own). Always mounted, so the words change inside a region that is already there. A plan of work
 * is one run: its steps start and end quietly, and the end is said when it is over or paused.
 */
export const RunAnnouncer: React.FC<{ doc: ComicStudioController['doc'] }> = ({ doc }) => {
  const [said, setSaid] = useState('');
  const was = useRef<{ comic: string; plan: boolean; run: RunState | null } | null>(null);
  useEffect(() => {
    if (!doc) return;
    const before = was.current;
    const plan = !!runningPlanOf(doc);
    const run = drawingRunOf(doc);
    was.current = { comic: doc.id, plan, run };
    // Opening a comic says nothing: what is under way there is on the line.
    if (!before || before.comic !== doc.id) return;
    if (plan !== before.plan) {
      if (plan) setSaid('I started on what you approved.');
      else if (doc.workPlan?.status === 'done') setSaid('Everything you approved is done.');
      else if (doc.workPlan) setSaid('Drawing has stopped for now. The chat says why.');
    } else if (!plan) {
      if (run && run.id !== before.run?.id) setSaid(runStarted(run));
      else if (!run && before.run) setSaid(runEnded(latestRunOf(doc) ?? before.run));
    }
  }, [doc]);
  return (
    <p aria-live="polite" data-run-news="" className="sr-only">
      {said}
    </p>
  );
};
