// Snapper puts every sentence on a line of its own and knows the rules of several languages. It is a
// WASM module that a site can add to its files: https://snapper.turtletech.us/

/** What this theme uses of the module. */
export interface Snapper {
  /** Starts the module. In a browser it finds its file by itself. */
  default(options?: { module_or_path: Uint8Array }): Promise<unknown>;
  WasmConfig: new () => SnapperConfig;
  WasmFormat: { Plaintext: unknown };
  formatText(text: string, config: SnapperConfig): string;
}

/** Older versions do not have every setter. */
type SnapperConfig = Partial<Record<string, (value: unknown) => void>>;

export interface SnapperOptions {
  /** Its code, such as "de", or "" for English. */
  language: string;
  /** Also start a line after ";" and ":". */
  clauseBreaks: boolean;
  /** A sentence can start with a small letter. */
  lowercaseStarts: boolean;
  /** Also start a line where one would get longer than this. 0 is no limit. */
  maxWidth: number;
  /** Words that can have a period without ending the sentence. */
  abbreviations: readonly string[];
}

/** Snapper with these options. Throws when this version of it does not know one of them. */
export function formatterWith(snapper: Snapper, options: SnapperOptions): (text: string) => string {
  const config = new snapper.WasmConfig();
  const set = (setter: string, value: unknown): void => {
    if (!config[setter]) throw new Error(`This version of Snapper has no ${setter}`);
    config[setter](value);
  };
  set("set_format", snapper.WasmFormat.Plaintext);
  if (options.language) set("set_lang", options.language);
  if (options.clauseBreaks) set("set_clause_breaks", true);
  if (options.lowercaseStarts) set("set_lowercase_starts", true);
  if (options.maxWidth) set("set_max_width", options.maxWidth);
  for (const abbreviation of options.abbreviations) set("add_abbreviation", abbreviation);
  return (text) => snapper.formatText(text, config);
}
