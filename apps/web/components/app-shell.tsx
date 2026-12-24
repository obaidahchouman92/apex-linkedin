"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { api } from "../lib/api.ts";
import type { Me } from "../lib/session.ts";
import { AssistantPanel } from "./assistant-panel.tsx";
import { Logo } from "./logo.tsx";
import { Button } from "./ui.tsx";

const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/create", label: "Create with AI" },
  { href: "/posts", label: "Posts" },
  { href: "/calendar", label: "Calendar" },
  { href: "/engagement", label: "Engagement" },
  { href: "/analytics", label: "Analytics" },
  { href: "/assistant", label: "Assistant" },
  { href: "/brand", label: "Brand profile" },
  { href: "/knowledge", label: "Knowledge base" },
  { href: "/linkedin", label: "LinkedIn" },
  { href: "/security", label: "Security" },
];

export function AppShell({ me, children }: { me: Me; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [clock, setClock] = useState(0);

  // A new account starts in UTC. The server uses the device's zone only if the user has not chosen one.
  const needsZone = me.timeZone === "UTC" && !me.isDemo;
  useEffect(() => {
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    if (!needsZone || !timeZone || timeZone === "UTC") return;
    void api<{ changed: boolean }>("me/time-zone/device", { method: "PUT", body: { timeZone } }).then((result) => {
      if (!result.ok || !result.data.changed) return;
      router.refresh();
      setClock((value) => value + 1);
    });
  }, [needsZone, router]);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_1fr]">
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:bg-surface focus:p-3">
        Skip to content
      </a>
      <div className="border-b border-line bg-surface lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between px-5 py-4 lg:py-7">
          <Logo className="h-7" />
          <Button
            variant="secondary"
            className="lg:hidden"
            aria-expanded={open}
            aria-controls="navigation"
            onClick={() => setOpen(!open)}
          >
            {open ? "Close" : "Menu"}
          </Button>
        </div>
        <div id="navigation" className={`${open ? "flex" : "hidden"} flex-col gap-6 px-3 pb-5 lg:flex`}>
          <nav aria-label="Main" className="flex flex-col gap-1">
            {NAV.map(({ href, label }) => {
              const current = pathname.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={current ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={`flex min-h-11 items-center rounded-pill px-4 text-sm ${current ? "bg-line font-medium" : "text-muted hover:bg-tint"}`}
                >
                  {label}
                </Link>
              );
            })}
          </nav>
          <div className="flex flex-col gap-2 border-t border-line px-2 pt-4 text-sm">
            <p className="truncate font-medium">{me.name}</p>
            <p className="truncate text-muted">{me.email}</p>
            {me.isDemo && <p className="text-link">Shared demo account</p>}
            <Button
              variant="secondary"
              onClick={async () => {
                await api("auth/sign-out", { body: {} });
                router.replace("/login");
                router.refresh();
              }}
            >
              Sign out
            </Button>
          </div>
        </div>
      </div>
      {/* A new key loads the page's times again after the zone was set. */}
      <main key={clock} id="content" className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-5 pt-8 pb-24 sm:px-8">
        {me.isDemo && (
          <p className="rounded-[var(--apex-radius-sm)] border border-line bg-surface px-4 py-3 text-sm">
            <strong>Shared demo account.</strong> Other visitors can see what you write here, so do not enter private information.
          </p>
        )}
        {children}
      </main>
      {pathname !== "/assistant" && <AssistantPanel />}
    </div>
  );
}
