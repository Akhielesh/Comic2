// The 3D designs in a chat (the `design_3d` card, made by `build_3d_design`): which of an answer's design cards is
// drawn, and which design goes back with the next request so the model changes it part by part instead of starting
// again. Pure: artifacts and turns go in, nothing is stored or changed.

import type { ChatArtifact } from '../apiTypes';
import { DESIGN3D_ARTIFACT_TYPE, DESIGN_LIMITS, type DesignScene } from '../shared/design3d/spec';
import { normalizeDesignData } from '../shared/design3d/normalize';
import { requestDesignOf } from '../shared/design3d/request';
import type { ChatTurn } from './chatStorage';

type Typed = Pick<ChatArtifact, 'type'>;

/** Where an answer's newest design sits among its cards, or -1 when it has none. */
export const lastDesignIndex = (artifacts: readonly Typed[] | undefined): number => {
  for (let i = (artifacts?.length ?? 0) - 1; i >= 0; i -= 1) if (artifacts?.[i]?.type === DESIGN3D_ARTIFACT_TYPE) return i;
  return -1;
};

/**
 * An answer's cards as they are drawn, each with its place in the answer. A model may build a design, read the checks
 * and fix it in one answer, and every call sends a card: only the last one is the design, so the ones before it are
 * kept on the turn and not drawn. It holds while the answer is still arriving: the design on screen gives way as soon
 * as a later one is in the list. Every other card is drawn.
 */
export const drawnCards = <T extends Typed>(artifacts: readonly T[]): { artifact: T; index: number }[] => {
  const last = lastDesignIndex(artifacts);
  return artifacts
    .map((artifact, index) => ({ artifact, index }))
    .filter(({ artifact, index }) => artifact.type !== DESIGN3D_ARTIFACT_TYPE || index === last);
};

/**
 * An answer that is done keeps one design, the last. The drafts before it (a model builds, reads the review and
 * corrects) are never drawn again, and a detailed one is tens of kilobytes, so only their places are kept: every
 * other card stays at the index it had. An answer with one design comes back untouched.
 */
export const keepLastDesign = <T extends Typed & { data: unknown }>(artifacts: T[] | undefined): T[] | undefined => {
  const last = lastDesignIndex(artifacts);
  if (!artifacts?.some((a, i) => a.type === DESIGN3D_ARTIFACT_TYPE && i !== last && a.data !== null)) return artifacts;
  return artifacts.map((a, i) => (a.type === DESIGN3D_ARTIFACT_TYPE && i !== last ? { ...a, data: null } : a));
};

/** The design an answer leaves on screen: its last `design_3d` card. */
export const lastDesignArtifact = <T extends Typed>(artifacts: readonly T[] | undefined): T | undefined =>
  artifacts?.[lastDesignIndex(artifacts)];

/**
 * The design to send with the next request (ChatRequest.design3d): the newest one the chat shows, as the scene alone.
 * `turns` are the chat as it stands before the answer being asked for. A turn's own `artifacts` are those of the
 * answer version the person is shown (AIChatPlatform applyVariant), so flipping back to an earlier version sends that
 * version's design. A design that cannot be read is passed over for the one before it. Null when the chat has no
 * design, or the newest is longer than the server carries (it would be ignored there: readRequestDesign).
 */
export const newestChatDesign = (turns: readonly Pick<ChatTurn, 'role' | 'artifacts'>[]): DesignScene | null => {
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i];
    if (turn.role === 'user') continue;
    const data = normalizeDesignData(lastDesignArtifact(turn.artifacts)?.data);
    if (!data) continue;
    const scene = requestDesignOf(data);
    return JSON.stringify(scene).length > DESIGN_LIMITS.requestChars ? null : scene;
  }
  return null;
};
