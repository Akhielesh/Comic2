// The bench's photo buttons, wherever they are (the tray, a missing page, a retake, a drawing to snap): inside the
// DreamStream iPhone app they ask the app's own photo picker or camera when it offers one (Studio bridge `media.pick`),
// and everywhere else they open the file input in the same tap, exactly as before. With room for more than one photo the
// app's camera also offers Scan pages. A photo the studio cannot take is named in the bench's line, never dropped in
// silence; cancelling in the app adds nothing, and a full book says so and opens nothing. The app is told the size a
// book keeps its originals at, the same as for a photo picked in the browser.
//
// Each request carries what its own photo is for (`onFiles`). The app answers a second tap at once with "cancelled"
// while its camera is still up or a photo is being prepared, and that answer must not touch the first tap's photo.

import { bridgeOffers, pickImagesFromApp, pickRefusedLine } from '../../../services/appBridge';
import { HANDMADE_EDGE } from '../refs/downscale';
import { MESSAGES } from './handmadeModel';

export interface BookPhotoPick {
  source: 'library' | 'camera';
  /** How many photos this button can take now. */
  max: number;
  /** Opens the file input: outside the app, or when the app cannot. */
  openInput(): void;
  /** The photos the app handed over, at least one. */
  onFiles(files: File[]): void;
  /** The bench's line: why photos did not come along, or null to clear it. */
  onLine(line: string | null): void;
}

export const pickBookPhotos = ({ source, max, openInput, onFiles, onLine }: BookPhotoPick): void => {
  onLine(null);
  if (!bridgeOffers('media.pick')) {
    openInput();
    return;
  }
  if (max <= 0) {
    onLine(MESSAGES.limit);
    return;
  }
  void pickImagesFromApp({ source, max, place: 'book', longEdge: HANDMADE_EDGE }).then((picked) => {
    if (picked.status === 'fallback') openInput();
    if (picked.status !== 'picked') return;
    onLine(pickRefusedLine(picked.refused));
    if (picked.files.length) onFiles(picked.files);
  });
};
