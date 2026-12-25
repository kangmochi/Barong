import type { Metadata } from "next";
import { ConvexErrorBoundary } from "@/components/convex/ConvexErrorBoundary";
import { getDemoRoomDetail } from "@/components/convex/demo-data";
import { StudioWorkspace } from "@/components/studio/StudioWorkspace";

/**
 * Studio room page — /studio/[slug]. Server wrapper that resolves metadata
 * and forwards the optional ?pin=N deep-link to the client workspace.
 */

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ pin?: string }>;
};

function prettifySlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const fixture = getDemoRoomDetail(slug);
  const title = fixture?.room.title ?? prettifySlug(slug);
  return {
    title: `${title} | Studio`,
    description:
      fixture?.room.roomStyleSummary ??
      "Interactive Barong workspace: pin every piece, source real stores, and discover affordable alternatives.",
    openGraph: {
      images: [fixture?.room.imageUrl || "/images/hero-bale-bali.jpg"],
    },
  };
}

export default async function StudioPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const { pin } = await searchParams;
  const parsedPin = pin ? Number.parseInt(pin, 10) : Number.NaN;

  return (
    <div className="min-h-screen bg-[#0f0c09]">
      <ConvexErrorBoundary scope="studio" resetKey={slug}>
        <StudioWorkspace
          slug={slug}
          initialPin={Number.isFinite(parsedPin) ? parsedPin : undefined}
        />
      </ConvexErrorBoundary>
    </div>
  );
}
