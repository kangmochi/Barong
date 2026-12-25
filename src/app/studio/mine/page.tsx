import type { Metadata } from "next";
import { ConvexErrorBoundary } from "@/components/convex/ConvexErrorBoundary";
import { MyRoomsView } from "@/components/studio/MyRoomsView";

export const metadata: Metadata = {
  title: "My Rooms",
  description:
    "View and manage your saved Barong rooms linked to your WorkOS account.",
};

export default function MyRoomsPage() {
  return (
    <main className="min-h-screen bg-[#0f0c09]">
      <ConvexErrorBoundary scope="my-rooms">
        <MyRoomsView />
      </ConvexErrorBoundary>
    </main>
  );
}
