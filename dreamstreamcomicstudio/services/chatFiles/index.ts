// Files on chat messages: their words are taken out on this device as soon as they are attached, a message carries the
// parts that fit its question, later questions find more, and the model can ask for any other part of the file.
//
//   drafts.ts    the files in the message box, while they are read
//   read.ts      a file to its words (loaded with the first one)
//   hand.ts      the words that are at hand, and how they come back after a reload
//   send.ts      what a message is sent with
//   request.ts   what a request says about the files of its chat
//   cites.ts     "[Lease.pdf, p. 12]" back to the file and its page
export { attachmentsForSend, filesIn } from './send';
export { bytesOf, broughtBack, handOf, isChatFile, keyOf, tellHand } from './hand';
export { filesForRequest, pagePictures, warmFiles } from './request';
export type { AttachedReading } from './types';
