import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import {
  SITE_URL,
  SITE_NAME,
  SITE_DESCRIPTION,
  SITE_LOCALE,
  YAYASAN_NAME,
} from "@/lib/site";

const jakartaSans = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
  display: "swap",
});

// `verification.google` is only emitted when the env var is set, so the
// production build stays clean until a real GSC verification token is added.
const googleSiteVerification =
  process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Sistem Absensi Al-Maghfirah | Yayasan Al-Maghfirah",
    template: "%s | Absensi Al-Maghfirah",
  },
  description: SITE_DESCRIPTION,
  keywords: [
    "Yayasan Al-Maghfirah",
    "Sistem Absensi",
    "Absensi Karyawan",
    "Kehadiran",
    "Yayasan",
  ],
  authors: [{ name: YAYASAN_NAME }],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: SITE_LOCALE,
    siteName: SITE_NAME,
    url: `${SITE_URL}/`,
    title: "Sistem Absensi Al-Maghfirah | Yayasan Al-Maghfirah",
    description: SITE_DESCRIPTION,
    // Explicit static image (public/og-image.png): an extension-bearing
    // public asset that the proxy does not gate, so crawlers can fetch it
    // without a session. The app/opengraph-image.tsx route is kept as the
    // source of truth; public/og-image.png is its pre-rendered copy.
    images: [
      {
        url: `${SITE_URL}/og-image.png`,
        width: 1200,
        height: 630,
        alt: "Absensi Al-Maghfirah — Sistem absensi Yayasan Al-Maghfirah",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Sistem Absensi Al-Maghfirah | Yayasan Al-Maghfirah",
    description: SITE_DESCRIPTION,
    site: "@almaghfirah",
    images: [`${SITE_URL}/og-image.png`],
  },
  robots: {
    index: true,
    follow: true,
  },
  ...(googleSiteVerification
    ? { verification: { google: googleSiteVerification } }
    : {}),
  icons: {
    icon: "/logo-almaghfirah.png",
    apple: "/logo-almaghfirah.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body
        className={`${jakartaSans.variable} font-sans antialiased bg-slate-100 text-slate-800 selection:bg-emerald-500 selection:text-white`}
      >
        {children}
        <Toaster />
      </body>
    </html>
  );
}
