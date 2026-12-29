// Which live boards were handed over by an answer while this page is open. Only those act by themselves: a chat that
// is opened again, on this device or another, offers the same thing and waits for the person.
import type { ChatArtifact, LiveBoardArtifact } from '../../apiTypes';

const here = new Set<string>();

const keyOf = (data: LiveBoardArtifact): string => data.update?.id ?? JSON.stringify([data.key, data.name, data.tiles]);

/** Called where an answer comes in (services/chatApi, services/recipes), with the cards it carries. */
export const boardsArrived = (artifacts: readonly (ChatArtifact | undefined)[] | undefined): void => {
  if (!Array.isArray(artifacts)) return;
  for (const a of artifacts as readonly (ChatArtifact | undefined)[]) if (a?.type === 'live_board' && a.data) here.add(keyOf(a.data as LiveBoardArtifact));
};

export const hasArrived = (data: LiveBoardArtifact): boolean => here.has(keyOf(data));

export const resetArrivedForTests = (): void => here.clear();
