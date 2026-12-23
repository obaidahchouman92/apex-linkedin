import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "APEX LinkedIn platform",
  description: "Create, approve and schedule LinkedIn content.",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // The security policy uses a new nonce per request, so pages cannot be built in advance.
  await connection();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
