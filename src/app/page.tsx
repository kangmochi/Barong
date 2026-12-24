import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Camera, MousePointerClick, Store } from "lucide-react";
import { BaleBaliHero } from "@/components/hero/BaleBaliHero";
import { BarongMark } from "@/components/hero/BarongMark";
import { DemoRoomGrid } from "@/components/rooms/DemoRoomGrid";
import { BatikBackdrop, BatikDivider } from "@/components/ui/BatikPattern";

export const metadata: Metadata = {
  title: "Barong | Pin every piece, stage your dream room",
  description:
    "Drop a room photo. Barong pins every piece to real stores and finds affordable alternatives tailored to your space.",
  openGraph: {
    images: ["/images/hero-bale-bali.jpg"],
  },
};

const STEPS = [
  {
    step: "01",
    icon: Camera,
    title: "Drop a room photo",
    description:
      "Upload any room or start from a curated Nusantara space. Mistral 5 Flash scans the photo and pins every visible furniture piece.",
  },
  {
    step: "02",
    icon: MousePointerClick,
    title: "Pin and source live",
    description:
      "Click any spot to add a pin. Firecrawl and Mastra source real store listings alongside budget-friendly alternatives for every piece.",
  },
  {
    step: "03",
    icon: Store,
    title: "Verify and curate",
    description:
      "Confirm live store price and stock with Anchor Browser, swap in smart alternatives, and track the full room against your budget.",
  },
];

export default function HomePage() {
  return (
    <main className="bg-[#0f0c09] text-white">
      <BaleBaliHero />

      {/* Demo rooms with subtle Batik Kawung ambiance */}
      <section
        id="demo-rooms"
        className="relative overflow-hidden py-24"
      >
        <BatikBackdrop opacityClassName="opacity-[0.045]" />
        <div className="relative z-10 mx-auto max-w-7xl px-5 md:px-8">
          <p className="text-xs font-medium uppercase tracking-[0.3em] text-[#d9b46d]">
            Demo Rooms
          </p>
          <h2 className="mt-3 max-w-xl text-3xl font-semibold tracking-tight text-white md:text-4xl">
            Step inside a styled space
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/65">
            Every demo room is a live workspace. Click the numbered pins to see
            real store matches, affordable alternatives, and live Anchor Browser
            verification.
          </p>
          <div className="mt-10">
            <DemoRoomGrid />
          </div>
        </div>
      </section>

      <BatikDivider />

      {/* How it works — warm Batik woven backdrop + interactive step cards */}
      <section
        id="how-it-works"
        className="relative overflow-hidden bg-gradient-to-b from-[#17110c] via-[#1a130d] to-[#120d09] py-24"
      >
        <BatikBackdrop opacityClassName="opacity-[0.075]" />
        <div className="relative z-10 mx-auto max-w-7xl px-5 md:px-8">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.3em] text-[#d9b46d]">
                How it works
              </p>
              <h2 className="mt-3 max-w-xl text-3xl font-semibold tracking-tight text-white md:text-4xl">
                From photo to shoppable room in three steps
              </h2>
            </div>
            <Link
              href="/studio/new"
              className="group inline-flex w-fit items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#18120d] shadow-xl transition duration-300 hover:scale-[1.03] hover:bg-white/95"
            >
              Upload your room
              <ArrowRight
                className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1"
                aria-hidden="true"
              />
            </Link>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {STEPS.map((item) => (
              <div
                key={item.title}
                className="group relative overflow-hidden rounded-3xl border border-[#c9a25e]/20 bg-[#18120d]/80 p-7 backdrop-blur-md transition duration-500 hover:-translate-y-1 hover:border-[#c9a25e]/50 hover:bg-[#1f1710]/90 hover:shadow-[0_18px_50px_rgba(201,162,94,0.12)]"
              >
                {/* Delicate corner batik diamond accent */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-5 top-5 font-mono text-xs tracking-widest text-[#c9a25e]/45 transition group-hover:text-[#e4c283]"
                >
                  {item.step}
                </span>
                <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#c9a25e]/35 bg-[#c9a25e]/12 text-[#e8c98a] transition duration-300 group-hover:scale-105 group-hover:border-[#e4c283]/60 group-hover:bg-[#c9a25e]/20">
                  <item.icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="text-lg font-semibold text-white">
                  {item.title}
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-white/65">
                  {item.description}
                </p>
                <div className="mt-6 h-px w-12 bg-gradient-to-r from-[#c9a25e]/60 to-transparent transition-all duration-500 group-hover:w-24" />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer with subtle batik weave border */}
      <footer className="relative overflow-hidden border-t border-[#c9a25e]/20 bg-[#0d0a07]">
        <BatikBackdrop opacityClassName="opacity-[0.04]" />
        <div className="relative z-10 mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-5 py-12 md:flex-row md:items-center md:px-8">
          <div className="text-white/90">
            <BarongMark />
            <p className="mt-2.5 max-w-sm text-xs leading-relaxed text-white/55">
              Pin every piece, stage your dream room. Built for Build Break
              Week 2.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-white/50">
            {[
              "Convex",
              "Firecrawl",
              "Anchor Browser",
              "WorkOS",
              "Sentry",
              "Mastra",
              "Mistral 5 Flash",
            ].map((partner) => (
              <span
                key={partner}
                className="rounded-full border border-[#c9a25e]/20 bg-[#18120d]/70 px-3 py-1 text-[11px] text-white/65"
              >
                {partner}
              </span>
            ))}
          </div>
        </div>
      </footer>
    </main>
  );
}
