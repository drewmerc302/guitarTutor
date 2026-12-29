# Guitar Tutor

A guitar practice app. Open a Guitar Pro file or a PDF tab and watch your fingers on an animated neck as the tab plays: bends, slides, hammer-ons, pull-offs and vibrato included. Then work on the parts with scales, chords and drills that are tied to the same neck.

This repository holds two apps:

- **Guitar Tutor 2** (in `v2/`), a web app that runs in the browser on a computer, an iPad or a phone held sideways. It is under active development, and it is what this README covers first.
- **Guitar Tutor 1** (at the repository root), the original React Native app for theory lookups. It stays here until v2 replaces it. See [Guitar Tutor 1](#guitar-tutor-1-react-native) at the end.

## What v2 does

<img src="docs/screenshots/v2/play.png" alt="Play: a minor blues in B with the tab scrolling above the neck, a full bend coming up, and the ring finger on the 5th at fret 9" />

<p float="left">
  <img src="docs/screenshots/v2/explore.png" width="32%" alt="Explore: A minor pentatonic, box 1, on the whole neck" />
  <img src="docs/screenshots/v2/practice.png" width="32%" alt="Practice: the A minor pentatonic box 1 drill at 80 bpm" />
  <img src="docs/screenshots/v2/library.png" width="32%" alt="Library: seven pieces with Play buttons" />
</p>

**Play**
- Opens Guitar Pro (GP3 to GP5, GPX, GP7 and later), MusicXML and alphaTex files, PDF tabs, and PDF chord sheets.
- Shows the notes on a neck that moves with the music, under a scrolling tab. Bends move the string, and the gauge shows how far.
- Marks what you are playing inside the scale or chord shape it belongs to, labeled by degree, note name or finger.
- Lets you set the speed (25 to 100%), loop any run of bars, add a count-in, or step one note at a time.
- Picks the guitar track of a multi-track file for you, and lets you switch tracks, even while the piece plays.

**Explore**
- Scales, chords, arpeggios, triads and intervals on the neck, in any key, tuning or capo position.
- CAGED shapes, three-notes-per-string patterns and pentatonic boxes, stepped one position at a time.
- Every shape of a chord, a chart of every chord type for one root, and a chord designer that names what you build.
- "Practice this" turns what is on the neck into a drill.

**Practice**
- One page, one drill: a scale or arpeggio, a strumming pattern over a chord or a progression, one idea moved through all twelve keys, or just a click.
- A metronome with accents, subdivisions, swing and silent bars, and a speed trainer that raises the tempo every few laps.
- A log that writes itself, with a streak and a heat map.

**Library**
- Add one file, many files, or a whole folder (you choose Guitar Pro files, PDFs or both). Files you already have are skipped.
- Search, rename, delete many at once, and undo.
- A progression builder for your own chord progressions.

Everything stays on your device in the browser's storage. There are no accounts.

### PDF tabs

A PDF exported from Guitar Pro or Power Tab, where the fret numbers are text, is read into notes, rhythm and techniques. A tab typed in plain text (`e|--3h5--|`) is read too, but its rhythm is a guess, and the import report says so. Scans and PDFs made of pictures are refused with a plain message.

A chord sheet (chord names over the words) becomes a song in the Library that opens in Practice: the words scroll along, the chord to play now and the one up next are shown large, and a press on a part or a chord plays from there. The sheet does not say how long a chord lasts, so each gets one bar until you tap the chords along with the recording once (space bar or button): the app finds the tempo and the beats of each chord, and keeps them with the song. The app's sound does not follow a capo the sheet asks for.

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
