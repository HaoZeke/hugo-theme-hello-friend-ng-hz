// Tells the Antics tracker, which loads after this, not to count anything.

declare global {
  interface Window {
    __anticsOptOut?: boolean;
  }
}

window.__anticsOptOut = true;

export {};
