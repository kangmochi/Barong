import Link from "next/link";
import { DEFAULT_DEMO_SLUG } from "@/components/convex/demo-data";
import { FrangipaniPetals } from "@/components/hero/FrangipaniPetals";
import { HeroNavbar } from "@/components/hero/HeroNavbar";
import { cn } from "@/components/ui/cn";

/**
 * Bale Bali scenic hero — full-viewport edge-to-edge photo with top & bottom
 * dark gradient scrims, drifting frangipani petals, interactive numbered pins
 * over the rattan lamp / teak daybed / coffee table, two-tone headline and
 * dual pill CTAs. Background: /images/hero-bale-bali.jpg.
 */

const HERO_IMAGE = "/images/hero-bale-bali.jpg";

function HeroPin({
  number,
  label,
  href,
  className,
}: {
  number: string;
  label: string;
  href: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "group absolute z-20 -translate-x-1/2 -translate-y-1/2",
        className
      )}
      aria-label={`${label} — open in studio`}
    >
      <span className="relative flex h-11 w-11 items-center justify-center">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/25 opacity-60 [animation-duration:2.5s]" />
        <span className="relative flex h-11 w-11 items-center justify-center rounded-full border border-white/40 bg-white/15 text-xs font-bold text-white shadow-lg backdrop-blur-md transition duration-300 group-hover:scale-110 group-hover:bg-white/30">
          {number}
        </span>
      </span>
      <span className="pointer-events-none absolute left-1/2 top-full z-30 mt-2 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/15 bg-[#18120d]/80 px-3 py-1 text-[11px] font-medium text-white opacity-0 shadow-lg backdrop-blur-md transition duration-300 group-hover:opacity-100">
        {label}
      </span>
    </Link>
  );
}

export function BaleBaliHero() {
  const studioHref = `/studio/${DEFAULT_DEMO_SLUG}`;

  return (
    <section className="relative h-[100vh] min-h-[640px] w-full overflow-hidden bg-[#0f0c09]">
      {/* Edge-to-edge background photo */}
      <div
        role="img"
        aria-label="Bale Bali open-air living pavilion with rattan lamp, carved teak daybed and coffee table"
        className="absolute inset-0 bg-cover bg-center"
        style={{ backgroundImage: `url(${HERO_IMAGE})` }}
      />

      {/* Subtle top & bottom dark gradient scrims */}
      <div className="absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-black/60 via-black/25 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-[#0f0c09] via-[#0f0c09]/55 to-transparent" />

      {/* Drifting frangipani petals */}
      <FrangipaniPetals />

      {/* Transparent top navbar */}
      <HeroNavbar />

      {/* Interactive hero pins: rattan lamp, teak daybed, coffee table */}
      <HeroPin
        number="01"
        label="Woven Rattan Pendant Lamp"
        href={`${studioHref}?pin=1`}
        className="left-[53%] top-[28%]"
      />
      <HeroPin
        number="02"
        label="Carved Teak Daybed"
        href={`${studioHref}?pin=2`}
        className="left-[33%] top-[63%]"
      />
      <HeroPin
        number="03"
        label="Solid Teak Coffee Table"
        href={`${studioHref}?pin=3`}
        className="left-[52%] top-[68%]"
      />

      {/* Bottom-left two-tone headline */}
      <div className="absolute bottom-14 left-5 z-10 max-w-2xl md:bottom-16 md:left-12">
        <p className="mb-3 text-xs font-medium uppercase tracking-[0.3em] text-[#e4c283] drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
          Bale Bali Living Pavilion
        </p>
        <h1 className="text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl md:text-7xl">
          <span className="block text-white drop-shadow-lg">
            Pin every piece.
          </span>
          <span className="block text-white/55 drop-shadow-lg">Stage your</span>
          <span className="block text-white/55 drop-shadow-lg">
            dream room.
          </span>
        </h1>
      </div>

      {/* Bottom-right copy & dual pill CTAs */}
      <div className="absolute bottom-14 right-5 z-10 flex max-w-sm flex-col items-end gap-4 md:bottom-16 md:right-12">
        <p className="hidden text-right text-sm leading-relaxed text-white/70 drop-shadow md:block">
          Drop a room photo. Barong pins every piece to real stores — then
          stages cheaper dupes right in your space.
        </p>
        <div className="flex flex-wrap justify-end gap-3">
          <Link
            href={studioHref}
            className="rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#18120d] shadow-xl transition hover:bg-white/90"
          >
            Try Demo Room
          </Link>
          <Link
            href="/studio/new"
            className="rounded-full border border-white/25 bg-white/10 px-6 py-3 text-sm font-semibold text-white backdrop-blur-md transition hover:bg-white/20"
          >
            Upload Your Room
          </Link>
        </div>
      </div>
    </section>
  );
}
