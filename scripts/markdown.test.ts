// The content of an article in Markdown.

import assert from "node:assert/strict";
import { test } from "node:test";
import { elementsIn, withTag } from "./lib/elements.ts";
import { loadParser } from "./lib/html.ts";
import { joined } from "./lib/markdown-text.ts";
import { blocksIn, readArticle } from "./lib/markdown.ts";

const parser = await loadParser();
const raw = String.raw;

/** What an article at https://site.example/ice/ with this content becomes. */
function markdownOf(content: string): string {
  const elements = elementsIn(parser.parse(`<article>${content}</article>`));
  const [article] = withTag(elements, "article");
  assert.ok(article);
  return joined(blocksIn(article, readArticle(elements, "https://site.example/ice/")));
}

/** Compares contents with the Markdown behind each of them. */
function check(expected: Record<string, string>): void {
  const contents = Object.keys(expected);
  assert.deepEqual(Object.fromEntries(contents.map((content) => [content, markdownOf(content)])), expected);
}

test("blocks have an empty line between them, and the lines of a paragraph stay", () => {
  check({
    "<p>One\n   two.</p> <p> Three. </p>": "One\ntwo.\n\nThree.",
    '<div class="heading-line"><h2 id="a">A  <em>b</em></h2><a class="heading-anchor" href="#a"></a></div><p>One.</p>':
      "## A *b*\n\nOne.",
    "<p>One.</p><hr><p>Two.</p>": "One.\n\n* * *\n\nTwo.",
    "One <div>two</div> three": "One\n\ntwo\n\nthree",
    "<p>One<br>\ntwo<br><br>Three<br></p>": "One\\\ntwo\n\nThree",
    "<blockquote><p>One.</p><p>Two.</p></blockquote>": "> One.\n>\n> Two.",
    "<p>One&nbsp;K.&nbsp;</p><p>&nbsp;</p>": "One\u00A0K.",
  });
});

test("text that looks like a mark gets a backslash, and all other text stays", () => {
  check({
    "<p>2 * 3 * 4, *args, **kwargs</p>": raw`2 * 3 * 4, \*args, \*\*kwargs`,
    "<p>a_name and _private_</p>": raw`a_name and \_private\_`,
    "<p>~5 and ~~6~~</p>": raw`~5 and \~\~6\~\~`,
    "<p>[1], [a](b) and [^2]</p>": raw`[1], \[a](b) and \[^2]`,
    "<p>a &lt; b, &lt;b&gt;, R&amp;D and &amp;amp;</p>": raw`a < b, \<b>, R&D and \&amp;`,
    "<p>&lt;<b>b</b>&gt;</p>": raw`\<**b**>`,
    "<p>$5 and $6, but $x$</p>": raw`$5 and $6, but \$x$`,
    "<p>C:\\new, \\* and `a`</p>": "C:\\new, \\\\\\* and \\`a\\`",
  });
});

test("no line of a text becomes a list, a heading, a quote or a table", () => {
  check({
    "<p>1935. Ice</p>": raw`1935\. Ice`,
    "<p>2) Snow</p>": raw`2\) Snow`,
    "<p>1.5 K</p>": "1.5 K",
    "<p>- a</p>": raw`\- a`,
    "<p>-1 K</p>": "-1 K",
    "<p>* a</p>": raw`\* a`,
    "<p># a</p>": raw`\# a`,
    "<p>#ice</p>": "#ice",
    "<p>&gt; a</p>": raw`\> a`,
    "<p>| a |</p>": raw`\| a |`,
    "<p>a\n---</p>": "a\n\\---",
  });
});

test("words keep their emphasis, and are HTML where Markdown has no mark", () => {
  check({
    "<p><b>One </b><strong>two</strong>, <i>three</i>, <del>four</del><em> </em></p>":
      "**One** **two**, *three*, ~~four~~",
    "<p><kbd>Ctrl</kbd> H<sub>2</sub>O, 10<sup>3</sup>, <q>ice</q></p>":
      "<kbd>Ctrl</kbd> H<sub>2</sub>O, 10<sup>3</sup>, “ice”",
    "<p><code>a_b</code> <code>a ` b</code> <code>`</code></p>": "`a_b` ``a ` b`` `` ` ``",
  });
});

test("links have whole addresses, unless only the page could use them", () => {
  check({
    '<p><a href="/snow/">Snow</a>, <a href="#top">top</a></p>':
      "[Snow](https://site.example/snow/), [top](https://site.example/ice/#top)",
    '<p><a href="https://ice.example/a_(b)">A [b]</a></p>': "[A [b]](<https://ice.example/a_(b)>)",
    '<p><a href="https://ice.example/">https://ice.example</a></p>': "<https://ice.example/>",
    '<p><a href="mailto:me@ice.example"> Mail </a> me</p>': "[Mail](mailto:me@ice.example) me",
    '<p>Look!<a href="/snow/" aria-label="Snow"></a></p>': raw`Look\![Snow](https://site.example/snow/)`,
    '<p><a href="javascript:melt()">Melt</a> <a>it</a></p>': "Melt it",
  });
});

test("a picture has its text and its address, and one that leads to a larger picture has that address", () => {
  check({
    '<p><img src="a.png" alt="A [1]"></p>': raw`![A \[1\]](https://site.example/ice/a.png)`,
    '<a href="/a.png"><img src="/a-small.png" alt="A"></a>': "![A](https://site.example/a.png)",
    '<a href="/a/"><img src="/a.png" alt="A"></a>':
      "[![A](https://site.example/a.png)](https://site.example/a/)",
    '<p><img src="data:image/png;base64,AA" alt="A dot"></p>': "A dot",
  });
});

test("the caption of a figure is there when it says more than the picture", () => {
  const picture = '<img src="/a.png" alt="A lattice of ice">';
  const text = "![A lattice of ice](https://site.example/a.png)";
  check({
    [`<figure>${picture}<figcaption>Ice at 273 K</figcaption></figure>`]: `${text}\n\nIce at 273 K`,
    [`<figure>${picture}<figcaption>A lattice of <b>ice</b>.</figcaption></figure>`]: text,
    [`<figure>${picture}<figcaption>A <a href="/x/">lattice</a></figcaption></figure>`]:
      `${text}\n\nA [lattice](https://site.example/x/)`,
  });
});

test("a frame, a sound and a video are links", () => {
  check({
    '<iframe src="https://www.youtube-nocookie.com/embed/a_1-2?rel=0" title="Ice melts"></iframe>':
      "[Ice melts](https://www.youtube.com/watch?v=a_1-2)",
    '<iframe src="https://ice.example/map"></iframe>': "<https://ice.example/map>",
    '<audio controls aria-label="It cracks"><source src="/crack.mp3">No sound</audio>':
      "[It cracks](https://site.example/crack.mp3)",
  });
});

test("lists are tight or loose as on the page, and what is in an item starts below its text", () => {
  check({
    "<ul><li>One</li>\n<li>Two<ul><li>Three</li></ul></li></ul>": "- One\n- Two\n  - Three",
    '<ol start="9"><li><p>One</p><p>more</p></li><li><p>Two</p></li></ol>': "9. One\n\n   more\n\n10. Two",
    "<ul><li>Run<pre>ls\n\nps</pre></li></ul>": "- Run\n  ```\n  ls\n\n  ps\n  ```",
    '<ul><li><input type="checkbox" checked> Done</li><li><input type="checkbox"> Open</li></ul>':
      "- [x] Done\n- [ ] Open",
  });
});

test("a list of terms is a list with its terms in bold", () => {
  check({
    "<dl><dt>Ice</dt><dd>Frozen water.</dd><dt>Why?</dt><dd>One.</dd><dd>Two.</dd></dl>":
      "- **Ice**: Frozen water.\n- **Why?** One.\n\n  Two.",
    "<dl><div><dt><b>Ice</b></dt><dd><ul><li>cold</li></ul></dd></div></dl>": "- **Ice**:\n  - cold",
  });
});

test("a table has a head, and its columns are on the same side", () => {
  const rows = '<tr><th>At</th><th>K</th></tr><tr><td>a|b</td><td align="right">273</td></tr>';
  check({
    [`<table><caption>Ice</caption>${rows}</table>`]: "Ice\n\n| At | K |\n| --- | --: |\n| a\\|b | 273 |",
    '<table><tr><td colspan="2">A</td><td style="text-align: center">B<br>C</td></tr></table>':
      "|  |  |  |\n| --- | --- | :-: |\n| A |  | B C |",
    '<table><tr><th colspan="x">A</th></tr></table>': "| A |\n| --- |",
  });
});

test("a block of code has its language and the name of its file, and no numbers of lines", () => {
  const code = '<pre><code class="language-nix" data-lang="nix"><span class="ln">1</span>{ a = "_" }\n</code></pre>';
  const numbers = '<pre><code><span class="lnt">1\n</span></code></pre>';
  const title = '<span class="code-block__title">a.nix</span>';
  check({
    [code]: '```nix\n{ a = "_" }\n```',
    [`<div class="code-block">${title}<table><tr><td>${numbers}</td><td>${code}</td></tr></table></div>`]:
      '```nix title="a.nix"\n{ a = "_" }\n```',
    '<pre><code class="language-text">*a*</code></pre>': "```\n*a*\n```",
    "<pre>```sh\nls\n```</pre>": "````\n```sh\nls\n```\n````",
  });
});

test("callouts, tabs, sidenotes and details keep their labels", () => {
  const tabs =
    '<div role="tablist"><button>A</button><button>B</button></div>' +
    '<div class="code-tabs__panel" data-tab-label="A"><p>One</p></div>' +
    '<div class="code-tabs__panel" data-tab-label="B" hidden><p>Two</p></div>';
  check({
    '<aside class="alert note-alert"><p class="alert__title">Note</p><p>It floats.</p></aside>':
      "> [!NOTE]\n> It floats.",
    '<div class="error-alert alert"><div class="alert-heading">Thin ice</div><p>Go away.</p></div>':
      "> [!CAUTION]\n> **Thin ice**\n>\n> Go away.",
    [`<div class="code-tabs">${tabs}</div>`]: "**A**\n\nOne\n\n**B**\n\nTwo",
    '<details class="sidenote"><summary>Aside</summary><div><p>It is cold.</p></div></details>':
      "> **Aside**\n>\n> It is cold.",
    "<details><summary><b>More</b></summary><p>Text</p></details>": "**More**\n\nText",
  });
});

test("footnotes are those of Markdown, with all of their blocks", () => {
  const mark = (id: string): string =>
    `<sup id="fnref:${id}"><a href="#fn:${id}" class="footnote-ref" role="doc-noteref">9</a></sup>`;
  const back = '&#160;<a href="#fnref:a" class="footnote-backref" role="doc-backlink">↩︎</a>';
  const notes =
    `<li id="fn:a"><p>In <i>water</i>.${back}</p></li>` +
    `<li id="fn:b"><p>One.</p><pre>ls</pre><p>Two.${back}</p></li>`;
  check({
    [`<p>It floats.${mark("b")} Yes.${mark("a")}</p><div role="doc-endnotes"><hr><ol>${notes}</ol></div>`]:
      "It floats.[^2] Yes.[^1]\n\n[^1]: In *water*.\n\n[^2]: One.\n\n    ```\n    ls\n    ```\n\n    Two.",
  });
});

test("the references are a list, and a citation is only its text", () => {
  const work = '<div class="csl-entry" id="ref-p"><a id="x"></a>Pauling. 1935. <i>Ice</i>.</div>';
  check({
    [`<p><a href="#ref-p">Pauling (<b>1935</b>)</a></p><div class="csl-bib-body">${work}</div>`]:
      "Pauling (**1935**)\n\n- Pauling. 1935. *Ice*.",
  });
});

test("formulas are between dollar signs, with their TeX as it is", () => {
  const tex = '<annotation encoding="application/x-tex">x_1</annotation>';
  const mathml = (display: string): string =>
    `<math display="${display}"><semantics><mi>x</mi>${tex}</semantics></math>`;
  check({
    [raw`<p>For \(a_1 &lt; b\) and \[ E = mc^2 \] too</p>`]: "For $a_1 < b$ and\n$$\nE = mc^2\n$$\ntoo",
    [raw`<p>\begin{align*} a \\ b \end{align*}</p>`]: "$$\n" + raw`\begin{align*} a \\ b \end{align*}` + "\n$$",
    [`<p>With ${mathml("inline")}.</p>${mathml("block")}`]: "With $x_1$.\n\n$$\nx_1\n$$",
    [raw`<p>\[a % b` + "\n- c\n- d" + raw`\]</p>`]: "$$\na % b\n- c - d\n$$",
  });
});

test("what nobody reads on the page is not in the text", () => {
  const parts = '<button>Copy</button><span hidden>a</span><i aria-hidden="true">b</i><svg><text>c</text></svg>';
  check({
    [`<p>Ice${parts}</p><script>d</script><style>e</style><nav>f</nav><form>g</form>`]: "Ice",
  });
});
