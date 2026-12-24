import type { ReactNode } from "react";
import { cn } from "@/components/ui/cn";

type Sponsor = {
  name: string;
  logo: ReactNode;
};

const SPONSORS: Sponsor[] = [
  {
    name: "Convex",
    logo: (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" aria-hidden="true">
        <path
          d="M12 2.5 20.5 7.4v9.2L12 21.5 3.5 16.6V7.4L12 2.5Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M12 7.2 16.5 9.8v4.4L12 16.8 7.5 14.2V9.8L12 7.2Z"
          fill="currentColor"
          fillOpacity="0.85"
        />
      </svg>
    ),
  },
  {
    name: "Firecrawl",
    logo: (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" aria-hidden="true">
        <path
          d="M12.6 2.5c.3 3.4-2.2 5.1-3.3 7.2-.8 1.5-.3 3.5 1.2 4.3-.3-1.4.4-2.6 1.5-3.4.3 2 2.4 2.8 2.4 5.1 0 2.5-2 4.3-4.6 4.3-3.1 0-5.3-2.5-5.3-5.7 0-4.2 3.4-7.6 8.1-11.8Z"
          fill="currentColor"
          fillOpacity="0.9"
        />
        <path
          d="M15.4 8.2c2.1 1.7 3.6 4.1 3.6 6.8 0 3.5-2.7 6.5-6.6 6.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    name: "Anchor Browser",
    logo: (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" aria-hidden="true">
        <circle cx="12" cy="5.5" r="2.2" stroke="currentColor" strokeWidth="1.7" />
        <path
          d="M12 7.7v12.8M7.5 11.2h9M5 14.5c.7 3.7 3.4 6 7 6s6.3-2.3 7-6"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    name: "WorkOS",
    logo: (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" aria-hidden="true">
        <path
          d="M3.5 7.5 7.4 17l4.6-8.5L16.6 17l3.9-9.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    name: "Sentry",
    logo: (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" aria-hidden="true">
        <path
          d="M12.8 4.2a1 1 0 0 0-1.7 0L3.4 17.5a1 1 0 0 0 .9 1.5h3.1a6.4 6.4 0 0 0-1.9-4.6l1.7-2.9a9.6 9.6 0 0 1 3.4 7.5h2.7a12.3 12.3 0 0 0-4.7-9.7l1.8-3.1 6.7 11.3h-2.1"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    name: "Mastra",
    logo: (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" aria-hidden="true">
        <path
          d="M4 18.5V6.5l8 6 8-6v12"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="17" r="1.8" fill="currentColor" />
      </svg>
    ),
  },
  {
    name: "Mistral",
    logo: (
      <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" aria-hidden="true">
        <rect x="3" y="4" width="4" height="4" fill="currentColor" />
        <rect x="17" y="4" width="4" height="4" fill="currentColor" />
        <rect x="3" y="9" width="8" height="4" fill="currentColor" />
        <rect x="13" y="9" width="8" height="4" fill="currentColor" />
        <rect x="3" y="14" width="4" height="4" fill="currentColor" />
        <rect x="10" y="14" width="4" height="4" fill="currentColor" />
        <rect x="17" y="14" width="4" height="4" fill="currentColor" />
      </svg>
    ),
  },
];

function SponsorItem({ sponsor }: { sponsor: Sponsor }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-2.5 rounded-full border border-[#c9a25e]/20 bg-[#18120d]/75 px-4 py-2 text-xs font-medium tracking-wide text-white/75 transition hover:border-[#c9a25e]/45 hover:text-white">
      <span className="text-[#e4c283]">{sponsor.logo}</span>
      <span>{sponsor.name}</span>
    </span>
  );
}

/**
 * Seamless infinite horizontal sponsor ticker (running text + SVG logos) with
 * faded left/right edges and pause-on-hover.
 */
export function SponsorMarquee({ className }: { className?: string }) {
  return (
    <div
      aria-label="Powered by partner technologies"
      className={cn(
        "group relative w-full overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_12%,black_88%,transparent)]",
        className
      )}
    >
      <div className="animate-barong-marquee flex w-max items-center gap-3 group-hover:[animation-play-state:paused]">
        {[0, 1].map((dup) => (
          <div
            key={dup}
            aria-hidden={dup === 1 ? "true" : undefined}
            className="flex shrink-0 items-center gap-3 pr-3"
          >
            {SPONSORS.map((sponsor) => (
              <SponsorItem key={`${dup}-${sponsor.name}`} sponsor={sponsor} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
