# /// script
# requires-python = ">=3.11"
# dependencies = ["brotli==1.2.1", "fonttools==4.69.1"]
# ///
"""Cut the fonts so that a page loads only the parts that it needs.

The fonts for code are in two parts, and most pages load only the smaller one. The second font for
text, Inter UI, has its signs in a part of their own. The ranges say which characters a font has, so
that no page loads it in vain.

Run this again after a change of the fonts: uv run scripts/split_fonts.py
"""

import textwrap
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

THEME = Path(__file__).resolve().parent.parent
FONTS = THEME / "static/fonts"
RANGES = THEME / "assets/scss/_font_ranges.scss"

# A browser takes a letter and the mark above it from one file. The marks of formulas (a hat, a
# tilde, a bar, two dots) can stand above any letter, so both parts of a font for code have them.
MARKS = "U+0302-0304, U+0308"

# What the first part of a font for code has. Signs that turn around in text from right to left are
# there in pairs.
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

# Where the signs are: punctuation, raised and lowered digits, currencies, units, fractions, arrows,
# mathematics, shapes, and check marks.
SIGNS = "U+00A1-00BF, U+2000-215F, U+2190-2BFF"

# Browsers may keep a font for a year. After a change of the characters, give the parts new names.
FIRST, SECOND, OF_SIGNS = "-latin", "-rest", "-signs"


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


def whole_fonts(family):
    """The files of a family without the parts, each with its characters."""
    paths = sorted((FONTS / family).glob("*.woff2"))
    wholes = (path for path in paths if not path.stem.endswith((FIRST, SECOND, OF_SIGNS)))
    return {path: characters_of(path) for path in wholes}


def cut(whole, ending, characters):
    """Write a font that has only these characters, and looks the same. Returns its size."""
    part = whole.with_stem(whole.stem + ending)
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
    if characters_of(part) != characters:
        raise SystemExit(f"{part.name} has other characters than it should")
    return part.stat().st_size


def report(whole, *sizes):
    print(whole.stem, *(f"{size / 1024:.1f} KB" for size in (whole.stat().st_size, *sizes)))


def halve_code_fonts():
    """Returns the characters of the second parts."""
    latin, marks = read_ranges(LATIN), read_ranges(MARKS)
    rest = set()
    for whole, known in whole_fonts("Cascadia").items():
        second = known - (latin - marks)
        report(whole, cut(whole, FIRST, known & latin), cut(whole, SECOND, second))
        rest |= second
    return rest


def cut_signs():
    """Returns the characters of Inter UI, and the signs in its parts, which Geomanist lacks."""
    signs = read_ranges(SIGNS)
    for known in whole_fonts("Geomanist").values():
        signs -= known
    everything = set()
    for whole, known in whole_fonts("Inter-UI").items():
        report(whole, cut(whole, OF_SIGNS, known & signs))
        everything |= known
    return everything, everything & signs


def main():
    rest = halve_code_fonts()
    inter_ui, inter_ui_signs = cut_signs()
    hack = set().union(*whole_fonts("Hack").values())
    variables = (
        ("latin", LATIN, "The characters for which a page needs the first part of Cascadia."),
        (
            "rest",
            write_ranges(rest),
            "Those for which it needs the second part. The fonts have no others.",
        ),
        (
            "inter-ui-signs",
            write_ranges(inter_ui_signs),
            "The signs for which a page needs a part of Inter UI, because Geomanist lacks them.",
        ),
        ("inter-ui", write_ranges(inter_ui), "All characters of Inter UI."),
        ("hack", write_ranges(hack), "All characters of Hack."),
    )
    blocks = ["// Written by scripts/split_fonts.py."]
    for name, ranges, meaning in variables:
        lines = textwrap.fill(ranges, 98, initial_indent="  ", subsequent_indent="  ")
        blocks.append(f"// {meaning}\n${name}:\n{lines};")
    RANGES.write_text("\n\n".join(blocks) + "\n")


if __name__ == "__main__":
    main()
