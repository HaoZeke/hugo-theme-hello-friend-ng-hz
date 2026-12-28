// Shows how many comments the posts on this page have. Babbler has the numbers. A badge stays
// hidden until its number is there, and when there are no comments.

import { onReturn } from "./lib/dom.ts";
import { tn } from "./lib/i18n.ts";
import { fetchJson, StatusError } from "./lib/service.ts";
import { httpsOrigin, serviceId, serviceUrl } from "./lib/urls.ts";

declare global {
  interface Window {
    /** Fills in the badges that a site has added to the page later. */
    babblerHydrateCounts: () => void;
  }
}

const OPEN_BADGES = "[data-babbler-count]:not([data-babbler-count-loaded])";
const WORKERS = 4;
const TIMEOUT = 8000;

const settings: DOMStringMap = document.currentScript?.dataset ?? {};
const service = settings.babblerHost ?? "";
const usualSite = settings.babblerSite ?? "";

/** The addresses that are being asked, and those that wait for one of the workers. */
const asked = new Set<string>();
const waiting: string[] = [];
let workers = 0;

window.babblerHydrateCounts = fillCounts;
window.addEventListener("online", fillCounts);
onReturn(fillCounts);
fillCounts();

function fillCounts(): void {
  if (!navigator.onLine) return;
  for (const badge of openBadges()) {
    const address = countAddress(badge);
    if (!address || asked.has(address)) continue;
    asked.add(address);
    waiting.push(address);
  }
  while (workers < WORKERS && waiting.length) void work();
}

async function work(): Promise<void> {
  workers += 1;
  for (let address = waiting.shift(); address; address = waiting.shift()) await fill(address);
  workers -= 1;
}

/** Asks for one number, and shows it in every badge of that page. After a failure they stay open for another try. */
async function fill(address: string): Promise<void> {
  const count = await countAt(address).catch(() => undefined);
  asked.delete(address);
  if (count === undefined) return;
  for (const badge of openBadges()) {
    if (countAddress(badge) === address) show(badge, count);
  }
}

async function countAt(address: string): Promise<number> {
  try {
    const answer = await fetchJson(new URL(address), { timeout: TIMEOUT, referrerPolicy: "no-referrer" });
    const { count } = answer as { count?: unknown };
    return typeof count === "number" && Number.isSafeInteger(count) ? count : 0;
  } catch (error) {
    // The service does not know the page, which will not change while the reader is on this one.
    if (error instanceof StatusError && (error.status === 400 || error.status === 404)) return 0;
    throw error;
  }
}

function show(badge: HTMLElement, count: number): void {
  badge.dataset.babblerCountLoaded = "1";
  if (count < 1) return;
  badge.textContent = tn("commentCount", count, { one: "1 comment", other: "{count} comments" });
  badge.hidden = false;
}

function openBadges(): NodeListOf<HTMLElement> {
  return document.querySelectorAll(OPEN_BADGES);
}

/** Where to ask for the number in a badge, or "" for one that cannot get any. */
function countAddress({ dataset }: HTMLElement): string {
  const url = serviceUrl(dataset.host || service, "api/comments/count");
  const site = serviceId(dataset.site || usualSite);
  const page = (dataset.url ?? "").trim().replace(/\/*(?:[?#].*)?$/s, "");
  if (!url || !site || !page) return "";
  if (service && url.origin !== httpsOrigin(service)) return ""; // The site uses only this one.
  url.searchParams.set("site", site);
  url.searchParams.set("url", page);
  return url.href;
}
