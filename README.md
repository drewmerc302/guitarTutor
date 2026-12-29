# Guitar Tutor

A guitar practice app. Open a Guitar Pro file or a PDF tab and watch your fingers on an animated neck as the tab plays: bends, slides, hammer-ons, pull-offs and vibrato included. Then work on the parts with scales, chords and drills that are tied to the same neck.

This repository holds two apps:

- **Guitar Tutor 2** (in `v2/`), a web app that runs in the browser on a computer, an iPad or a phone held sideways. It is under active development, and it is what this README covers first.
- **Guitar Tutor 1** (at the repository root), the original React Native app for theory lookups. It stays here until v2 replaces it. See [Guitar Tutor 1](#guitar-tutor-1-react-native) at the end.

## What v2 does

<img src="docs/screenshots/v2/play.png" alt="Play: a full bend at fret 14 with the string pushed up on the neck, the tab above it and the song map below" />

The app has three pages: **Play** for songs in tab, **Practice** for scales, chords, drills and chord sheets, and **Library** for everything you keep. The songs in these pictures are made up.

### Play

- Opens Guitar Pro (GP3 to GP5, GPX, GP7 and later), MusicXML and alphaTex files, and PDF tabs.
- Shows the notes on a neck that moves with the music, under a scrolling tab. Bends move the string, and the gauge shows how far.
- Marks what you are playing inside the scale or chord shape it belongs to, labeled by degree, note name or finger, with a color for each finger.
- Lets you set the speed (25 to 100%), add a count-in from any bar, or step one note at a time.
- Goes to any bar by its number or on the song map, and loops any run of bars.
- Picks the guitar track of a multi-track file for you, starts at its first note, and lets you switch tracks, even while the piece plays.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/play-loop.png" alt="Play: the loop panel set to bars 13 to 16, with the loop marked on the tab and the song map" /><br /><b>Loop: type the bars, pick a length, or drag the ends on the map</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/play-bookmarks.png" alt="Play: three bookmarks over the song map, the first one named The bend that opens it" /><br /><b>Bookmarks and sections on the song map</b></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/play-stand.png" alt="Play: stand view, with the tab and the neck filling the window" /><br /><b>Stand view: a large tab and neck for a music stand</b></td>
  </tr>
</table>

### Practice: scales

- 41 scales in any key, tuning or capo position, as CAGED shapes, pentatonic boxes, three notes per string, diagonals or the whole neck.
- What is on the neck is the drill: press Start and it plays, with the tab under it.
- Twelve patterns (thirds, groups of four, string skipping and more), with accents, rhythm, direction, picking, hammer-ons and pull-offs.
- A click with an optional count-in on every round, and a tempo that can climb by itself.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-scale.png" alt="Practice: the A minor pentatonic box 1 drill playing, the note to play now in the color of its finger" /><br /><b>Pentatonic boxes, here playing</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-diagonal.png" alt="Practice: A minor pentatonic, Diagonal 1, from fret 3 to fret 12" /><br /><b>Diagonal shapes that climb the neck</b></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-blues.png" alt="Practice: the minor box in A, with the outlines of the other three blues boxes up the neck" /><br /><b>The essential blues boxes, with their color notes</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-caged.png" alt="Practice: G major in the G shape at the nut" /><br /><b>CAGED shapes</b></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-3nps.png" alt="Practice: A major, three notes per string, position 1" /><br /><b>Three notes per string</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-overlay.png" alt="Practice: an Am7 chord over A minor pentatonic, with the shared notes marked" /><br /><b>Overlay: one scale or chord laid over another</b></td>
  </tr>
</table>

### Practice: chords, arpeggios, triads and intervals

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-chord.png" alt="Practice: an open C chord on the neck and its picking drill" /><br /><b>A chord on the neck, picked note by note</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-chord-shapes.png" alt="Practice: all six shapes of A major as chord diagrams" /><br /><b>Every shape of a chord</b></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-chord-chart.png" alt="Practice: the chart of chord types on A, each with a diagram and what it sounds like" /><br /><b>The chart: 30 chord types for one root</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-chord-builder.png" alt="Practice: the chord builder, with an A chord on the neck" /><br /><b>Build a chord: tap notes and the app names it</b></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-arpeggio.png" alt="Practice: an Am7 arpeggio in the A shape" /><br /><b>Arpeggios in five shapes</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-triads.png" alt="Practice: A major triads on strings 1 to 3, one color for each inversion" /><br /><b>Triads by string set, with the inversions compared</b></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-intervals.png" alt="Practice: 1, 3 and 5 from A on the whole neck" /><br /><b>Any set of intervals, to see and hear</b></td>
  </tr>
</table>

### Practice: rhythm

- Progressions show the chord to play now, the bars it has left and the chord up next. Press any box to start from there.
- Play the chords full or as triads on three strings, low, in the middle or high on the neck.
- 33 strumming patterns in levels, over one chord or a progression.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-progression.png" alt="Practice: a twelve-bar blues in A minor playing, two bars of Am7 left and Dm7 up next" /><br /><b>A progression, with the chord up next</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-progression-triads.png" alt="Practice: the twelve-bar blues as triads on the D, G and B strings in the middle of the neck" /><br /><b>The same as triads, on the strings and the area you pick</b></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-strumming.png" alt="Practice: the pattern Down, down-up over E minor, with the beat to play now in yellow" /><br /><b>Strumming patterns</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-keys.png" alt="Practice: minor pentatonic box 1 moving through the keys in fourths, D up next" /><br /><b>One idea through all twelve keys</b></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-click.png" alt="Practice: a click of four beats, the first one loud" /><br /><b>Just a click, with accents, subdivisions and silent bars</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/practice-history.png" alt="Practice: the history, with 55 minutes today and a list of sessions" /><br /><b>History: a log that writes itself, with a streak and a heat map</b></td>
  </tr>
</table>

### Songs from chord sheets

A PDF chord sheet (chord names over the words) becomes a song that opens in Practice. The words scroll along, the chord to play now and the one up next are shown large, and a press on a part or a chord plays from there.

The sheet does not say how long a chord lasts, so each gets one bar until you tap the chords along with the recording once (space bar or button): the app finds the tempo and the beats of each chord, and keeps them with the song. The app's sound does not follow a capo the sheet asks for.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/song-sheet.png" alt="Practice: a chord sheet playing its first verse, Em now and Cadd9 up next" /><br /><b>Play along with the words and chords</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/song-tapping.png" alt="Practice: the Tap button, asking for a tap when Cadd9 begins" /><br /><b>Tap the timing once, along with the recording</b></td>
  </tr>
</table>

### Library and settings

- Add one file, many files, or a whole folder (you choose Guitar Pro files, PDFs or both). Files you already have are skipped.
- Open a song at a bookmark or a section, search, rename, delete many at once, and undo.
- Build your own chord progressions, with a circle of fifths to pick from.

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/library.png" alt="Library: five made-up pieces, the first with three bookmarks and four sections to open it at" /><br /><b>The Library, with bookmarks and sections under a song</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/library-select.png" alt="Library: four pieces selected, ready to delete" /><br /><b>Select many at once</b></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/library-builder.png" alt="Library: the progression builder with three chords in A minor and the circle of fifths" /><br /><b>The progression builder</b></td>
    <td width="50%" valign="top"><img src="docs/screenshots/v2/settings.png" alt="Settings: the tuning of each string, the capo, the playing hand, the labels and the volume" /><br /><b>Settings: tuning, capo, left-handed neck, labels and sound</b></td>
  </tr>
</table>

Everything stays on your device in the browser's storage. There are no accounts.

### PDF tabs

A PDF exported from Guitar Pro or Power Tab, where the fret numbers are text, is read into notes, rhythm and techniques. A tab typed in plain text (`e|--3h5--|`) is read too, but its rhythm is a guess, and the import report says so. Scans and PDFs made of pictures are refused with a plain message.

## Running v2

You need a current [Node.js](https://nodejs.org) (developed on Node 26) and [pnpm](https://pnpm.io) 10. `corepack enable` sets up the pinned pnpm.

```bash
git clone https://github.com/drewmerc302/guitarTutor.git
cd guitarTutor/v2
pnpm install
```

Start the app:

```bash
pnpm --filter @gt/web dev
```

To open it on an iPad or phone on the same network, start it with `--host`. Vite then prints the network address to open:

```bash
pnpm --filter @gt/web dev --host
```

Build the static site into `v2/apps/web/dist`:

```bash
pnpm --filter @gt/web build
```

## Testing v2

The full check: types, the API reports of the packages, lint, the fixture lint and the unit tests (Vitest):

```bash
pnpm verify
```

The browser tests use Playwright with Chromium. Install the browser once:

```bash
pnpm --filter @gt/web exec playwright install chromium
```

Then run one of these:

| Command | Runs |
|---|---|
| `pnpm e2e:quick play.spec -g "loop"` | while building: one screen's tests, picked by words in their names |
| `pnpm e2e:changed` | before a merge of a larger change: the browser tests for what changed since `v2-ui` (`--base <ref>` to compare with another branch, `--sizes` to add the window-size checks) |
| `pnpm e2e:quick` | what the screens do, without the window-size checks |
| `pnpm e2e` | that and the window-size checks |
| `pnpm e2e:all` | before a push: everything, with the damaged files, the audio and timing engine and the frame rate |

The browser tests start their own server on port 5180 (set `GT_E2E_PORT` to change it), so a dev server you already have running is never reused.

Heavy test runs take turns. `pnpm test`, `pnpm coverage` and the `pnpm e2e` commands share one lock across every checkout on the machine and run at low priority; a second run says it is waiting and starts by itself. To run one browser spec: `pnpm --filter @gt/web e2e:quick e2e/explore.spec.ts`.

## The command line

`gt` runs the engine without a browser, which helps when a file plays wrong:

```bash
pnpm gt inspect song.gp5                      # the import report
pnpm gt frames song.gp5 --from-bar 9 --to-bar 10  # the neck as text, frame by frame
pnpm gt lens "A minor pentatonic box 1 over Am7"
```

`pnpm gt --help` lists every option.

## How v2 is laid out

```
v2/
├── apps/
│   ├── web/          the app: React 19 and Vite; screens, neck, audio, session
│   └── cli/          the gt command
├── packages/         the engine, pure TypeScript with no UI
├── fixtures/         short original pieces with hand-worked expected results
└── scripts/          benchmarks, coverage and corpus checks
```

| Package | What it does |
|---|---|
| `contracts` | the shared types every package builds against |
| `theory` | notes, scales, chords, key detection, transposition |
| `fretboard` | instruments and tunings, positions (CAGED, 3NPS, boxes), voicings, voice leading |
| `score` | the score model: validation, repeats, transposition, slicing |
| `importers` | Guitar Pro, MusicXML and alphaTex files to a score, through alphaTab |
| `pdftab` | PDF tabs to alphaTex and PDF chord sheets to words and chords, through pdf.js |
| `timeline` | a score to timed note events, the transport, inferred fingering |
| `lens` | what the neck shows: the scale or chord in view, and each frame of the animation |
| `audioplan` | timed audio events, with pitch bends, for the player |
| `generators` | metronome, exercises, strumming patterns, backing parts |
| `practice` | the practice log, streaks, heat map and tempo trainer |
| `persistence` | saved state, profile export and shareable links |
| `viewmodels` | engine output turned into what each screen draws |
| `testkit` | fixtures, golden frames and test helpers |

What the code cannot say for itself is in [`docs/design.md`](docs/design.md). The engine is written from scratch: every algorithm, constant and data shape is worked out from music theory and how a hand moves on the neck.

### Sounds and fonts

The guitar, bass and drum sounds are FreePats recordings (CC0, and CC BY 4.0 for the drums). Credits and license texts are in [`v2/apps/web/public/samples/LICENSES.md`](v2/apps/web/public/samples/LICENSES.md). The metronome clicks are synthesized by the app. The typefaces and their licenses are listed in [`v2/apps/web/src/design/LICENSES.md`](v2/apps/web/src/design/LICENSES.md).

## Guitar Tutor 1 (React Native)

The original app: chords, scales, arpeggios, triads and progressions on an interactive fretboard, with a left-handed mode, capo and color themes. It uses Expo 54, React Native 0.81 and Jest.

<p float="left">
  <img src="docs/screenshots/chords.png" width="19%" alt="Chords screen" />
  <img src="docs/screenshots/scales.png" width="19%" alt="Scales screen" />
  <img src="docs/screenshots/progressions.png" width="19%" alt="Progressions screen" />
  <img src="docs/screenshots/arpeggios.png" width="19%" alt="Arpeggios screen" />
  <img src="docs/screenshots/triads.png" width="19%" alt="Triads screen" />
</p>

From the repository root:

```bash
npm install
npm run ios        # or: npm run android, npm start (Expo Go), npm run web
npm test
```

The code is in `src/`: `engine/` for the theory (no React), `components/`, `screens/`, `theme/` and `hooks/`.

## License

MIT. See [LICENSE](LICENSE).
