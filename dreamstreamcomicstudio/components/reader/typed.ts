// What somebody has half written in the reader: a question, one more question under an answer, a note there was no room
// for. It is still there when its box is opened again, until it is sent, or somebody else signs in.
import { onForgetOtherIdentities } from '../../services/sessionIdentity';

const typed = new Map<string, string>();
onForgetOtherIdentities(() => typed.clear());

export const typedIn = (box: string): string => typed.get(box) ?? '';
export const keepTyped = (box: string, text: string): void => {
  if (text.trim()) typed.set(box, text);
  else typed.delete(box);
};
