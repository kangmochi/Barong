import type { RoomDoc } from "@/components/convex/functions";

/**
 * Pure owner-scoped room merging & stable deterministic ordering helper (RC-08).
 * Used directly by `OwnedRoomsList` in `MyRoomsView.tsx` and verified by
 * `scripts/integration-check.ts`.
 */
export function mergeOwnedRoomPages(
  ownerId: string,
  pagesByOwner: Record<string, Record<string, RoomDoc[]>>,
  cursorOrderByOwner: Record<string, string[]>,
  activeKey: string,
  currentPageRooms: RoomDoc[],
  includeLivePage: boolean
): RoomDoc[] {
  const pages = pagesByOwner[ownerId] ?? {};
  const order = cursorOrderByOwner[ownerId] ?? ["__first__"];
  const effectiveOrder = order.includes(activeKey)
    ? order
    : [...order, activeKey];
  const byId = new Map<string, RoomDoc>();
  for (const key of effectiveOrder) {
    const page =
      key === activeKey && includeLivePage
        ? currentPageRooms
        : (pages[key] ?? []);
    for (const room of page) {
      if (room.ownerId && room.ownerId !== ownerId) continue;
      byId.set(room._id, room);
    }
  }
  return [...byId.values()].sort(
    (a, b) => b.createdAt - a.createdAt || b._creationTime - a._creationTime
  );
}
