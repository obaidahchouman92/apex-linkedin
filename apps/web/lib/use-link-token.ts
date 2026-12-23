"use client";

import { useEffect, useState } from "react";

/** Reads a token from the part of the address after "#", then removes it from the address bar and history. */
export function useLinkToken(): string | null | undefined {
  const [token, setToken] = useState<string | null>();
  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get("token");
    // Runs twice in development. The second run finds an empty address, so keep the first value.
    setToken((previous) => previous ?? value);
    if (value) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  return token;
}
