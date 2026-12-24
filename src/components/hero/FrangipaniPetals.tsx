import { cn } from "@/components/ui/cn";

/**
 * Layered 3D-swaying frangipani (kamboja) petals drifting across the Bale Bali
 * hero. Deterministic index-seeded specs prevent hydration mismatches while
 * depth blur + varied drift speeds create a living atmospheric foreground.
 */

type PetalSpec = {
  left: string;
  size: number;
  duration: string;
  delay: string;
  opacity: number;
  hue: "white" | "gold";
  blur?: boolean;
};

const PETALS: PetalSpec[] = [
  { left: "3%", size: 16, duration: "16s", delay: "-2s", opacity: 0.78, hue: "white" },
  { left: "9%", size: 11, duration: "23s", delay: "-11s", opacity: 0.45, hue: "gold", blur: true },
  { left: "16%", size: 22, duration: "14s", delay: "-6s", opacity: 0.85, hue: "white" },
  { left: "24%", size: 13, duration: "21s", delay: "-14s", opacity: 0.5, hue: "white", blur: true },
  { left: "31%", size: 19, duration: "17s", delay: "-4s", opacity: 0.75, hue: "gold" },
  { left: "39%", size: 15, duration: "19s", delay: "-9s", opacity: 0.65, hue: "white" },
  { left: "47%", size: 24, duration: "15s", delay: "-1s", opacity: 0.82, hue: "white" },
  { left: "54%", size: 12, duration: "24s", delay: "-16s", opacity: 0.48, hue: "gold", blur: true },
  { left: "61%", size: 20, duration: "16s", delay: "-7s", opacity: 0.78, hue: "white" },
  { left: "68%", size: 14, duration: "20s", delay: "-12s", opacity: 0.6, hue: "gold" },
  { left: "74%", size: 23, duration: "15s", delay: "-3s", opacity: 0.85, hue: "white" },
  { left: "80%", size: 11, duration: "25s", delay: "-18s", opacity: 0.45, hue: "white", blur: true },
  { left: "86%", size: 18, duration: "17s", delay: "-8s", opacity: 0.75, hue: "gold" },
  { left: "92%", size: 15, duration: "21s", delay: "-13s", opacity: 0.65, hue: "white" },
  { left: "97%", size: 20, duration: "18s", delay: "-5s", opacity: 0.7, hue: "white" },
];

function Petal({ spec }: { spec: PetalSpec }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "animate-petal-drift pointer-events-none absolute top-[-10%] block will-change-transform",
        spec.blur && "blur-[1.2px]"
      )}
      style={{
        left: spec.left,
        animationDuration: spec.duration,
        animationDelay: spec.delay,
        opacity: spec.opacity,
      }}
    >
      <svg
        width={spec.size}
        height={spec.size}
        viewBox="0 0 24 24"
        fill="none"
        className="drop-shadow-[0_2px_6px_rgba(0,0,0,0.28)]"
      >
        <path
          d="M12 2 C18.5 6.5 20 15 12 22 C4 15 5.5 6.5 12 2 Z"
          fill={spec.hue === "gold" ? "#f6c453" : "#fffaf2"}
          fillOpacity="0.96"
        />
        <circle
          cx="12"
          cy="13"
          r="2.6"
          fill={spec.hue === "gold" ? "#fffaf2" : "#f6c453"}
        />
      </svg>
    </span>
  );
}

export function FrangipaniPetals({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-0 overflow-hidden", className)}
    >
      {PETALS.map((spec, index) => (
        <Petal key={index} spec={spec} />
      ))}
    </div>
  );
}
