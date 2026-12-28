import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { openSite } from "../browser/site.ts";
import { withCaptions } from "./captions.mjs";
import { readExample } from "./story.mjs";

const words = (text) => text.replace(/[\p{P}\s]+/gu, " ").trim();

export async function listen(page, reader, info) {
  assert.equal(process.env.SITE, "exampleSite/public");
  const site = await openSite();
  assert.equal(site.isOnline, false);
  const heard = [];
  const mismatches = [];
  try {
    // A third party never needs to see a chapter open.
    await page.context().route("**/*", (route) => {
      const url = new URL(route.request().url());
      return url.origin === site.origin ? route.continue() : route.abort();
    });
    const voiceOver = info.project.name === "VoiceOver";
    await readExample(page, site.origin, async (step, expected, action) => {
      await reader.clearSpokenPhraseLog();
      let spoken = "";
      let captions = [];
      try {
        if (step === "Read a heading" || (voiceOver && step === "Open the first chapter")) {
          await action();
          spoken = (await reader.spokenPhraseLog()).join(" ");
        } else {
          const capture = () => reader.capture(action, { capture: true, captureOptions: { initialTimeout: 3000 } });
          if (voiceOver) {
            const status = ["Turn a page", "Place a bookmark", "Search results"].includes(step);
            if (status) {
              // A polite update may wait for silence. Querying the VoiceOver cursor here
              // can cause another hint for the focused item. Listen to speech alone.
              await wait(3000);
              const record = await withCaptions(async () => {
                await action();
                await wait(5000);
              });
              captions = record.phrases;
              spoken = captions.join(" ");
            } else {
              const record = await withCaptions(capture);
              captions = record.phrases;
              spoken = record.result.spokenPhrase;
            }
            // A note has a title and a close button before its text. Read into the note.
            if (step === "Read a footnote") {
              for (let i = 0; i < 3; i++) {
                await reader.next({ capture: true });
                await reader.perform(reader.commanderCommands.READ_CONTENTS_OF_VOICEOVER_CURSOR, { capture: true });
                if (expected.test(words((await reader.spokenPhraseLog()).join(" ")))) break;
              }
              spoken = (await reader.spokenPhraseLog()).join(" ");
            }
            if (!status && !expected.test(words(spoken))) spoken += " " + captions.join(" ");
          } else {
            spoken = (await capture()).spokenPhrase;
          }
        }
        // Keep the remaining actions in the transcript even if this one was silent.
        try {
          assert.match(words(spoken), expected, step);
        } catch (error) {
          mismatches.push(error);
          console.error(`${step} expected ${expected}, heard ${JSON.stringify(spoken.slice(0, 450))}`);
        }
      } finally {
        heard.push({ step, spoken, captions, phrases: await reader.spokenPhraseLog() });
      }
    }, () => reader.navigateToWebContent({ capture: true }), async (_target, expected) => {
      for (let n = 0; n < 8; n++) {
        await reader.nextHeading();
        if (expected.test(words(await reader.lastSpokenPhrase()))) {
          // Return the VoiceOver cursor to the web area before listening for live updates.
          if (voiceOver) await reader.navigateToWebContent({ capture: true });
          return;
        }
      }
      assert.fail("The first section heading could not be reached");
    }, voiceOver ? () => reader.act({ capture: true }) : undefined);
    if (mismatches.length) throw new AggregateError(mismatches, "Unexpected speech");
  } finally {
    site.close();
    const path = info.outputPath("speech.json");
    await writeFile(path, JSON.stringify(heard, null, 2) + "\n");
    await info.attach("Speech by action", { path, contentType: "application/json" });
  }
}
