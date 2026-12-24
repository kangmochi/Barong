import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { ConvexClientProvider } from "@/components/convex/ConvexClientProvider";
import { SentryBootstrap } from "@/components/sentry/SentryBootstrap";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Barong — Pin every piece. Stage your dream room.",
    template: "%s — Barong",
  },
  description:
    "Drop any room photo. Pin furniture to real stores, stage cheaper dupes in your space, and walk through your makeover.",
  keywords: [
    "interior design",
    "virtual staging",
    "furniture sourcing",
    "Bali",
    "room makeover",
    "cheaper dupes",
  ],
  openGraph: {
    type: "website",
    siteName: "Barong",
    title: "Barong — Pin every piece. Stage your dream room.",
    description:
      "Drop any room photo. Pin furniture to real stores, stage cheaper dupes in your space, and walk through your makeover.",
    images: [
      {
        url: "/images/hero-bale-bali.jpg",
        width: 1600,
        height: 900,
        alt: "Bale Bali living pavilion styled with rattan and teak furniture",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Barong — Pin every piece. Stage your dream room.",
    description:
      "Drop any room photo. Pin furniture to real stores, stage cheaper dupes in your space.",
    images: ["/images/hero-bale-bali.jpg"],
  },
};

export const viewport: Viewport = {
  themeColor: "#0f0c09",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen bg-[#0f0c09] text-white antialiased">
        <SentryBootstrap />
        <ConvexClientProvider>{children}</ConvexClientProvider>
      </body>
    </html>
  );
}
