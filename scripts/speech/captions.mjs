import { execFile } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

// VoiceOver may start the next focus hint before the browser finishes the action.
// Sample its last spoken phrase throughout the action, including the time spent
// waiting for the new page or search results. Discard speech already in progress.
async function lastPhrase() {
  const { stdout } = await run("osascript", [
    "-e", 'tell application "VoiceOver" to return content of last phrase',
  ], { timeout: 2000 });
  return stdout.trim();
}

export async function withCaptions(action) {
  const phrases = [];
  let previous = await lastPhrase();
  let listening = true;
  const collect = async () => {
    while (listening) {
      const phrase = await lastPhrase();
      if (phrase && phrase !== previous) phrases.push(phrase);
      previous = phrase;
      await wait(40);
    }
  };
  const complete = async () => {
    try {
      return await action();
    } finally {
      listening = false;
    }
  };
  const [result] = await Promise.all([complete(), collect()]);
  return { result, phrases };
}
