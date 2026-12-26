// Small aids for reading.

import { mountFieldFocus } from "./lib/field-focus.ts";
import { mountFormulaTies } from "./lib/formula-tie.ts";
import { mountQuietFocus } from "./lib/quiet-focus.ts";
import { mountScrollRegions } from "./lib/scroll-regions.ts";
import { mountShareButtons } from "./lib/share-button.ts";
import { mountNearParts } from "./lib/when-near.ts";

mountFieldFocus();
mountFormulaTies();
mountNearParts();
mountQuietFocus();
mountScrollRegions();
mountShareButtons();
