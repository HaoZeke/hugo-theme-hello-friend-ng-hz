// Gives the page its theme before anything of it is drawn. The rest is in theme.ts, which loads later.

import { applyTheme, themeForReader } from "./lib/color-theme.ts";

applyTheme(themeForReader());
