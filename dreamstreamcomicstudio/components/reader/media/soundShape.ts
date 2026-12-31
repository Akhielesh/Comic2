// The shape of a sound: how loud each short stretch of it is, for the drawing one can press to go there. Worked out once,
// at a low rate, and only for a recording short enough that a device can hold it unpacked for a moment.
import { isSmallDevice } from '../../../services/reader/device';

const MOST_SECONDS = 20 * 60;
const MOST_BYTES = 40 * 1024 * 1024;
const RATE = 8_000;

/** `bars` numbers from 0 to 1, or null when it is too long or cannot be worked out. */
export const soundShape = async (blob: Blob, seconds: number, bars: number, signal: AbortSignal): Promise<Float32Array | null> => {
  if (!seconds || seconds > MOST_SECONDS || blob.size > MOST_BYTES || isSmallDevice() || typeof OfflineAudioContext === 'undefined') return null;
  try {
    const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
    if (signal.aborted) return null;
    const heard = sound.getChannelData(0);
    const out = new Float32Array(bars);
    const each = heard.length / bars;
    let loudest = 0;
    for (let i = 0; i < bars; i += 1) {
      const [from, to] = [Math.floor(i * each), Math.floor((i + 1) * each)];
      let sum = 0;
      for (let k = from; k < to; k += 1) sum += heard[k] * heard[k];
      out[i] = Math.sqrt(sum / Math.max(1, to - from));
      loudest = Math.max(loudest, out[i]);
    }
    if (!loudest) return null;
    return out.map((v) => v / loudest);
  } catch {
    return null;
  }
};
