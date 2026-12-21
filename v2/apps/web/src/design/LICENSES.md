# Font licences

Two typefaces are bundled with the app. Both are self-hosted from npm packages
installed at pinned versions (`apps/web/package.json`); nothing is fetched from
a font service at run time.

| Typeface | Used for | Files loaded | Package | Source | Copyright | Licence |
|---|---|---|---|---|---|---|
| Big Shoulders Display (variable weight) | headlines and numerals | `big-shoulders-display-latin-wght-normal.woff2` | `@fontsource-variable/big-shoulders-display` 5.3.1 | https://github.com/google/fonts | Google Inc., as stated in the package's LICENSE | SIL Open Font License 1.1 |
| Zilla Slab 400, 600 | text | `zilla-slab-latin-400-normal.woff2`, `zilla-slab-latin-600-normal.woff2` | `@fontsource/zilla-slab` 5.3.1 | https://github.com/google/fonts | Copyright 2017, The Mozilla Foundation | SIL Open Font License 1.1 |

The full licence text is in the `LICENSE` file of each package. The OFL allows
bundling with software as long as the fonts are not sold on their own and the
copyright notice and licence travel with them.

Only the latin subset is loaded: sharps and flats are written `#` and `b`, and
both, with the digits, are in it.
