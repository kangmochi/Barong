"use client";

import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { LayoutGrid, LogOut, User } from "lucide-react";
import Link from "next/link";
import { cn } from "@/components/ui/cn";

/**
 * Soft-auth controls for the navbar: guests see a "Sign in" link (WorkOS
 * AuthKit, 1 click); signed-in users see "My Rooms", their identity, and sign-out.
 * Uses a native anchor for `/sign-in` so Next.js never prefetches the 307
 * redirect to WorkOS via CORS.
 */
export function AuthControls({ className }: { className?: string }) {
  const { user, loading, signOut } = useAuth();

  if (loading || !user) {
    return (
      <a
        href="/sign-in"
        className={cn(
          "rounded-full px-4 py-2 text-sm font-medium text-white/85 transition hover:bg-white/10 hover:text-white",
          loading && "opacity-75",
          className
        )}
      >
        Sign in
      </a>
    );
  }

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Link
        href="/studio/mine"
        className="inline-flex items-center gap-1.5 rounded-full border border-[#c9a25e]/40 bg-[#c9a25e]/15 px-3 py-1.5 text-xs font-semibold text-[#e8c98a] transition hover:bg-[#c9a25e]/25"
      >
        <LayoutGrid className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>My Rooms</span>
      </Link>
      <span className="flex max-w-[160px] items-center gap-1.5 truncate rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs text-white/85 backdrop-blur-md">
        <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{user.firstName ?? user.email}</span>
      </span>
      <button
        type="button"
        onClick={() => void signOut()}
        aria-label="Sign out"
        title="Sign out"
        className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 text-white/70 transition hover:bg-white/10 hover:text-white"
      >
        <LogOut className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
