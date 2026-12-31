// Recordings, in what the browser itself can play.
import type { ReaderAdapter } from '../../../services/reader/types';
import { openMedia, type MediaFile } from '../media/mediaFile';
import { MediaView } from '../media/MediaView';

const adapter: ReaderAdapter<MediaFile> = { kind: 'audio', load: openMedia, View: MediaView, dispose: (media) => media.end() };
export default adapter;
