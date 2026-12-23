"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./api.ts";

/** Loads data and keeps the newest answer, even if an older request finishes later. */
export function useApi<T>(path: string) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let current = true;
    void api<T>(path).then((result) => {
      if (!current) return;
      setState((old) => (result.ok ? { data: result.data } : { ...old, error: result.error }));
    });
    return () => {
      current = false;
    };
  }, [path, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { ...state, reload };
}
