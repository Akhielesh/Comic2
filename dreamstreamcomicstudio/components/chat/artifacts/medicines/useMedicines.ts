// The person's own list of medicines, for the card: read from what this device keeps, changed with an Undo. It is never
// sent anywhere; a name goes out only when the person asks for that label. In the gallery it is a sample.
import { useCallback, useContext, useMemo } from 'react';
import { undoDatasetChange, useDataset, useDatasetEdit } from '../../../../services/board/datasets';
import { dayOf } from '../../../../shared/board/data/dates';
import { blankData } from '../../../../shared/board/data/shapes';
import type { MedicinesData } from '../../../../shared/board/data/types';
import { toast } from '../../board/accountToast';
import { DatasetPreviewContext, useNow } from '../../board/data/parts';

export interface MyMedicines {
  ready: boolean;
  /** This browser would not keep the last change. */
  unsaved: boolean;
  data: MedicinesData;
  today: string;
  /** `say` shows what happened, with an Undo. */
  edit: (change: (d: MedicinesData) => MedicinesData, label: string, say?: string) => void;
}

export const useMedicines = (): MyMedicines => {
  const preview = useContext(DatasetPreviewContext);
  const saved = useDataset('medicines');
  const patch = useDatasetEdit('medicines', saved.dataset);
  const now = useNow();
  const kept = preview ? preview.read('medicines') : saved.dataset;
  const data = useMemo(() => (kept?.data as MedicinesData | undefined) ?? blankData('medicines'), [kept]);
  const edit = useCallback<MyMedicines['edit']>(
    (change, label, say) => {
      if (preview) {
        const before = (preview.read('medicines')?.data as MedicinesData | undefined) ?? blankData('medicines');
        preview.write('medicines', change(before));
        if (say) toast({ title: say, action: { label: 'Undo', onClick: () => preview.write('medicines', before) } });
        return;
      }
      const entry = patch(change, label);
      if (entry && say) toast({ title: say, action: { label: 'Undo', onClick: () => void undoDatasetChange(entry.id) } });
    },
    [preview, patch]
  );
  return { ready: !!preview || saved.status === 'ready', unsaved: !preview && saved.unsaved, data, today: dayOf(now), edit };
};
