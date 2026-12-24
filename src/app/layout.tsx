import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { ConvexClientProvider } from "@/components/convex/ConvexClientProvider";
import { SentryBootstrap } from "@/components/sentry/SentryBootstrap";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://barong-nu.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Barong | Pin every piece, stage your dream room",
    template: "%s | Barong",
  },
  description:
    "Drop a room photo. Barong pins every piece to real stores and finds affordable alternatives tailored to your space.",
  keywords: [
    "interior design",
    "virtual staging",
    "furniture sourcing",
    "Bali",
    "room makeover",
    "affordable furniture alternatives",
  ],
  openGraph: {
    type: "website",
    siteName: "Barong",
    title: "Barong | Pin every piece, stage your dream room",
    description:
      "Drop a room photo. Barong pins every piece to real stores and finds affordable alternatives tailored to your space.",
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
    title: "Barong | Pin every piece, stage your dream room",
    description:
      "Drop a room photo. Barong pins every piece to real stores and finds affordable alternatives tailored to your space.",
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
