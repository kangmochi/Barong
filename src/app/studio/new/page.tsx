import type { Metadata } from "next";
import { NewRoomFlow } from "@/components/upload/NewRoomFlow";

export const metadata: Metadata = {
  title: "Upload your room",
  description:
    "Drop a room photo. Mistral Vision pins the furniture, Firecrawl sources real stores, and Anchor Browser verifies live prices.",
};

export default function NewRoomPage() {
  return (
    <main className="min-h-screen bg-[#0f0c09]">
      <NewRoomFlow />
    </main>
  );
}
