import type { ChatFileState, ChatFileSteps, ChatFileTrouble } from '../../shared/files/chatFiles';

/** What was read of a file somebody put on a message. It is kept with the chat (FileRef.read, services/reader/askAbout.ts). */
export interface AttachedReading {
  state: ChatFileState;
  why?: ChatFileTrouble;
  /** What a person calls it: "PDF", "Word document". */
  label: string;
  steps?: ChatFileSteps;
  /** Bytes of the file. */
  size: number;
  /** Pages that are pictures without words (a scan), the first ones by number, and how many there are. */
  scanned?: number[];
  wordless?: number;
  /** The file does not say which letters it is written with, and these were taken: "Cyrillic (Windows)". */
  guessed?: string;
  /** What its words are without, in plain words: "3 comments". */
  left?: string[];
  /** Its words, packed (words.ts), so a later question finds them after a reload and on another device. */
  words?: string;
  /** Its first page, very small, for the chip. */
  picture?: string;
  /** What the model was given of it with this message. */
  passages?: string;
}
