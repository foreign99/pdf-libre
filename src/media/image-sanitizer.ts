export type SanitizedImageKind = 'png' | 'jpeg';

export type ImageFileLike = Pick<File, 'type' | 'name'>;

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface InkCropBox {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface InkCropOptions {
  alphaThreshold?: number;
  padding?: number;
}

export interface SanitizeImageOptions {
  maxDim?: number;
  output?: 'auto' | SanitizedImageKind;
  jpegQuality?: number;
  opaqueWhiteForJpeg?: boolean;
}

export interface SanitizedImage {
  bytes: Uint8Array;
  kind: SanitizedImageKind;
  width: number;
  height: number;
}

export interface TrimmedPngResult {
  bytes: Uint8Array;
  width: number;
  height: number;
}

export const DEFAULT_MAX_IMAGE_DIM = 2400;
const DEFAULT_JPEG_QUALITY = 0.9;
const DEFAULT_ALPHA_THRESHOLD = 10;
const DEFAULT_INK_PADDING = 12;

const PNG_EXT_RE = /\.png$/i;
const JPEG_EXT_RE = /\.jpe?g$/i;
const SVG_EXT_RE = /\.svgz?$/i;

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const JPEG_MAGIC = [0xff, 0xd8, 0xff] as const;

export function detectImageMagicKind(bytes: Uint8Array): SanitizedImageKind | null {
  if (bytes.length >= PNG_MAGIC.length && PNG_MAGIC.every((b, i) => bytes[i] === b)) {
    return 'png';
  }
  if (bytes.length >= JPEG_MAGIC.length && JPEG_MAGIC.every((b, i) => bytes[i] === b)) {
    return 'jpeg';
  }
  return null;
}

function normalizeMime(type: string): string {
  return type.split(';', 1)[0].trim().toLowerCase();
}

function isSvgFile(file: ImageFileLike): boolean {
  const mime = normalizeMime(file.type);
  return mime === 'image/svg+xml' || SVG_EXT_RE.test(file.name.trim());
}

function detectImageKind(file: ImageFileLike): SanitizedImageKind | null {
  if (isSvgFile(file)) return null;

  const mime = normalizeMime(file.type);
  if (mime === 'image/png') return 'png';
  if (mime === 'image/jpeg') return 'jpeg';
  if (mime !== '') return null;

  const name = file.name.trim();
  if (PNG_EXT_RE.test(name)) return 'png';
  if (JPEG_EXT_RE.test(name)) return 'jpeg';
  return null;
}

export function isSupportedImageFile(file: ImageFileLike): boolean {
  return detectImageKind(file) !== null;
}

export function validateImageFileType(file: ImageFileLike): SanitizedImageKind {
  if (isSvgFile(file)) {
    throw new Error('SVG images are blocked for security. Only PNG and JPEG images are accepted.');
  }
  const kind = detectImageKind(file);
  if (!kind) {
    throw new Error('Only PNG and JPEG images are accepted (SVG is blocked for security).');
  }
  return kind;
}

export function clampDimensions(
  width: number,
  height: number,
  maxDim: number,
): ImageDimensions {
  const safeW = Number.isFinite(width) && width > 0 ? width : 1;
  const safeH = Number.isFinite(height) && height > 0 ? height : 1;
  const safeMax = Number.isFinite(maxDim) && maxDim >= 1 ? Math.floor(maxDim) : 1;

  const longest = Math.max(safeW, safeH);
  const scale = longest > safeMax ? safeMax / longest : 1;
  return {
    width: Math.min(safeMax, Math.max(1, Math.round(safeW * scale))),
    height: Math.min(safeMax, Math.max(1, Math.round(safeH * scale))),
  };
}

export function computeInkCropBox(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options?: InkCropOptions,
): InkCropBox | null {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return null;
  }

  const alphaThreshold = options?.alphaThreshold ?? DEFAULT_ALPHA_THRESHOLD;
  const padding = Math.max(0, Math.floor(options?.padding ?? DEFAULT_INK_PADDING));

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (rgba[rowOffset + x * 4 + 3] > alphaThreshold) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < 0) return null;

  const sx = Math.max(0, minX - padding);
  const sy = Math.max(0, minY - padding);
  const ex = Math.min(width, maxX + 1 + padding);
  const ey = Math.min(height, maxY + 1 + padding);

  return {
    sx,
    sy,
    sw: ex - sx,
    sh: ey - sy,
  };
}

export function canvasToBytes(
  canvas: HTMLCanvasElement,
  mime: 'image/png' | 'image/jpeg',
  quality?: number,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode canvas image.'));
          return;
        }
        void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
      },
      mime,
      quality,
    );
  });
}

function releaseCanvas(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Re-encodes untrusted PNG/JPEG via an offscreen canvas to clamp size and strip
 * EXIF/camera metadata. SVG and unsupported formats are explicitly rejected.
 */
export async function sanitizeImageFile(
  file: File,
  options?: SanitizeImageOptions,
): Promise<SanitizedImage> {
  validateImageFileType(file);
  const headerBytes = new Uint8Array(await file.slice(0, PNG_MAGIC.length).arrayBuffer());
  const magicKind = detectImageMagicKind(headerBytes);
  if (!magicKind) {
    throw new Error(
      'Invalid image header. Only PNG and JPEG images are accepted (SVG is blocked for security).',
    );
  }

  const maxDim = options?.maxDim ?? DEFAULT_MAX_IMAGE_DIM;
  const output = options?.output ?? 'auto';
  const kind: SanitizedImageKind = output === 'auto' ? magicKind : output;
  const jpegQuality = options?.jpegQuality ?? DEFAULT_JPEG_QUALITY;
  const opaqueWhiteForJpeg = options?.opaqueWhiteForJpeg ?? true;

  const bitmap = await createImageBitmap(file);
  let canvas: HTMLCanvasElement | null = null;
  try {
    const { width, height } = clampDimensions(bitmap.width, bitmap.height, maxDim);
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    if (kind === 'jpeg' && opaqueWhiteForJpeg) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(bitmap, 0, 0, width, height);

    const mime = kind === 'png' ? 'image/png' : 'image/jpeg';
    const bytes = await canvasToBytes(canvas, mime, kind === 'jpeg' ? jpegQuality : undefined);
    return { bytes, kind, width, height };
  } finally {
    bitmap.close();
    releaseCanvas(canvas);
  }
}

export async function trimCanvasToPng(
  canvas: HTMLCanvasElement,
  options?: InkCropOptions,
): Promise<TrimmedPngResult | null> {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const { width, height } = canvas;
  if (width <= 0 || height <= 0) return null;

  const rgba = ctx.getImageData(0, 0, width, height).data;
  const box = computeInkCropBox(rgba, width, height, options);
  if (!box) return null;

  const trimmed = document.createElement('canvas');
  trimmed.width = box.sw;
  trimmed.height = box.sh;
  try {
    const trimmedCtx = trimmed.getContext('2d');
    if (!trimmedCtx) throw new Error('Canvas 2D context unavailable.');
    trimmedCtx.drawImage(canvas, box.sx, box.sy, box.sw, box.sh, 0, 0, box.sw, box.sh);
    const bytes = await canvasToBytes(trimmed, 'image/png');
    return { bytes, width: box.sw, height: box.sh };
  } finally {
    releaseCanvas(trimmed);
  }
}
