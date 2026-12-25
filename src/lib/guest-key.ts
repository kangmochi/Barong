"use client";

/**
 * Generates and persists a stable, high-entropy per-browser guest session key
 * in localStorage (`barong_guest_key`). Used for guest-created room ownership
 * and per-actor rate limiting / voting when not signed in with WorkOS.
 */

const STORAGE_KEY = "barong_guest_key";
let fallbackSessionKey: string | null = null;

function generateRandomGuestKey(): string {
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
      ""
    );
    return `guest_${hex}`;
  }
  return `guest_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
}

export function getOrCreateGuestKey(): string {
  if (typeof window === "undefined") return "";
  try {
    const existing = window.localStorage.getItem(STORAGE_KEY)?.trim();
    if (existing && /^[a-zA-Z0-9_-]{16,128}$/.test(existing)) {
      return existing;
    }
    const fresh = generateRandomGuestKey();
    window.localStorage.setItem(STORAGE_KEY, fresh);
    return fresh;
  } catch {
    if (!fallbackSessionKey) {
      fallbackSessionKey = generateRandomGuestKey();
    }
    return fallbackSessionKey;
  }
}
