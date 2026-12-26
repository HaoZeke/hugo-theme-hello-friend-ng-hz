// Opens and closes tabs with a book, three at a time, until the time is over. Which loads fail?
// Usage: stress.ts SECONDS [BOOK]
import { startEngine } from "./playwright.ts";
import { openSite } from "./site.ts";

const [seconds = "60", book = "hugo-101"] = process.argv.slice(2);
const site = await openSite();
const browser = await startEngine("webkit", site.origin);
const end = Date.now() + Number(seconds) * 1000;
let loads = 0;
let failures = 0;
const doing = new Map<number, string>();

async function work(number: number): Promise<void> {
  while (Date.now() < end) {
    const tell = (what: string): void => void doing.set(number, `${what} since ${new Date().toISOString().slice(11, 23)}`);
    tell("opens a tab");
    const tab = await browser.openTab();
    try {
      await tab.resize(390, 844);
      tell("goes to the shelf");
      await tab.go("/read/");
      loads += 1;
      await tab.run(() => localStorage.setItem("hf-reader", JSON.stringify({ size: 100, letters: "apart" })));
      tell("goes to the book");
      await tab.go(`/read/?book=${book}`);
      loads += 1;
      tell("waits for the book");
      await tab.until(() => (document.querySelector("[data-reader-text]")?.textContent?.length ?? 0) > 1000);
    } catch (error) {
      failures += 1;
      const { message, cause } = error as Error & { cause?: Error };
      console.log(`FAILED at ${new Date().toISOString()} worker ${number}, after ${loads} loads: ${message.slice(0, 300)} / ${cause?.message.slice(0, 200)}`);
      console.log(`   the workers: ${[...doing].map(([other, what]) => `${other} ${what}`).join(", ")}`);
    }
    tell("closes its tab");
    await tab.close();
  }
}
await Promise.all([1, 2, 3].map(work));
console.log(`${loads} loads, ${failures} failures`);
await browser.close();
site.close();
process.exit(0);
