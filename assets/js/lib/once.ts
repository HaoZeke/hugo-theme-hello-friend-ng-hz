/**
 * Loads on the first call and gives every later caller the same result. After a
 * failure the next call tries again, and is told how many attempts have failed.
 */
export function once<T>(load: (failures: number) => Promise<T>): () => Promise<T> {
  let failures = 0;
  let pending: Promise<T> | undefined;
  return () =>
    (pending ??= load(failures).catch((error: unknown) => {
      failures += 1;
      pending = undefined;
      throw error;
    }));
}

/** The work has not ended in time. */
export class TimeoutError extends Error {}

/** Gives up after a time. The work itself goes on, and a later call can still wait for it. */
export function withTimeout<T>(work: Promise<T>, milliseconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(`no answer in ${milliseconds / 1000} seconds`)), milliseconds);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/** How to fetch a file. The copy in the browser's cache can be why the last attempt failed. */
export function cacheMode(failures: number): RequestCache {
  return failures ? "reload" : "default";
}

/** Imports a script by address. Browsers remember a failed import, so a retry changes the address. */
export function importModule<T>(address: string, failures: number): Promise<T> {
  const url = new URL(address);
  if (failures) url.searchParams.set("r", String(failures));
  return import(url.href);
}
