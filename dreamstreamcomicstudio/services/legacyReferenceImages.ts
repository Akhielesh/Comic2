// Legacy editor files are decoded and prepared before uploading a storage object or paying for layout analysis.
import { prepareImageFile } from '../components/comicstudio/refs/downscale';
import { withoutHiddenData } from './photoPrivacy';

export async function readLegacyReference(file: File): Promise<string> {
  // A small photo comes back as it was picked: its hidden data stays on this device.
  const blob = await withoutHiddenData((await prepareImageFile(file)).blob);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(blob);
  });
}
