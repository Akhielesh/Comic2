// An open zip as the reader holds it: its list, and a way to take one file out. Nothing is unpacked before it is asked for.
import { readerCaps } from '../../../services/reader/device';
import { readerClient } from '../../../services/reader/readerClient';
import { openNow } from '../../../services/reader/source';
import { ReaderError, type OpenFile, type ReaderLoad } from '../../../services/reader/types';
import { zipTree, type ZipNode } from './zipTree';

export interface ZipFile {
  root: ZipNode;
  /** Files a computer put there for itself. */
  hidden: number;
  /** Files whose names lead out of the zip. */
  leftOut: number;
  /** It lies inside so many others that what is in it is only listed. */
  tooDeep: boolean;
  /** One file as it is. */
  take(path: string): Promise<Blob>;
  end(): void;
}

export const openZipFile = async (file: OpenFile, io: ReaderLoad): Promise<ZipFile> => {
  const caps = readerCaps();
  const client = readerClient(file.blob, caps);
  try {
    const listing = await client.run('zip-list', {}, { signal: io.signal, progress: io.progress });
    client.end();
    if (!listing.files.length) throw new ReaderError(listing.leftOut ? 'unsafe' : 'empty');
    const { root, hidden } = zipTree(listing);
    return {
      root,
      hidden,
      leftOut: listing.leftOut,
      tooDeep: (openNow(file.key)?.depth ?? 0) >= caps.zipDepth,
      take: async (path) => {
        try {
          return new Blob([(await client.run('zip-file', { path }, {})) as Uint8Array<ArrayBuffer>]);
        } finally {
          client.end();
        }
      },
      end: () => client.end()
    };
  } catch (error) {
    client.end();
    throw error;
  }
};
