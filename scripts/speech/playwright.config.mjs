import { withGuidepup } from "@guidepup/playwright";

export default withGuidepup({
  testDir: ".",
  reporter: "line",
  retries: 0,
  timeout: 360_000,
  forbidOnly: true,
  use: {
    viewport: { width: 1180, height: 750 },
    locale: "en-US",
    serviceWorkers: "block",
    actionTimeout: 12_000,
  },
  projects: [
    { name: "VoiceOver", testMatch: /voiceover\.spec\.mjs$/, use: { browserName: "webkit" } },
    { name: "NVDA", testMatch: /nvda\.spec\.mjs$/, use: { browserName: "chromium" } },
  ],
});
