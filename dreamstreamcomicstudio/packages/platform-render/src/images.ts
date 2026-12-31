/**
 * Images for the renderers: `data:` images we already hold, never a path or a URL (plan §9). A host asset id is
 * turned into a `data:` image by the host's own resolver (its own storage, its own auth); the renderer only ever sees
 * bytes. Every `data:` image is checked by the contract's own `s.assetRef()` rule (PNG, JPEG or WebP, magic bytes
 * match the MIME type, at most 5 MB decoded) before a byte of it is used.
 *
 * Pure: base64, the magic-byte sniff and the size readers are our own (imageSize.ts), so nothing depends on `atob`,
 * `Buffer` or a DOM.
 */
import type { AssetRef } from '../../platform-core/src/contract/schema.js';
import { SCHEMA_LIMITS } from '../../platform-core/src/contract/schema.js';
import { check, s } from '../../platform-core/src/schema/index.js';
import { RenderError } from './errors.js';
import type { ImageMime } from './imageSize.js';
import { decodeBase64, encodeBase64, imageSize, sniffImage } from './imageSize.js';

export { decodeBase64, encodeBase64, imageSize, sniffImage } from './imageSize.js';
export type { ImageMime } from './imageSize.js';

/**
 * The host's lookup for `{kind: 'asset', id}` refs: the image as a `data:` URI from the host's own storage, or
 * `null` when it has none. The renderer validates whatever comes back exactly like an inline `data:` image.
 */
export type AssetResolver = (id: string) => string | null | undefined | Promise<string | null | undefined>;

/**
 * Re-encodes an image the output format cannot carry (WebP, in DOCX and PPTX) as PNG or JPEG. In the browser,
 * services/platformExport.ts passes a canvas-based one; without one, a WebP image is refused as `unsupported`.
 */
export type ImageTranscoder = (image: { bytes: Uint8Array; mime: ImageMime }) => Promise<{ bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' }>;

export interface ImageOptions {
  resolveAsset?: AssetResolver;
  transcode?: ImageTranscoder;
}

export interface PreparedImage {
  mime: 'image/png' | 'image/jpeg';
  bytes: Uint8Array;
  /** `data:<mime>;base64,…` of `bytes`. */
  dataUri: string;
  /** Pixel size read from the file header; absent when the header could not be read. */
  width?: number;
  height?: number;
}

/**
 * A re-encoded image may be bigger than the WebP it came from (PNG is lossless): up to 4 × the 5 MB input cap, so a
 * transcoder cannot balloon a file without bound.
 */
export const TRANSCODED_MAX_BYTES = 4 * SCHEMA_LIMITS.assetDataMaxBytes;

/**
 * The most a WebP image may declare before it is decoded for transcoding (plan §9's normalize limits): 12,000 px on a
 * side and 50 megapixels. A few kilobytes of WebP can declare 16,383 × 16,383 px, about 1 GiB of pixels on a canvas,
 * which would crash a phone's tab long before any byte cap applied.
 */
export const IMAGE_MAX_SIDE = 12000;
export const IMAGE_MAX_PIXELS = 50000000;

// ── Preparing one image ─────────────────────────────────────────────────────────────────────────────────────────

const DATA_REF = s.assetRef();

/** Checks a `data:` URI with the contract's rule and decodes it, or throws `RenderError`. */
export const readDataImage = (dataUri: unknown, where: string): { mime: ImageMime; bytes: Uint8Array } => {
  if (typeof dataUri !== 'string' || dataUri.lastIndexOf('data:', 0) !== 0) {
    throw new RenderError('blocked', `${where}: only data: images we already hold are used; paths and URLs are never read`);
  }
  const r = check(DATA_REF, { kind: 'data', dataUri });
  if (r.ok === false) {
    const codes = r.errors.map((e) => e.code);
    if (codes.indexOf('asset-too-large') !== -1) {
      throw new RenderError('too-large', `${where}: the image is over ${SCHEMA_LIMITS.assetDataMaxBytes / 1000000} MB`);
    }
    if (!/^data:image\/(png|jpeg|webp);base64,/.test(dataUri)) {
      throw new RenderError('blocked', `${where}: only PNG, JPEG or WebP data: images are used`);
    }
    throw new RenderError('invalid', `${where}: the image is not a valid PNG, JPEG or WebP data: image`);
  }
  const comma = dataUri.indexOf(',');
  const bytes = decodeBase64(dataUri.slice(comma + 1));
  const mime = bytes ? sniffImage(bytes) : null;
  if (!bytes || !mime) throw new RenderError('invalid', `${where}: the image is not a valid PNG, JPEG or WebP data: image`);
  return { mime, bytes };
};

/** One render's image pipeline: resolve, check, transcode, measure; each distinct source is prepared once. */
export const imagePreparer = (opts: ImageOptions): ((ref: AssetRef, where: string) => Promise<PreparedImage>) => {
  const cache = new Map<string, Promise<PreparedImage>>();
  const prepare = async (ref: AssetRef, where: string): Promise<PreparedImage> => {
    let dataUri: unknown;
    if (ref && ref.kind === 'data') dataUri = ref.dataUri;
    else if (ref && ref.kind === 'asset') {
      if (!opts.resolveAsset) throw new RenderError('asset-missing', `${where}: the image ${ref.id} is stored by the app, and no lookup was given`);
      const found = await opts.resolveAsset(ref.id);
      if (found === null || found === undefined) throw new RenderError('asset-missing', `${where}: the image ${ref.id} could not be found`);
      dataUri = found;
    } else throw new RenderError('invalid', `${where}: an image needs a data: image or an asset id`);
    let { mime, bytes } = readDataImage(dataUri, where);
    if (mime === 'image/webp') {
      if (!opts.transcode) throw new RenderError('unsupported', `${where}: WebP images need converting to PNG or JPEG first`);
      // Measure from the header before anything decodes it: refuse what would not fit in memory.
      const declared = imageSize(bytes, mime);
      if (!declared) throw new RenderError('unsupported', `${where}: the WebP image's size could not be read, so it is not converted`);
      if (declared.width > IMAGE_MAX_SIDE || declared.height > IMAGE_MAX_SIDE || declared.width * declared.height > IMAGE_MAX_PIXELS) {
        throw new RenderError(
          'too-large',
          `${where}: the image is ${declared.width.toLocaleString('en-US')} × ${declared.height.toLocaleString('en-US')} px, over the ${IMAGE_MAX_SIDE.toLocaleString('en-US')} px a side or ${IMAGE_MAX_PIXELS / 1000000} megapixels that can be converted`,
        );
      }
      const out = await opts.transcode({ bytes, mime });
      const real = out && out.bytes instanceof Uint8Array ? sniffImage(out.bytes) : null;
      if (!real || real === 'image/webp' || real !== out.mime) throw new RenderError('unsupported', `${where}: the WebP image could not be converted`);
      if (out.bytes.length > TRANSCODED_MAX_BYTES) throw new RenderError('too-large', `${where}: the converted image is over ${TRANSCODED_MAX_BYTES / 1000000} MB`);
      mime = real;
      bytes = out.bytes;
    }
    const size = imageSize(bytes, mime);
    const prepared: PreparedImage = { mime: mime as 'image/png' | 'image/jpeg', bytes, dataUri: `data:${mime};base64,${encodeBase64(bytes)}` };
    if (size) {
      prepared.width = size.width;
      prepared.height = size.height;
    }
    return prepared;
  };
  return (ref, where) => {
    const key = ref && ref.kind === 'asset' ? `a:${ref.id}` : ref && ref.kind === 'data' && typeof ref.dataUri === 'string' ? `d:${ref.dataUri}` : '';
    if (!key) return prepare(ref, where);
    let hit = cache.get(key);
    if (!hit) {
      hit = prepare(ref, where);
      cache.set(key, hit);
    }
    return hit;
  };
};
