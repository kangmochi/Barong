/**
 * Binary magic-byte inspection for raster images (JPEG, PNG, WebP).
 * Ensures declared MIME types match actual file bytes and rejects SVG/HTML/GIF/fake headers.
 */

export type AllowedRasterMime = "image/jpeg" | "image/png" | "image/webp";

export function detectImageMagicMime(
  bytes: Uint8Array
): AllowedRasterMime | null {
  if (bytes.byteLength < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export function decodeBase64HeaderBytes(base64: string): Uint8Array | null {
  const prefix = base64.slice(0, 24);
  if (prefix.length < 16) return null;
  try {
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(prefix, "base64"));
    }
    const binary = atob(prefix);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}
