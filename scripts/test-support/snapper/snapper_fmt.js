// Takes the place of Snapper in tests. It ends a line after every period, and knows no options.
// The WASM file beside it is a module without anything in it.

export const WasmFormat = { Plaintext: 4 };

export class WasmConfig {
  set_format() {}
}

export function formatText(text) {
  return text.replace(/([.!?])\s+(?=\S)/g, "$1\n");
}

export default async function start({ module_or_path: file }) {
  await WebAssembly.compile(file);
}
