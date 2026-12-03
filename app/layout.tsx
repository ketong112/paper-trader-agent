import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Paper Trader Agent — Agen Paper Trading Saham Ter-tokenisasi di Base",
  description:
    "Agen yang meriset dan memperdagangkan saham ter-tokenisasi di Base untukmu — dengan uang virtual. Paper trading, mark-to-market via Chainlink NAV (mainnet) + Alpaca. Dibangun untuk Base Stocks Maxxing Season.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
