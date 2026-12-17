// What a refused pose picture says (VIS-4; docs/features/direct.md § Show it with a drawing): one source for the refs
// route's answer (server/src/routes/comicRefs.ts) and the studio's words (layout/direct/SketchPad.tsx poseRefusalWords),
// which picks them by the answer's status and code, never by reading raw error text.
export const POSE_REFUSALS = {
  /** 422 PHOTO_OF_PERSON: a photo of a real person (likeness). */
  person: 'That’s a photo of a person, so use a drawing or the figure.',
  /** 422 PHOTO_NOT_FIGURINE: a photo that is not of a figurine or another made thing. */
  photo: 'That’s a photo, so use a drawing, a figurine or the figure.',
  /** 422 BAD_REQUEST: a picture too small to read (the upload's own check; never a word about photos). */
  small: 'That picture is too small to use. Pick a bigger one, or pose the figure.',
  /** 503: the upload check gave no verdict, so nothing was kept (fail closed). */
  unchecked: 'Couldn’t check that picture just now, so it wasn’t added. Try again, or pose the figure.'
} as const;
