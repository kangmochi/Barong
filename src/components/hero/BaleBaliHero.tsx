"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DEFAULT_DEMO_SLUG } from "@/components/convex/demo-data";
import { FrangipaniPetals } from "@/components/hero/FrangipaniPetals";
import { HeroNavbar } from "@/components/hero/HeroNavbar";

/**
 * Bale Bali scenic hero — clean wide-angle editorial composition (no pins),
 * smooth mouse-parallax + ambient sunlight breathing, translucent Barong
 * watermark, layered 3D frangipani petals, frosted-glass hover navbar,
 * refined two-tone headline and dual pill CTAs.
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
      {/* Wide edge-to-edge Bale Bali background with gentle parallax + ambient breathing */}
      <div
        role="img"
        aria-label="Bale Bali open-air living pavilion"
        className="animate-hero-breathe absolute -inset-3 bg-cover bg-center transition-transform duration-700 ease-out will-change-transform"
        style={{
          backgroundImage: `url(${HERO_IMAGE})`,
          transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(1.02)`,
        }}
      />

      {/* Warm golden morning sun-ray shimmer */}
      <div
        aria-hidden="true"
        className="animate-sunbeam-drift pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_72%_18%,rgba(246,196,83,0.20),transparent_58%)]"
      />

      {/* Subtle top & bottom dark gradient scrims */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-black/60 via-black/25 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-[#0f0c09] via-[#0f0c09]/60 to-transparent" />

      {/* Translucent center-upper Barong watermark (inspired by runcycle hero) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[40%] opacity-[0.08] transition-transform duration-1000 ease-out"
        style={{
          transform: `translate3d(calc(-50% + ${offset.x * -0.45}px), calc(-50% + ${offset.y * -0.45}px), 0)`,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/barong-logo-white.svg"
          alt=""
          width={220}
          height={220}
          className="h-40 w-40 object-contain md:h-52 md:w-52"
        />
      </div>

      {/* Layered 3D-swaying frangipani petals */}
      <FrangipaniPetals />

      {/* Transparent top navbar with frosted-glass hover dropdowns */}
      <HeroNavbar />

      {/* Bottom-left two-tone display headline (clean editorial punctuation) */}
      <div
        className={`absolute bottom-14 left-5 z-10 max-w-2xl transition-all duration-1000 ease-out md:bottom-16 md:left-12 ${
          mounted ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
        }`}
      >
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
      <div
        className={`absolute bottom-14 right-5 z-10 hidden max-w-sm text-right transition-all delay-150 duration-1000 ease-out md:bottom-16 md:right-12 md:block ${
          mounted ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
        }`}
      >
        <p className="text-sm leading-relaxed text-white/85 drop-shadow">
          Drop a room photo. Barong pins every piece to real stores and finds
          affordable alternatives tailored to your space.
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
