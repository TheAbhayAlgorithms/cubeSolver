import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: "AGY // Rubik's Cube Solver (Rust + WASM)",
  description:
    "High-performance, minimalist client-side Rubik's Cube solver powered by Rust, WebAssembly, and Kociemba's Two-Phase algorithm.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-black text-neutral-100 font-sans">
        {children}
      </body>
    </html>
  );
}
