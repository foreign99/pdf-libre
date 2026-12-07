import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clampDimensions,
  computeInkCropBox,
  detectImageMagicKind,
  isSupportedImageFile,
  sanitizeImageFile,
  trimCanvasToPng,
  validateImageFileType,
} from '../src/media/image-sanitizer';

function makeRgba(width: number, height: number): Uint8ClampedArray {
  return new Uint8ClampedArray(width * height * 4);
}

function setPixelAlpha(
  rgba: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  alpha: number,
): void {
  rgba[(y * width + x) * 4 + 3] = alpha;
}

describe('image-sanitizer: file type validation', () => {
  it('accepts PNG and JPEG by MIME type and extension (including uppercase)', () => {
    const validCases: Array<{ file: { type: string; name: string }; expected: 'png' | 'jpeg' }> = [
      { file: { type: 'image/png', name: 'signature.png' }, expected: 'png' },
      { file: { type: 'image/jpeg', name: 'scan.jpg' }, expected: 'jpeg' },
      { file: { type: 'image/jpeg', name: 'scan.jpeg' }, expected: 'jpeg' },
      { file: { type: 'IMAGE/PNG', name: 'clipboard' }, expected: 'png' },
      { file: { type: '', name: 'PHOTO.PNG' }, expected: 'png' },
      { file: { type: '', name: 'PHOTO.JPG' }, expected: 'jpeg' },
      { file: { type: '', name: 'PHOTO.JPEG' }, expected: 'jpeg' },
    ];

    for (const { file, expected } of validCases) {
      expect(isSupportedImageFile(file)).toBe(true);
      expect(validateImageFileType(file)).toBe(expected);
    }
  });

  it('rejects SVG by MIME type, extension, or spoofed combinations', () => {
    const svgCases = [
      { type: 'image/svg+xml', name: 'vector.svg' },
      { type: 'image/svg+xml; charset=utf-8', name: 'vector-param.svg' },
      { type: '', name: 'VECTOR.SVG' },
      { type: '', name: 'vector.svgz' },
      { type: 'image/png', name: 'spoofed.svg' },
      { type: 'image/svg+xml', name: 'spoofed.png' },
      { type: 'image/svg+xml', name: 'spoofed.jpg' },
    ];

    for (const file of svgCases) {
      expect(isSupportedImageFile(file)).toBe(false);
      expect(() => validateImageFileType(file)).toThrow(/SVG/i);
    }
  });

  it('rejects PDF, WebP, GIF, and unknown formats', () => {
    const rejectedCases = [
      { type: 'application/pdf', name: 'document.pdf' },
      { type: '', name: 'DOCUMENT.PDF' },
      { type: 'image/webp', name: 'photo.webp' },
      { type: '', name: 'PHOTO.WEBP' },
      { type: 'image/gif', name: 'anim.gif' },
      { type: 'text/html', name: 'page.html' },
      { type: '', name: 'no-extension' },
    ];

    for (const file of rejectedCases) {
      expect(isSupportedImageFile(file)).toBe(false);
      expect(() => validateImageFileType(file)).toThrow(/Only PNG and JPEG/i);
    }
  });
});

describe('image-sanitizer: clampDimensions', () => {
  it('scales landscape images down proportionally to maxDim', () => {
    expect(clampDimensions(4800, 2400, 2400)).toEqual({ width: 2400, height: 1200 });
    expect(clampDimensions(1800, 900, 900)).toEqual({ width: 900, height: 450 });
  });

  it('scales portrait images down proportionally to maxDim', () => {
    expect(clampDimensions(1200, 3600, 900)).toEqual({ width: 300, height: 900 });
    expect(clampDimensions(1000, 4000, 2400)).toEqual({ width: 600, height: 2400 });
  });

  it('preserves dimensions already within maxDim', () => {
    expect(clampDimensions(800, 600, 2400)).toEqual({ width: 800, height: 600 });
    expect(clampDimensions(900, 900, 900)).toEqual({ width: 900, height: 900 });
  });

  it('clamps square images to maxDim x maxDim', () => {
    expect(clampDimensions(3000, 3000, 900)).toEqual({ width: 900, height: 900 });
  });

  it('guarantees >= 1x1 integer dimensions for extreme and edge sizes', () => {
    expect(clampDimensions(1, 1, 900)).toEqual({ width: 1, height: 1 });
    expect(clampDimensions(10000, 1, 900)).toEqual({ width: 900, height: 1 });
    expect(clampDimensions(1, 10000, 900)).toEqual({ width: 1, height: 900 });
    expect(clampDimensions(0, 0, 900)).toEqual({ width: 1, height: 1 });
    expect(clampDimensions(-50, Number.NaN, 900)).toEqual({ width: 1, height: 1 });
    expect(clampDimensions(100.4, 200.6, 500)).toEqual({ width: 100, height: 201 });
  });
});

describe('image-sanitizer: computeInkCropBox', () => {
  it('returns null for a completely transparent buffer', () => {
    const rgba = makeRgba(100, 50);
    expect(computeInkCropBox(rgba, 100, 50)).toBeNull();
  });

  it('returns null when all pixels are at or below alphaThreshold', () => {
    const rgba = makeRgba(40, 40);
    setPixelAlpha(rgba, 40, 10, 10, 10);
    setPixelAlpha(rgba, 40, 20, 20, 5);
    expect(computeInkCropBox(rgba, 40, 40)).toBeNull();

    setPixelAlpha(rgba, 40, 10, 10, 11);
    expect(computeInkCropBox(rgba, 40, 40, { padding: 0 })).toEqual({
      sx: 10,
      sy: 10,
      sw: 1,
      sh: 1,
    });
  });

  it('returns a symmetrical padded box around a single-pixel dot', () => {
    const rgba = makeRgba(100, 100);
    setPixelAlpha(rgba, 100, 50, 40, 255);

    expect(computeInkCropBox(rgba, 100, 100)).toEqual({
      sx: 38,
      sy: 28,
      sw: 25,
      sh: 25,
    });
    expect(computeInkCropBox(rgba, 100, 100, { padding: 0 })).toEqual({
      sx: 50,
      sy: 40,
      sw: 1,
      sh: 1,
    });
  });

  it('clamps corner- and edge-touching ink strictly within canvas bounds', () => {
    const topLeft = makeRgba(80, 60);
    setPixelAlpha(topLeft, 80, 0, 0, 200);
    const tlBox = computeInkCropBox(topLeft, 80, 60, { padding: 12 });
    expect(tlBox).toEqual({ sx: 0, sy: 0, sw: 13, sh: 13 });

    const bottomRight = makeRgba(80, 60);
    setPixelAlpha(bottomRight, 80, 79, 59, 200);
    const brBox = computeInkCropBox(bottomRight, 80, 60, { padding: 12 });
    expect(brBox).toEqual({ sx: 67, sy: 47, sw: 13, sh: 13 });
    expect(brBox!.sx + brBox!.sw).toBeLessThanOrEqual(80);
    expect(brBox!.sy + brBox!.sh).toBeLessThanOrEqual(60);

    // Canvas smaller than padding clamps cleanly to full canvas dimensions
    const tiny = makeRgba(10, 8);
    setPixelAlpha(tiny, 10, 5, 4, 255);
    expect(computeInkCropBox(tiny, 10, 8, { padding: 12 })).toEqual({
      sx: 0,
      sy: 0,
      sw: 10,
      sh: 8,
    });
  });

  it('computes a padded tight bounding box around a multi-pixel stroke rectangle', () => {
    const rgba = makeRgba(200, 100);
    for (let y = 20; y <= 35; y++) {
      for (let x = 30; x <= 70; x++) {
        setPixelAlpha(rgba, 200, x, y, 255);
      }
    }

    expect(computeInkCropBox(rgba, 200, 100, { padding: 5 })).toEqual({
      sx: 25,
      sy: 15,
      sw: 51,
      sh: 26,
    });
  });

  it('returns null for zero/negative dimensions or undersized buffers', () => {
    expect(computeInkCropBox(new Uint8ClampedArray(0), 0, 10)).toBeNull();
    expect(computeInkCropBox(new Uint8ClampedArray(4), 10, 10)).toBeNull();
  });
});

describe('image-sanitizer: resource lifecycle invariants', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('blocks SVG before decoding and always closes ImageBitmap and releases canvas', async () => {
    const createBitmapSpy = vi.fn();
    vi.stubGlobal('createImageBitmap', createBitmapSpy);

    const svgFile = new File(['<svg></svg>'], 'evil.svg', { type: 'image/svg+xml' });
    await expect(sanitizeImageFile(svgFile)).rejects.toThrow(/SVG/i);
    expect(createBitmapSpy).not.toHaveBeenCalled();

    // Verify bitmap.close() and canvas release run even when toBlob fails
    const closeSpy = vi.fn();
    createBitmapSpy.mockResolvedValue({ width: 1600, height: 800, close: closeSpy });

    const createdCanvases: Array<{ width: number; height: number }> = [];
    const fillRectSpy = vi.fn();
    const drawImageSpy = vi.fn();

    vi.stubGlobal('document', {
      createElement: () => {
        const fakeCanvas = {
          width: 0,
          height: 0,
          getContext: () => ({
            fillStyle: '',
            fillRect: fillRectSpy,
            drawImage: drawImageSpy,
          }),
          toBlob: (cb: (b: Blob | null) => void) => cb(null),
        };
        createdCanvases.push(fakeCanvas);
        return fakeCanvas;
      },
    });

    const jpgFile = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])], 'photo.jpg', {
      type: 'image/jpeg',
    });
    await expect(sanitizeImageFile(jpgFile, { maxDim: 800 })).rejects.toThrow(/encode/i);

    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(fillRectSpy).toHaveBeenCalledWith(0, 0, 800, 400);
    expect(createdCanvases).toHaveLength(1);
    expect(createdCanvases[0].width).toBe(0);
    expect(createdCanvases[0].height).toBe(0);
  });

  it('detectImageMagicKind recognizes PNG/JPEG headers and rejects spoofed formats', () => {
    expect(
      detectImageMagicKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe('png');
    expect(detectImageMagicKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(detectImageMagicKind(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0]))).toBeNull(); // WebP RIFF
    expect(detectImageMagicKind(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBeNull(); // GIF89a
    expect(detectImageMagicKind(new Uint8Array([0x42, 0x4d, 0x00, 0x00]))).toBeNull(); // BMP
    expect(detectImageMagicKind(new TextEncoder().encode('<svg xmlns='))).toBeNull();
    expect(detectImageMagicKind(new Uint8Array([0x89, 0x50, 0x4e]))).toBeNull(); // Truncated PNG
  });

  it('blocks spoofed WebP, GIF, BMP, and SVG bytes renamed to .png/.jpg before createImageBitmap', async () => {
    const createBitmapSpy = vi.fn();
    vi.stubGlobal('createImageBitmap', createBitmapSpy);

    const spoofedFiles = [
      new File([new TextEncoder().encode('RIFF\x00\x00\x00\x00WEBP')], 'spoofed-webp.png', {
        type: 'image/png',
      }),
      new File([new TextEncoder().encode('GIF89a\x01\x00')], 'spoofed-gif.jpg', {
        type: 'image/jpeg',
      }),
      new File([new Uint8Array([0x42, 0x4d, 0x36, 0x00, 0x00, 0x00, 0x00, 0x00])], 'spoofed-bmp.png', {
        type: 'image/png',
      }),
      new File([new TextEncoder().encode('<svg><script>alert(1)</script></svg>')], 'spoofed-svg.png', {
        type: '',
      }),
    ];

    for (const file of spoofedFiles) {
      await expect(sanitizeImageFile(file)).rejects.toThrow(/Only PNG and JPEG/i);
    }
    expect(createBitmapSpy).not.toHaveBeenCalled();
  });

  it('accepts valid PNG magic header and passes through to canvas sanitization', async () => {
    const closeSpy = vi.fn();
    const createBitmapSpy = vi.fn().mockResolvedValue({ width: 400, height: 200, close: closeSpy });
    vi.stubGlobal('createImageBitmap', createBitmapSpy);

    const encodedPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        fillStyle: '',
        fillRect: vi.fn(),
        drawImage: vi.fn(),
      }),
      toBlob: (cb: (b: Blob | null) => void) => cb(new Blob([encodedPng], { type: 'image/png' })),
    };
    vi.stubGlobal('document', { createElement: () => fakeCanvas });

    const pngFile = new File([encodedPng], 'sig.png', { type: 'image/png' });
    const result = await sanitizeImageFile(pngFile, { maxDim: 900, output: 'auto' });

    expect(createBitmapSpy).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(fakeCanvas.width).toBe(0);
    expect(fakeCanvas.height).toBe(0);
    expect(result.kind).toBe('png');
    expect(result.width).toBe(400);
    expect(result.height).toBe(200);
    expect(Array.from(result.bytes)).toEqual(Array.from(encodedPng));
  });

  it('trimCanvasToPng returns null for blank canvas without allocating temp canvas', async () => {
    const createElementSpy = vi.fn();
    vi.stubGlobal('document', { createElement: createElementSpy });

    const blankCanvas = {
      width: 50,
      height: 50,
      getContext: () => ({
        getImageData: () => ({ data: makeRgba(50, 50) }),
      }),
    } as unknown as HTMLCanvasElement;

    await expect(trimCanvasToPng(blankCanvas)).resolves.toBeNull();
    expect(createElementSpy).not.toHaveBeenCalled();
  });
});
