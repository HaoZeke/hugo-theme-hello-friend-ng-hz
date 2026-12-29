// The Copy buttons of a page.

import { mountCopyButtons } from "./lib/copy-buttons.ts";
import { mountFormulaCopy } from "./lib/formula-copy.ts";

mountCopyButtons(document, document.body);
mountFormulaCopy(document, document.body);
document.addEventListener("mathjax:typeset", () => mountFormulaCopy(document, document.body));
