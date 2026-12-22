// Starts Littlefoot, whose script loads before this. Only pages with `footnotes = "littlefoot"` have it.

declare global {
  interface Window {
    littlefoot?: { default?: () => void };
  }
}

window.littlefoot?.default?.();

export {};
