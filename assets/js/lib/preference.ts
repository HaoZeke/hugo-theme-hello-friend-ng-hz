// A choice that the reader makes once for the whole site, such as the theme.

// What the browser has refused to keep. It then holds for this page only.
const unsaved = new Map<string, string>();

export function readPreference(name: string): string | null {
  try {
    return unsaved.get(name) ?? localStorage.getItem(name);
  } catch {
    return null; // Storage can be blocked.
  }
}

export function savePreference(name: string, value: string): void {
  try {
    localStorage.setItem(name, value);
    unsaved.delete(name);
  } catch {
    unsaved.set(name, value);
  }
}

/** Runs when the choice was made in another tab. */
export function onPreferenceChange(name: string, run: () => void): void {
  window.addEventListener("storage", ({ key }) => {
    if (key === name || key === null) run(); // Without a key, everything was cleared.
  });
}
