# @gt/pdftab

Reads a tab out of a PDF and hands back alphaTex plus a report. The app gives the alphaTex to the importer
(`@gt/importers`) like any other file; this package knows nothing of the importer, the engine or the screens.

```ts
const pdfjs = await import("pdfjs-dist");          // loaded by the caller, only when a PDF is opened
const result = await readPdfTab(bytes, pdfjs, { title: "File name without .pdf" });
if (result.ok) importScore(encode(result.alphaTex), { filename: "tab.atex" });
else show(result.message);                          // plain words, safe to show as they are
```

`readPdfSong` does the same and also reads a chord sheet: words with the names of the chords over them. For one it
answers `{ ok: true, sheet }`: the title, the artist, the capo, and the parts of the song (`Verse 1`, `Chorus`) with
their lines, each chord with the place in the line where it stands. A file whose name says "chords" is tried as a sheet
first, any other as a tab first.

Neither function throws. pdf.js is passed in, so the package carries no copy of it.

## What it reads

| PDF | Reader | Result |
|---|---|---|
| A tab drawn with fret numbers as text and a drawn staff (Guitar Pro 6 to 8 exports, Power Tab exports) | vector | Notes, bars, rhythm (from the notation staff, or from stems and beams under a tab-only staff), hammer-ons, pull-offs, slides, bends, vibrato, palm mutes, let ring, dead notes, harmonics, grace notes, tuplets, tempo, tuning |
| A tab typed in monospaced text (`e\|--3h5--\|`) | text | Notes and the techniques typed in the line. The rhythm is a guess: beats are spaced as the columns are, and the report says so |
| A chord sheet: chord names on a line over the words (`readPdfSong` only) | sheet | Parts, words and chords. It says nothing of how long a chord lasts. Fingerings, strumming notes and what the web page printed around the song are left out; a heading with nothing under it repeats the earlier part of that name |
| Pictures of a tab (a web page printed to PDF) | refused | "made of pictures of a tab" |
| A scan | refused | "This PDF is a scan" |

A bar whose lengths do not add up is listed in `report.guessedBars` and its notes are spaced by where they sit on the
page. If most bars are guessed, `report.rhythmGuessed` is true.

## Why the picture reader is not here

An earlier study read pictures of a tab by matching digit shapes. Its shape templates were cut out of a commercial PDF,
which cannot ship, and a template set made from this repo's own material has not been built. Until it is, such a PDF is
refused with a plain message.

## Limits

A file that asks for too much (operators, characters, path points, systems, bars, or time) is refused early, with a plain
message. pdf.js building the lists of a single page is bounded only by the app's 30 second kill of the worker that
reads it, not by these limits, which act once pdf.js hands a page over.

## Not read

Repeat signs, codas and multi-bar rests (the bars are played once, as drawn; the report says when it saw a repeat
mark), more than one tab staff per system (a score with several parts), and the first 60 pages at most.

## Tests

`test/makePdf.ts` draws PDFs from this repo's own fixtures with `pdf-lib`, laid out like a Guitar Pro export. The
round-trip tests read them back and compare the result, after import, with the fixture's own import.
