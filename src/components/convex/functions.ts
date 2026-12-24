import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";

/**
 * BARONG — Convex function references used by the Mistral frontend.
 *
 * References come from the generated `convex/_generated/api` (owned by Hermes /
 * Mandor — imported read-only here), so every call site is typed exactly
 * against the validators in `convex/*.ts`. Composed view-model types used by
 * the UI live here as well.
 *
 * Backend map (see docs/HANDOFF_HERMES.md):
 * - rooms:  listDemoRooms, listMyRooms, getRoomBySlug (room doc only),
 *           createRoom (returns Id<"rooms">), generateUploadUrl (string),
 *           updateRoomSettings
 * - pins:   listPinsForRoom, listProductsForPin, listProductsForRoom,
 *           addManualPin, selectProductForPin, deletePin
 * - votes:  toggleVote, listRoomVotes
 * - actions: scanRoom (room rescan), scanPoint (point-to-scan at x/y),
 *           runMastraSourcing (full Mastra pipeline re-run),
 *           verifyProductLive (Anchor Browser; args: productId only)
 * - seed:   seedDemoRooms
 */

export type RoomDoc = Doc<"rooms">;
export type PinDoc = Doc<"pins">;
export type ProductDoc = Doc<"products">;
export type VoteDoc = Doc<"votes">;
export type BrowserVerificationDoc = Doc<"browserVerifications">;

/** A pin together with the products sourced for it (matches + dupes). */
export type PinWithProducts = PinDoc & { products: ProductDoc[] };

/** Composed room detail assembled client-side from three live queries. */
export type RoomDetail = {
  room: RoomDoc;
  pins: PinWithProducts[];
};

export const roomFunctions = {
  listDemoRooms: api.rooms.listDemoRooms,
  listMyRooms: api.rooms.listMyRooms,
  getRoomBySlug: api.rooms.getRoomBySlug,
  createRoom: api.rooms.createRoom,
  generateUploadUrl: api.rooms.generateUploadUrl,
  updateRoomSettings: api.rooms.updateRoomSettings,
} as const;

export const pinFunctions = {
  listPinsForRoom: api.pins.listPinsForRoom,
  listProductsForPin: api.pins.listProductsForPin,
  listProductsForRoom: api.pins.listProductsForRoom,
  addManualPin: api.pins.addManualPin,
  selectProductForPin: api.pins.selectProductForPin,
  deletePin: api.pins.deletePin,
} as const;

export const voteFunctions = {
  toggleVote: api.votes.toggleVote,
  listRoomVotes: api.votes.listRoomVotes,
} as const;

export const actionFunctions = {
  scanRoom: api.actions.scanRoom,
  scanPoint: api.actions.scanPoint,
  runMastraSourcing: api.actions.runMastraSourcing,
  sourceAlternativesForPin: api.actions.sourceAlternativesForPin,
  verifyProductLive: api.actions.verifyProductLive,
} as const;

export const seedFunctions = {
  seedDemoRooms: api.seed.seedDemoRooms,
} as const;

export type { Id };
