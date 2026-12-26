// The footnotes of a page open next to their numbers.

import { mountFootnotes } from "./lib/footnotes.ts";
import { mountPopovers } from "./lib/popover.ts";

mountFootnotes(document, document.body);
mountPopovers();
