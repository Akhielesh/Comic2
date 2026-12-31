// How material stands inside a chat message: after what the person typed, each piece under a line of its own and between
// two lines of three quotes. The browser writes them (services/library/reference.ts referenceBlock,
// services/reader/askAbout.ts askBlock, components/chat/context/requestMessages.ts for a long paste); the server uses
// this to tell the person's own words from the words of a file. A test holds the two sides together
// (components/chat/context/materialBlocks.test.ts).

const LIBRARY = String.raw`(?:From|A passage from|More from) the person's library: `;
const FILE = String.raw`(?:A file|A passage from a file|The part being read of a file|More from a file): `;

/** The line that opens any of them. Whatever follows the first one was not typed by the person. */
export const MATERIAL_HEADER = new RegExp(String.raw`(?:^|\n)\[(?:Pasted text — |${LIBRARY}|${FILE})`);

const READ_BLOCK = new RegExp(String.raw`(?:^|\n+)\[(?:${LIBRARY}|${FILE})[^\n]*\]\n"""\n[\s\S]*?\n"""(?=\n|$)`, 'g');

/**
 * The message without the words of books and files, for reading what the person asks for. A long paste stays: it may
 * hold the question itself. A block never holds three quotes in a row, so its end is certain.
 */
export const withoutMaterial = (message: string): string => message.replace(READ_BLOCK, '').trim();
