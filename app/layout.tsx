import type { Metadata } from "next";
import "./globals.css";
import "./ports.css";
import "leaflet/dist/leaflet.css";

export const metadata: Metadata = {
  title: "CYBERVISION | Security dashboard",
  description:
    "Check an IP address, inspect links, analyze files and review device activity in one place.",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
