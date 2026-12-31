// Pictures: PNG, JPEG, GIF, WebP, AVIF, BMP, icons and SVG, and what else the browser can draw.
import type { ReaderAdapter } from '../../../services/reader/types';
import { openPicture, type PictureFile } from '../picture/pictureFile';
import { PictureView } from '../picture/PictureView';

const adapter: ReaderAdapter<PictureFile> = { kind: 'image', load: openPicture, View: PictureView, dispose: (picture) => picture.end() };
export default adapter;
