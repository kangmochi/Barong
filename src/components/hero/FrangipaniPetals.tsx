import { cn } from "@/components/ui/cn";

/**
 * Drifting frangipani petals over the hero. Positions are deterministic
 * (index-seeded) so server and client render identical markup — no hydration
 * mismatch. Motion comes from the `.animate-petal-drift` keyframes in
 * globals.css; negative delays start petals mid-flight on first paint.
 */

type PetalSpec = {
  left: string;
  size: number;
  duration: string;
  delay: string;
  opacity: number;
  hue: "white" | "gold";
};

const PETALS: PetalSpec[] = [
  { left: "4%", size: 18, duration: "19s", delay: "-3s", opacity: 0.7, hue: "white" },
  { left: "12%", size: 12, duration: "24s", delay: "-11s", opacity: 0.5, hue: "gold" },
  { left: "21%", size: 22, duration: "17s", delay: "-7s", opacity: 0.65, hue: "white" },
  { left: "33%", size: 14, duration: "22s", delay: "-15s", opacity: 0.45, hue: "white" },
  { left: "45%", size: 20, duration: "20s", delay: "-2s", opacity: 0.6, hue: "gold" },
  { left: "58%", size: 12, duration: "26s", delay: "-9s", opacity: 0.5, hue: "white" },
  { left: "67%", size: 24, duration: "18s", delay: "-13s", opacity: 0.7, hue: "white" },
  { left: "76%", size: 15, duration: "23s", delay: "-5s", opacity: 0.55, hue: "gold" },
  { left: "85%", size: 19, duration: "21s", delay: "-17s", opacity: 0.6, hue: "white" },
  { left: "93%", size: 13, duration: "25s", delay: "-8s", opacity: 0.5, hue: "white" },
];

function Petal({ spec }: { spec: PetalSpec }) {
  return (
    <span
      aria-hidden="true"
      className="animate-petal-drift pointer-events-none absolute top-[-8%] block"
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
        className="drop-shadow-sm"
      >
        <path
          d="M12 2 C18.5 6.5 20 15 12 22 C4 15 5.5 6.5 12 2 Z"
          fill={spec.hue === "gold" ? "#f6c453" : "#fff8f0"}
          fillOpacity="0.95"
        />
        <circle cx="12" cy="12" r="2.4" fill={spec.hue === "gold" ? "#fff8f0" : "#f6c453"} />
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
