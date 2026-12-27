// Runs before the page is drawn. An address that names a book shows the book, and not the shelf. Its pages have the
// colors that the reader has chosen from the start.

import { readRecord } from "./lib/preference.ts";
import { LOOK } from "./lib/reader/options.ts";

if (new URLSearchParams(location.search).get("book")) {
  const { dataset } = document.documentElement;
  const { paper } = readRecord(LOOK);
  dataset.reading = "";
  if (typeof paper === "string") dataset.paper = paper;
}
