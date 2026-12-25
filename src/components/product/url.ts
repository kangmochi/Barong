/**
 * URL sanitizer for external store links (Firecrawl / Anchor Browser sourced).
 *
 * Security rule (see docs/HANDOFF_MISTRAL.md §3): only `https://` URLs may be
 * rendered as links. Anything else (http, javascript:, data:, protocol-relative
 * //evil.com, malformed) is rejected and the UI renders a disabled state
 * instead. All external anchors must also use target="_blank" with
 * rel="noopener noreferrer" — see `externalLinkProps`.
 */

export function sanitizeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.toLowerCase().startsWith("https://")) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export const externalLinkProps = {
  target: "_blank",
  rel: "noopener noreferrer",
} as const;

/**
 * Sanitizer for image URLs rendered in <img src> (product photos, room photos,
 * verification screenshots). Allowed: local "/..." assets, raster data-URLs
 * (upload previews), and https:// URLs with a dotted hostname. Everything else
 * (javascript:, data:text/html, data:image/svg+xml, http:, protocol-relative)
 * is rejected — <img> does not execute scripts, but this keeps the surface
 * minimal and blocks SVG/script smuggling through data: URLs.
 */
export function sanitizeImageUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  // Local static raster asset only — reject `//host`, `/\host`, and `.svg` paths.
  if (
    trimmed.startsWith("/") &&
    !trimmed.startsWith("//") &&
    !trimmed.startsWith("/\\")
  ) {
    const pathPart = trimmed.split(/[?#]/, 1)[0];
    if (/\.svg(\/|$)/i.test(pathPart)) return null;
    return trimmed;
  }
  if (/^data:image\/(png|jpe?g|webp|gif|avif);base64,/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.toLowerCase().startsWith("https://")) {
    try {
      const url = new URL(trimmed);
      if (
        url.protocol === "https:" &&
        url.hostname.includes(".") &&
        !/\.svg(\/|$)/i.test(url.pathname)
      ) {
        return url.toString();
      }
    } catch {
      return null;
    }
  }
  return null;
}
