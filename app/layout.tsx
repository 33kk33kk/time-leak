import type { Metadata } from "next";
import { IBM_Plex_Mono, Instrument_Serif } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const display = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-display",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TIME LEAK",
  description: "Lifespan-as-currency survival and investment game.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${display.variable} ${mono.variable}`}>
      <body className="min-h-screen antialiased">
        <header className="border-b border-white/10">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-6 px-6 py-4">
            <Link
              href="/"
              className="font-display text-2xl tracking-tight text-life"
            >
              TIME LEAK
            </Link>
            <nav className="flex items-center gap-5 text-sm text-stone-400">
              <Link href="/" className="transition hover:text-life">
                Life
              </Link>
              <Link href="/invest" className="transition hover:text-life">
                Invest
              </Link>
              <Link href="/snatch" className="transition hover:text-life">
                Snatch
              </Link>
            </nav>
          </div>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
