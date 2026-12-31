import { createContext } from 'react';

// What a block of an answer (CodeBlock.tsx) knows about the answer it stands in.

/** The block is still being written. */
export const StillArriving = createContext(false);

/** The answer the block stands in is still being written, whether or not the block itself is done. */
export const AnswerArriving = createContext(false);

/** This answer was written while the person was here, so what it built has not been tried yet. */
export const JustWritten = createContext(false);

/** The newest answer of a chat: a card in it may offer to send a message. Null in older answers and outside a chat. */
export const AskAgain = createContext<{ busy: boolean } | null>(null);
