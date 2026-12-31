// Zip folders: a list to look through. Each file inside opens in the reader for its own kind.
import type { ReaderAdapter } from '../../../services/reader/types';
import { openZipFile, type ZipFile } from '../zipped/zipFile';
import { ZipView } from '../zipped/ZipView';

const adapter: ReaderAdapter<ZipFile> = { kind: 'zip', load: openZipFile, View: ZipView, dispose: (zip) => zip.end() };
export default adapter;
