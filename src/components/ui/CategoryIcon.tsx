import {
  Archive,
  Armchair,
  BedDouble,
  LampCeiling,
  Layers,
  Sofa,
  Sparkles,
  Table2,
  Tag,
  type LucideIcon,
} from "lucide-react";

/**
 * Maps pin categories (see VisionPinItemSchema in src/types/barong.ts) to
 * lucide icons. Unknown categories fall back to Tag.
 */

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  sofa: Sofa,
  chair: Armchair,
  bed: BedDouble,
  table: Table2,
  lighting: LampCeiling,
  rug: Layers,
  decor: Sparkles,
  storage: Archive,
  other: Tag,
};

export const PIN_CATEGORIES = [
  "sofa",
  "chair",
  "bed",
  "table",
  "lighting",
  "rug",
  "decor",
  "storage",
  "other",
] as const;

export function CategoryIcon({
  category,
  className,
}: {
  category: string;
  className?: string;
}) {
  const Icon = CATEGORY_ICONS[category] ?? Tag;
  return <Icon className={className} aria-hidden="true" />;
}
