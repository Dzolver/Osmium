import { fitWithin, IMAGE_COMPRESSION, MAX_IMAGE_BYTES, sniffImageType } from '../../shared/images';

export interface PreparedImage {
  bytes: Uint8Array;
  ext: string;
  originalBytes: number;
}

/**
 * Prepare an image for the vault with the balanced policy: WebP, longest side ≤ 2560 px,
 * quality 0.82. GIFs (may be animated) and SVGs are kept as they are. If re-encoding would make
 * a file bigger (an already well-compressed small JPEG/WebP), the original is kept.
 */
export async function prepareImage(blob: Blob): Promise<PreparedImage> {
  if (blob.size > MAX_IMAGE_BYTES) throw new Error('Image is larger than 40 MB.');
  const original = new Uint8Array(await blob.arrayBuffer());
  const type = sniffImageType(original);
  if (!type) throw new Error('That file is not a supported image.');
  if (type === '.gif' || type === '.svg') return { bytes: original, ext: type, originalBytes: original.length };

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    return { bytes: original, ext: type, originalBytes: original.length };
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height, IMAGE_COMPRESSION.maxDimension);
  const resized = width !== bitmap.width || height !== bitmap.height;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    return { bytes: original, ext: type, originalBytes: original.length };
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const out = await canvas.convertToBlob({ type: IMAGE_COMPRESSION.mime, quality: IMAGE_COMPRESSION.quality });
  const webp = new Uint8Array(await out.arrayBuffer());
  if (!resized && webp.length >= original.length && type !== '.bmp') {
    return { bytes: original, ext: type, originalBytes: original.length };
  }
  return { bytes: webp, ext: IMAGE_COMPRESSION.ext, originalBytes: original.length };
}
