import type { Metadata } from "next";
import "leaflet/dist/leaflet.css";
import "./globals.css";
import "./driver.css";
import "./flows.css";
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "YesRide · Courier",
  description: "Your shifts, deliveries and earnings in YesRide.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head><link rel="preload" href="/vienna.png" as="image"/><link rel="preload" href="/atlas.png" as="image"/></head><body><span aria-hidden className="art preload-art"/>{children}</body>
    </html>
  );
}
