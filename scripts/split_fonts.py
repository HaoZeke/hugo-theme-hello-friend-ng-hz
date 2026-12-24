# /// script
# requires-python = ">=3.11"
# dependencies = ["brotli==1.2.1", "fonttools==4.69.1"]
# ///
"""Cut the fonts for code into two parts each, so that most pages load only the smaller one.

Run this again after a change of the fonts: uv run scripts/split_fonts.py
"""

import textwrap
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

THEME = Path(__file__).resolve().parent.parent
FONTS = THEME / "static/fonts/Cascadia"
RANGES = THEME / "assets/scss/_font_ranges.scss"

# A browser takes a letter and the mark above it from one file. The marks of formulas (a hat, a
# tilde, a bar, two dots) can stand above any letter, so both parts have them.
MARKS = "U+0302-0304, U+0308"

# What the first part has. Signs that turn around in text from right to left are there in pairs.
LATIN = ", ".join(
    (
        # The letters of Western Europe, and the usual signs
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC",
        MARKS,
        "U+2000-209F, U+20AC, U+2122, U+FEFF, U+FFFD",
        # Arrows and comparisons
        "U+2190-2193, U+2212, U+2215, U+2248, U+2260, U+2264-2265",
        # What a listing shows: a tree of files, the frame of a table, check marks, a prompt
        "U+2500, U+2502, U+250C, U+2510, U+2514, U+2518, U+251C, U+2524, U+252C, U+2534, U+253C",
        "U+2713-2714, U+2717-2718, U+276E-276F, U+279C",
    )
)

# Browsers may keep a font for a year. After a change of the characters, give the parts new names.
FIRST, SECOND = "-latin", "-rest"


def read_ranges(ranges):
    """The characters in ranges like those of CSS."""
    spans = (span.removeprefix("U+").partition("-") for span in ranges.split(", "))
    return {
        character
        for start, _, end in spans
        for character in range(int(start, 16), int(end or start, 16) + 1)
    }


def write_ranges(characters):
    """The ranges that have these characters and no others."""
    spans = []
    for character in sorted(characters):
        if spans and character == spans[-1][1] + 1:
            spans[-1][1] = character
        else:
            spans.append([character, character])
    return ", ".join(
        f"U+{start:04X}-{end:04X}" if end > start else f"U+{start:04X}" for start, end in spans
    )


def characters_of(path):
    return set(TTFont(path).getBestCmap())


def cut(whole, part, characters):
    """Write a font that has only these characters, and looks the same."""
    # A part names its copyright and the address of its license. It needs another name than the
    # whole font, because "Cascadia Code" is reserved for fonts that nobody has changed.
    options = subset.Options(
        flavor="woff2",
        layout_features=["*"],
        name_IDs=[0, 1, 2, 3, 4, 6, 14],
        notdef_outline=True,
        obfuscate_names=True,
    )
    font = subset.load_font(whole, options)
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=characters)
    subsetter.subset(font)
    subset.save_font(font, part, options)


def main():
    latin, marks = read_ranges(LATIN), read_ranges(MARKS)
    rest = set()
    for whole in sorted(FONTS.glob("*.woff2")):
        if whole.stem.endswith((FIRST, SECOND)):
            continue
        known = characters_of(whole)
        parts = {FIRST: known & latin, SECOND: known - (latin - marks)}
        rest |= parts[SECOND]
        sizes = [whole.stat().st_size]
        for ending, characters in parts.items():
            part = whole.with_stem(whole.stem + ending)
            cut(whole, part, characters)
            if characters_of(part) != characters:
                raise SystemExit(f"{part.name} has other characters than it should")
            sizes.append(part.stat().st_size)
        print(whole.stem, *(f"{size / 1024:.1f} KB" for size in sizes))

    def variable(name, ranges):
        lines = textwrap.fill(ranges, 98, initial_indent="  ", subsequent_indent="  ")
        return f"${name}:\n{lines};\n"

    RANGES.write_text(
        "// Written by scripts/split_fonts.py.\n\n"
        "// The characters for which a page needs the first part of a font.\n"
        + variable("latin", LATIN)
        + "\n// Those for which it needs the second part. The fonts have no others.\n"
        + variable("rest", write_ranges(rest))
    )


if __name__ == "__main__":
    main()
