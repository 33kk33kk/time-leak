import type { Metadata, Viewport } from "next";
import {
  IBM_Plex_Mono,
  Noto_Sans_JP,
  Noto_Serif_JP,
  Teko,
} from "next/font/google";
import { Providers } from "@/components/Providers";
import "./globals.css";

const display = Teko({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

const prestige = Noto_Serif_JP({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-prestige",
  display: "swap",
});

const body = Noto_Sans_JP({
  subsets: ["latin"],
  weight: ["400", "500", "700"],
  variable: "--font-body",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TIME",
  description: "Lifespan-as-currency survival and investment game.",
  applicationName: "TIME",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#c5ccd4",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ja"
      className={`${display.variable} ${prestige.variable} ${body.variable} ${mono.variable}`}
    >
      <body className="font-body min-h-dvh antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
