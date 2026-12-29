// What a tile knows that nothing else on the board does: the mail it just read, the prices behind a holding. It says so
// while it is on screen, in this page's memory only, so the brief and the bar can answer about it.
import { useEffect } from 'react';
import type { TileSummary } from '../../../../shared/board/types';

const said = new Map<string, TileSummary>();
const listeners = new Set<() => void>();
let version = 0;

const changed = () => {
  version += 1;
  for (const l of listeners) l();
};

export const tileSays = {
  get: (id: string): TileSummary | undefined => said.get(id),
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  version: () => version
};

export const useTileSays = (id: string, summary: Omit<TileSummary, 'private'> | null): void => {
  const text = summary ? JSON.stringify(summary) : '';
  useEffect(() => {
    if (!text) return;
    said.set(id, { ...(JSON.parse(text) as TileSummary), private: true });
    changed();
    return () => {
      said.delete(id);
      changed();
    };
  }, [id, text]);
};
