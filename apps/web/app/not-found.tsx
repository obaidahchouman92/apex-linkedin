"use client";

import Link from "next/link";
import { Logo } from "../components/logo.tsx";
import { buttonLink } from "../components/ui.tsx";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6">
      <Logo className="mb-4 h-9 self-start" />
      <h1 className="font-heading text-3xl">Page not found</h1>
      <p className="text-muted">This page does not exist, or it was moved. Check the address, or start again from the first page.</p>
      <Link href="/" className={`${buttonLink} self-start`}>
        Go to the start page
      </Link>
    </main>
  );
}
