"use client";

import { Alert, Button } from "../components/ui.tsx";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6">
      <h1 className="font-heading text-3xl">Something went wrong</h1>
      <Alert kind="error">This page could not be loaded. Your saved work is not affected.</Alert>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
