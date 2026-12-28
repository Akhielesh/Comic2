// The person's own data on a board: spending, a trip, holdings, a kitchen, a study plan, habits, notes.
// Every row carries an id and updatedAt so two devices can merge row by row. Nothing here is ever sent to a
// model without the person pressing a button that says so.

export type DatasetKind = 'ledger' | 'trip' | 'holdings' | 'kitchen' | 'study' | 'habits' | 'pad';
export const DATASET_KINDS: readonly DatasetKind[] = ['ledger', 'trip', 'holdings', 'kitchen', 'study', 'habits', 'pad'];

export interface Dataset<K extends DatasetKind = DatasetKind, D = unknown> {
  id: string;
  kind: K;
  title: string;
  data: D;
  rev: number;
  updatedAt: string;
  ownerUserId?: string;
  source?: { type: 'typed' | 'paste' | 'file' | 'chat'; name?: string; at: string };
}
