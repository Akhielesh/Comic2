// The person's reading shelf, for any card: read from their saved data, changed with an Undo. In the gallery it is a
// sample that never touches what is saved.
import { useCallback, useContext, useMemo } from 'react';
import type { FoundBook } from '../../../../apiTypes';
import { dayOf } from '../../../../shared/board/data/dates';
import { addToShelf, moodFrom, onShelf, shelfFields } from '../../../../shared/board/data/reading';
import { blankData } from '../../../../shared/board/data/shapes';
import type { ReadingData, ShelfBook, ShelfList } from '../../../../shared/board/data/types';
import { newRowId, undoDatasetChange, useDataset, useDatasetEdit } from '../../../../services/board/datasets';
import { toast } from '../../board/accountToast';
import { DatasetPreviewContext, useNow } from '../../board/data/parts';

export interface ReadingShelf {
  ready: boolean;
  /** This browser would not keep the last change. */
  unsaved: boolean;
  data: ReadingData;
  today: string;
  /** `say` shows what happened, with an Undo. */
  edit: (change: (d: ReadingData) => ReadingData, label: string, say?: string) => void;
  has: (b: { work?: string; title: string; by?: string }) => ShelfBook | undefined;
  add: (b: FoundBook, list: ShelfList, subjects?: readonly string[]) => void;
}

const SAID: Record<ShelfList, string> = { want: 'On your list to read', reading: 'On your shelf as reading now', finished: 'On your shelf as finished' };

export const useReadingShelf = (): ReadingShelf => {
  const preview = useContext(DatasetPreviewContext);
  const saved = useDataset('reading');
  const patch = useDatasetEdit('reading', saved.dataset);
  const now = useNow();
  const today = dayOf(now);
  const kept = preview ? preview.read('reading') : saved.dataset;
  const data = useMemo(() => (kept?.data as ReadingData | undefined) ?? blankData('reading'), [kept]);
  const edit = useCallback<ReadingShelf['edit']>(
    (change, label, say) => {
      if (preview) {
        const before = (preview.read('reading')?.data as ReadingData | undefined) ?? blankData('reading');
        preview.write('reading', change(before));
        if (say) toast({ title: say, action: { label: 'Undo', onClick: () => preview.write('reading', before) } });
        return;
      }
      const entry = patch(change, label);
      if (entry && say) toast({ title: say, action: { label: 'Undo', onClick: () => void undoDatasetChange(entry.id) } });
    },
    [preview, patch]
  );
  const add = useCallback<ReadingShelf['add']>(
    (b, list, subjects) => edit((d) => addToShelf(d, shelfFields(b, moodFrom(subjects ?? b.subjects)), list, newRowId('b'), today), 'Put a book on the shelf', `${SAID[list]}: ${b.title}`),
    [edit, today]
  );
  return { ready: !!preview || saved.status === 'ready', unsaved: !preview && saved.unsaved, data, today, edit, has: (b) => onShelf(data, b), add };
};
