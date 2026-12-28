import { nvdaTest as test } from "@guidepup/playwright";
import { listen } from "./listen.mjs";

test.use({ nvdaStartOptions: { capture: true } });

test("Read a book with NVDA in Chrome", async ({ page, nvda }, info) => {
  await listen(page, nvda, info);
});
