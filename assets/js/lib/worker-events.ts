// What a service worker has around it. TypeScript knows either a page or a worker, and the scripts
// of the theme are for a page. So the worker declares: declare const self: WorkerScope;

export interface WorkerEvent extends Event {
  /** Keeps the worker running until this work has ended. */
  waitUntil(work: Promise<unknown>): void;
}

export interface FetchEvent extends WorkerEvent {
  readonly request: Request;
  /** The answer to a request for a page that the browser has sent already, while the worker was starting. */
  readonly preloadResponse: Promise<Response | undefined>;
  respondWith(answer: Promise<Response>): void;
}

interface WorkerEvents {
  install: WorkerEvent;
  activate: WorkerEvent;
  message: WorkerEvent & MessageEvent;
  fetch: FetchEvent;
}

export interface WorkerScope {
  readonly registration: ServiceWorkerRegistration;
  /** Lets this worker take the place of the last version without waiting until all pages are closed. */
  skipWaiting(): Promise<void>;
  addEventListener<Kind extends keyof WorkerEvents>(kind: Kind, run: (event: WorkerEvents[Kind]) => void): void;
}
