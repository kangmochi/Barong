/**
 * Hard-bounded ReadableStream reader for HTTP uploads.
 * Used directly by `convex/http.ts` (`POST /upload-room`) and verified by
 * `scripts/security-check.ts` for chunked payloads without `Content-Length`.
 */

export type StreamReadResult =
  | { ok: true; bytes: Uint8Array<ArrayBuffer> }
  | { ok: false; status: number; error: string };

export async function readStreamWithLimit(
  body: ReadableStream<Uint8Array> | null,
  declaredContentLength: string | null,
  maxBytes: number
): Promise<StreamReadResult> {
  if (declaredContentLength !== null) {
    const declared = Number.parseInt(declaredContentLength, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Payload exceeds maximum allowed size (${maxBytes} bytes).`,
      };
    }
  }

  if (!body) {
    return {
      ok: false,
      status: 400,
      error: "Request body is empty.",
    };
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return {
          ok: false,
          status: 413,
          error: `Payload exceeds maximum allowed size (${maxBytes} bytes).`,
        };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: combined };
}
