import type { Metadata } from "next";
import Link from "next/link";
import { Camera, MousePointerClick, Store } from "lucide-react";
import { BaleBaliHero } from "@/components/hero/BaleBaliHero";
import { BarongMark } from "@/components/hero/BarongMark";
import { DemoRoomGrid } from "@/components/rooms/DemoRoomGrid";

export const metadata: Metadata = {
  title: "Barong — Pin every piece. Stage your dream room.",
  description:
    "Drop any room photo. Pin furniture to real stores, stage cheaper dupes in your space, and walk through your makeover.",
  openGraph: {
    images: ["/images/hero-bale-bali.jpg"],
  },
};

const STEPS = [
  {
    icon: Camera,
    title: "1. Drop a room photo",
    description:
      "Upload any room or start from a demo space. Mistral Vision scans the photo and pins every furniture piece.",
  },
  {
    icon: MousePointerClick,
    title: "2. Pin & source",
    description:
      "Click any spot to add a pin. Firecrawl + Mastra source real store matches and cheaper dupes for each pin.",
  },
  {
    icon: Store,
    title: "3. Verify & stage",
    description:
      "Verify live price and stock with Anchor Browser, swap in dupes, and track everything against your budget.",
  },
];

export default function HomePage() {
  return (
    <main className="bg-[#0f0c09]">
      <BaleBaliHero />

      {/* Demo rooms */}
      <section id="demo-rooms" className="mx-auto max-w-7xl px-5 py-20 md:px-8">
        <p className="text-xs font-medium uppercase tracking-[0.3em] text-[#c9a25e]">
          Demo Rooms
        </p>
        <h2 className="mt-3 max-w-xl text-3xl font-semibold tracking-tight text-white md:text-4xl">
          Step inside a styled space
        </h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/60">
          Every demo room is a live workspace: click the numbered pins to see
          real store matches, cheaper dupes and Anchor Browser verification.
        </p>
        <div className="mt-8">
          <DemoRoomGrid />
        </div>
      </section>

      {/* How it works */}
      <section
        id="how-it-works"
        className="border-t border-white/10 bg-[#18120d]/40"
      >
        <div className="mx-auto max-w-7xl px-5 py-20 md:px-8">
          <p className="text-xs font-medium uppercase tracking-[0.3em] text-[#c9a25e]">
            How it works
          </p>
          <h2 className="mt-3 max-w-xl text-3xl font-semibold tracking-tight text-white md:text-4xl">
            From photo to shoppable room in three steps
          </h2>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {STEPS.map((step) => (
              <div
                key={step.title}
                className="rounded-3xl border border-white/10 bg-[#18120d]/70 p-6 backdrop-blur-md"
              >
                <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl border border-[#c9a25e]/40 bg-[#c9a25e]/10 text-[#e8c98a]">
                  <step.icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="text-base font-semibold text-white">
                  {step.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-white/60">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-10">
            <Link
              href="/studio/new"
              className="inline-flex rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#18120d] shadow-xl transition hover:bg-white/90"
            >
              Upload your room
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-5 py-10 md:flex-row md:items-center md:px-8">
          <div className="text-white/90">
            <BarongMark />
            <p className="mt-2 max-w-sm text-xs leading-relaxed text-white/50">
              Pin every piece. Stage your dream room. Built for Build Break
              Week 2.
            </p>
          </div>
          <p className="max-w-md text-xs leading-relaxed text-white/40">
            Powered by Convex · Firecrawl · Anchor Browser · WorkOS · Sentry ·
            Mastra · Mistral Vision
          </p>
        </div>
      </footer>
    </main>
  );
}
