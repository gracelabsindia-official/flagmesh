"use client";

import { useCallback, useEffect, useEffectEvent, useState } from "react";

import { ApiError } from "@/services/api";

export interface ApiState<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  /** When the data was last fetched successfully. Shown so users can judge staleness. */
  fetchedAt: Date | null;
  reload: () => void;
}

/** Fetch on mount and when `deps` change; optional polling for live views. */
export function useApi<T>(
  load: () => Promise<T>,
  deps: readonly unknown[],
  opts: { pollMs?: number } = {},
): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [tick, setTick] = useState(0);
  const loadLatest = useEffectEvent(load);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      try {
        const d = await loadLatest();
        if (cancelled) return;
        setData(d);
        setError(null);
        setFetchedAt(new Date());
      } catch (e) {
        if (cancelled) return;
        // Keep the last good data visible; the error state tells the user it may be stale.
        setError(e instanceof ApiError ? e : new ApiError(0, "client_error", String(e)));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  useEffect(() => {
    if (!opts.pollMs) return;
    const id = setInterval(() => setTick((t) => t + 1), opts.pollMs);
    return () => clearInterval(id);
  }, [opts.pollMs]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, fetchedAt, reload };
}
