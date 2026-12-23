"use client";

import Link from "next/link";
import { type FormEvent, type ReactNode, useState } from "react";
import { Alert, Button } from "./ui.tsx";

type Props = {
  title: string;
  description?: string;
  submit: string;
  /** Returns an error message, or nothing on success. */
  onSubmit: (values: Record<string, string>) => Promise<string | void>;
  children: ReactNode;
  footer?: ReactNode;
};

export function AuthForm({ title, description, submit, onSubmit, children, footer }: Props) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([k, v]) => [k, String(v)]));
    const message = await onSubmit(values);
    setBusy(false);
    if (message) setError(message);
  }

  return (
    <>
      <header className="flex flex-col gap-2">
        <h1 className="font-heading text-3xl leading-tight">{title}</h1>
        {description && <p className="text-sm text-muted">{description}</p>}
      </header>
      {/* POST, so that a password can never end up in the address bar if scripts fail to load. */}
      <form onSubmit={handle} method="post" className="flex flex-col gap-4">
        {children}
        {error && <Alert kind="error">{error}</Alert>}
        <Button type="submit" busy={busy}>
          {submit}
        </Button>
      </form>
      {footer && <div className="flex flex-col gap-2 text-sm text-muted">{footer}</div>}
    </>
  );
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="font-medium text-link underline underline-offset-2">
      {children}
    </Link>
  );
}
