/**
 * A shop's logo as `api.create_attachment` records it (contracts M0): a
 * picture the receipt can print, at a path in the shop's own folder, by
 * its SHA-256, so the same picture is the same file.
 */

/** The pictures a logo may be, and the extension of each in its path. */
export const LOGO_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const;

export type LogoType = keyof typeof LOGO_TYPES;

/** A logo, at most: a receipt prints it small (the database takes up to 10 MB of any file). */
export const LOGO_MAX_BYTES = 1024 * 1024;

export function isLogoType(type: string): type is LogoType {
  return Object.hasOwn(LOGO_TYPES, type);
}

/** What is wrong with a picture for a logo, or null. */
export function logoProblem(file: { type: string; size: number }): 'type' | 'size' | null {
  if (!isLogoType(file.type)) return 'type';
  if (file.size > LOGO_MAX_BYTES || file.size === 0) return 'size';
  return null;
}

/** The SHA-256 of the file's bytes, in lower-case hex, as `create_attachment` takes it. */
export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Where the logo is kept: `<shop_id>/logo/<sha256>.<ext>`, the shape
 * `create_attachment` accepts (segments of Latin letters, digits, `.`, `_`
 * and `-`, starting with a letter or a digit).
 */
export function logoPath(shopId: string, sha256: string, type: LogoType): string {
  return `${shopId}/logo/${sha256}.${LOGO_TYPES[type]}`;
}

/** The file as a data URL, for an <img>: nothing to revoke, whatever unmounts first. */
export function dataUrlOf(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const unread = () => reader.error ?? new Error('PIXA: the picture could not be read.');
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(unread()));
    reader.onerror = () => reject(unread());
    reader.readAsDataURL(file);
  });
}
