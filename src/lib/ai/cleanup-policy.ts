/**
 * BARONG — Pure Upload Cleanup Scheduling & Dead-Letter Policy (RC-06)
 *
 * Used directly by `convex/rooms.ts` (`cleanupExpiredUploads`) and verified by
 * `scripts/security-check.ts` to guarantee persistent delete failures never
 * head-of-line block newer expired rows behind them.
 */

export const CLEANUP_RETRY_BACKOFF_MS = 50 * 60 * 1000;
export const CLEANUP_MAX_RETRIES = 5;

export type CleanupState = "active" | "dead_letter";

export interface CleanupFailurePatch {
  retryCount: number;
  lastCleanupAttemptAt: number;
  cleanupState: CleanupState;
  nextCleanupAt: number;
  lastCleanupError: string;
}

/**
 * Compute the next state after a `storage.delete` failure:
 * - If `retryCount + 1 >= CLEANUP_MAX_RETRIES`: permanently move row to
 *   `dead_letter` so it exits the `active` index partition immediately.
 * - Otherwise: advance `nextCleanupAt` to `now + CLEANUP_RETRY_BACKOFF_MS`
 *   so it moves behind `now` in `by_cleanup_queue` and never blocks row #201+.
 */
export function computeCleanupFailureTransition(
  currentRetryCount: number | undefined,
  now: number,
  error: unknown
): CleanupFailurePatch {
  const nextRetryCount = (currentRetryCount ?? 0) + 1;
  const isDeadLetter = nextRetryCount >= CLEANUP_MAX_RETRIES;
  const rawMessage = error instanceof Error ? error.message : String(error);
  return {
    retryCount: nextRetryCount,
    lastCleanupAttemptAt: now,
    cleanupState: isDeadLetter ? "dead_letter" : "active",
    nextCleanupAt: isDeadLetter ? now : now + CLEANUP_RETRY_BACKOFF_MS,
    lastCleanupError: rawMessage.slice(0, 300),
  };
}

/**
 * Compute the initial queue placement when migrating a legacy `uploadSessions`
 * row that predates `cleanupState` / `nextCleanupAt`.
 */
export function computeLegacyCleanupPlacement(
  row: {
    retryCount?: number;
    lastCleanupAttemptAt?: number;
    expiresAt: number;
  },
  now: number
): { cleanupState: CleanupState; nextCleanupAt: number } {
  if ((row.retryCount ?? 0) >= CLEANUP_MAX_RETRIES) {
    return { cleanupState: "dead_letter", nextCleanupAt: now };
  }
  const nextCleanupAt = row.lastCleanupAttemptAt
    ? row.lastCleanupAttemptAt + CLEANUP_RETRY_BACKOFF_MS
    : row.expiresAt;
  return { cleanupState: "active", nextCleanupAt };
}
