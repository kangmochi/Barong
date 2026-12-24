"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DEFAULT_DEMO_SLUG } from "@/components/convex/demo-data";
import { BarongMark } from "@/components/hero/BarongMark";
import { FrangipaniPetals } from "@/components/hero/FrangipaniPetals";
import { HeroNavbar } from "@/components/hero/HeroNavbar";

/**
 * Bale Bali scenic hero — clean full-viewport editorial composition (no pins),
 * subtle mouse-parallax + slow ambient breathing motion, golden sunlight
 * shimmer, drifting 3D frangipani petals, frosted-glass hover navbar,
 * two-tone headline and dual pill CTAs.
 */

const HERO_IMAGE = "/images/hero-bale-bali.jpg";

export function BaleBaliHero() {
  const studioHref = `/studio/${DEFAULT_DEMO_SLUG}`;
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const handleMove = (e: MouseEvent) => {
      const nx = (e.clientX / window.innerWidth - 0.5) * -14;
      const ny = (e.clientY / window.innerHeight - 0.5) * -10;
      setOffset({ x: nx, y: ny });
    };
    window.addEventListener("mousemove", handleMove, { passive: true });
    return () => window.removeEventListener("mousemove", handleMove);
  }, []);

  return (
    <section className="relative h-[100vh] min-h-[640px] w-full overflow-hidden bg-[#0f0c09]">
      {/* Edge-to-edge Bale Bali background with gentle parallax + slow breathing */}
      <div
        role="img"
        aria-label="Bale Bali open-air living pavilion"
        className="animate-hero-breathe absolute -inset-4 bg-cover bg-center transition-transform duration-700 ease-out will-change-transform"
        style={{
          backgroundImage: `url(${HERO_IMAGE})`,
          transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(1.03)`,
        }}
      />

      {/* Warm golden morning sun-ray shimmer */}
      <div
        aria-hidden="true"
        className="animate-sunbeam-drift pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_75%_20%,rgba(246,196,83,0.18),transparent_58%)]"
      />

      {/* Subtle top & bottom dark gradient scrims for crisp legibility */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-black/60 via-black/25 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-[#0f0c09] via-[#0f0c09]/55 to-transparent" />

      {/* Subtle translucent center-upper geometric emblem watermark */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[38%] -translate-x-1/2 -translate-y-1/2 opacity-[0.09] transition-transform duration-1000 ease-out"
        style={{
          transform: `translate3d(calc(-50% + ${offset.x * -0.5}px), calc(-50% + ${offset.y * -0.5}px), 0)`,
        }}
      >
        <BarongMark className="h-36 w-36 text-white md:h-44 md:w-44" />
      </div>

      {/* Layered 3D-swaying frangipani petals */}
      <FrangipaniPetals />

      {/* Transparent top navbar with hover frosted-glass dropdowns */}
      <HeroNavbar />

      {/* Bottom-left two-tone display headline */}
      <div
        className={`absolute bottom-14 left-5 z-10 max-w-2xl transition-all duration-1000 ease-out md:bottom-16 md:left-12 ${
          mounted ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
        }`}
      >
        <p className="mb-3 text-xs font-medium uppercase tracking-[0.3em] text-[#e4c283] drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
          Bale Bali Living Pavilion
        </p>
        <h1 className="text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl md:text-7xl">
          <span className="block text-white drop-shadow-lg">
            Pin every piece.
          </span>
          <span className="block text-white/65">Stage your</span>
          <span className="block text-white/65">dream room.</span>
        </h1>
      </div>

      {/* Bottom-right subcopy + dual pill CTAs */}
      <div
        className={`absolute bottom-14 right-5 z-10 hidden max-w-sm text-right transition-all delay-150 duration-1000 ease-out md:bottom-16 md:right-12 md:block ${
          mounted ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
        }`}
      >
        <p className="text-sm leading-relaxed text-white/85 drop-shadow">
          Drop any room photo. Pin furniture to real stores, stage cheaper dupes
          in your space, and verify live prices in seconds.
        </p>
        <div className="mt-5 flex items-center justify-end gap-3">
          <Link
            href={studioHref}
            className="rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#18120d] shadow-lg transition duration-300 hover:scale-[1.03] hover:bg-white/95"
          >
            Try Demo Room
          </Link>
          <Link
            href="/studio/new"
            className="rounded-full border border-white/30 bg-white/10 px-5 py-2.5 text-sm font-medium text-white backdrop-blur-md transition duration-300 hover:scale-[1.03] hover:border-white/50 hover:bg-white/20"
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
