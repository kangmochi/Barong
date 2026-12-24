import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Classname combiner shared by all Barong components. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
