// The code in a listing, as readers copy it and run it.

// With inline styles (noClasses), line numbers have no class.
const LINE_NUMBERS = '.ln, .lnt, [style*="user-select:none"]';

/** The element that holds the code of a block. Line numbers in a table come first, as a code element of their own. */
export function codeIn(block: Element): Element | undefined {
  return [...block.querySelectorAll("pre code")].at(-1);
}

/** The code without its line numbers. */
export function textOf(code: Element): string {
  const copy = code.cloneNode(true) as Element;
  for (const number of copy.querySelectorAll(LINE_NUMBERS)) number.remove();
  return copy.textContent ?? "";
}
