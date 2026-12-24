"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import type { Id } from "@convex/_generated/dataModel";
import {
  actionFunctions,
  pinFunctions,
  roomFunctions,
  seedFunctions,
  voteFunctions,
  type PinWithProducts,
  type RoomDetail,
  type RoomDoc,
} from "./functions";
import { DEMO_ROOMS, getDemoRoomDetail } from "./demo-data";
import {
  normalizePin,
  normalizeProduct,
  normalizeRoom,
  normalizeRoomList,
} from "./normalize";

/**
 * Data hooks for the Barong frontend.
 *
 * When `NEXT_PUBLIC_CONVEX_URL` is present the hooks subscribe to the live
 * Convex backend owned by Hermes. `useRoomDetail` composes three live queries
 * (room by slug + pins for room + products for room) into one RoomDetail view
 * model. Two graceful degradations keep every screen demoable:
 * - no Convex URL configured      -> local fixtures immediately ("preview")
 * - queries still pending after 8s -> local fixtures (backend not deployed
 *   yet); the moment live data arrives it takes over automatically.
 *
 * All mutations/actions throw a friendly error in preview mode — components
 * gate on `isLive` before calling them.
 */

export const isConvexConfigured = Boolean(process.env.NEXT_PUBLIC_CONVEX_URL);

const FIXTURE_FALLBACK_MS = 8000;

export type RoomDetailState = {
  detail: RoomDetail | null;
  isLoading: boolean;
  notFound: boolean;
  isLive: boolean;
};

/** True when a query has been pending longer than the fallback window. */
function useLoadingTimedOut(isWaiting: boolean): boolean {
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    if (!isWaiting) {
      setTimedOut(false);
      return;
    }
    const timer = setTimeout(() => setTimedOut(true), FIXTURE_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [isWaiting]);
  return timedOut;
}

function fixtureState(slug: string): RoomDetailState {
  const fixture = getDemoRoomDetail(slug);
  return {
    detail: fixture,
    isLoading: false,
    notFound: fixture === null,
    isLive: false,
  };
}

export function useDemoRooms(): {
  rooms: RoomDoc[];
  isLoading: boolean;
  isLive: boolean;
} {
  const query = useQuery(
    roomFunctions.listDemoRooms,
    isConvexConfigured ? {} : "skip"
  );
  const timedOut = useLoadingTimedOut(isConvexConfigured && query === undefined);

  return useMemo(() => {
    if (!isConvexConfigured || timedOut) {
      return { rooms: DEMO_ROOMS, isLoading: false, isLive: false };
    }
    if (query === undefined) {
      return { rooms: [], isLoading: true, isLive: true };
    }
    const live = normalizeRoomList(query);
    // Live backend reachable but not seeded yet: keep the demo browsable.
    if (live.length === 0) {
      return { rooms: DEMO_ROOMS, isLoading: false, isLive: false };
    }
    return { rooms: live, isLoading: false, isLive: true };
  }, [query, timedOut]);
}

export function useRoomDetail(slug: string): RoomDetailState {
  const roomQuery = useQuery(
    roomFunctions.getRoomBySlug,
    isConvexConfigured ? { slug } : "skip"
  );

  const room = useMemo(
    () => (roomQuery ? normalizeRoom(roomQuery) : null),
    [roomQuery]
  );
  const roomId = room?._id;

  const pinsQuery = useQuery(
    pinFunctions.listPinsForRoom,
    isConvexConfigured && roomId ? { roomId } : "skip"
  );
  const productsQuery = useQuery(
    pinFunctions.listProductsForRoom,
    isConvexConfigured && roomId ? { roomId } : "skip"
  );

  const waiting =
    isConvexConfigured &&
    (roomQuery === undefined ||
      (room !== null && (pinsQuery === undefined || productsQuery === undefined)));
  const timedOut = useLoadingTimedOut(waiting);

  return useMemo<RoomDetailState>(() => {
    if (!isConvexConfigured || timedOut) {
      return fixtureState(slug);
    }
    if (roomQuery === undefined) {
      return { detail: null, isLoading: true, notFound: false, isLive: true };
    }
    if (roomQuery === null || room === null) {
      // Live backend answered "no such room" — fall back to a known demo
      // fixture when one exists, otherwise honor the 404.
      const fixture = getDemoRoomDetail(slug);
      if (fixture) {
        return { detail: fixture, isLoading: false, notFound: false, isLive: false };
      }
      return { detail: null, isLoading: false, notFound: true, isLive: true };
    }
    if (pinsQuery === undefined || productsQuery === undefined) {
      return { detail: null, isLoading: true, notFound: false, isLive: true };
    }

    const products = productsQuery
      .map((p) => normalizeProduct(p))
      .filter((p): p is NonNullable<typeof p> => p !== null);
    const pins: PinWithProducts[] = pinsQuery
      .map((p) => normalizePin(p))
      .filter((p): p is PinWithProducts => p !== null)
      .map((pin) => ({
        ...pin,
        products: products.filter((product) => product.pinId === pin._id),
      }))
      .sort((a, b) => a.pinNumber - b.pinNumber);

    return {
      detail: { room, pins },
      isLoading: false,
      notFound: false,
      isLive: true,
    };
  }, [roomQuery, room, pinsQuery, productsQuery, slug, timedOut]);
}

export function useRoomVotes(roomId: Id<"rooms"> | null | undefined) {
  const votesQuery = useQuery(
    voteFunctions.listRoomVotes,
    isConvexConfigured && roomId ? { roomId } : "skip"
  );
  return useMemo(() => {
    if (!votesQuery) return [];
    return votesQuery;
  }, [votesQuery]);
}

function previewModeError(action: string): Error {
  return new Error(
    `${action} requires the live Convex backend. Start it with \`npx convex dev\` and set NEXT_PUBLIC_CONVEX_URL.`
  );
}

/**
 * All write operations in one place, typed exactly against the generated api.
 * Each wrapper throws a descriptive error while in preview mode so call sites
 * can stay unconditional.
 */
export function useBarongMutations() {
  const scanRoomAction = useAction(actionFunctions.scanRoom);
  const scanPointAction = useAction(actionFunctions.scanPoint);
  const runMastraSourcingAction = useAction(actionFunctions.runMastraSourcing);
  const sourceAlternativesForPinAction = useAction(
    actionFunctions.sourceAlternativesForPin
  );
  const verifyProductLiveAction = useAction(actionFunctions.verifyProductLive);
  const addManualPinMutation = useMutation(pinFunctions.addManualPin);
  const selectProductMutation = useMutation(pinFunctions.selectProductForPin);
  const deletePinMutation = useMutation(pinFunctions.deletePin);
  const toggleVoteMutation = useMutation(voteFunctions.toggleVote);
  const updateRoomSettingsMutation = useMutation(roomFunctions.updateRoomSettings);
  const createRoomMutation = useMutation(roomFunctions.createRoom);
  const generateUploadUrlMutation = useMutation(roomFunctions.generateUploadUrl);
  const seedDemoRoomsMutation = useMutation(seedFunctions.seedDemoRooms);

  return useMemo(() => {
    const guard = <A extends unknown[], R>(
      action: string,
      fn: ((...args: A) => Promise<R>) | null
    ) => {
      return async (...args: A): Promise<R> => {
        if (!isConvexConfigured || fn === null) {
          throw previewModeError(action);
        }
        return fn(...args);
      };
    };

    return {
      isLive: isConvexConfigured,
      scanRoom: guard("Room scan", scanRoomAction),
      scanPoint: guard("Point-to-scan", scanPointAction),
      runMastraSourcing: guard("Mastra sourcing", runMastraSourcingAction),
      sourceAlternativesForPin: guard(
        "Pin alternative sourcing",
        sourceAlternativesForPinAction
      ),
      verifyProductLive: guard("Live verification", verifyProductLiveAction),
      addManualPin: guard("Adding a pin", addManualPinMutation),
      selectProductForPin: guard("Selecting a product", selectProductMutation),
      deletePin: guard("Deleting a pin", deletePinMutation),
      toggleVote: guard("Voting", toggleVoteMutation),
      updateRoomSettings: guard("Updating room settings", updateRoomSettingsMutation),
      createRoom: guard("Creating a room", createRoomMutation),
      generateUploadUrl: guard("Generating an upload URL", generateUploadUrlMutation),
      seedDemoRooms: guard("Seeding demo rooms", seedDemoRoomsMutation),
    };
  }, [
    scanRoomAction,
    scanPointAction,
    runMastraSourcingAction,
    sourceAlternativesForPinAction,
    verifyProductLiveAction,
    addManualPinMutation,
    selectProductMutation,
    deletePinMutation,
    toggleVoteMutation,
    updateRoomSettingsMutation,
    createRoomMutation,
    generateUploadUrlMutation,
    seedDemoRoomsMutation,
  ]);
}

export type { Id };
