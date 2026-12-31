// The picture of the airline's own pass, kept in this browser only: cut to its code where the browser can find one, never
// uploaded, gone with a sign-out or a press.
import { deviceStore } from '../../../../services/library/deviceStore';
import { libraryOwner } from '../../../../services/library/owner';

export interface KeptPass {
  picture: Blob;
  /** The text of the airline's code, where the browser could read it. It stays in memory. */
  code?: string;
}
const LONGEST = 1600;

interface Found {
  rawValue: string;
  boundingBox: { x: number; y: number; width: number; height: number };
}
type Detector = new (o: { formats: string[] }) => { detect(from: ImageBitmapSource): Promise<Found[]> };

const findCode = async (from: ImageBitmap): Promise<Found | null> => {
  const Reader = (globalThis as { BarcodeDetector?: Detector }).BarcodeDetector;
  if (!Reader) return null;
  try {
    const found = await new Reader({ formats: ['aztec', 'pdf417', 'qr_code', 'data_matrix'] }).detect(from);
    return found.find((f) => /^M[1-9]/.test(f.rawValue)) ?? found[0] ?? null;
  } catch {
    return null;
  }
};

/** A picture as it is shown at the gate: the code with white around it, or the whole picture. */
export const preparePass = async (file: Blob): Promise<KeptPass> => {
  const image = await createImageBitmap(file);
  const found = await findCode(image);
  const edge = found ? Math.round(Math.max(found.boundingBox.width, found.boundingBox.height) * 0.08) : 0;
  const x = found ? Math.max(0, found.boundingBox.x - edge) : 0;
  const y = found ? Math.max(0, found.boundingBox.y - edge) : 0;
  const width = found ? Math.min(image.width - x, found.boundingBox.width + 2 * edge) : image.width;
  const height = found ? Math.min(image.height - y, found.boundingBox.height + 2 * edge) : image.height;
  const scale = Math.min(1, LONGEST / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, x, y, width, height, 0, 0, canvas.width, canvas.height);
  image.close();
  const picture = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!picture) throw new Error('no picture');
  return { picture, ...(found?.rawValue ? { code: found.rawValue } : {}) };
};

const idOf = (key: string): string => `boarding-pass:${key}`;
export const loadPass = async (key: string): Promise<Blob | null> => (await deviceStore.file(libraryOwner(), idOf(key)))?.blob ?? null;
export const savePass = (key: string, picture: Blob): Promise<void> => deviceStore.putFile(libraryOwner(), idOf(key), { blob: picture, compression: 'none' }, true);
export const dropPass = (key: string): Promise<void> => deviceStore.dropFile(libraryOwner(), idOf(key));
