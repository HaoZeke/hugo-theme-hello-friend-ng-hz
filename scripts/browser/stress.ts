// Opens and closes tabs with a book, three at a time, until the time is over. Which loads fail, and what has the
// server seen of them?
// Usage: stress.ts SECONDS route|proxy|open [BOOK]
//   route = every request is held back, and goes on when it is for the site, as in the tests
//   proxy = requests for other hosts go to a port where nobody listens
//   open  = nothing keeps other hosts away
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname } from "node:path";
import { webkit } from "playwright";

const [seconds = "60", mode = "route", book = "hugo-101"] = process.argv.slice(2);
const TYPES: Record<string, string> = {
  ".css": "text/css", ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json",
  ".svg": "image/svg+xml", ".wasm": "application/wasm",
};
const seen = new Map<string, string>();
const now = (): string => new Date().toISOString().slice(11, 23);
const server = createServer((request, response) => {
  const url = request.url ?? "/";
  if (url.includes("n=")) seen.set(url, `asked at ${now()}`);
  response.on("finish", () => url.includes("n=") && seen.set(url, `${seen.get(url)}, answered at ${now()}`));
  response.on("close", () => url.includes("n=") && seen.set(url, `${seen.get(url)}, closed at ${now()}`));
  let file = `exampleSite/public${decodeURIComponent(new URL(url, "http://site").pathname)}`;
  if (existsSync(file) && statSync(file).isDirectory()) file += "/index.html";
  if (!existsSync(file)) return response.writeHead(404).end();
  response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const browser = await webkit.launch(
  mode === "proxy" ? { proxy: { server: "http://127.0.0.1:9", bypass: "127.0.0.1" } } : {},
);
const end = Date.now() + Number(seconds) * 1000;
let loads = 0;
let failures = 0;
let number = 0;
const doing = new Map<number, string>();

async function work(worker: number): Promise<void> {
  while (Date.now() < end) {
    const tell = (what: string): void => void doing.set(worker, `${what} since ${now()}`);
    tell("opens a tab");
    const context = await browser.newContext({ hasTouch: true, serviceWorkers: "block", viewport: { width: 390, height: 844 } });
    if (mode === "route") {
      await context.route((url) => url.protocol.startsWith("http") && url.origin !== origin, (route) => route.abort());
    }
    const page = await context.newPage();
    const events: string[] = [];
    page.on("request", (request) => request.isNavigationRequest() && events.push(`request ${now()}`));
    page.on("response", (response) => response.request().isNavigationRequest() && events.push(`response ${now()}`));
    page.on("requestfinished", (request) => request.isNavigationRequest() && events.push(`finished ${now()}`));
    page.on("requestfailed", (request) => request.isNavigationRequest() && events.push(`failed ${now()} ${request.failure()?.errorText}`));
    page.on("crash", () => events.push(`crash ${now()}`));
    let address = "";
    try {
      for (const path of ["/read/?", `/read/?book=${book}&`]) {
        number += 1;
        address = `${path}n=${number}`;
        tell(`goes to ${address}`);
        await page.goto(origin + address, { waitUntil: "load", timeout: 15_000 });
        loads += 1;
      }
      tell("waits for the book");
      await page.waitForFunction(() => (document.querySelector("[data-reader-text]")?.textContent?.length ?? 0) > 1000, undefined, { timeout: 15_000 });
    } catch (error) {
      failures += 1;
      const { message } = error as Error;
      console.log(`FAILED at ${new Date().toISOString()} worker ${worker}, after ${loads} loads: ${message.split("\n")[0]?.slice(0, 200)}`);
      console.log(`   address ${address}, server: ${seen.get(address) ?? "NOT ASKED"}`);
      console.log(`   the page: ${events.join(", ")}`);
      console.log(`   the workers: ${[...doing].map(([other, what]) => `${other} ${what}`).join(", ")}`);
    }
    tell("closes its tab");
    await context.close();
  }
}
await Promise.all([1, 2, 3].map(work));
console.log(`${mode}: ${loads} loads, ${failures} failures`);
await browser.close();
server.close();
process.exit(0);
