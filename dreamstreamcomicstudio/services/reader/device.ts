// How much a file may ask of this device.
import { READ_CAPS, READ_CAPS_SMALL, type ReadCaps } from '../../packages/platform-read/src/caps';

/** A phone, or a computer with the memory of one. */
export const isSmallDevice = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (memory !== undefined && memory <= 2) return true;
  const side = typeof screen === 'undefined' ? 0 : Math.min(screen.width, screen.height);
  return side > 0 && side < 600 && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
};

export const readerCaps = (): Readonly<ReadCaps> => (isSmallDevice() ? READ_CAPS_SMALL : READ_CAPS);
