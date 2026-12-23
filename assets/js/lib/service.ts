// Requests to services outside this site.

export interface ServiceRequest extends RequestInit {
  /** Milliseconds before the request is given up. */
  timeout: number;
}

/** The service has answered, but not with what was asked for. */
export class StatusError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

/** Fetches JSON without cookies. Throws on an error status, a timeout or an abort. */
export async function fetchJson(url: URL, { signal, timeout, ...init }: ServiceRequest): Promise<unknown> {
  const controller = new AbortController();
  const abort = (): void => controller.abort();
  const timer = setTimeout(abort, timeout);
  signal?.addEventListener("abort", abort);
  if (signal?.aborted) abort();
  try {
    const response = await fetch(url, { ...init, credentials: "omit", signal: controller.signal });
    if (!response.ok) throw new StatusError(response.status);
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
