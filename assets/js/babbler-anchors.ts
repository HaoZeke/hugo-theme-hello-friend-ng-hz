// Selection-anchored comment quotes and margin markers for Babbler.

import { whenDrawn } from "./lib/article-text.ts";
import { mountBabblerAnchors } from "./lib/babbler-anchors.ts";

whenDrawn(() => mountBabblerAnchors(document));
