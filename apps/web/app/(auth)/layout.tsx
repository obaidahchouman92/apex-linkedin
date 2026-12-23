import type { ReactNode } from "react";
import { Logo } from "../../components/logo.tsx";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-8 px-5 py-12">
      <Logo className="h-9 self-start" />
      <div className="flex flex-col gap-6 rounded-card border border-line bg-surface p-6 sm:p-8">{children}</div>
    </main>
  );
}
