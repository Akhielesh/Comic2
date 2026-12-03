// Whether this browser can take voice input at all (a microphone through getUserMedia, and Web Audio to read it).
// No imports: the landing asks it before offering "Talk by voice", without loading any of the dictation code.

export const dictationSupported = (): boolean =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined';
