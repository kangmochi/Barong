"use client";

import { ChevronDown, Menu, Plus, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AuthControls } from "@/components/auth/AuthControls";
import { useDemoRooms } from "@/components/convex/hooks";
import { DEFAULT_DEMO_SLUG } from "@/components/convex/demo-data";
import { BarongMark } from "@/components/hero/BarongMark";
import { cn } from "@/components/ui/cn";
import { MobileDrawer } from "@/components/ui/MobileDrawer";

/**
 * Transparent top navbar over the hero: geometric Barong mark, centered links
 * with frosted-glass dropdown cards, WorkOS sign-in and the solid white
 * "Open Studio" pill. Mobile collapses into a drawer.
 */

type DropdownLink = {
  href: string;
  label: string;
  description: string;
};

const FROSTED_CARD =
  "backdrop-blur-md bg-[#18120d]/70 border border-white/15 rounded-2xl";

function NavDropdown({
  label,
  links,
}: {
  label: string;
  links: DropdownLink[];
}) {
  const [open, setOpen] = useState(false);

  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 rounded-full px-3 py-2 text-sm text-white/85 transition hover:bg-white/10 hover:text-white"
      >
        {label}
        <ChevronDown
          className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")}
          aria-hidden="true"
        />
      </button>
      {open ? (
        <div
          className={cn(
            "animate-rise-in absolute left-1/2 top-full z-50 mt-2 w-72 -translate-x-1/2 p-2 shadow-2xl",
            FROSTED_CARD
          )}
        >
          {links.map((link) => (
            <Link
              key={link.href + link.label}
              href={link.href}
              onClick={() => setOpen(false)}
              className="block rounded-xl px-4 py-3 transition hover:bg-white/10"
            >
              <span className="block text-sm font-medium text-white">
                {link.label}
              </span>
              <span className="mt-0.5 block text-xs text-white/55">
                {link.description}
              </span>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function HeroNavbar() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { rooms } = useDemoRooms();

  const demoLinks: DropdownLink[] = rooms.map((room) => ({
    href: `/studio/${room.slug}`,
    label: room.title,
    description:
      room.mode === "staging"
        ? "Virtual staging canvas"
        : "Sourced demo room, click any pin to explore",
  }));

  const studioLinks: DropdownLink[] = [
    {
      href: `/studio/${DEFAULT_DEMO_SLUG}`,
      label: "Open Studio",
      description: "Jump into the Bale Bali demo workspace",
    },
    {
      href: "/studio/new",
      label: "New Room",
      description: "Upload a photo and scan it with Mistral Vision",
    },
    {
      href: "/#demo-rooms",
      label: "Browse Demo Rooms",
      description: "See all seeded demo spaces",
    },
  ];

  return (
    <header className="absolute inset-x-0 top-0 z-40 bg-gradient-to-b from-black/50 to-transparent">
      <nav className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 md:px-8">
        <Link
          href="/"
          aria-label="Barong home"
          className="text-white transition hover:opacity-80"
        >
          <BarongMark />
        </Link>

        <div className="hidden items-center gap-1 md:flex">
          <NavDropdown label="Studio" links={studioLinks} />
          <NavDropdown label="Demo Rooms" links={demoLinks} />
          <Link
            href="/#how-it-works"
            className="rounded-full px-3 py-2 text-sm text-white/85 transition hover:bg-white/10 hover:text-white"
          >
            How it works
          </Link>
        </div>

        <div className="hidden items-center gap-2 md:flex">
          <AuthControls />
          <Link
            href={`/studio/${DEFAULT_DEMO_SLUG}`}
            className="rounded-full bg-white px-5 py-2 text-sm font-semibold text-[#18120d] shadow-lg transition hover:bg-white/90"
          >
            Open Studio
          </Link>
        </div>

        <button
          type="button"
          aria-label="Open menu"
          onClick={() => setDrawerOpen(true)}
          className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 text-white md:hidden"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
      </nav>

      <MobileDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="barong"
      >
        <div className="flex flex-col gap-1">
          <p className="mb-2 flex items-center gap-1.5 text-xs uppercase tracking-[0.2em] text-white/50">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Studio
          </p>
          {studioLinks.map((link) => (
            <Link
              key={link.href + link.label}
              href={link.href}
              onClick={() => setDrawerOpen(false)}
              className="rounded-xl px-3 py-2.5 text-sm text-white/85 transition hover:bg-white/10"
            >
              {link.label}
            </Link>
          ))}
          <p className="mb-2 mt-5 flex items-center gap-1.5 text-xs uppercase tracking-[0.2em] text-white/50">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Demo Rooms
          </p>
          {demoLinks.map((link) => (
            <Link
              key={link.href + link.label}
              href={link.href}
              onClick={() => setDrawerOpen(false)}
              className="rounded-xl px-3 py-2.5 text-sm text-white/85 transition hover:bg-white/10"
            >
              {link.label}
            </Link>
          ))}
          <Link
            href="/#how-it-works"
            onClick={() => setDrawerOpen(false)}
            className="mt-5 rounded-xl px-3 py-2.5 text-sm text-white/85 transition hover:bg-white/10"
          >
            How it works
          </Link>
          <div className="mt-6 border-t border-white/10 pt-5">
            <AuthControls />
            <Link
              href={`/studio/${DEFAULT_DEMO_SLUG}`}
              onClick={() => setDrawerOpen(false)}
              className="mt-4 block rounded-full bg-white px-5 py-2.5 text-center text-sm font-semibold text-[#18120d]"
            >
              Open Studio
            </Link>
          </div>
        </div>
      </MobileDrawer>
    </header>
  );
}
