"use client";

import { type FormEvent, type ReactNode, useState } from "react";
import { Alert, Button } from "./ui.tsx";

type Props = {
  submit: string;
  danger?: boolean;
  onSubmit: (values: Record<string, string>) => Promise<string | void>;
  children: ReactNode;
};

export function InlineForm({ submit, danger = false, onSubmit, children }: Props) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError(undefined);
    const message = await onSubmit(Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v)])));
    setBusy(false);
    if (message) setError(message);
    else form.reset();
  }

  return (
    <form onSubmit={handle} method="post" className="flex max-w-xl flex-col gap-4">
      {children}
      {error && <Alert kind="error">{error}</Alert>}
      <Button type="submit" busy={busy} variant={danger ? "danger" : "primary"} className="self-start">
        {submit}
      </Button>
    </form>
  );
}
