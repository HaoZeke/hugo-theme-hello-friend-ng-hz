// The Copy buttons and code line permalinks of a page.

import { mountCodeLines } from "./lib/code-lines.ts";
import { mountCopyButtons } from "./lib/copy-buttons.ts";
import { mountFormulaCopy } from "./lib/formula-copy.ts";
import { mountSelectionQuote } from "./lib/selection-quote.ts";

mountCopyButtons(document, document.body);
mountCodeLines(document, document.body);
mountFormulaCopy(document, document.body);
mountSelectionQuote(document, document.body);
document.addEventListener("mathjax:typeset", () => mountFormulaCopy(document, document.body));
