// The person's list of things they own, for any card: read from their saved data, changed with an Undo, and checked with
// one press. Nothing here runs on its own. In the gallery it is a sample that never touches what is saved.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { RecallArea } from '../../../../apiTypes';
import { dayOf } from '../../../../shared/board/data/dates';
import { blankData } from '../../../../shared/board/data/shapes';
import type { BelongingsData, OwnedThing } from '../../../../shared/board/data/types';
import { undoDatasetChange, useDataset, useDatasetEdit } from '../../../../services/board/datasets';
import { checkRecalls, keepAnswers, questionsFor, THINGS_AT_ONCE } from '../../../../services/recalls';
import { toast } from '../../board/accountToast';
import { DatasetPreviewContext, useNow } from '../../board/data/parts';

export interface Checking {
  /** Things asked about, and how many of them are done. Null while nothing runs. */
  running: { done: number; total: number; ids: readonly string[] } | null;
  /** How many of the last press could not be checked at all. */
  failed: number;
  start: (things: readonly OwnedThing[], areas: readonly RecallArea[]) => void;
}

export interface Belongings {
  ready: boolean;
  /** This browser would not keep the last change. */
  unsaved: boolean;
  /** Sample rows in the gallery: they can be changed, but nobody is asked about them. */
  sample: boolean;
  data: BelongingsData;
  today: string;
  /** `say` shows what happened, with an Undo. */
  edit: (change: (d: BelongingsData) => BelongingsData, label: string, say?: string) => void;
  checking: Checking;
}

export const useBelongings = (): Belongings => {
  const preview = useContext(DatasetPreviewContext);
  const saved = useDataset('belongings');
  const patch = useDatasetEdit('belongings', saved.dataset);
  const now = useNow();
  const kept = preview ? preview.read('belongings') : saved.dataset;
  const data = useMemo(() => (kept?.data as BelongingsData | undefined) ?? blankData('belongings'), [kept]);
  const edit = useCallback<Belongings['edit']>(
    (change, label, say) => {
      if (preview) {
        const before = (preview.read('belongings')?.data as BelongingsData | undefined) ?? blankData('belongings');
        preview.write('belongings', change(before));
        if (say) toast({ title: say, action: { label: 'Undo', onClick: () => preview.write('belongings', before) } });
        return;
      }
      const entry = patch(change, label);
      if (entry && say) toast({ title: say, action: { label: 'Undo', onClick: () => void undoDatasetChange(entry.id) } });
    },
    [preview, patch]
  );

  // A check outlives the render that began it: it writes with the edit of the moment it ends, and stops asking once the
  // card is gone.
  const latest = useRef(edit);
  latest.current = edit;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const busy = useRef(false);
  const [running, setRunning] = useState<Checking['running']>(null);
  const [failed, setFailed] = useState(0);
  const sample = !!preview;
  const start = useCallback<Checking['start']>(
    (things, areas) => {
      if (busy.current || !things.length) return;
      if (sample) {
        toast({ title: 'These are sample things, so nobody is asked about them' });
        return;
      }
      busy.current = true;
      const ids = things.map((t) => t.id);
      setFailed(0);
      setRunning({ done: 0, total: things.length, ids });
      const go = async () => {
        let lost = 0;
        for (let from = 0; from < things.length && alive.current; from += THINGS_AT_ONCE) {
          const some = things.slice(from, from + THINGS_AT_ONCE);
          try {
            const answers = await checkRecalls(questionsFor(some), areas);
            latest.current(keepAnswers(some, answers, areas), 'Checked for recalls');
          } catch {
            lost += some.length;
          }
          if (alive.current) setRunning({ done: from + some.length, total: things.length, ids });
        }
        if (alive.current) {
          setFailed(lost);
          setRunning(null);
        }
      };
      void go().finally(() => {
        busy.current = false;
      });
    },
    [sample]
  );
  return { ready: sample || saved.status === 'ready', unsaved: !sample && saved.unsaved, sample, data, today: dayOf(now), edit, checking: { running, failed, start } };
};
