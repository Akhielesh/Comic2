import type { MadeFilesArtifact } from '../../../apiTypes';

// The Gallery's sample of files a script made (MadeFilesCard): a year of rain, sorted and written up. Each one is real
// and opens after the download.

const inline = (mimeType: string, text: string): string =>
  `data:${mimeType};base64,${btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(''))}`;

const madeOf = (name: string, mimeType: string, text: string) => ({ name, mimeType, size: new TextEncoder().encode(text).length, dataUrl: inline(mimeType, text) });

const RAIN = `month,rain_mm,days_with_rain
January,110,15
February,111,14
March,69,13
April,64,12
May,39,8
June,21,5
July,5,2
August,6,2
September,26,6
October,80,11
November,114,14
December,108,14
`;

const PDF =
  'JVBERi0xLjQKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+ZW5kb2JqCjIgMCBvYmo8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PmVuZG9iagozIDAgb2JqPDwvVHlwZS9QYWdlL1BhcmVudCAyIDAgUi9NZWRpYUJveFswIDAgNDIwIDMwMF0vQ29udGVudHMgNCAwIFIvUmVzb3VyY2VzPDwvRm9udDw8L0YxIDUgMCBSPj4+Pj4+ZW5kb2JqCjQgMCBvYmo8PC9MZW5ndGggMTQ4Pj5zdHJlYW0KQlQgL0YxIDIwIFRmIDQwIDIzMCBUZCAoUmFpbiBpbiBMaXNib24pIFRqIC9GMSAxMiBUZiAwIC0zMCBUZCAoTm92ZW1iZXIgaXMgdGhlIHdldHRlc3QgbW9udGg6IDExNCBtbS4pIFRqIDAgLTIwIFRkIChKdWx5IGlzIHRoZSBkcmllc3Q6IDUgbW0uKSBUaiBFVAplbmRzdHJlYW1lbmRvYmoKNSAwIG9iajw8L1R5cGUvRm9udC9TdWJ0eXBlL1R5cGUxL0Jhc2VGb250L0hlbHZldGljYT4+ZW5kb2JqCnhyZWYKMCA2CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDUyIDAwMDAwIG4gCjAwMDAwMDAxMDEgMDAwMDAgbiAKMDAwMDAwMDIxMSAwMDAwMCBuIAowMDAwMDAwNDA1IDAwMDAwIG4gCnRyYWlsZXI8PC9TaXplIDYvUm9vdCAxIDAgUj4+CnN0YXJ0eHJlZgo0NjYKJSVFT0Y=';
const ZIP =
  'UEsDBBQAAAAIAAAAIVzLOF1wjQAAALgAAAAWAAAAcmFpbi9yYWluLWJ5LW1vbnRoLmNzdi2NsQqDMBRF9/ctd/BFDToKpYPQdugHSLShCiZKTFry902o2znnDtds1s9warGDMXipeAzfxc9DLtQrG5SLYC7ANV316E5ncEU35aYZsgWX1O1uWSErsEg9omzRUB+shmDUidaIGoK68A6Hh0z41LvXZtQOQkLSY/JbliZ9Md23z39jrvLXRU+nF032H1BLAQIUAxQAAAAIAAAAIVzLOF1wjQAAALgAAAAWAAAAAAAAAAAAAACAAQAAAAByYWluL3JhaW4tYnktbW9udGguY3N2UEsFBgAAAAABAAEARAAAAMEAAAAAAA==';

const CSV_FILE = madeOf('rain-by-month.csv', 'text/csv', RAIN);

export const SAMPLE_FILE: MadeFilesArtifact = { title: CSV_FILE.name, files: [CSV_FILE] };

export const SAMPLE_FILES: MadeFilesArtifact = {
  title: '3 files',
  files: [
    CSV_FILE,
    { name: 'rain-report.pdf', mimeType: 'application/pdf', size: 644, dataUrl: `data:application/pdf;base64,${PDF}` },
    { name: 'packed/rain.zip', mimeType: 'application/zip', size: 283, dataUrl: `data:application/zip;base64,${ZIP}` }
  ]
};

/** One file was over the limit: it is named with the reason, beside the one that is here. */
export const SAMPLE_FILES_LEFT_OUT: MadeFilesArtifact = {
  title: '2 files',
  files: [CSV_FILE, { name: 'every-station-since-1901.csv', mimeType: 'text/csv', size: 38_900_000, note: 'Too big to keep in the chat: the most is 4 MB a file.' }]
};

/** A script's page beside its data. */
export const samplePageFiles = (page: string): MadeFilesArtifact => ({ title: '2 files', files: [madeOf('index.html', 'text/html', page), CSV_FILE] });
