import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Could not reach the server. Check your connection.");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? "Something went wrong. Try again.");
  return data as T;
}

type Entry = { data?: unknown; error?: ApiError };

// The last response for each path, so a page you have already seen appears at once while it refreshes.
// Kept in memory only: nothing about anyone's expenses is left in the browser after the tab closes.
const cache = new Map<string, Entry>();
const loading = new Map<string, Promise<void>>();
const preloaded = new Set<string>();
const listeners = new Set<() => void>();
const EMPTY: Entry = {};

function setEntry(path: string, entry: Entry): void {
  cache.set(path, entry);
  listeners.forEach((notify) => notify());
}

function load(path: string): Promise<void> {
  const request: Promise<void> = api("GET", path).then(
    (data): Entry => ({ data }),
    (e: ApiError): Entry => ({
      // Keep showing old data through a dropped connection, but not once access is gone.
      data: [401, 403, 404].includes(e.status) ? undefined : cache.get(path)?.data,
      error: e,
    }),
  ).then((entry) => {
    // A newer request, or clearCache, has replaced this one.
    if (loading.get(path) !== request) return;
    loading.delete(path);
    setEntry(path, entry);
  });
  loading.set(path, request);
  return request;
}

/** Asks for a path before the page that needs it is ready. That page then skips its first request. */
export function preload(path: string): void {
  preloaded.add(path);
  void load(path);
}

/** Call when the signed-in person changes, so nobody sees someone else's data. */
export function clearCache(): void {
  cache.clear();
  loading.clear();
  preloaded.clear();
  listeners.forEach((notify) => notify());
}

export function useApi<T>(path: string) {
  const entry = useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => cache.get(path) ?? EMPTY,
  );
  useEffect(() => {
    if (!preloaded.delete(path) && !loading.has(path)) void load(path);
  }, [path]);
  // Always a new request, so it includes a change that was just saved.
  const reload = useCallback(() => load(path), [path]);
  return { data: entry.data as T | undefined, error: entry.error, reload };
}

/** Runs one submit at a time and keeps its error message for the form. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function submit(action: () => Promise<void>): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, submit };
}

export function navigate(path: string): void {
  history.pushState(null, "", path);
  dispatchEvent(new PopStateEvent("popstate"));
  scrollTo(0, 0);
}

export function usePath(): string {
  return useSyncExternalStore(
    (notify) => {
      addEventListener("popstate", notify);
      return () => removeEventListener("popstate", notify);
    },
    () => location.pathname,
  );
}

/** YYYY-MM-DD in the viewer's own timezone. */
export const today = (): string => new Date().toLocaleDateString("en-CA");
