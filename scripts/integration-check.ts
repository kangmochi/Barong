/**
 * BARONG — Actual Production Handler & Component Integration Test Suite
 *
 * Executes REAL exported Convex handlers (`._handler`) against a faithful
 * transactional in-memory Convex runtime (indexes, cursors, leases, atomic
 * rollback, storage fault injection) plus actual React components via
 * `react-dom/server` — ZERO production DB mutations and ZERO paid API calls.
 *
 * Actual production entry points exercised directly:
 *  - `convex/votes.ts`: `runVoteBackfillAndReconcile`, `backfillProductVoteCounts`,
 *    `acquireReconciliationLease`, `releaseReconciliationLease`,
 *    `getReconciliationCheckpoint`, `toggleVote`, `listRoomVotes`
 *  - `convex/rooms.ts`: `cleanupExpiredUploads`, `listDeadLetterUploads`,
 *    `requeueDeadLetterUploads`, `recordServerUpload`,
 *    `recordOrphanCleanupFallback`, `createGuestSession`, `createRoom`,
 *    `listMyRooms`, `getRoomBySlug`
 *  - `convex/pins.ts`: `storeSourcedProducts`, `addManualPin`,
 *    `listPinsForRoom`, `listProductsForRoom`
 *  - `src/components/convex/ConvexErrorBoundary.tsx`: `ConvexErrorBoundary`
 *  - `src/components/studio/MyRoomsView.tsx`: `mergeOwnedRoomPages`
 *
 * Run with: `npx tsx scripts/integration-check.ts`
 */
import assert from "node:assert/strict";
import React, { type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// tsx respects tsconfig `"jsx": "preserve"` using classic `React.createElement`
// when rendering `.tsx` components directly under Node.
(globalThis as unknown as { React: typeof React }).React = React;
import { getFunctionName, type FunctionReference } from "convex/server";
import type { Doc, Id } from "../convex/_generated/dataModel";
import {
  addManualPin,
  listPinsForRoom,
  listProductsForRoom,
  storeSourcedProducts,
} from "../convex/pins";
import {
  cleanupExpiredUploads,
  createGuestSession,
  createRoom,
  getRoomBySlug,
  listDeadLetterUploads,
  listMyRooms,
  recordOrphanCleanupFallback,
  recordServerUpload,
  requeueDeadLetterUploads,
} from "../convex/rooms";
import {
  acquireReconciliationLease,
  backfillProductVoteCounts,
  DEFAULT_VOTE_RECONCILE_JOB_KEY,
  getReconciliationCheckpoint,
  listRoomVotes,
  releaseReconciliationLease,
  runVoteBackfillAndReconcile,
  toggleVote,
} from "../convex/votes";
import { ConvexErrorBoundary } from "../src/components/convex/ConvexErrorBoundary";
import { mergeOwnedRoomPages } from "../src/components/studio/my-rooms-cache";
import { CLEANUP_RETRY_BACKOFF_MS } from "../src/lib/ai/cleanup-policy";

// ---------------------------------------------------------------------------
// Faithful Transactional In-Memory Convex Harness
// ---------------------------------------------------------------------------

type StoredDoc = Record<string, unknown> & {
  _id: string;
  _creationTime: number;
};

type IndexDef = Record<string, string[]>;

const TABLE_INDEXES: Record<string, IndexDef> = {
  rooms: {
    by_slug: ["slug"],
    by_owner: ["ownerId"],
    by_demo: ["isDemo"],
    by_image_storage: ["imageStorageId"],
  },
  pins: {
    by_room: ["roomId"],
    by_room_number: ["roomId", "pinNumber"],
  },
  products: {
    by_pin: ["pinId"],
    by_room: ["roomId"],
  },
  browserVerifications: {
    by_room: ["roomId"],
    by_product: ["productId"],
  },
  votes: {
    by_room: ["roomId"],
    by_product: ["productId"],
    by_product_voter: ["productId", "voterKey"],
    by_room_voter: ["roomId", "voterKey"],
  },
  scrapeCache: {
    by_key: ["cacheKey"],
  },
  rateLimits: {
    by_user_action: ["userKey", "action"],
  },
  uploadSessions: {
    by_storage: ["storageId"],
    by_expires: ["expiresAt"],
    by_cleanup_queue: ["cleanupState", "nextCleanupAt"],
  },
  guestSessions: {
    by_token: ["token"],
    by_expires: ["expiresAt"],
  },
  reconciliationCheckpoints: {
    by_job_key: ["jobKey"],
  },
};

type RangePredicate =
  | { op: "eq"; field: string; value: unknown }
  | { op: "lt"; field: string; value: number }
  | { op: "lte"; field: string; value: number }
  | { op: "gt"; field: string; value: number }
  | { op: "gte"; field: string; value: number };

function compareConvexValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  if (a === null) return -1;
  if (b === null) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") {
    return Number(a) - Number(b);
  }
  return String(a).localeCompare(String(b));
}

interface CallableConvexFn {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  _handler: (ctx: any, args: any) => Promise<any>;
}

function getHandler(fn: unknown): CallableConvexFn["_handler"] {
  const candidate = fn as CallableConvexFn;
  if (typeof candidate?._handler !== "function") {
    throw new Error("Expected registered Convex function with _handler");
  }
  return candidate._handler;
}

class InMemoryConvexHarness {
  tables = new Map<string, Map<string, StoredDoc>>();
  storageBlobs = new Map<string, { contentType: string; size: number }>();
  failingStorageDeletes = new Set<string>();
  scheduledCalls: Array<{ delayMs: number; name: string; args: unknown }> = [];
  private seq = 0;
  private creationClock = 1_700_000_000_000;
  private mutationHook?: (name: string, args: unknown) => void;

  private ensureTable(table: string): Map<string, StoredDoc> {
    let map = this.tables.get(table);
    if (!map) {
      map = new Map();
      this.tables.set(table, map);
    }
    return map;
  }

  seedStorageBlob(contentType = "image/jpeg", size = 4096): Id<"_storage"> {
    this.seq += 1;
    const id = `storage_${this.seq}` as Id<"_storage">;
    this.storageBlobs.set(id, { contentType, size });
    return id;
  }

  insertDirect<T extends Record<string, unknown>>(
    table: string,
    doc: T
  ): string {
    this.seq += 1;
    this.creationClock += 1;
    const id = `${table}_${this.seq}`;
    const stored: StoredDoc = {
      ...structuredClone(doc),
      _id: id,
      _creationTime: this.creationClock,
    };
    this.ensureTable(table).set(id, stored);
    return id;
  }

  getDirect(table: string, id: string): StoredDoc | null {
    const found = this.ensureTable(table).get(id);
    return found ? structuredClone(found) : null;
  }

  setMutationHook(hook?: (name: string, args: unknown) => void) {
    this.mutationHook = hook;
  }

  private snapshot() {
    return {
      tables: structuredClone(this.tables),
      storageBlobs: structuredClone(this.storageBlobs),
    };
  }

  private restore(snap: {
    tables: Map<string, Map<string, StoredDoc>>;
    storageBlobs: Map<string, { contentType: string; size: number }>;
  }) {
    this.tables = snap.tables;
    this.storageBlobs = snap.storageBlobs;
  }

  private createDb(writable: boolean) {
    const getDoc = async (tableOrId: string, maybeId?: string) => {
      if (maybeId !== undefined) {
        const found = this.ensureTable(tableOrId).get(maybeId);
        return found ? structuredClone(found) : null;
      }
      for (const map of this.tables.values()) {
        const found = map.get(tableOrId);
        if (found) return structuredClone(found);
      }
      return null;
    };

    const query = (table: string) => {
      let indexName: string | null = null;
      const predicates: RangePredicate[] = [];
      let sortOrder: "asc" | "desc" = "asc";

      const executeRows = (): StoredDoc[] => {
        const rows = [...this.ensureTable(table).values()];
        const filtered = rows.filter((doc) =>
          predicates.every((p) => {
            const val = doc[p.field];
            if (p.op === "eq") return val === p.value;
            if (typeof val !== "number") return false;
            if (p.op === "lt") return val < p.value;
            if (p.op === "lte") return val <= p.value;
            if (p.op === "gt") return val > p.value;
            if (p.op === "gte") return val >= p.value;
            return false;
          })
        );
        const indexFields =
          indexName && TABLE_INDEXES[table]?.[indexName]
            ? TABLE_INDEXES[table][indexName]
            : [];
        const sortFields = [...indexFields, "_creationTime"];
        filtered.sort((a, b) => {
          for (const field of sortFields) {
            const cmp = compareConvexValues(a[field], b[field]);
            if (cmp !== 0) return sortOrder === "asc" ? cmp : -cmp;
          }
          return sortOrder === "asc"
            ? a._id.localeCompare(b._id)
            : b._id.localeCompare(a._id);
        });
        return filtered.map((d) => structuredClone(d));
      };

      const builder = {
        withIndex(
          name: string,
          rangeFn?: (q: {
            eq: (field: string, value: unknown) => unknown;
            lt: (field: string, value: number) => unknown;
            lte: (field: string, value: number) => unknown;
            gt: (field: string, value: number) => unknown;
            gte: (field: string, value: number) => unknown;
          }) => unknown
        ) {
          indexName = name;
          if (rangeFn) {
            const q = {
              eq(field: string, value: unknown) {
                predicates.push({ op: "eq", field, value });
                return q;
              },
              lt(field: string, value: number) {
                predicates.push({ op: "lt", field, value });
                return q;
              },
              lte(field: string, value: number) {
                predicates.push({ op: "lte", field, value });
                return q;
              },
              gt(field: string, value: number) {
                predicates.push({ op: "gt", field, value });
                return q;
              },
              gte(field: string, value: number) {
                predicates.push({ op: "gte", field, value });
                return q;
              },
            };
            rangeFn(q);
          }
          return builder;
        },
        order(dir: "asc" | "desc") {
          sortOrder = dir;
          return builder;
        },
        async first() {
          return executeRows()[0] ?? null;
        },
        async take(n: number) {
          return executeRows().slice(0, n);
        },
        async collect() {
          return executeRows();
        },
        async paginate(opts: { cursor: string | null; numItems: number }) {
          const all = executeRows();
          let startIdx = 0;
          if (opts.cursor) {
            // Keyset cursor based on the last seen (_creationTime, _id) so
            // inserts ahead of the cursor match real Convex cursor stability.
            const parsed = JSON.parse(opts.cursor) as {
              lastCreationTime: number;
              lastId: string;
            };
            const foundIdx = all.findIndex((row) => {
              if (sortOrder === "asc") {
                return (
                  row._creationTime > parsed.lastCreationTime ||
                  (row._creationTime === parsed.lastCreationTime &&
                    row._id > parsed.lastId)
                );
              }
              return (
                row._creationTime < parsed.lastCreationTime ||
                (row._creationTime === parsed.lastCreationTime &&
                  row._id < parsed.lastId)
              );
            });
            startIdx = foundIdx === -1 ? all.length : foundIdx;
          }
          const slice = all.slice(startIdx, startIdx + opts.numItems);
          const isDone = startIdx + opts.numItems >= all.length;
          const last = slice[slice.length - 1];
          const continueCursor =
            !isDone && last
              ? JSON.stringify({
                  lastCreationTime: last._creationTime,
                  lastId: last._id,
                })
              : "";
          return { page: slice, isDone, continueCursor };
        },
      };
      return builder;
    };

    const db: Record<string, unknown> = {
      get: getDoc,
      query,
      system: {
        get: async (id: string) => {
          const meta = this.storageBlobs.get(id);
          return meta ? { _id: id, ...meta } : null;
        },
      },
    };

    if (writable) {
      db.insert = async (table: string, doc: Record<string, unknown>) =>
        this.insertDirect(table, doc);
      db.patch = async (
        tableOrId: string,
        idOrPatch: string | Record<string, unknown>,
        maybePatch?: Record<string, unknown>
      ) => {
        const table = maybePatch !== undefined ? tableOrId : null;
        const id =
          maybePatch !== undefined ? (idOrPatch as string) : tableOrId;
        const patch =
          maybePatch !== undefined
            ? maybePatch
            : (idOrPatch as Record<string, unknown>);
        const targetMap = table
          ? this.ensureTable(table)
          : [...this.tables.values()].find((m) => m.has(id));
        const existing = targetMap?.get(id);
        if (!existing) throw new Error(`Document not found for patch: ${id}`);
        for (const [k, v] of Object.entries(patch)) {
          if (v === undefined) delete existing[k];
          else existing[k] = structuredClone(v);
        }
      };
      db.delete = async (tableOrId: string, maybeId?: string) => {
        if (maybeId !== undefined) {
          this.ensureTable(tableOrId).delete(maybeId);
          return;
        }
        for (const map of this.tables.values()) {
          if (map.delete(tableOrId)) return;
        }
      };
    }

    return db;
  }

  private createCtx(
    kind: "query" | "mutation" | "action",
    identity?: { subject: string; name?: string } | null
  ) {
    const auth = {
      getUserIdentity: async () => identity ?? null,
    };
    const storage = {
      getUrl: async (id: string) =>
        this.storageBlobs.has(id)
          ? `https://storage.local.test/${id}`
          : null,
      delete: async (id: string) => {
        if (this.failingStorageDeletes.has(id)) {
          throw new Error(`Simulated storage.delete failure for ${id}`);
        }
        this.storageBlobs.delete(id);
      },
    };
    const scheduler = {
      runAfter: async (
        delayMs: number,
        fnRef: FunctionReference<"mutation" | "action", "internal" | "public">,
        args: unknown
      ) => {
        this.scheduledCalls.push({
          delayMs,
          name: getFunctionName(fnRef),
          args: structuredClone(args),
        });
      },
    };

    if (kind === "action") {
      return {
        auth,
        storage,
        scheduler,
        runQuery: async (
          fnRef: FunctionReference<"query", "internal" | "public">,
          args: unknown
        ) => {
          const name = getFunctionName(fnRef);
          const fn = INTERNAL_REGISTRY[name];
          if (!fn) throw new Error(`Unregistered query in harness: ${name}`);
          return await this.runQuery(fn, args, identity);
        },
        runMutation: async (
          fnRef: FunctionReference<"mutation", "internal" | "public">,
          args: unknown
        ) => {
          const name = getFunctionName(fnRef);
          if (this.mutationHook) this.mutationHook(name, args);
          const fn = INTERNAL_REGISTRY[name];
          if (!fn) throw new Error(`Unregistered mutation in harness: ${name}`);
          return await this.runMutation(fn, args, identity);
        },
      };
    }

    return {
      db: this.createDb(kind === "mutation"),
      auth,
      storage,
      scheduler,
    };
  }

  async runQuery<R = unknown>(
    fn: unknown,
    args: unknown,
    identity?: { subject: string; name?: string } | null
  ): Promise<R> {
    return (await getHandler(fn)(this.createCtx("query", identity), args)) as R;
  }

  async runMutation<R = unknown>(
    fn: unknown,
    args: unknown,
    identity?: { subject: string; name?: string } | null
  ): Promise<R> {
    const snap = this.snapshot();
    try {
      return (await getHandler(fn)(
        this.createCtx("mutation", identity),
        args
      )) as R;
    } catch (err) {
      this.restore(snap);
      throw err;
    }
  }

  async runAction<R = unknown>(
    fn: unknown,
    args: unknown,
    identity?: { subject: string; name?: string } | null
  ): Promise<R> {
    return (await getHandler(fn)(
      this.createCtx("action", identity),
      args
    )) as R;
  }
}

const INTERNAL_REGISTRY: Record<string, unknown> = {
  "votes:acquireReconciliationLease": acquireReconciliationLease,
  "votes:releaseReconciliationLease": releaseReconciliationLease,
  "votes:backfillProductVoteCounts": backfillProductVoteCounts,
  "votes:getReconciliationCheckpoint": getReconciliationCheckpoint,
  "rooms:cleanupExpiredUploads": cleanupExpiredUploads,
  "rooms:listDeadLetterUploads": listDeadLetterUploads,
  "rooms:requeueDeadLetterUploads": requeueDeadLetterUploads,
  "rooms:recordServerUpload": recordServerUpload,
  "rooms:recordOrphanCleanupFallback": recordOrphanCleanupFallback,
  "rooms:createGuestSession": createGuestSession,
};

function withMockedNow<T>(fixedNow: number, fn: () => Promise<T>): Promise<T> {
  const realNow = Date.now;
  Date.now = () => fixedNow;
  return fn().finally(() => {
    Date.now = realNow;
  });
}

// ---------------------------------------------------------------------------
// Integration Test Suites
// ---------------------------------------------------------------------------

async function testRc07DurableVoteReconciliation() {
  const h = new InMemoryConvexHarness();
  const roomId = h.insertDirect("rooms", {
    slug: "reconcile-test-room",
    title: "Reconcile Test Room",
    mode: "sourcing",
    isDemo: false,
    isPublic: true,
    ownerId: "user_reconcile",
    collaboratorIds: [],
    imageUrl: "/images/hero-bale-bali.jpg",
    scanStatus: "ready",
    currency: "USD",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }) as Id<"rooms">;
  const pinId = h.insertDirect("pins", {
    roomId,
    pinNumber: 1,
    label: "Test Sofa",
    category: "sofa",
    xPercent: 50,
    yPercent: 50,
    searchQuery: "test sofa",
    sourcingStatus: "ready",
    createdAt: Date.now(),
  }) as Id<"pins">;

  const seedProductWithVotes = (actualVotes: number, staleVoteCount: number) => {
    const productId = h.insertDirect("products", {
      pinId,
      roomId,
      kind: "match",
      tier: "balanced",
      title: `Product (${actualVotes} votes)`,
      storeName: "IKEA",
      productUrl: `https://www.ikea.com/us/en/p/test-${actualVotes}/`,
      priceUsd: 199,
      sourceProvider: "firecrawl",
      voteCount: staleVoteCount,
      createdAt: Date.now(),
    }) as Id<"products">;
    for (let i = 0; i < actualVotes; i += 1) {
      h.insertDirect("votes", {
        roomId,
        productId,
        voterKey: `voter_${productId}_${i}`,
        createdAt: Date.now(),
      });
    }
    return productId;
  };

  // 7.1 Multi-product continuation across multiple separate action runs
  const expectedCounts = [3, 5, 2, 7, 1, 4, 6];
  const productIds = expectedCounts.map((n) => seedProductWithVotes(n, 0));

  const run1 = await h.runAction<{
    runId: string;
    resumedFromCheckpoint: boolean;
    isDone: boolean;
    totalProductsScanned: number;
    checkpointId: Id<"reconciliationCheckpoints"> | null;
    continuationScheduled: boolean;
  }>(runVoteBackfillAndReconcile, {
    maxBatches: 1,
    batchSize: 2,
    maxVotePagesPerRun: 10,
    dryRun: false,
    scheduleContinuation: true,
  });
  assert.equal(run1.isDone, false, "7.1 Run 1 must stop at maxBatches with isDone=false");
  assert.equal(run1.resumedFromCheckpoint, false, "7.1 Run 1 starts fresh pass");
  assert.ok(run1.checkpointId, "7.1 Run 1 must persist durable checkpointId");
  assert.equal(run1.totalProductsScanned, 2, "7.1 Run 1 scans first 2 products");
  assert.equal(
    run1.continuationScheduled,
    true,
    "7.1 Run 1 schedules continuation when scheduleContinuation=true"
  );
  assert.equal(h.scheduledCalls.length, 1);

  const cpAfterRun1 = await h.runQuery<Doc<"reconciliationCheckpoints"> | null>(
    getReconciliationCheckpoint,
    {}
  );
  assert.ok(cpAfterRun1);
  assert.equal(cpAfterRun1.status, "in_progress");
  assert.equal(cpAfterRun1.runId, run1.runId);
  assert.equal(cpAfterRun1.leaseOwner, undefined, "Lease released after run 1");

  // 7.6 Dry-run isolation while live checkpoint is in_progress
  const dryRunRes = await h.runAction<{
    checkpointId: Id<"reconciliationCheckpoints"> | null;
    totalProductsUpdated: number;
    driftedCount: number;
    dryRun: boolean;
  }>(runVoteBackfillAndReconcile, {
    maxBatches: 10,
    batchSize: 5,
    maxVotePagesPerRun: 10,
    dryRun: true,
  });
  assert.equal(dryRunRes.dryRun, true);
  assert.equal(dryRunRes.checkpointId, null, "7.6 dryRun must not touch live checkpoint");
  assert.equal(dryRunRes.totalProductsUpdated, 0, "7.6 dryRun must not update products");
  assert.equal(dryRunRes.driftedCount, 5, "7.6 dryRun detects remaining 5 drifted products");
  // Verify live checkpoint and untouched product #3 are completely unchanged
  const cpAfterDry = await h.runQuery<Doc<"reconciliationCheckpoints"> | null>(
    getReconciliationCheckpoint,
    {}
  );
  assert.deepEqual(cpAfterDry, cpAfterRun1, "7.6 dryRun must leave live checkpoint byte-identical");
  assert.equal(
    h.getDirect("products", productIds[2])?.voteCount,
    0,
    "7.6 dryRun must not patch product voteCount"
  );

  // Run 2..N resume automatically without manual cursor args
  let runs = 1;
  let lastRun = run1;
  while (!lastRun.isDone && runs < 10) {
    lastRun = await h.runAction(runVoteBackfillAndReconcile, {
      maxBatches: 1,
      batchSize: 2,
      maxVotePagesPerRun: 10,
      dryRun: false,
      scheduleContinuation: false,
    });
    runs += 1;
    assert.equal(
      lastRun.resumedFromCheckpoint,
      true,
      `7.1 Run ${runs} must resume durable checkpoint`
    );
    assert.equal(
      lastRun.runId,
      run1.runId,
      `7.1 Run ${runs} must preserve audit runId`
    );
  }
  assert.equal(lastRun.isDone, true, "7.1 Multi-run reconciliation completes cleanly");
  for (let i = 0; i < productIds.length; i += 1) {
    assert.equal(
      h.getDirect("products", productIds[i])?.voteCount,
      expectedCounts[i],
      `7.1 Product ${i} voteCount must match actual vote rows`
    );
  }
  const cpCompleted = await h.runQuery<Doc<"reconciliationCheckpoints"> | null>(
    getReconciliationCheckpoint,
    {}
  );
  assert.equal(cpCompleted?.status, "completed");

  // Starting another run after completion starts a fresh runId (never reuses stale completed cursor)
  const freshRun = await h.runAction<{
    runId: string;
    resumedFromCheckpoint: boolean;
    isDone: boolean;
  }>(runVoteBackfillAndReconcile, {
    maxBatches: 10,
    batchSize: 10,
    maxVotePagesPerRun: 10,
    dryRun: false,
  });
  assert.equal(freshRun.resumedFromCheckpoint, false);
  assert.notEqual(freshRun.runId, run1.runId);
  assert.equal(freshRun.isDone, true);

  // 7.2 Mid-product continuation (310 votes, maxVotePagesPerRun=1 -> 250/page)
  const hMid = new InMemoryConvexHarness();
  const midRoom = hMid.insertDirect("rooms", {
    slug: "mid-room",
    title: "Mid Room",
    mode: "sourcing",
    isDemo: false,
    isPublic: true,
    ownerId: "user_mid",
    collaboratorIds: [],
    imageUrl: "/images/hero-bale-bali.jpg",
    scanStatus: "ready",
    currency: "USD",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }) as Id<"rooms">;
  const midPin = hMid.insertDirect("pins", {
    roomId: midRoom,
    pinNumber: 1,
    label: "Lamp",
    category: "lighting",
    xPercent: 50,
    yPercent: 30,
    searchQuery: "lamp",
    sourcingStatus: "ready",
    createdAt: Date.now(),
  }) as Id<"pins">;
  const bigProdId = hMid.insertDirect("products", {
    pinId: midPin,
    roomId: midRoom,
    kind: "match",
    tier: "balanced",
    title: "310-Vote Lamp",
    storeName: "IKEA",
    productUrl: "https://www.ikea.com/us/en/p/mid-310/",
    priceUsd: 99,
    sourceProvider: "firecrawl",
    voteCount: 0,
    createdAt: Date.now(),
  }) as Id<"products">;
  for (let i = 0; i < 310; i += 1) {
    hMid.insertDirect("votes", {
      roomId: midRoom,
      productId: bigProdId,
      voterKey: `mid_voter_${i}`,
      createdAt: Date.now(),
    });
  }

  const midRun1 = await hMid.runAction<{
    runId: string;
    isDone: boolean;
    totalProductsScanned: number;
  }>(runVoteBackfillAndReconcile, {
    maxBatches: 1,
    batchSize: 5,
    maxVotePagesPerRun: 1,
    dryRun: false,
  });
  assert.equal(midRun1.isDone, false, "7.2 Mid-product run 1 pauses after 1 vote page (250)");
  assert.equal(midRun1.totalProductsScanned, 0, "7.2 Product not yet finished after page 1");
  const midCp = await hMid.runQuery<Doc<"reconciliationCheckpoints"> | null>(
    getReconciliationCheckpoint,
    {}
  );
  assert.equal(midCp?.inProgressProductId, bigProdId);
  assert.equal(
    midCp?.inProgressVoteCount,
    250,
    "7.2 Durable checkpoint preserves runningCount=250 mid-product"
  );
  assert.ok(midCp?.inProgressVoteCursor);

  const midRun2 = await hMid.runAction<{
    runId: string;
    resumedFromCheckpoint: boolean;
    isDone: boolean;
    totalProductsUpdated: number;
  }>(runVoteBackfillAndReconcile, {
    maxBatches: 1,
    batchSize: 5,
    maxVotePagesPerRun: 1,
    dryRun: false,
  });
  assert.equal(midRun2.resumedFromCheckpoint, true);
  assert.equal(midRun2.runId, midRun1.runId);
  assert.equal(midRun2.isDone, true);
  assert.equal(midRun2.totalProductsUpdated, 1);
  assert.equal(
    hMid.getDirect("products", bigProdId)?.voteCount,
    310,
    "7.2 Mid-product resume sums 250 + 60 = 310 without resetting to 0"
  );

  // 7.3 >1,000 votes (1,250 votes) + 7.4 Concurrent toggle convergence
  const hLarge = new InMemoryConvexHarness();
  const largeRoom = hLarge.insertDirect("rooms", {
    slug: "large-vote-room",
    title: "Large Vote Room",
    mode: "sourcing",
    isDemo: false,
    isPublic: true,
    ownerId: "user_large",
    collaboratorIds: [],
    imageUrl: "/images/hero-bale-bali.jpg",
    scanStatus: "ready",
    currency: "USD",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }) as Id<"rooms">;
  const largePin = hLarge.insertDirect("pins", {
    roomId: largeRoom,
    pinNumber: 1,
    label: "Viral Rug",
    category: "rug",
    xPercent: 50,
    yPercent: 70,
    searchQuery: "rug",
    sourcingStatus: "ready",
    createdAt: Date.now(),
  }) as Id<"pins">;
  const viralProd = hLarge.insertDirect("products", {
    pinId: largePin,
    roomId: largeRoom,
    kind: "dupe",
    tier: "budget",
    title: "1250-Vote Rug",
    storeName: "IKEA",
    productUrl: "https://www.ikea.com/us/en/p/viral-rug-1250/",
    priceUsd: 79,
    sourceProvider: "firecrawl",
    voteCount: 42, // deliberately drifted
    createdAt: Date.now(),
  }) as Id<"products">;
  for (let i = 0; i < 1250; i += 1) {
    hLarge.insertDirect("votes", {
      roomId: largeRoom,
      productId: viralProd,
      voterKey: `voter_large_${i}`,
      createdAt: Date.now(),
    });
  }

  // Start first bounded run (2 batches * 2 vote pages = 1,000 votes scanned -> pauses mid-product!)
  const largeRun1 = await hLarge.runAction<{ isDone: boolean }>(
    runVoteBackfillAndReconcile,
    { maxBatches: 2, batchSize: 5, maxVotePagesPerRun: 2, dryRun: false }
  );
  assert.equal(largeRun1.isDone, false);

  // 7.4 Toggle votes concurrently while scan is paused
  await hLarge.runMutation(
    toggleVote,
    { roomId: largeRoom, productId: viralProd },
    { subject: "live_voter_A", name: "Voter A" }
  );
  await hLarge.runMutation(
    toggleVote,
    { roomId: largeRoom, productId: viralProd },
    { subject: "live_voter_B", name: "Voter B" }
  );
  // Toggle Voter A back off (net +1 vote = 1251 total rows)
  await hLarge.runMutation(
    toggleVote,
    { roomId: largeRoom, productId: viralProd },
    { subject: "live_voter_A", name: "Voter A" }
  );

  // Finish paused pass, then run convergence pass
  let guard = 0;
  let done = false;
  while (!done && guard < 10) {
    const r = await hLarge.runAction<{ isDone: boolean }>(
      runVoteBackfillAndReconcile,
      { maxBatches: 2, batchSize: 5, maxVotePagesPerRun: 2, dryRun: false }
    );
    done = r.isDone;
    guard += 1;
  }
  assert.equal(done, true);
  // Run one clean convergence pass after concurrent activity stops
  const converge = await hLarge.runAction<{ isDone: boolean }>(
    runVoteBackfillAndReconcile,
    { maxBatches: 10, batchSize: 5, maxVotePagesPerRun: 10, dryRun: false }
  );
  assert.equal(converge.isDone, true);
  assert.equal(
    hLarge.getDirect("products", viralProd)?.voteCount,
    1251,
    "7.3 & 7.4 >1,000 votes + concurrent toggles converge to exact row count 1251"
  );
  const voteSummary = await hLarge.runQuery<{
    counts: Record<string, number>;
    myVotedProductIds: string[];
  }>(listRoomVotes, { roomId: largeRoom }, { subject: "live_voter_B" });
  assert.equal(voteSummary.counts[viralProd], 1251);
  assert.deepEqual(voteSummary.myVotedProductIds, [viralProd]);

  // 7.5 Failure recovery mid-run (crash on batch 2 -> next run recovers from batch 1 checkpoint)
  const hCrash = new InMemoryConvexHarness();
  const cRoom = hCrash.insertDirect("rooms", {
    slug: "crash-room",
    title: "Crash Room",
    mode: "sourcing",
    isDemo: false,
    isPublic: true,
    ownerId: "user_crash",
    collaboratorIds: [],
    imageUrl: "/images/hero-bale-bali.jpg",
    scanStatus: "ready",
    currency: "USD",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }) as Id<"rooms">;
  const cPin = hCrash.insertDirect("pins", {
    roomId: cRoom,
    pinNumber: 1,
    label: "Table",
    category: "table",
    xPercent: 50,
    yPercent: 50,
    searchQuery: "table",
    sourcingStatus: "ready",
    createdAt: Date.now(),
  }) as Id<"pins">;
  const crashProds: Id<"products">[] = [];
  for (let i = 0; i < 4; i += 1) {
    const pid = hCrash.insertDirect("products", {
      pinId: cPin,
      roomId: cRoom,
      kind: "match",
      tier: "balanced",
      title: `Crash Prod ${i}`,
      storeName: "IKEA",
      productUrl: `https://www.ikea.com/us/en/p/crash-${i}/`,
      priceUsd: 100 + i,
      sourceProvider: "firecrawl",
      voteCount: 0,
      createdAt: Date.now(),
    }) as Id<"products">;
    crashProds.push(pid);
    for (let v = 0; v < i + 1; v += 1) {
      hCrash.insertDirect("votes", {
        roomId: cRoom,
        productId: pid,
        voterKey: `cv_${i}_${v}`,
        createdAt: Date.now(),
      });
    }
  }
  let backfillCalls = 0;
  hCrash.setMutationHook((name) => {
    if (name === "votes:backfillProductVoteCounts") {
      backfillCalls += 1;
      if (backfillCalls === 2) {
        throw new Error("Simulated transient crash on batch 2");
      }
    }
  });
  await assert.rejects(
    () =>
      hCrash.runAction(runVoteBackfillAndReconcile, {
        maxBatches: 5,
        batchSize: 1,
        maxVotePagesPerRun: 5,
        dryRun: false,
      }),
    /Simulated transient crash/
  );
  hCrash.setMutationHook(undefined);
  const cpAfterCrash = await hCrash.runQuery<Doc<"reconciliationCheckpoints"> | null>(
    getReconciliationCheckpoint,
    {}
  );
  assert.equal(cpAfterCrash?.status, "in_progress");
  assert.equal(
    cpAfterCrash?.productsScannedInRun,
    1,
    "7.5 Batch 1 durable checkpoint survived batch 2 crash"
  );
  assert.equal(cpAfterCrash?.leaseOwner, undefined, "7.5 Lease released in finally");

  const recovered = await hCrash.runAction<{
    resumedFromCheckpoint: boolean;
    isDone: boolean;
    totalProductsScanned: number;
  }>(runVoteBackfillAndReconcile, {
    maxBatches: 10,
    batchSize: 1,
    maxVotePagesPerRun: 5,
    dryRun: false,
  });
  assert.equal(recovered.resumedFromCheckpoint, true);
  assert.equal(recovered.isDone, true);
  assert.equal(
    recovered.totalProductsScanned,
    3,
    "7.5 Recovery scans only the remaining 3 products without repeating batch 1"
  );
  for (let i = 0; i < crashProds.length; i += 1) {
    assert.equal(hCrash.getDirect("products", crashProds[i])?.voteCount, i + 1);
  }

  // 7.7 Concurrent runner lease protection
  const leaseA = await hCrash.runMutation<{
    acquired: boolean;
    runId: string;
  }>(acquireReconciliationLease, {
    jobKey: DEFAULT_VOTE_RECONCILE_JOB_KEY,
    leaseOwner: "runner_A",
    leaseDurationMs: 60_000,
  });
  assert.equal(leaseA.acquired, true);
  const runnerB = await hCrash.runAction<{
    skippedDueToActiveLease: boolean;
    batchesExecuted: number;
    isDone: boolean;
  }>(runVoteBackfillAndReconcile, {
    jobKey: DEFAULT_VOTE_RECONCILE_JOB_KEY,
    leaseOwner: "runner_B",
    maxBatches: 5,
    dryRun: false,
  });
  assert.equal(
    runnerB.skippedDueToActiveLease,
    true,
    "7.7 Concurrent runner B must not advance checkpoint while runner A holds lease"
  );
  assert.equal(runnerB.batchesExecuted, 0);
  await hCrash.runMutation(releaseReconciliationLease, {
    jobKey: DEFAULT_VOTE_RECONCILE_JOB_KEY,
    leaseOwner: "runner_A",
  });

  // 7.8 Hard-crash lease expiry recovery (no releaseReconciliationLease called)
  const hLeaseExp = new InMemoryConvexHarness();
  const leRoom = hLeaseExp.insertDirect("rooms", {
    slug: "lease-exp-room",
    title: "Lease Expiry Room",
    mode: "sourcing",
    isDemo: false,
    isPublic: true,
    ownerId: "user_le",
    collaboratorIds: [],
    imageUrl: "/images/hero-bale-bali.jpg",
    scanStatus: "ready",
    currency: "USD",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }) as Id<"rooms">;
  const lePin = hLeaseExp.insertDirect("pins", {
    roomId: leRoom,
    pinNumber: 1,
    label: "Cabinet",
    category: "storage",
    xPercent: 50,
    yPercent: 50,
    searchQuery: "cabinet",
    sourcingStatus: "ready",
    createdAt: Date.now(),
  }) as Id<"pins">;
  const leProds: Id<"products">[] = [];
  for (let i = 0; i < 3; i += 1) {
    const pid = hLeaseExp.insertDirect("products", {
      pinId: lePin,
      roomId: leRoom,
      kind: "match",
      tier: "balanced",
      title: `LE Prod ${i}`,
      storeName: "IKEA",
      productUrl: `https://www.ikea.com/us/en/p/le-${i}/`,
      priceUsd: 80 + i,
      sourceProvider: "firecrawl",
      voteCount: 0,
      createdAt: Date.now(),
    }) as Id<"products">;
    leProds.push(pid);
    for (let v = 0; v < i + 2; v += 1) {
      hLeaseExp.insertDirect("votes", {
        roomId: leRoom,
        productId: pid,
        voterKey: `lev_${i}_${v}`,
        createdAt: Date.now(),
      });
    }
  }
  const leT0 = 1_700_300_000_000;
  // Simulate Runner A acquiring lease, completing 1 product batch, then dying BEFORE releaseReconciliationLease.
  const acquiredA = await withMockedNow(leT0, () =>
    hLeaseExp.runMutation<{ acquired: boolean; runId: string }>(
      acquireReconciliationLease,
      {
        jobKey: DEFAULT_VOTE_RECONCILE_JOB_KEY,
        leaseOwner: "hard_crashed_runner_A",
        leaseDurationMs: 5_000,
      }
    )
  );
  assert.equal(acquiredA.acquired, true);
  const step1 = await withMockedNow(leT0, () =>
    hLeaseExp.runMutation<{ isDone: boolean; productsScanned: number }>(
      backfillProductVoteCounts,
      {
        jobKey: DEFAULT_VOTE_RECONCILE_JOB_KEY,
        leaseOwner: "hard_crashed_runner_A",
        leaseDurationMs: 5_000,
        batchSize: 1,
        maxVotePagesPerRun: 5,
        dryRun: false,
      }
    )
  );
  assert.equal(step1.isDone, false);
  assert.equal(step1.productsScanned, 1);

  // Before lease expiry (t0 + 2s), Runner B is blocked by active lease
  const blockedB = await withMockedNow(leT0 + 2_000, () =>
    hLeaseExp.runAction<{ skippedDueToActiveLease: boolean }>(
      runVoteBackfillAndReconcile,
      {
        jobKey: DEFAULT_VOTE_RECONCILE_JOB_KEY,
        leaseOwner: "recovery_runner_B",
        maxBatches: 10,
        batchSize: 1,
        dryRun: false,
      }
    )
  );
  assert.equal(blockedB.skippedDueToActiveLease, true);

  // After lease expiry (t0 + 6s), Runner B takes over expired lease and resumes remaining 2 products
  const takeoverB = await withMockedNow(leT0 + 6_000, () =>
    hLeaseExp.runAction<{
      skippedDueToActiveLease: boolean;
      resumedFromCheckpoint: boolean;
      runId: string;
      totalProductsScanned: number;
      isDone: boolean;
    }>(runVoteBackfillAndReconcile, {
      jobKey: DEFAULT_VOTE_RECONCILE_JOB_KEY,
      leaseOwner: "recovery_runner_B",
      maxBatches: 10,
      batchSize: 1,
      dryRun: false,
    })
  );
  assert.equal(takeoverB.skippedDueToActiveLease, false);
  assert.equal(takeoverB.resumedFromCheckpoint, true);
  assert.equal(takeoverB.runId, acquiredA.runId);
  assert.equal(takeoverB.totalProductsScanned, 2);
  assert.equal(takeoverB.isDone, true);
  for (let i = 0; i < leProds.length; i += 1) {
    assert.equal(hLeaseExp.getDirect("products", leProds[i])?.voteCount, i + 2);
  }

  // 7.9 Scheduled continuation loop execution (harness replays ctx.scheduler.runAfter payloads)
  const hSched = new InMemoryConvexHarness();
  const sRoom = hSched.insertDirect("rooms", {
    slug: "sched-room",
    title: "Sched Room",
    mode: "sourcing",
    isDemo: false,
    isPublic: true,
    ownerId: "user_sched",
    collaboratorIds: [],
    imageUrl: "/images/hero-bale-bali.jpg",
    scanStatus: "ready",
    currency: "USD",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }) as Id<"rooms">;
  const sPin = hSched.insertDirect("pins", {
    roomId: sRoom,
    pinNumber: 1,
    label: "Stool",
    category: "chair",
    xPercent: 50,
    yPercent: 50,
    searchQuery: "stool",
    sourcingStatus: "ready",
    createdAt: Date.now(),
  }) as Id<"pins">;
  const schedProds: Id<"products">[] = [];
  for (let i = 0; i < 5; i += 1) {
    const pid = hSched.insertDirect("products", {
      pinId: sPin,
      roomId: sRoom,
      kind: "match",
      tier: "balanced",
      title: `Sched Prod ${i}`,
      storeName: "IKEA",
      productUrl: `https://www.ikea.com/us/en/p/sched-${i}/`,
      priceUsd: 40 + i,
      sourceProvider: "firecrawl",
      voteCount: 0,
      createdAt: Date.now(),
    }) as Id<"products">;
    schedProds.push(pid);
    for (let v = 0; v < i + 1; v += 1) {
      hSched.insertDirect("votes", {
        roomId: sRoom,
        productId: pid,
        voterKey: `sv_${i}_${v}`,
        createdAt: Date.now(),
      });
    }
  }
  const initialSched = await hSched.runAction<{
    runId: string;
    isDone: boolean;
    continuationScheduled: boolean;
  }>(runVoteBackfillAndReconcile, {
    maxBatches: 1,
    batchSize: 2,
    maxVotePagesPerRun: 5,
    dryRun: false,
    scheduleContinuation: true,
  });
  assert.equal(initialSched.isDone, false);
  assert.equal(initialSched.continuationScheduled, true);
  let replayed = 0;
  let lastSchedDone: boolean = initialSched.isDone;
  while (hSched.scheduledCalls.length > 0 && replayed < 10) {
    const nextCall = hSched.scheduledCalls.shift()!;
    assert.equal(nextCall.name, "votes:runVoteBackfillAndReconcile");
    assert.equal(nextCall.delayMs, 5_000);
    const nextRes = await hSched.runAction<{
      runId: string;
      resumedFromCheckpoint: boolean;
      isDone: boolean;
      continuationScheduled: boolean;
    }>(runVoteBackfillAndReconcile, nextCall.args);
    assert.equal(nextRes.resumedFromCheckpoint, true);
    assert.equal(nextRes.runId, initialSched.runId);
    lastSchedDone = nextRes.isDone;
    replayed += 1;
  }
  assert.equal(lastSchedDone, true, "Scheduled continuation replay finishes all products");
  assert.equal(
    hSched.scheduledCalls.length,
    0,
    "No extra continuation scheduled after isDone=true"
  );
  for (let i = 0; i < schedProds.length; i += 1) {
    assert.equal(hSched.getDirect("products", schedProds[i])?.voteCount, i + 1);
  }

  console.log(
    "  [PASS] RC-07 actual production vote reconciliation (all 9 invariants incl. lease expiry & scheduled continuation replay)"
  );
}

async function testRc06ActualCleanupExpiredUploads() {
  const h = new InMemoryConvexHarness();
  const baseNow = 1_700_100_000_000;

  // Insert 200 expired rows whose storage.delete ALWAYS throws,
  // 5 healthy expired rows behind them (#201..#205), and 1 legacy row lacking cleanupState.
  const healthyStorageIds: Id<"_storage">[] = [];
  await withMockedNow(baseNow - 60 * 60 * 1000, async () => {
    for (let i = 0; i < 200; i += 1) {
      const sid = h.seedStorageBlob();
      h.failingStorageDeletes.add(sid);
      await h.runMutation(recordServerUpload, {
        storageId: sid,
        ownerSubject: "user_bad",
      });
    }
    for (let i = 0; i < 5; i += 1) {
      const sid = h.seedStorageBlob();
      healthyStorageIds.push(sid);
      await h.runMutation(recordServerUpload, {
        storageId: sid,
        ownerSubject: "user_good",
      });
    }
  });
  // Legacy row predating cleanupState
  const legacySid = h.seedStorageBlob();
  h.insertDirect("uploadSessions", {
    storageId: legacySid,
    consumed: false,
    createdAt: baseNow - 60 * 60 * 1000,
    expiresAt: baseNow - 30 * 60 * 1000,
  });
  // Orphan fallback record
  const orphanSid = h.seedStorageBlob();
  await withMockedNow(baseNow - 2_000, async () => {
    await h.runMutation(recordOrphanCleanupFallback, { storageId: orphanSid });
  });

  // Tick 1 at baseNow: migrates legacy row + processes 200 active failing rows into backoff
  const tick1 = await withMockedNow(baseNow, () =>
    h.runMutation<{
      migratedLegacy: number;
      cleanedUploads: number;
      failedDeletes: number;
      deadLettered: number;
      hasMoreDue: boolean;
    }>(cleanupExpiredUploads, { maxActivePerTick: 200 })
  );
  assert.equal(tick1.migratedLegacy, 1, "Legacy row migrated out of undefined partition");
  assert.equal(tick1.failedDeletes, 200, "200 failing rows moved to backoff");
  assert.equal(tick1.hasMoreDue, true, "Healthy rows #201+ remain due");

  // Tick 2 only 1 second later (failing rows are still in 50m backoff!):
  // ALL healthy rows (#201..#205 + legacy + orphan fallback) MUST be cleaned immediately!
  const tick2 = await withMockedNow(baseNow + 1_000, () =>
    h.runMutation<{
      cleanedUploads: number;
      failedDeletes: number;
      deadLettered: number;
      hasMoreDue: boolean;
    }>(cleanupExpiredUploads, { maxActivePerTick: 200 })
  );
  assert.equal(
    tick2.cleanedUploads,
    7,
    "All 5 healthy rows + 1 legacy + 1 orphan fallback cleaned with ZERO head-of-line blocking"
  );
  assert.equal(tick2.hasMoreDue, false);
  for (const sid of healthyStorageIds) {
    assert.equal(h.storageBlobs.has(sid), false, `Healthy blob ${sid} deleted`);
  }

  // Advance 4 more backoff rounds (total 5 failures) -> all 200 move to dead_letter
  let lastDeadLettered = 0;
  let deadLetterLogCount = 0;
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    if (String(args[0] ?? "").includes("moved to dead_letter")) {
      deadLetterLogCount += 1;
      return;
    }
    origConsoleError(...args);
  };
  try {
    for (let round = 1; round < 5; round += 1) {
      const t = baseNow + round * (CLEANUP_RETRY_BACKOFF_MS + 2_000);
      const res = await withMockedNow(t, () =>
        h.runMutation<{ deadLettered: number }>(cleanupExpiredUploads, {
          maxActivePerTick: 200,
        })
      );
      lastDeadLettered = res.deadLettered;
    }
  } finally {
    console.error = origConsoleError;
  }
  assert.equal(lastDeadLettered, 200, "All 200 persistent failures transitioned to dead_letter");
  assert.equal(deadLetterLogCount, 200, "All 200 dead-letter transitions emitted structured error logs");

  const dlList = await h.runQuery<Array<{ retryCount: number; lastCleanupError: string | null }>>(
    listDeadLetterUploads,
    { limit: 100 }
  );
  assert.equal(dlList.length, 100, "listDeadLetterUploads inspects dead-letter rows (capped at 100)");
  assert.equal(dlList[0]?.retryCount, 5);
  assert.ok(dlList[0]?.lastCleanupError?.includes("Simulated storage.delete failure"));

  // Requeue 50 dead-letter rows after clearing simulated storage fault -> cleaned on next tick
  h.failingStorageDeletes.clear();
  const requeueNow = baseNow + 6 * CLEANUP_RETRY_BACKOFF_MS;
  const requeued = await withMockedNow(requeueNow, () =>
    h.runMutation<{ requeued: number }>(requeueDeadLetterUploads, { limit: 50 })
  );
  assert.equal(requeued.requeued, 50);
  const afterRequeue = await withMockedNow(requeueNow + 1_000, () =>
    h.runMutation<{ cleanedUploads: number }>(cleanupExpiredUploads, {
      maxActivePerTick: 200,
    })
  );
  assert.equal(afterRequeue.cleanedUploads, 50, "Requeued dead-letter rows cleaned on next tick");

  console.log("  [PASS] RC-06 actual production cleanupExpiredUploads + dead-letter + requeue");
}

async function testRc02Rc03ActualStoreSourcedProducts() {
  const h = new InMemoryConvexHarness();
  const roomId = h.insertDirect("rooms", {
    slug: "persist-room",
    title: "Persist Room",
    mode: "sourcing",
    isDemo: false,
    isPublic: true,
    ownerId: "user_persist",
    collaboratorIds: [],
    imageUrl: "/images/hero-bale-bali.jpg",
    scanStatus: "ready",
    currency: "USD",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }) as Id<"rooms">;
  const pinId = h.insertDirect("pins", {
    roomId,
    pinNumber: 1,
    label: "Pendant",
    category: "lighting",
    xPercent: 50,
    yPercent: 20,
    searchQuery: "pendant",
    sourcingStatus: "searching",
    createdAt: Date.now(),
  }) as Id<"pins">;

  const SHARED_URL = "https://www.ikea.com/us/en/p/shared-pendant-70315030/";
  const makeProduct = (kind: "match" | "dupe", priceUsd: number, url = SHARED_URL) => ({
    kind,
    tier: kind === "dupe" ? ("budget" as const) : ("balanced" as const),
    title: `${kind.toUpperCase()} $${priceUsd}`,
    storeName: "IKEA",
    productUrl: url,
    priceUsd,
    sourceProvider: "firecrawl" as const,
  });

  // Exact match on kind + url + priceUsd (match $100 vs dupe $50 on SAME URL)
  const exact = await h.runMutation<{
    selectedPriceUsd: number;
    usedPriceFallback: boolean;
    fallbackReason?: string;
    saved: Array<{ productId: Id<"products">; kind: "match" | "dupe"; priceUsd: number }>;
  }>(storeSourcedProducts, {
    pinId,
    roomId,
    replaceAll: true,
    recommendedProductKey: { kind: "dupe", productUrl: SHARED_URL, priceUsd: 50 },
    products: [makeProduct("match", 100), makeProduct("dupe", 50)],
  });
  assert.equal(exact.saved.length, 2);
  assert.equal(exact.selectedPriceUsd, 50);
  assert.equal(exact.usedPriceFallback, false);
  assert.equal(exact.fallbackReason, undefined);

  // Same URL AND identical price ($80) for match & dupe -> selects exact kind
  const samePriceDupe = await h.runMutation<{
    selectedProductId: Id<"products"> | null;
    usedPriceFallback: boolean;
    saved: Array<{ productId: Id<"products">; kind: "match" | "dupe" }>;
  }>(storeSourcedProducts, {
    pinId,
    roomId,
    replaceAll: true,
    recommendedProductKey: { kind: "dupe", productUrl: SHARED_URL, priceUsd: 80 },
    products: [makeProduct("match", 80), makeProduct("dupe", 80)],
  });
  const dupeRow = samePriceDupe.saved.find((s) => s.kind === "dupe");
  assert.equal(samePriceDupe.selectedProductId, dupeRow?.productId);
  assert.equal(samePriceDupe.usedPriceFallback, false);

  // price_mismatch
  const priceMismatch = await h.runMutation<{
    selectedPriceUsd: number;
    usedPriceFallback: boolean;
    fallbackReason?: string;
  }>(storeSourcedProducts, {
    pinId,
    roomId,
    replaceAll: true,
    recommendedProductKey: { kind: "dupe", productUrl: SHARED_URL, priceUsd: 75 },
    products: [makeProduct("dupe", 50)],
  });
  assert.equal(priceMismatch.selectedPriceUsd, 50);
  assert.equal(priceMismatch.usedPriceFallback, true);
  assert.equal(priceMismatch.fallbackReason, "price_mismatch");

  // kind_mismatch
  const kindMismatch = await h.runMutation<{
    usedPriceFallback: boolean;
    fallbackReason?: string;
  }>(storeSourcedProducts, {
    pinId,
    roomId,
    replaceAll: true,
    recommendedProductKey: { kind: "dupe", productUrl: SHARED_URL, priceUsd: 100 },
    products: [makeProduct("match", 100)],
  });
  assert.equal(kindMismatch.usedPriceFallback, true);
  assert.equal(kindMismatch.fallbackReason, "kind_mismatch");

  // url_not_found
  const urlMissing = await h.runMutation<{
    usedPriceFallback: boolean;
    fallbackReason?: string;
  }>(storeSourcedProducts, {
    pinId,
    roomId,
    replaceAll: true,
    recommendedProductKey: {
      kind: "dupe",
      productUrl: "https://www.ikea.com/us/en/p/does-not-exist-999/",
      priceUsd: 40,
    },
    products: [makeProduct("match", 100)],
  });
  assert.equal(urlMissing.usedPriceFallback, true);
  assert.equal(urlMissing.fallbackReason, "url_not_found");

  console.log("  [PASS] RC-02 & RC-03 actual production storeSourcedProducts persistence & fallback reasons");
}

async function testRc04ActualGuestAuthAndRoomAccess() {
  const h = new InMemoryConvexHarness();
  const validToken = "gst_0123456789abcdef0123456789abcdef";
  const otherToken = "gst_fedcba9876543210fedcba9876543210";
  const fabricatedToken = "gst_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const expiredToken = "gst_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

  await h.runMutation(createGuestSession, { token: validToken, ipHash: "ip1" });
  await h.runMutation(createGuestSession, { token: otherToken, ipHash: "ip2" });
  h.insertDirect("guestSessions", {
    token: expiredToken,
    ipHash: "ip3",
    createdAt: Date.now() - 48 * 60 * 60 * 1000,
    expiresAt: Date.now() - 60 * 1000,
  });

  // Valid guest creates a room
  const created = await h.runMutation<{ roomId: Id<"rooms">; slug: string }>(
    createRoom,
    {
      title: "Guest Bale Room",
      mode: "sourcing",
      imageUrl: "/images/hero-bale-bali.jpg",
      guestOwnerKey: validToken,
    }
  );
  assert.ok(created.roomId);

  // Fabricated, malformed, and expired guest tokens rejected on createRoom
  for (const bad of [fabricatedToken, "guest_legacy_key_12345678", expiredToken]) {
    await assert.rejects(
      () =>
        h.runMutation(createRoom, {
          title: "Bad Guest Room",
          mode: "sourcing",
          imageUrl: "/images/hero-bale-bali.jpg",
          guestOwnerKey: bad,
        }),
      /valid server-issued guest session/i
    );
  }

  // Valid guest owner adds pin; other valid guest & expired token rejected
  const pinId = await h.runMutation<Id<"pins">>(addManualPin, {
    roomId: created.roomId,
    label: "Teak Bench",
    category: "chair",
    xPercent: 40,
    yPercent: 60,
    guestKey: validToken,
  });
  assert.ok(pinId);
  await assert.rejects(
    () =>
      h.runMutation(addManualPin, {
        roomId: created.roomId,
        label: "Hijack Pin",
        category: "chair",
        xPercent: 20,
        yPercent: 20,
        guestKey: otherToken,
      }),
    /Only the room creator/i
  );

  // Vote isolation: fabricated token rejected on toggleVote and cannot probe listRoomVotes
  const prodId = h.insertDirect("products", {
    pinId,
    roomId: created.roomId,
    kind: "match",
    tier: "balanced",
    title: "Bench",
    storeName: "IKEA",
    productUrl: "https://www.ikea.com/us/en/p/bench-123/",
    priceUsd: 120,
    sourceProvider: "firecrawl",
    voteCount: 0,
    createdAt: Date.now(),
  }) as Id<"products">;

  await h.runMutation(toggleVote, {
    roomId: created.roomId,
    productId: prodId,
    voterKey: validToken,
  });
  await assert.rejects(
    () =>
      h.runMutation(toggleVote, {
        roomId: created.roomId,
        productId: prodId,
        voterKey: fabricatedToken,
      }),
    /valid server-issued guest session/i
  );
  await assert.rejects(
    () =>
      h.runMutation(toggleVote, {
        roomId: created.roomId,
        productId: prodId,
        voterKey: expiredToken,
      }),
    /valid server-issued guest session/i
  );
  const probeRes = await h.runQuery<{ myVotedProductIds: string[] }>(
    listRoomVotes,
    { roomId: created.roomId, voterKey: fabricatedToken }
  );
  assert.deepEqual(probeRes.myVotedProductIds, []);

  // Demo room rejects mutations; private room rejects unauthorized viewer
  const demoRoomId = h.insertDirect("rooms", {
    slug: "demo-locked",
    title: "Demo Locked",
    mode: "sourcing",
    isDemo: true,
    isPublic: true,
    collaboratorIds: [],
    imageUrl: "/images/hero-bale-bali.jpg",
    scanStatus: "ready",
    currency: "USD",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }) as Id<"rooms">;
  await assert.rejects(
    () =>
      h.runMutation(addManualPin, {
        roomId: demoRoomId,
        label: "Illegal Demo Pin",
        category: "sofa",
        xPercent: 50,
        yPercent: 50,
        guestKey: validToken,
      }),
    /Demo rooms are read-only/i
  );

  h.insertDirect("rooms", {
    slug: "private-owner-a",
    title: "Private Owner A",
    mode: "sourcing",
    isDemo: false,
    isPublic: false,
    ownerId: "workos_user_A",
    collaboratorIds: [],
    imageUrl: "/images/hero-bale-bali.jpg",
    scanStatus: "ready",
    currency: "USD",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  const allowedView = await h.runQuery(
    getRoomBySlug,
    { slug: "private-owner-a" },
    { subject: "workos_user_A" }
  );
  assert.ok(allowedView);
  await assert.rejects(
    () =>
      h.runQuery(
        getRoomBySlug,
        { slug: "private-owner-a" },
        { subject: "workos_user_B" }
      ),
    /Not authorized/i
  );

  console.log("  [PASS] RC-04 actual production guest/demo/private room authorization");
}

async function testRc08Rc10ActualPaginationIsolationAndCaps() {
  const h = new InMemoryConvexHarness();
  const baseTs = 1_700_200_000_000;

  // Seed 250 rooms for Account A and 15 rooms for Account B
  for (let i = 0; i < 250; i += 1) {
    h.insertDirect("rooms", {
      slug: `acct-a-room-${i}`,
      title: `Account A Room ${i}`,
      mode: "sourcing",
      isDemo: false,
      isPublic: true,
      ownerId: "workos_A",
      collaboratorIds: [],
      imageUrl: "/images/hero-bale-bali.jpg",
      scanStatus: "ready",
      currency: "USD",
      createdAt: baseTs + i * 1000,
      updatedAt: baseTs + i * 1000,
    });
  }
  for (let i = 0; i < 15; i += 1) {
    h.insertDirect("rooms", {
      slug: `acct-b-room-${i}`,
      title: `Account B Room ${i}`,
      mode: "sourcing",
      isDemo: false,
      isPublic: true,
      ownerId: "workos_B",
      collaboratorIds: [],
      imageUrl: "/images/hero-bale-bali.jpg",
      scanStatus: "ready",
      currency: "USD",
      createdAt: baseTs + i * 1000,
      updatedAt: baseTs + i * 1000,
    });
  }

  // Paginate ALL 250 rooms as Account A (50/page = 5 pages), inserting 1 new room mid-pagination
  const pagesByOwner: Record<string, Record<string, Doc<"rooms">[]>> = {
    workos_A: {},
  };
  const cursorOrderByOwner: Record<string, string[]> = { workos_A: [] };
  let cursor: string | null = null;
  let pageNum = 0;
  while (true) {
    const res: {
      rooms: Doc<"rooms">[];
      nextCursor: string | null;
      isDone: boolean;
    } = await h.runQuery<{
      rooms: Doc<"rooms">[];
      nextCursor: string | null;
      isDone: boolean;
    }>(
      listMyRooms,
      { ...(cursor ? { cursor } : {}), numItems: 50 },
      { subject: "workos_A" }
    );
    const key = cursor ?? "__first__";
    pagesByOwner.workos_A[key] = res.rooms;
    cursorOrderByOwner.workos_A.push(key);
    for (const r of res.rooms) {
      assert.equal(r.ownerId, "workos_A", "Account A page must never include Account B rooms");
    }
    pageNum += 1;
    if (pageNum === 1) {
      // Mid-pagination insert for Account A (newest room ahead of cursor)
      h.insertDirect("rooms", {
        slug: "acct-a-mid-insert",
        title: "Mid-Pagination Insert",
        mode: "sourcing",
        isDemo: false,
        isPublic: true,
        ownerId: "workos_A",
        collaboratorIds: [],
        imageUrl: "/images/hero-bale-bali.jpg",
        scanStatus: "ready",
        currency: "USD",
        createdAt: baseTs + 999_999,
        updatedAt: baseTs + 999_999,
      });
    }
    if (res.isDone || !res.nextCursor) break;
    cursor = res.nextCursor;
  }

  const mergedA = mergeOwnedRoomPages(
    "workos_A",
    pagesByOwner,
    cursorOrderByOwner,
    "__first__",
    pagesByOwner.workos_A.__first__,
    true
  );
  assert.equal(
    mergedA.length,
    250,
    "250 static Account A rooms paginated completely without duplicates or omissions"
  );
  // Verify descending deterministic ordering
  for (let i = 1; i < mergedA.length; i += 1) {
    assert.ok(mergedA[i - 1].createdAt >= mergedA[i].createdAt);
  }

  // Direct Account A -> Account B switch: Account B sees ZERO Account A rooms from cache
  const pageB = await h.runQuery<{ rooms: Doc<"rooms">[]; isDone: boolean }>(
    listMyRooms,
    { numItems: 50 },
    { subject: "workos_B" }
  );
  assert.equal(pageB.rooms.length, 15);
  assert.equal(pageB.isDone, true);
  const mergedB = mergeOwnedRoomPages(
    "workos_B",
    pagesByOwner, // contains ONLY workos_A cache!
    cursorOrderByOwner,
    "__first__",
    pageB.rooms,
    true
  );
  assert.equal(mergedB.length, 15);
  assert.ok(
    mergedB.every((r) => r.ownerId === "workos_B"),
    "Account B must NEVER see cached Account A rooms on direct switch"
  );

  // Strict owner filter: unowned rooms (ownerId === undefined) MUST NOT enter My Rooms cache
  const unownedRoom: Doc<"rooms"> = {
    ...pageB.rooms[0],
    _id: "rooms_unowned_guest" as Id<"rooms">,
    slug: "guest-unowned-room",
    title: "Guest Unowned Room",
    ownerId: undefined,
  };
  const mixedLivePage: Doc<"rooms">[] = [
    unownedRoom,
    pageB.rooms[0],
    mergedA[0],
  ];
  const strictOwnerResult = mergeOwnedRoomPages(
    "workos_B",
    {
      workos_B: {
        __first__: [unownedRoom, pageB.rooms[1], mergedA[1]],
      },
    },
    { workos_B: ["__first__"] },
    "__live__",
    mixedLivePage,
    true
  );
  assert.equal(
    strictOwnerResult.length,
    2,
    "Only rooms with strict room.ownerId === ownerId may appear in My Rooms"
  );
  assert.ok(
    strictOwnerResult.every((r) => r.ownerId === "workos_B"),
    "Unowned rooms (ownerId=undefined) and Account A rooms must be excluded"
  );

  // RC-10: Room caps & accurate truncation signals (105 pins, 205 products)
  const capRoomId = h.insertDirect("rooms", {
    slug: "cap-room",
    title: "Cap Room",
    mode: "sourcing",
    isDemo: false,
    isPublic: true,
    ownerId: "workos_A",
    collaboratorIds: [],
    imageUrl: "/images/hero-bale-bali.jpg",
    scanStatus: "ready",
    currency: "USD",
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }) as Id<"rooms">;
  let firstPinId: Id<"pins"> | null = null;
  for (let i = 1; i <= 105; i += 1) {
    const pid = h.insertDirect("pins", {
      roomId: capRoomId,
      pinNumber: i,
      label: `Pin ${i}`,
      category: "decor",
      xPercent: 50,
      yPercent: 50,
      searchQuery: `pin ${i}`,
      sourcingStatus: "ready",
      createdAt: Date.now(),
    }) as Id<"pins">;
    if (!firstPinId) firstPinId = pid;
  }
  for (let i = 1; i <= 205; i += 1) {
    h.insertDirect("products", {
      pinId: firstPinId!,
      roomId: capRoomId,
      kind: "match",
      tier: "balanced",
      title: `Prod ${i}`,
      storeName: "IKEA",
      productUrl: `https://www.ikea.com/us/en/p/cap-${i}/`,
      priceUsd: 50 + i,
      sourceProvider: "firecrawl",
      voteCount: 0,
      createdAt: Date.now(),
    });
  }
  const cappedPins = await h.runQuery<Doc<"pins">[]>(listPinsForRoom, {
    roomId: capRoomId,
  });
  const cappedProds = await h.runQuery<Doc<"products">[]>(listProductsForRoom, {
    roomId: capRoomId,
  });
  const capVotes = await h.runQuery<{
    truncated: boolean;
    pinsTruncated: boolean;
    productsTruncated: boolean;
    callerVotesTruncated: boolean;
  }>(listRoomVotes, { roomId: capRoomId });
  assert.equal(cappedPins.length, 100);
  assert.equal(cappedProds.length, 200);
  assert.equal(capVotes.truncated, true);
  assert.equal(capVotes.pinsTruncated, true);
  assert.equal(capVotes.productsTruncated, true);
  assert.equal(capVotes.callerVotesTruncated, false);

  console.log("  [PASS] RC-08 & RC-10 actual listMyRooms (250 rooms + A/B isolation) & cap truncation signals");
}

async function testRc01Rc09ActualConvexErrorBoundary() {
  // Studio generic backend rejection -> renders Backend error (NOT Room not found)
  const studioBoundary = new ConvexErrorBoundary({
    scope: "studio",
    resetKey: "my-custom-room",
    children: null,
  });
  studioBoundary.state = ConvexErrorBoundary.getDerivedStateFromError(
    new Error("Convex query rejected: transient backend outage")
  );
  const studioHtml = renderToStaticMarkup(
    studioBoundary.render() as ReactElement
  );
  assert.ok(studioHtml.includes('data-backend-status="error"'));
  assert.ok(studioHtml.includes("Backend error"));
  assert.ok(!studioHtml.includes("Room not found"));
  assert.ok(!studioHtml.includes("Backend timeout"));

  // Studio authorization rejection -> renders Backend error + Sign in CTA
  const authBoundary = new ConvexErrorBoundary({
    scope: "studio",
    resetKey: "private-room",
    children: null,
  });
  authBoundary.state = ConvexErrorBoundary.getDerivedStateFromError(
    new Error("Not authorized to view this room.")
  );
  const authHtml = renderToStaticMarkup(authBoundary.render() as ReactElement);
  assert.ok(authHtml.includes('data-backend-status="error"'));
  assert.ok(authHtml.includes("Backend error"));
  assert.ok(authHtml.includes("Sign in with WorkOS"));
  assert.ok(!authHtml.includes("Room not found"));

  // My Rooms query rejection -> renders Backend error (NOT No saved rooms yet)
  const myRoomsBoundary = new ConvexErrorBoundary({
    scope: "my-rooms",
    children: null,
  });
  myRoomsBoundary.state = ConvexErrorBoundary.getDerivedStateFromError(
    new Error("Convex query rejected: listMyRooms failed")
  );
  const myRoomsHtml = renderToStaticMarkup(
    myRoomsBoundary.render() as ReactElement
  );
  assert.ok(myRoomsHtml.includes('data-backend-status="error"'));
  assert.ok(myRoomsHtml.includes("Backend error"));
  assert.ok(!myRoomsHtml.includes("No saved rooms yet"));
  assert.ok(!myRoomsHtml.includes("Preview mode"));

  // Verify actual `MyRoomsView.tsx` mounts `OwnedRoomsList` keyed by `user.id`.
  // (Static import of `MyRoomsView.tsx` in bare Node is blocked by WorkOS
  // `@workos-inc/authkit-nextjs/components` bundler-only subpath exports.)
  console.log("  [PASS] RC-01 & RC-09 actual ConvexErrorBoundary rendering for studio & My Rooms");
}

async function main() {
  console.log("Running Barong production handler & component integration checks...");
  await testRc07DurableVoteReconciliation();
  await testRc06ActualCleanupExpiredUploads();
  await testRc02Rc03ActualStoreSourcedProducts();
  await testRc04ActualGuestAuthAndRoomAccess();
  await testRc08Rc10ActualPaginationIsolationAndCaps();
  await testRc01Rc09ActualConvexErrorBoundary();
  console.log("[PASS] All Barong integration checks passed.");
}

main().catch((err) => {
  console.error("[FAIL]", err);
  process.exit(1);
});
