// Copy-TeX controls on pre-rendered MathJax and KaTeX display formulas.

import assert from "node:assert/strict";
import { test } from "node:test";
import { mountFormulaCopy, texOf } from "../assets/js/lib/formula-copy.ts";
import { click, find, openPage, settle } from "./test-support/page.ts";

test("texOf reads MathML data-latex, TeX annotations, and container attributes", (t) => {
  openPage(
    t,
    `<div class="post-content">
      <mjx-container id="a" display="true"><mjx-assistive-mml><math data-latex="E = mc^2"></math></mjx-assistive-mml></mjx-container>
      <span id="b" class="katex-display"><math><semantics><annotation encoding="application/x-tex">\\int_0^1 x\\,dx</annotation></semantics></math></span>
      <mjx-container id="c" display="true" data-latex="a + b"></mjx-container>
      <mjx-container id="d" display="true"><mjx-assistive-mml><math></math></mjx-assistive-mml></mjx-container>
    </div>`,
  );
  assert.equal(texOf(find("#a")), "E = mc^2");
  assert.equal(texOf(find("#b")), "\\int_0^1 x\\,dx");
  assert.equal(texOf(find("#c")), "a + b");
  assert.equal(texOf(find("#d")), "");
});

test("mountFormulaCopy attaches buttons only to display formulas with TeX and copies cleanly", async (t) => {
  const page = openPage(
    t,
    `<div class="post-content">
      <p>Inline <mjx-container><mjx-assistive-mml><math data-latex="x"></math></mjx-assistive-mml></mjx-container></p>
      <mjx-container id="eq1" display="true"><mjx-assistive-mml><math data-latex="\\nabla \\cdot E = \\rho"></math></mjx-assistive-mml></mjx-container>
      <pre><mjx-container display="true"><mjx-assistive-mml><math data-latex="y"></math></mjx-assistive-mml></mjx-container></pre>
      <div class="link-preview"><mjx-container display="true"><mjx-assistive-mml><math data-latex="z"></math></mjx-assistive-mml></mjx-container></div>
    </div>`,
  );
  let copiedText = "";
  Object.defineProperty(navigator, "clipboard", {
    value: {
      writeText: async (value: string) => {
        copiedText = value;
      },
    },
    configurable: true,
  });

  mountFormulaCopy(document, document.body);
  mountFormulaCopy(document, document.body); // Idempotent.

  const buttons = [...document.querySelectorAll<HTMLButtonElement>(".copy-tex-button")];
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0]?.getAttribute("aria-label"), "Copy TeX source");
  assert.equal(buttons[0]?.getAttribute("data-pagefind-ignore"), "all");

  click(buttons[0]!);
  await settle();
  assert.equal(copiedText, "\\nabla \\cdot E = \\rho");
  assert.equal(find('[role="status"]').textContent, "TeX copied to clipboard");

  // Re-running via copyClipboard entry handles late mathjax:typeset events too.
  await page.run("copyClipboard.ts");
  const late = document.createElement("mjx-container");
  late.setAttribute("display", "true");
  late.setAttribute("data-latex", "F = ma");
  find(".post-content").append(late);
  document.dispatchEvent(new Event("mathjax:typeset"));
  assert.equal(document.querySelectorAll(".copy-tex-button").length, 2);
});
