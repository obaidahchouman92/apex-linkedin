"use client";

import { type PostProvider, type PostStatus, statusLabel } from "@apex/shared";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { useId } from "react";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger"; busy?: boolean };

export function Button({ variant = "primary", busy = false, className = "", children, disabled, ...props }: ButtonProps) {
  const styles = {
    primary: "bg-ink text-white hover:bg-navy",
    secondary: "border border-ink/20 bg-surface text-ink hover:bg-tint",
    danger: "border border-danger/40 bg-surface text-danger hover:bg-danger-tint",
  }[variant];
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || busy}
      aria-busy={busy}
      className={`inline-flex min-h-11 items-center justify-center rounded-pill px-5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${focus} ${styles} ${className}`}
    >
      {busy ? "Working…" : children}
    </button>
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string };

export function Field({ label, hint, ...props }: FieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...props}
        className={`min-h-11 rounded-[var(--apex-radius-sm)] border border-ink/25 bg-surface px-3 text-base ${focus}`}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export function Alert({ kind, children }: { kind: "error" | "success" | "info"; children: ReactNode }) {
  const styles = {
    error: "border-danger/40 bg-danger-tint text-danger",
    success: "border-success/40 bg-success-tint text-success",
    info: "border-line bg-tint text-ink",
  }[kind];
  return (
    <div role={kind === "error" ? "alert" : "status"} className={`rounded-[var(--apex-radius-sm)] border px-4 py-3 text-sm ${styles}`}>
      {children}
    </div>
  );
}

export function Card({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 sm:p-6">
      <header className="flex flex-col gap-1">
        <h2 className="font-heading text-xl">{title}</h2>
        {description && <p className="text-sm text-muted">{description}</p>}
      </header>
      {children}
    </section>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <p role="status" className="animate-pulse py-4 text-sm text-muted">
      {label}…
    </p>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-[var(--apex-radius-sm)] bg-tint px-4 py-6 text-center text-sm text-muted">{children}</p>;
}

type TextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string };

export function TextArea({ label, hint, ...props }: TextAreaProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <textarea
        id={id}
        rows={4}
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...props}
        className={`rounded-[var(--apex-radius-sm)] border border-ink/25 bg-surface px-3 py-2 text-base ${focus}`}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & { label: string };

export function Select({ label, children, ...props }: SelectProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <select
        id={id}
        {...props}
        className={`min-h-11 rounded-[var(--apex-radius-sm)] border border-ink/25 bg-surface px-3 text-base ${focus}`}
      >
        {children}
      </select>
    </div>
  );
}

export function StatusBadge({ status, provider }: { status: PostStatus; provider: PostProvider }) {
  const styles = {
    draft: "bg-tint text-muted",
    pending_approval: "bg-line text-link",
    scheduled: "bg-accent text-ink",
    published: "bg-success-tint text-success",
    failed: "bg-danger-tint text-danger",
  }[status];
  return (
    <span className={`inline-block rounded-pill px-3 py-1 text-xs font-medium whitespace-nowrap ${styles}`}>
      {statusLabel(status, provider)}
    </span>
  );
}

/** For a post that is only simulated. */
export function MockTag() {
  return <span className="inline-block rounded-pill border border-ink/25 bg-surface px-2 text-xs font-medium text-ink">Mock</span>;
}

/** Links that look like buttons. */
export const buttonLink =
  "inline-flex min-h-11 items-center justify-center rounded-pill bg-ink px-5 py-2 text-sm font-medium text-white hover:bg-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link";

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="font-heading text-3xl">{title}</h1>
      {children}
    </header>
  );
}

export function Pager(props: { offset: number; pageSize: number; total: number; onChange: (offset: number) => void }) {
  const { offset, pageSize, total, onChange } = props;
  if (total <= pageSize) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3">
      <Button variant="secondary" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - pageSize))}>
        Previous
      </Button>
      <p className="text-sm text-muted">
        {offset + 1} to {Math.min(offset + pageSize, total)} of {total}
      </p>
      <Button variant="secondary" disabled={offset + pageSize >= total} onClick={() => onChange(offset + pageSize)}>
        Next
      </Button>
    </nav>
  );
}
