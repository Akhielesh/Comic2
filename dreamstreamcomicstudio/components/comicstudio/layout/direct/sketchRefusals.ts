// What a refused or failed drawing upload says (VIS-3 pin doodles, VIS-4 pose drawings and pose pictures): calm words
// picked by the refs route's answer (status and code), never raw error text. Its own small module so the People tab
// can say them without loading the sketch pad (SketchPad.tsx stays lazy).

import { POSE_REFUSALS } from '../../../../shared/comic/direct/pose/refusals';
import { BLOCKED_COPY, RefUploadError } from '../../refs/useRefUpload';

/** A panel's two drawing slots are full: who holds them decides the way out (a pose drawing is never a pin's). */
export const panelDrawingsFullWords = (posesInPanel: boolean): string =>
  posesInPanel
    ? 'This panel already holds two drawings: remove a pin’s drawing or a pose drawing in it first.'
    : 'This panel already has two drawings for its pins: send or remove one of them first.';

/** A pin's doodle that was refused or failed. `posesInPanel`: a pose drawing holds one of the panel's drawing slots. */
export const refusalWords = (err: unknown, opts: { posesInPanel?: boolean } = {}): string => {
  if (!(err instanceof RefUploadError)) return 'Couldn’t send the drawing. Check your connection and try again.';
  if (err.status === 422 || err.code === 'CONTENT_POLICY') return BLOCKED_COPY;
  if (err.status === 403) return 'Drawing on a pin isn’t on for your account yet. Say what to change instead; it goes with the pin.';
  if (err.status === 409 && err.code === 'LIMIT') return panelDrawingsFullWords(!!opts.posesInPanel);
  if (err.status === 409) return 'That pin is no longer on the page. Pin the spot again, then draw it.';
  if (err.status === 413 || err.status === 415 || err.status === 400) return 'That drawing couldn’t be read. Try drawing it again.';
  return 'Couldn’t send the drawing. Check your connection and try again.';
};

/** A pose drawing or pose picture that was refused or failed. */
export const poseRefusalWords = (err: unknown): string => {
  if (err instanceof RefUploadError && err.status === 422 && err.code === 'PHOTO_OF_PERSON') return POSE_REFUSALS.person;
  if (err instanceof RefUploadError && err.status === 422 && err.code === 'PHOTO_NOT_FIGURINE') return POSE_REFUSALS.photo;
  // The upload's own size check (an edge under its minimum): never read as "a photo".
  if (err instanceof RefUploadError && err.status === 422 && err.code === 'BAD_REQUEST') return POSE_REFUSALS.small;
  if (err instanceof RefUploadError && err.status === 503) return POSE_REFUSALS.unchecked;
  if (err instanceof RefUploadError && err.status === 403) return 'Pose drawings aren’t on for your account yet. Pose the figure instead; its words always go.';
  if (err instanceof RefUploadError && err.status === 409 && err.code === 'LIMIT') return 'This panel already holds two drawings: remove a pin’s drawing or another pose drawing in it first.';
  if (err instanceof RefUploadError && err.status === 409) return 'That person is no longer in this panel. Add them again, then show their pose.';
  return refusalWords(err);
};
