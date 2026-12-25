"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import type { Id } from "@convex/_generated/dataModel";
import {
  actionFunctions,
  pinFunctions,
  roomFunctions,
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

export type BackendStatus =
  | "live"
  | "preview"
  | "timeout"
  | "error"
  | "empty"
  | "not_found";

export type RoomDetailState = {
  detail: RoomDetail | null;
  isLoading: boolean;
  notFound: boolean;
  isLive: boolean;
  backendStatus: BackendStatus;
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

/**
 * Fallback view model when Convex is unconfigured ("preview") or timed out
 * ("timeout"). NEVER converts a timeout or preview miss on a custom user room
 * slug into `notFound: true` — `notFound` is reserved strictly for a live
 * backend answering `null`.
 */
function fixtureState(
  slug: string,
  backendStatus: "preview" | "timeout"
): RoomDetailState {
  const fixture = getDemoRoomDetail(slug);
  return {
    detail: fixture,
    isLoading: false,
    notFound: false,
    isLive: false,
    backendStatus,
  };
}

export function useDemoRooms(): {
  rooms: RoomDoc[];
  isLoading: boolean;
  isLive: boolean;
  backendStatus: BackendStatus;
} {
  const query = useQuery(
    roomFunctions.listDemoRooms,
    isConvexConfigured ? {} : "skip"
  );
  const timedOut = useLoadingTimedOut(isConvexConfigured && query === undefined);

  return useMemo(() => {
    if (!isConvexConfigured) {
      return {
        rooms: DEMO_ROOMS,
        isLoading: false,
        isLive: false,
        backendStatus: "preview",
      };
    }
    if (timedOut) {
      return {
        rooms: DEMO_ROOMS,
        isLoading: false,
        isLive: false,
        backendStatus: "timeout",
      };
    }
    if (query === undefined) {
      return {
        rooms: [],
        isLoading: true,
        isLive: true,
        backendStatus: "live",
      };
    }
    const live = normalizeRoomList(query);
    if (live.length === 0) {
      return {
        rooms: DEMO_ROOMS,
        isLoading: false,
        isLive: false,
        backendStatus: "empty",
      };
    }
    return {
      rooms: live,
      isLoading: false,
      isLive: true,
      backendStatus: "live",
    };
  }, [query, timedOut]);
}

export function useMyRooms(
  cursor: string | null = null,
  numItems = 24
): {
  rooms: RoomDoc[];
  nextCursor: string | null;
  isDone: boolean;
  isLoading: boolean;
  isLive: boolean;
  backendStatus: BackendStatus;
} {
  const query = useQuery(
    roomFunctions.listMyRooms,
    isConvexConfigured
      ? { ...(cursor ? { cursor } : {}), numItems }
      : "skip"
  );
  const timedOut = useLoadingTimedOut(isConvexConfigured && query === undefined);

  return useMemo(() => {
    if (!isConvexConfigured) {
      return {
        rooms: [],
        nextCursor: null,
        isDone: true,
        isLoading: false,
        isLive: false,
        backendStatus: "preview",
      };
    }
    if (timedOut) {
      return {
        rooms: [],
        nextCursor: null,
        isDone: true,
        isLoading: false,
        isLive: false,
        backendStatus: "timeout",
      };
    }
    if (query === undefined) {
      return {
        rooms: [],
        nextCursor: null,
        isDone: false,
        isLoading: true,
        isLive: true,
        backendStatus: "live",
      };
    }
    const rooms = normalizeRoomList(query.rooms);
    return {
      rooms,
      nextCursor: query.nextCursor ?? null,
      isDone: Boolean(query.isDone),
      isLoading: false,
      isLive: true,
      backendStatus: rooms.length === 0 ? "empty" : "live",
    };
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
    if (!isConvexConfigured) {
      return fixtureState(slug, "preview");
    }
    if (timedOut) {
      return fixtureState(slug, "timeout");
    }
    if (roomQuery === undefined) {
      return {
        detail: null,
        isLoading: true,
        notFound: false,
        isLive: true,
        backendStatus: "live",
      };
    }
    if (roomQuery === null || room === null) {
      // Live backend answered "no such room" — distinguish unseeded demo slug
      // ("empty") from genuine 404 ("not_found").
      const fixture = getDemoRoomDetail(slug);
      if (fixture) {
        return {
          detail: fixture,
          isLoading: false,
          notFound: false,
          isLive: false,
          backendStatus: "empty",
        };
      }
      return {
        detail: null,
        isLoading: false,
        notFound: true,
        isLive: true,
        backendStatus: "not_found",
      };
    }
    if (pinsQuery === undefined || productsQuery === undefined) {
      return {
        detail: null,
        isLoading: true,
        notFound: false,
        isLive: true,
        backendStatus: "live",
      };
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
      backendStatus: "live",
    };
  }, [roomQuery, room, pinsQuery, productsQuery, slug, timedOut]);
}

export function useRoomVotes(
  roomId: Id<"rooms"> | null | undefined,
  voterKey?: string
) {
  const votesQuery = useQuery(
    voteFunctions.listRoomVotes,
    isConvexConfigured && roomId ? { roomId, voterKey } : "skip"
  );
  return useMemo(() => {
    if (!votesQuery) {
      return {
        counts: {} as Record<string, number>,
        myVotedProductIds: [] as string[],
        truncated: false,
        pinsTruncated: false,
        productsTruncated: false,
        callerVotesTruncated: false,
      };
    }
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
  ]);
}

export type { Id };
