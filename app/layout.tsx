import type { Metadata } from "next";
import {
  Bricolage_Grotesque,
  Noto_Sans,
  Noto_Sans_Devanagari,
} from "next/font/google";
import "./globals.css";

const display = Bricolage_Grotesque({
  subsets: ["latin"],
  variable: "--font-display-face",
  display: "swap",
});
const body = Noto_Sans({
  subsets: ["latin"],
  variable: "--font-body-face",
  display: "swap",
});
const deva = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-deva-face",
  display: "swap",
});

export const metadata: Metadata = {
  title: "InternRadar",
  description:
    "Watches Nepali company career pages and alerts when a new internship appears.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${body.variable} ${deva.variable}`}
    >
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
