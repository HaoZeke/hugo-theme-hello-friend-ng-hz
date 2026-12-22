// Requests to services outside this site.

export interface ServiceRequest extends RequestInit {
  signal: AbortSignal;
  /** Milliseconds before the request is given up. */
  timeout: number;
}

/** Fetches JSON without cookies. Throws on an error status, a timeout or an abort. */
export async function fetchJson(url: URL, { signal, timeout, ...init }: ServiceRequest): Promise<unknown> {
  const controller = new AbortController();
  const abort = (): void => controller.abort();
  const timer = setTimeout(abort, timeout);
  signal.addEventListener("abort", abort);
  if (signal.aborted) abort();
  try {
    const response = await fetch(url, { ...init, credentials: "omit", signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
