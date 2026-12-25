// The covers that draw-covers makes for the e-books of a built site.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { randomFrom } from "./lib/covers/chance.ts";
import { COLORS } from "./lib/covers/colors.ts";
import { DRAWINGS } from "./lib/covers/drawings/index.ts";
import { contours, simplify } from "./lib/covers/fields.ts";
import { openLetters } from "./lib/covers/letters.ts";
import { HEIGHT, MARGIN, type Point, WIDTH, distance, range, writePath } from "./lib/covers/pen.ts";
import { openRenderer } from "./lib/covers/renderer.ts";
import { folderWith, runScript } from "./test-support/folder.ts";

const LITERATA = new URL("../assets/fonts/literata/Literata-Medium.ttf", import.meta.url);

const POSTS = [
  {
    date: "2019-12-26",
    minutes: 4,
    text: "Snow fell in the night. It lay on the roofs, on the fields, and on the road to the harbor. Nobody came.",
  },
  {
    date: "2020-02-09",
    minutes: 11,
    text: "The ice on the lake was as thick as a hand! Three children had drawn a line across it. How deep is it?",
  },
  {
    date: "2021-06-30",
    minutes: 7,
    text: "In summer the same road is dry. Is it? A stone that came down the hill in spring still lies in the sun.",
  },
  {
    date: "2022-11-08",
    minutes: 23,
    text: "Then it began again. First there was rain, the rain became sleet, and in the end all of the air was white.",
  },
];

interface Series {
  title?: string;
  posts?: { date?: string; minutes: number }[];
  /** What an address on the page has in front of the path of a file. */
  root?: string;
  authors?: string[];
  drawing?: string;
  colors?: string;
  seed?: number;
}

/** The page of a series, much as the theme builds it. */
function pageOf(name: string, { title = "Snow", posts = POSTS, root = "/", ...order }: Series = {}): string {
  const file = `epub/series-${name}.svg`;
  const draw = JSON.stringify({ file, drawing: "sentences", authors: ["Ada Lovelace"], ...order });
  const parts = posts.map(({ date, minutes }, i) => {
    const time = date ? `<time datetime="${date}">1 2 2003</time> <span aria-hidden="true">·</span> ` : "";
    const words = `<span>5 parts</span> <span class="series-meta">${time}${minutes} min</span>`;
    return `<li><a class="series-part" href="${root}posts/${(i % POSTS.length) + 1}/">${words}</a></li>`;
  });
  const image = `<img src="${root}${encodeURI(file)}" alt="" data-draw="${draw.replaceAll('"', "&#34;")}">`;
  return `<!doctype html><main><h1>${title}</h1>${image}<ol>${parts.join("")}</ol></main>`;
}

const ARTICLES = Object.fromEntries(
  POSTS.map(({ text }, i) => [
    `posts/${i + 1}/index.html`,
    `<main><article><div class="post-content"><p>${text}</p><pre>if (snow) { melt(); }</pre></div></article></main>`,
  ]),
);

/** Runs the command on a site with these series, whose pages have these paths. */
function draw(t: TestContext, series: Record<string, Series | string>, ...options: string[]) {
  const pages = Object.entries(series).map(([name, page]) => [
    `series/${name}/index.html`,
    typeof page === "string" ? page : pageOf(name, page),
  ]);
  const site = folderWith(t, { ...ARTICLES, ...Object.fromEntries(pages) });
  const { status, stdout, stderr } = runScript("draw-covers.ts", site, ...options);
  const pathOf = (name: string, ending = ".svg"): string => join(site, `epub/series-${name}${ending}`);
  return { site, status, stdout, stderr, pathOf, read: (name: string) => readFileSync(pathOf(name), "utf8") };
}

const sumOf = (file: Buffer): string => createHash("sha256").update(file).digest("hex").slice(0, 12);

/** The checksums of what the command draws for the posts above: of the SVG, and of the picture. */
const SUMS: Record<string, string> = {
  arches: "6041d687c83a f1f76ed80a1a",
  beliefs: "015c693785d9 82be32784d53",
  bridge: "0430ab39b20f d932bbc77988",
  compass: "cb1150606590 df2e64b5093d",
  copies: "56d29d3decf0 aad6c33e0a9e",
  envelope: "8cfbe1e9ca40 6e603209d6d2",
  hypercube: "15698f8a766b 64297aeb2a07",
  layers: "433b3eea550f 092d0afc1b77",
  leaves: "b3ae923a14cb 46a1f03584d3",
  "letter-pairs": "a01aed31f91f 23fa1b683b4a",
  moons: "afb462907e25 78548542da57",
  patterns: "32427979c8eb 4e5b179e27e4",
  "punched-card": "1ecef63c7fe5 d032dbc3c66d",
  sentences: "14fd9b61e545 1e9dee51b6db",
  snowflakes: "f7eedbec5205 bd5611403fed",
  squares: "268ac6e6cc9c 148395b4579f",
  strokes: "5036dcda72a7 5fa5a55d185a",
  sun: "c456ebee5181 9f824c218afb",
  tilde: "a8a5626bf558 52932f38258f",
  tunnel: "3822ffff1aa9 907fc9a65967",
  valleys: "85585f5fd59e e31b8a1ff07e",
};

test("each drawing has the same bytes on every computer", (t) => {
  const names = [...DRAWINGS.keys()];
  const series = Object.fromEntries(names.map((name) => [name, { drawing: name }]));
  const { status, stdout, stderr, pathOf } = draw(t, series);
  assert.equal(stderr, "");
  assert.equal(stdout, `Drew ${names.length} covers\n`);
  assert.equal(status, 0);

  const sums = names.map((name) => {
    const picture = readFileSync(pathOf(name, ".png"));
    assert.deepEqual([picture.readUInt32BE(16), picture.readUInt32BE(20)], [1600, 2400], `The size of ${name}`);
    return [name, `${sumOf(readFileSync(pathOf(name)))} ${sumOf(picture)}`];
  });
  // When a drawing changes on purpose, look at it, and put the new sums into the list above.
  assert.deepEqual(Object.fromEntries(sums), SUMS);
});

/** The outlines that a path has. Of each of them, this is where its lines and curves end. */
function outlinesOf(path: string): Point[][] {
  const outlines: Point[][] = [];
  let here: Point = [0, 0];
  for (const [, letter = "", list = ""] of path.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    if (letter === "M") here = [0, 0]; // All other letters go on from where the path is.
    if (letter === "z") here = outlines.at(-1)?.[0] ?? here;
    if (/m/i.test(letter)) outlines.push([]);
    const numbers = (list.match(/-?[\d.]+/g) ?? []).map(Number);
    // So many points make a line or a curve. It ends at the last one.
    const count = { q: 2, c: 3 }[letter] ?? 1;
    for (const i of range(numbers.length / 2 / count)) {
      const last = 2 * (count * (i + 1) - 1);
      here = [here[0] + (numbers[last] ?? 0), here[1] + (numbers[last + 1] ?? 0)];
      outlines.at(-1)?.push(here);
    }
  }
  return outlines;
}

/** The points of all letters on a cover. */
function lettersOf(svg: string): Point[] {
  const [, path = ""] = /<path id="text" d="([^"]*)"/.exec(svg) ?? [];
  return outlinesOf(path).flat();
}

test("a title, the authors and the years fit into the cover", (t) => {
  const title = "A very long title for a book that has a lot to say about everything, and even more about nothing";
  const covers: Record<string, Series> = {
    short: { title: "Ice" },
    long: { title },
    parts: { title: `Snow &amp; Ice: ${title}` },
    word: { title: "Donaudampfschifffahrtsgesellschaftskapitänsmütze" },
    signs: { title: "C++ / C# &lt; A &amp; B" },
    authors: { authors: ["Ada Lovelace", "Charles Babbage", "Luigi Federico Menabrea", "Mary Somerville"] },
    author: { authors: ["Pablo Diego José Francisco de Paula Juan Nepomuceno María de los Remedios"] },
    nobody: { authors: [], posts: [{ minutes: 3 }] },
  };
  const { stderr, status, read } = draw(t, covers);
  assert.equal(stderr, "");
  assert.equal(status, 0);
  for (const name of Object.keys(covers)) {
    const letters = lettersOf(read(name));
    const [across, down] = [letters.map(([x]) => x), letters.map(([, y]) => y)];
    assert.ok(Math.min(...across) > MARGIN - 1, `${name} begins at ${Math.min(...across)}`);
    assert.ok(Math.max(...across) < WIDTH - MARGIN + 6, `${name} ends at ${Math.max(...across)}`);
    assert.ok(Math.min(...down) > MARGIN - 6, `The top of ${name} is at ${Math.min(...down)}`);
    // The drawing is between the title and the last line.
    assert.deepEqual(down.filter((y) => y > 285 && y < HEIGHT - MARGIN - 22), [], name);
  }
  assert.match(read("parts"), /^<svg [^>]*><title>Snow &amp; Ice: A very long/);
  const lastLineOf = (name: string): Point[] => lettersOf(read(name)).filter(([, y]) => y > 285);
  assert.deepEqual(lastLineOf("nobody"), []);
  // Four authors have no room, so the first one stands for all.
  assert.ok(lastLineOf("authors").length < lastLineOf("author").length);
});

test("a small cover shows every letter and sign of its title", async () => {
  const fonts = ["Bold", "Medium"].map((weight) => readFileSync(new URL(`Literata-${weight}.ttf`, LITERATA)));
  const letters = openLetters(await openRenderer(fonts));
  const style = { size: 100, weight: "Bold" } as const;
  /** The mean width of the lines that make a letter: its area, divided by half of the way around it. */
  const lineOf = (letter: string): number => {
    let [area, way] = [0, 0];
    for (const outline of outlinesOf(letters.write(letter, [0, 0], style))) {
      for (const [i, to] of outline.entries()) {
        const from = outline.at(i - 1) ?? to;
        area += (from[0] * to[1] - to[0] * from[1]) / 2;
        way += distance(from, to);
      }
    }
    return (2 * Math.abs(area)) / way;
  };
  const signs = range(94).map((i) => String.fromCharCode(33 + i)); // From "!" to "~".
  const thin = signs.filter((sign) => !(lineOf(sign) > 3.5));
  assert.deepEqual(thin.map((sign) => `${sign} ${lineOf(sign).toFixed(1)}`), []);

  // A space between two signs is as wide as one between two letters.
  const widthOf = (text: string): number => letters.widthOf(text, style);
  const [ofLetters, ofSigns] = [widthOf("n n") - widthOf("nn"), widthOf("# /") - widthOf("#/")];
  assert.ok(ofLetters > 10 && Math.abs(ofSigns - ofLetters) < 1, `${ofSigns} and ${ofLetters}`);
  // A mark stays with its sign: this is another way to write "\u2260".
  assert.equal(letters.write("=\u0338", [0, 0], style), letters.write("\u2260", [0, 0], style));
});

test("the name of a book chooses its colors, and its chance", (t) => {
  const { read } = draw(t, {
    a: { drawing: "squares" },
    b: { drawing: "squares" },
    c: { drawing: "squares", colors: "bone" },
    d: { drawing: "squares", colors: "bone", seed: 2 },
  });
  const groundOf = (name: string): string => /fill="(#[^"]*)"/.exec(read(name))?.[1] ?? "";
  assert.notEqual(groundOf("a"), groundOf("b"));
  assert.ok([...COLORS.values()].some(({ ground }) => ground === groundOf("a")));
  assert.equal(groundOf("c"), COLORS.get("bone")?.ground);
  assert.notEqual(read("c"), read("d"));

  const numbers = (name: string): number[] => range(1000).map(randomFrom(name));
  assert.deepEqual(numbers("a"), numbers("a"));
  assert.notDeepEqual(numbers("a").slice(0, 3), numbers("b").slice(0, 3));
  assert.ok(numbers("a").every((value) => value >= 0 && value < 1));
  assert.ok(Math.abs(numbers("a").reduce((sum, value) => sum + value) / 1000 - 0.5) < 0.05);
});

test("a site can be in a folder, and its links can be of any kind", (t) => {
  const { status, stderr, pathOf } = draw(t, {
    folder: { root: "/blog/", drawing: "letter-pairs" },
    relative: { root: "../../", drawing: "letter-pairs" },
    whole: { root: "https://example.org/blog/", drawing: "letter-pairs" },
    "c++ és": { drawing: "letter-pairs" },
  });
  assert.equal(stderr, "");
  assert.equal(status, 0);
  const [first, ...others] = ["folder", "relative", "whole"].map((name) => readFileSync(pathOf(name), "utf8"));
  assert.match(first ?? "", /^<svg /);
  // They have the same posts. Only the colors come from the name.
  const shapesOf = (svg = ""): string => svg.replace(/#[0-9a-f]{6}/g, "");
  assert.deepEqual(others.map(shapesOf), [shapesOf(first), shapesOf(first)]);
  assert.ok(existsSync(pathOf("c++ és", ".png")));
});

test("the command says what is wrong with a cover, and draws the others", (t) => {
  const { status, stdout, stderr, pathOf } = draw(t, {
    a: { drawing: "cats" },
    b: { colors: "mauve" },
    c: pageOf("c").replace(/<h1>.*<\/h1>/, ""),
    d: { posts: [] },
    e: pageOf("e").replace('src="/epub/', 'src="/images/'),
    f: pageOf("f").replaceAll("/posts/", "https://other.example/posts/"),
    g: { title: "雪" },
    h: {},
  });
  assert.equal(status, 1);
  assert.equal(stdout, "Drew 1 cover\n");
  const messages = stderr.trim().split("\n").sort();
  const about = (name: string): string => messages.find((line) => line.startsWith(join("series", name))) ?? "";
  assert.equal(messages.length, 7, stderr);
  assert.match(about("a"), /: There is no drawing "cats"\. Choose from arches, beliefs, .*, valleys$/);
  assert.match(about("b"), /: There are no colors "mauve"\. Choose from night, .*, rose$/);
  assert.match(about("c"), /: It has no title$/);
  assert.match(about("d"), /: It has no posts$/);
  assert.match(about("e"), /: The address of its cover does not end with epub\/series-e\.svg$/);
  assert.match(about("f"), /: https:\/\/other\.example\/posts\/1\/ is not on this site$/);
  assert.match(about("g"), /: The fonts have no letter for "雪"\. Add a font with --font$/);
  assert.deepEqual(["a", "c", "g", "h"].map((name) => existsSync(pathOf(name))), [false, false, false, true]);
});

/** Literata as a font that has a single letter, which looks like its "A". */
function fontWith(letter: string): Buffer {
  const font = readFileSync(LITERATA);
  const tables = range(font.readUInt16BE(4)).map((i) => 12 + 16 * i);
  const entry = tables.find((at) => font.toString("latin1", at, at + 4) === "cmap") ?? 0;
  const code = letter.codePointAt(0) ?? 0;
  const map = Buffer.alloc(40);
  // One list for Unicode in format 12: its place, its length, and one group from the first letter to the last.
  map.writeUInt16BE(1, 2);
  map.writeUInt16BE(3, 4);
  map.writeUInt16BE(10, 6);
  map.writeUInt32BE(12, 8);
  map.writeUInt16BE(12, 12);
  map.writeUInt32BE(28, 16);
  map.writeUInt32BE(1, 24);
  map.writeUInt32BE(code, 28);
  map.writeUInt32BE(code, 32);
  map.writeUInt32BE(36, 36);
  font.writeUInt32BE(font.length, entry + 8);
  font.writeUInt32BE(map.length, entry + 12);
  return Buffer.concat([font, map]);
}

test("another font brings the letters that Literata does not have", (t) => {
  const font = join(folderWith(t), "snow.ttf");
  writeFileSync(font, fontWith("雪"));
  const { status, stderr, read } = draw(t, { snow: { title: "雪 Snow" }, plain: { title: "Snow" } }, "--font", font);
  assert.equal(stderr, "");
  assert.equal(status, 0);
  assert.ok(lettersOf(read("snow")).length > lettersOf(read("plain")).length);
});

test("the text of a cover stands out from its ground", () => {
  const lightOf = (color: string): number => {
    const [red = 0, green = 0, blue = 0] = (color.match(/[0-9a-f]{2}/g) ?? []).map((part) => {
      const share = Number.parseInt(part, 16) / 255;
      return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  for (const [name, { ground, ink }] of COLORS) {
    const lights = [ground, ink].map(lightOf);
    const contrast = (Math.max(...lights) + 0.05) / (Math.min(...lights) + 0.05);
    assert.ok(contrast >= 4.5, `${name} has a contrast of ${contrast}`);
  }
});

test("the theme has a caption for each drawing, and the guide names all drawings and colors", () => {
  const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const captions = [...read("i18n/en.toml").matchAll(/^\[cover([A-Z]\w*)\]$/gm)].map(([, name]) => name);
  const inOneWord = (name: string): string => name.replace(/(?:^|-)(\w)/g, (_, letter: string) => letter.toUpperCase());
  assert.deepEqual(captions.sort(), [...DRAWINGS.keys()].map(inOneWord).sort());

  const guide = read("docs/features.md");
  const names = [...DRAWINGS.keys(), ...COLORS.keys()];
  assert.deepEqual(names.filter((name) => !guide.includes(`\`${name}\``)), []);
});

test("a contour goes around a hill, and ends at the edge of the field", () => {
  const [center, size]: [Point, number] = [[10, 10], 21];
  const hill = (column: number, row: number): number => -distance([column, row], center);
  const [around, ...others] = contours(hill, size, size, -6);
  assert.deepEqual(others, []);
  assert.ok(around?.isClosed);
  for (const point of around.points) assert.ok(Math.abs(distance(point, center) - 6) < 0.05);

  // This one is cut by the edges into four parts.
  const corners = contours(hill, size, size, -12);
  assert.deepEqual(corners.map(({ isClosed }) => isClosed), [false, false, false, false]);
  const ends = corners.flatMap(({ points }) => [points[0], points.at(-1)]) as Point[];
  assert.ok(ends.every((end) => end.some((value) => value === 0 || value === size - 1)));

  const rough = simplify(around.points, 0.3);
  assert.ok(rough.length < around.points.length / 2, `${rough.length} of ${around.points.length} points`);
  const flat = range(9).map((x): Point => [x, 0]);
  assert.deepEqual(simplify(flat, 0.1), [[0, 0], [8, 0]]);
});

test("the errors of rounding do not add up along a path", () => {
  const steps = range(1000).map((i) => [i ? "L" : "M", [i * 0.04, 0]] as const);
  const numbers = (writePath(steps).match(/-?[\d.]+/g) ?? []).map(Number);
  const across = numbers.filter((_, i) => i % 2 === 0).reduce((sum, step) => sum + step);
  assert.equal(Math.round(across * 10) / 10, 40); // All steps but the first one, of 0.04 each.
});
