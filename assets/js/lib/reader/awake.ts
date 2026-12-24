// Keeps the screen on while a voice reads aloud and nobody touches the device.

/** Returns a function that says whether the screen has to stay on. */
export function screenLock(): (isWanted: boolean) => void {
  const wakeLock = navigator.wakeLock as WakeLock | undefined;
  let isWanted = false;
  let lock: WakeLockSentinel | undefined;
  /** One step after the other, since the browser takes its time for each. */
  let work = Promise.resolve();

  const update = async (): Promise<void> => {
    if (!isWanted) {
      await lock?.release();
      lock = undefined;
    } else if (document.visibilityState === "visible" && (!lock || lock.released)) {
      // The browser can refuse, for example when the battery is low.
      lock = await wakeLock?.request("screen").catch(() => undefined);
    }
  };
  const updateSoon = (): void => {
    work = work.then(update);
  };
  // The browser takes the lock away when the page is hidden.
  document.addEventListener("visibilitychange", updateSoon);

  return (wanted) => {
    isWanted = wanted;
    updateSoon();
  };
}
