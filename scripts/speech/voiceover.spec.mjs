import { voiceOverTest as test } from "@guidepup/playwright";
import { listen } from "./listen.mjs";

test.use({ voiceOverStartOptions: { capture: true } });

test("Read a book with VoiceOver in WebKit", async ({ page, voiceOver }, info) => {
  await listen(page, voiceOver, info);
});
