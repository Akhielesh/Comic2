// How the open chat stands with the model that answers it, for everything that shows it: the ring beside the model's
// name, the line above the message box, the divider in the thread, the pins, and the context view itself.

import { createContext, useCallback, useContext, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ChatSession } from '../../../services/chatStorage';
import type { ChatContextControls, CompactState } from './compactor';
import { readContext, roomOf, type ContextReading } from './contextPlan';

export interface ContextViewValue {
  chatId: string;
  reading: ContextReading;
  controls: ChatContextControls;
  state: CompactState;
  /** An answer is being written: nothing is changed meanwhile. */
  busy: boolean;
  auto: boolean;
  /** The name of the model that will answer. Empty in Auto, where it is picked for each message. */
  modelName: string;
  measured: { model: string; size?: number } | null;
  pinned: ReadonlySet<string>;
  /** The last turn read as the summary, while it is in use. The thread is divided after it. */
  dividerAfter: string | null;
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const ContextViewContext = createContext<ContextViewValue | null>(null);
export const useContextViewValue = (): ContextViewValue | null => useContext(ContextViewContext);

const NEVER = () => () => {};

export const useContextView = (input: {
  session: ChatSession;
  busy: boolean;
  /** The model's context in tokens; 0 when it is not known. */
  contextLength: number;
  modelName: string;
  controls?: ChatContextControls;
}): ContextViewValue | null => {
  const { session, busy, contextLength, modelName, controls } = input;
  const [open, setOpen] = useState(false);
  const state = useSyncExternalStore(controls?.subscribe ?? NEVER, () => controls?.state(session.id) ?? 'idle', () => 'idle' as const);

  // An answer streams in many times a second; the measure moves when a turn is added and when the answer is whole.
  const settled = useRef({ id: session.id, turns: session.turns });
  if (!busy || settled.current.id !== session.id || settled.current.turns.length !== session.turns.length) settled.current = { id: session.id, turns: session.turns };
  const { turns } = settled.current;

  const { context } = session;
  const reading = useMemo(() => readContext(turns, context, roomOf(contextLength, context)), [turns, context, contextLength]);
  const openView = useCallback((next: boolean) => setOpen(next), []);
  return useMemo(() => {
    if (!controls || !reading.history.length) return null;
    return {
      chatId: session.id,
      reading,
      controls,
      state,
      busy,
      auto: context?.auto !== false,
      modelName,
      measured: context?.measured ? { model: context.measured.model, size: context.measured.size } : null,
      pinned: new Set(context?.pinned ?? []),
      dividerAfter: reading.plan.summary?.through ?? null,
      open,
      setOpen: openView
    };
  }, [controls, session.id, reading, state, busy, context, modelName, open, openView]);
};
