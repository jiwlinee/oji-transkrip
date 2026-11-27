import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Oji Transkrip — Transkrip Audio & Video ke Teks (Groq Whisper)",
  description:
    "Aplikasi web modern untuk transkripsi audio dan video ke teks serta subtitle SRT menggunakan Web Audio API dan Groq Whisper Large V3 Turbo.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="min-h-screen flex flex-col">{children}</body>
    </html>
  );
}
