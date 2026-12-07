/**
 * Reads barcodes from the camera's video (plan 2.5, «مسح»): the browser's
 * own BarcodeDetector where it reads the codes PIXA needs (Chrome on
 * Android and macOS), else the `barcode-detector` ponyfill on ZXing's
 * WebAssembly (iOS Safari, Firefox, desktop Chrome elsewhere). Both are
 * loaded only here, the first time the camera opens.
 *
 * The WebAssembly is PIXA's own asset under /v2/assets, not the CDN the
 * package loads it from by default: nothing third-party, and it is cached
 * for offline use once fetched (the service worker, vite.config.ts).
 */

/**
 * IMEI labels on boxes are Code 128 (sometimes Code 39); products carry
 * EAN-13, EAN-8 or UPC. No QR: nothing PIXA looks up is in one.
 */
export const BARCODE_FORMATS = ['code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'upc_e'] as const;

export interface BarcodeReader {
  /** The first code in the frame, or null. */
  read(source: HTMLVideoElement): Promise<string | null>;
}

interface Detector {
  detect(source: HTMLVideoElement): Promise<readonly { rawValue: string }[]>;
}

interface NativeDetectorClass {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
}

/** The browser's BarcodeDetector, if it reads Code 128 and EAN-13. Not in TypeScript's DOM types yet. */
async function nativeDetector(): Promise<Detector | null> {
  const Native = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (Native === undefined) return null;
  try {
    const supported = await Native.getSupportedFormats();
    if (!supported.includes('code_128') || !supported.includes('ean_13')) return null;
    return new Native({ formats: BARCODE_FORMATS.filter((format) => supported.includes(format)) });
  } catch {
    return null;
  }
}

async function ponyfillDetector(): Promise<Detector> {
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  // Loads the WebAssembly now, so a failure (offline on the first use) shows at once.
  await prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    fireImmediately: true,
  });
  return new BarcodeDetector({ formats: [...BARCODE_FORMATS] });
}

/** A reader, native or ponyfilled. Rejects when the ponyfill cannot load. */
export async function createBarcodeReader(): Promise<BarcodeReader> {
  const detector = (await nativeDetector()) ?? (await ponyfillDetector());
  return {
    async read(source) {
      const found = await detector.detect(source);
      return found[0]?.rawValue ?? null;
    },
  };
}
