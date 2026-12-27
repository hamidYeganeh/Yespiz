import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "YesRide · Courier",
  description: "Manage your courier application and restaurant invitations.",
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
