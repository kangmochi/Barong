import Link from "next/link";
import { DEFAULT_DEMO_SLUG } from "@/components/convex/demo-data";
import { HeroNavbar } from "@/components/hero/HeroNavbar";

/**
 * Bale Bali scenic hero — clean, calm, rock-solid editorial composition:
 * original Bale Daja photo with true framing (no zoom, no wobble/parallax,
 * no center watermark, no falling petals, no pins on hero), frosted-glass
 * hover navbar, refined two-tone headline, and dual pill CTAs.
 */

const HERO_IMAGE = "/images/hero-bale-bali.jpg";

export function BaleBaliHero() {
  const studioHref = `/studio/${DEFAULT_DEMO_SLUG}`;

  return (
    <section className="relative aspect-[16/10] min-h-[420px] w-full overflow-hidden bg-[#0f0c09] sm:aspect-[16/9] lg:h-[min(100svh,56.25vw)] lg:min-h-[600px]">
      {/* True-scale Bale Bali background — zero zoom, zero wobble */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={HERO_IMAGE}
        alt="Bale Bali open-air living pavilion"
        className="absolute inset-0 h-full w-full object-cover object-center"
      />

      {/* Subtle top & bottom dark gradient scrims for crisp legibility */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/60 via-black/25 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-[#0f0c09] via-[#0f0c09]/55 to-transparent" />

      {/* Transparent top navbar with frosted-glass hover dropdowns */}
      <HeroNavbar />

      {/* Bottom-left two-tone display headline */}
      <div className="absolute bottom-14 left-5 z-10 max-w-2xl md:bottom-16 md:left-12">
        <p className="mb-3 text-xs font-medium uppercase tracking-[0.3em] text-[#e4c283] drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
          Bale Bali Living Pavilion
        </p>
        <h1 className="text-4xl font-semibold leading-[1.06] tracking-tight sm:text-6xl md:text-7xl">
          <span className="block text-white drop-shadow-lg">
            Pin every piece,
          </span>
          <span className="block text-white/65">stage your</span>
          <span className="block text-white/65">dream room</span>
        </h1>
      </div>

      {/* Bottom-right subcopy & dual pill CTAs */}
      <div className="absolute bottom-14 right-5 z-10 hidden max-w-sm text-right md:bottom-16 md:right-12 md:block">
        <p className="text-sm leading-relaxed text-white/85 drop-shadow">
          Drop a room photo. Barong pins every piece to real stores and finds
          affordable alternatives tailored to your space.
        </p>
        <div className="mt-5 flex items-center justify-end gap-3">
          <Link
            href={studioHref}
            className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#18120d] shadow-lg transition duration-200 hover:bg-white/90"
          >
            Try Demo Room
          </Link>
          <Link
            href="/studio/new"
            className="rounded-full border border-white/30 bg-white/10 px-5 py-2.5 text-sm font-medium text-white backdrop-blur-md transition duration-200 hover:border-white/50 hover:bg-white/20"
          >
            Upload Your Room
          </Link>
        </div>
      </div>

      {/* Mobile CTAs */}
      <div className="absolute bottom-5 left-5 right-5 z-10 flex items-center gap-2.5 md:hidden">
        <Link
          href={studioHref}
          className="flex-1 rounded-full bg-white py-2.5 text-center text-sm font-semibold text-[#18120d]"
        >
          Try Demo Room
        </Link>
        <Link
          href="/studio/new"
          className="flex-1 rounded-full border border-white/30 bg-white/10 py-2.5 text-center text-sm font-medium text-white backdrop-blur-md"
        >
          Upload Your Room
        </Link>
      </div>
    </section>
  );
}
