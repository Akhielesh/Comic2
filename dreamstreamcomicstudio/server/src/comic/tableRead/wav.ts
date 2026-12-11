// Table read audio (TR-1): the voice provider answers raw 16-bit PCM (or a WAV); one WAV file per line is stored. Pure.
// WAV and not a compressed format: no pure-JS encoder is installed and the backend adds no dependency for this
// (docs/features/table-read.md § Audio).

/** The provider's PCM: 24 kHz, mono, 16-bit little-endian unless its mime type says another rate. */
export const PCM_RATE_DEFAULT = 24_000;

/** A RIFF/WAVE header around 16-bit PCM. */
export const pcmToWav = (pcm: Buffer, sampleRate = PCM_RATE_DEFAULT, channels = 1): Buffer => {
  const bits = 16;
  const blockAlign = (channels * bits) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bits, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
};

/** How long a WAV plays (ms), from its fmt and data chunks; null when it is not a WAV we can read. */
export const wavDurationMs = (wav: Buffer): number | null => {
  if (wav.length < 12 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') return null;
  let byteRate = 0;
  let at = 12;
  while (at + 8 <= wav.length) {
    const id = wav.toString('ascii', at, at + 4);
    const size = wav.readUInt32LE(at + 4);
    if (id === 'fmt ' && at + 16 <= wav.length) byteRate = wav.readUInt32LE(at + 16);
    if (id === 'data') {
      if (!byteRate) return null;
      const bytes = Math.min(size, wav.length - at - 8);
      return Math.round((bytes / byteRate) * 1000);
    }
    at += 8 + size + (size % 2);
  }
  return null;
};

/** The sample rate a PCM mime type names ("audio/L16;codec=pcm;rate=24000"), else the default. */
export const pcmRateOf = (mime: string | undefined): number => {
  const m = /rate=(\d{4,6})/i.exec(mime || '');
  const rate = m ? Number(m[1]) : PCM_RATE_DEFAULT;
  return rate >= 8000 && rate <= 96_000 ? rate : PCM_RATE_DEFAULT;
};

/** The provider's answer as a WAV to store, with its length; null when it holds no sound. */
export const toWav = (data: Buffer, mime: string | undefined): { wav: Buffer; ms: number } | null => {
  if (!data.length) return null;
  const asWav = wavDurationMs(data);
  if (asWav !== null) return asWav > 0 ? { wav: data, ms: asWav } : null;
  const rate = pcmRateOf(mime);
  const pcm = data.length % 2 ? data.subarray(0, data.length - 1) : data;
  if (!pcm.length) return null;
  const ms = Math.round((pcm.length / 2 / rate) * 1000);
  return ms > 0 ? { wav: pcmToWav(pcm, rate), ms } : null;
};

/** A tenth of a second of silence (the storage check before a recording's first paid call). */
export const silentWav = (): Buffer => pcmToWav(Buffer.alloc(PCM_RATE_DEFAULT / 5), PCM_RATE_DEFAULT);
