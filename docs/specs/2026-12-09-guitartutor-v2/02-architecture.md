# 02. Architecture

Part of the Guitar Tutor v2 design. Read `README.md` first. Module-level APIs, algorithms and test cases are in `03-engine-modules.md`.

Type sketches in this chapter are specification, not implementation. WP-01 turns them into `v2/packages/contracts/`.

---

## 1. The idea everything hangs on: Lens x Timeline

The products studied before this design fall into three kinds: fretboard reference explorers, practice tools, and one score-driven performance view (a hand-animated lesson video). They look unrelated. They are the same machine:

- A **Lens** decides what theory is drawn on the neck: a scale, a chord, a position, which labels, which tier each note sits in.
- A **Timeline** decides what is sounding at time t: fret events with durations, pitch curves and techniques.
- One function, `frameAt(timeline, lensTrack, t)`, returns everything the neck must draw.

| Product behavior | Lens | Timeline |
|---|---|---|
| Scale or chord chart | chosen by the user | empty |
| Arpeggio step-through, scale practice, pick patterns | the shape being practiced | generated from the lens |
| Strumming pattern | the chord | generated from the pattern |
| Backing track with Now/Next | follows each chord | generated from the progression |
| Timed circuit across the neck for one random key | a list of lenses, one per step | empty, or generated per step |
| Tab playback with bends (the video) | follows the music | compiled from the score |

A frame-by-frame analysis of the reference video (kept privately, outside this repository) confirms this reading. The video shows a persistent context layer (every note of the current pattern as a black circle labeled with its scale degree), recolours a circle while its note sounds, dims the old pattern to gray when the hand moves to a new position, and retitles the board per phrase ("B Blues Scale (pattern 1 ...)", "E7 Arpeggio - IV (intervals relative to E)"). That is a lens track and a timeline, authored by hand: its repeated phrases have identical trajectories to a hundredth of a fret, which only copy-pasted keyframes produce, and the teacher says each lesson takes 30 to 50 hours.

**No shipping product does this from score data.** Soundslice states that its fretboard shows no techniques. Guitar Pro 8 shows the current beat or beat plus next beat. Rocksmith animates bends, but on a 3D note highway. alphaTab carries every technique in its model and has no fretboard view; its player events fire once per beat, so in-note motion has to be interpolated by us. This is the differentiator, and it is also why there is no implementation to borrow.

Consequence for the build: the engine's job is to automate what the video's author does by hand. Compile the score into a timeline with pitch curves; infer hand positions; derive a lens track (pattern, title, dimming) from them; evaluate marker state at any t.

---

## 2. Platform

### Decision (2026-12-09)

**Web first.** A framework-free engine in TypeScript packages, alphaTab as the file parser, and later a React + Vite web app. An iOS or tablet-specific build is optional and unscheduled; if it ever happens it is a wrapper around the same web app. The engine has no DOM or audio dependency, so any front end stays possible.

Facts this rests on (checked 2026-12-09):

| Fact | Source |
|---|---|
| alphaTab is at 1.9.0, MPL-2.0, zero runtime dependencies | npm registry |
| It reads Guitar Pro 3 to 5, Guitar Pro 6 to 8, MusicXML and alphaTex; it can write GP7 and alphaTex | type definitions, docs |
| It runs headless in Node through `ScoreLoader.loadScoreFromBytes`, so the importer is testable without a browser | docs (Node guide), type definitions |
| **It parses the owner's real library.** 1,846 of 1,858 Guitar Pro files (99.4%) loaded headless in Node 26 in 15 seconds total (median 2.7 ms, 95th percentile 42 ms, worst 462 ms per file). The 12 failures are all `.gp5` files that are truncated or corrupt | measured 2026-12-09, section 6.1 |
| Its model has `bendType` (9 kinds), `bendStyle`, `bendPoints` (offset 0 to 60 across the note, value in quarter tones), `vibrato` (slight, wide), slide in and out types, hammer and pull links, palm mute, let ring, dead, ghost, staccato, harmonics, ties, fingering, grace types, pick stroke, whammy points | type definitions |
| It has targets for web, .NET and Android. There is no Swift or iOS-native target | docs, releases |
| No Swift library parses GP3 to GP5 or GPX; one package reads GP7 only | search of Swift package registries |
| Web apps in a native wrapper are an established route to the App Store for this kind of tool, should iOS ever be wanted | observation of shipping products |
| Home-screen web apps on iOS have open Web Audio bugs in iOS 26 | WebKit bug tracker |

### Alternatives considered

| Option | What you get | What it costs | Verdict |
|---|---|---|---|
| **A. Web-first TS + alphaTab** | one codebase; file import on day one; engine testable in Node; an iOS wrapper stays possible | not a native feel; audio through Web Audio | **chosen** |
| B. Stay on Expo / React Native | keeps the current toolchain | alphaTab's renderer and synth need a DOM; the neck would be rebuilt on react-native-svg or Skia; audio needs a native module; web is second class | no: the current UI is what is being replaced, and RN adds cost without adding anything the Play screen needs |
| C. Native SwiftUI, engine in Swift | best iOS feel, AVAudioEngine | rewrite the engine in Swift, write a GP parser from nothing, no web MVP | no for v1; this is two projects |
| D. Native SwiftUI shell, TS engine in JavaScriptCore | native rendering and audio over the same engine | two UI layers to build; bridge for every view-model | keep open as v2; the engine rules in section 3 exist to protect this option |

**Greenfield, not rewrite.** The current app is 4,072 lines of source of which about 700 are engine. Port those 700 lines and their 212 tests as the seed of `theory` and `fretboard` (WP-02) and leave the React Native UI behind.

**iOS, if ever.** Home-screen web apps on iOS have open Web Audio bugs. A browser tab works; an App Store build would use a native wrapper, where the audio session can be configured. None of this is scheduled.

---

## 3. Layering rules

```
contracts   (types only)
   |
theory -> fretboard -> score -> importers
                 \        \
                  \        -> timeline -> audioplan
                   \            |
                    -> lens ----+--> viewmodels -> [ apps/cli | apps/web ]
generators (uses theory, fretboard, score)     practice     persistence
```

1. Engine packages are pure: no DOM, no Web Audio, no timers, no `Date.now()`, no unseeded randomness. Time and randomness are parameters.
2. Only `importers` may import alphaTab. Everything downstream sees our own `Score`.
3. `apps/web` may import `contracts`, `viewmodels`, `persistence` and its own runtime folders. It may not import `theory`, `fretboard`, `timeline` or `lens`. A lint rule enforces this.
4. View-models are the only thing a renderer reads. If a screen needs a value that is not in a view-model, the view-model grows; the screen does not compute it.
5. Every public function is total over its documented domain and returns a typed failure (`{ok: false, reason}`) instead of throwing for musical impossibilities (no voicing exists, note not on this string).

---

## 4. Domain model

### 4.1 Conventions (each one has caused bugs in a reference)

| Convention | Rule |
|---|---|
| String numbers | 1 is the highest-pitched string, as guitarists say it. alphaTab numbers from the lowest string; the adapter converts and a test pins it |
| Tuning | array of MIDI numbers from string 1 to string N. Any N from 4 to 8 |
| Fret | integer 0 to 24, relative to the capo when a capo is set (`fret 0` is the capo) |
| Time | integer ticks, 960 per quarter note (alphaTab's resolution). Seconds are always derived through the tempo map |
| Pitch offset | semitones, fractional. A full bend is 2.0 |
| Spelling | by letter arithmetic from the key, never from a fixed sharp or flat table (F sharp major has E sharp). Non-heptatonic scales fall back to the key signature with fewer accidentals |
| Randomness | every generator takes a seed |

### 4.2 Theory and fretboard objects

```ts
type PitchClass = 0|1|2|3|4|5|6|7|8|9|10|11
interface Key          { tonic: NoteName; mode: ModeId }
interface ScaleDef     { id; name; intervals: number[]; parent?: {scale: ScaleId; degree: number};
                         characteristic?: number[]; mood?: string; fitsChords?: ChordQualityId[] }
interface ChordDef     { id; symbol; intervals: number[]; optional?: number[]; family }
interface ChordSymbol  { root: NoteName; quality: ChordQualityId; bass?: NoteName }
interface Instrument   { tuning: number[]; capo: number; frets: number }
interface Fretted      { string: number; fret: number }
interface Voicing      { frets: (number|null)[]; fingers: (0|1|2|3|4|null)[]; barres: Barre[];
                         baseFret: number; toneRoles: ToneRole[]; omitted: number[];
                         source: 'authored'|'caged'|'generated'; difficulty: number }
interface Position     { system: 'caged'|'3nps'|'box'; id: string; label: string;
                         loFret: number; hiFret: number; notes: Fretted[] }
```

### 4.3 Score (the canonical imported or generated piece)

```ts
interface Score   { title; artist?; tracks: Track[]; masterBars: MasterBar[]; source: SourceInfo }
interface Track   { id; name; instrument: Instrument; bars: Bar[]; isPercussion: boolean }
interface MasterBar { timeSig: [number, number]; tempoChanges: {tick: number; bpm: number}[];
                      repeat?: RepeatInfo; section?: string; key?: Key; tripletFeel?: Feel }
interface Bar     { voices: Beat[][] }
interface Beat    { tick: number; duration: number; notes: Note[]; rest: boolean;
                    grace?: 'before'|'on'; strum?: {dir: 'down'|'up'; spread: number};
                    pick?: 'down'|'up'; chord?: ChordSymbol; text?: string }
interface Note    { string: number; fret: number; finger?: 0|1|2|3|4;
                    tieFrom?: NoteRef; link?: 'hammer'|'pull'|'slideLegato'|'slideShift';
                    slideIn?: 'below'|'above'; slideOut?: 'up'|'down';
                    bend?: Bend; vibrato?: 'slight'|'wide';
                    palmMute; letRing; dead; ghost; staccato; accent: 0|1|2;
                    harmonic?: {kind: 'natural'|'artificial'|'pinch'|'tap'; value: number}; tap: boolean }
interface Bend    { kind: 'bend'|'release'|'bendRelease'|'hold'|'prebend'|'prebendBend'|'prebendRelease'|'custom';
                    points: {at: number; semitones: number}[] }   // at: 0..1 across the note
```

Validation rules (checked on import and on every generator output): `tuning[string-1] + capo + fret` gives the note's pitch; no two notes on one string overlap in a voice; beat durations fill each bar; a tie's origin is the same string and fret.

### 4.4 Timeline (what the player consumes)

A timeline is a score unrolled into playback order (repeats expanded) and flattened to events for one track.

```ts
interface Timeline {
  ppq: 960
  tempo: TempoMap                 // tick <-> seconds
  bars: BarSpan[]                 // unrolled: {index, sourceBar, startTick, endTick, timeSig, section?}
  events: FretEvent[]             // sorted by tick; never two sounding on one string at once
  groups: EventGroup[]            // events that start together (a chord, a double-stop): the unit of a step
  chords: ChordSpan[]             // harmony per span, from the file or inferred
  hands: HandPosition[]           // {startTick, endTick, anchorFret, span}
  instrument: Instrument
  confidence: { sequence: number; timing: number; articulation: number }   // 0..1
}
interface FretEvent {
  id; tick; duration                         // duration includes tied continuation
  string; fret; midi
  finger?: 0|1|2|3|4; fingerSource: 'file'|'inferred'
  via: 'pick'|'hammer'|'pull'|'slide'|'tap'|'tie'
  pitch?: PitchCurve                          // bends: piecewise linear, ticks relative to event start
  vibrato?: { depth: 'slight'|'wide'; startTick: number }
  slide?: { toFret: number; startTick: number; kind: 'legato'|'shift'|'in'|'out' }
  flags: { palmMute; letRing; dead; ghost; staccato; harmonic?; accent }
  strum?: { dir; index; of }                  // position inside a strummed group
  src: { bar: number; beat: number }          // back-reference for the ribbon
}
interface PitchCurve { points: {tick: number; semitones: number}[] }
```

### 4.5 Lens and lens track

```ts
interface Lens {
  key: Key
  scale?: ScaleId
  chord?: ChordSymbol
  position?: { system: 'caged'|'3nps'|'box'|'window'; id?: string; loFret?: number; hiFret?: number }
  overlay?: Lens                         // second lens for the intersection view (Explore only, max one)
  degreesRelativeTo: 'key'|'chord'
  labels: 'degree'|'note'|'finger'|'none'
  colorBy: 'role'|'finger'|'inversion'|'shape'
  ghosts: boolean                        // show every other scale note faintly
  hiddenDegrees?: number[]
}
interface LensSegment { startTick: number; endTick: number; lens: Lens; title: string; pinned: boolean }
type LensTrack = LensSegment[]
```

In Explore the lens track is one segment that covers nothing in time. In Play, `autoLens(timeline, key)` builds the track from hand positions (section 5.3). The user can pin a lens, which replaces the track with one pinned segment.

---

## 5. The live fretboard contract

### 5.1 Frame

```ts
interface FretboardFrame {
  tick: number; seconds: number
  segment: number                   // index into the lens track; context changes only when this changes
  title: string                     // "B blues scale, pattern 1 (E shape)"
  context: ContextMarker[]          // static per segment; same array identity until the segment changes
  visiting: ContextMarker[]         // out-of-pattern notes near their use
  active: ActiveMarker[]            // sounding now
  upcoming: UpcomingMarker[]        // next group, if lookahead is on
  bar: { index: number; beat: number; chord?: ChordSymbol }
  camera: { loFret: number; hiFret: number }
}
interface ContextMarker {
  string; fret
  role: 'root'|'chordTone'|'scaleTone'|'outside'
  tier: 'current'|'dimmed'          // dimmed: the pattern just left
  labels: { degree: string; note: string; chordDegree?: string }
  inOverlay?: 'a'|'b'|'both'        // Explore intersection view
  suppressed: boolean               // true while an active marker's travel would cover it
}
interface ActiveMarker {
  eventId; string; fret             // the fretted origin
  finger?: 0|1|2|3|4
  via: 'pick'|'hammer'|'pull'|'slide'|'tap'|'tie'
  progress: number                  // 0..1 through the event
  pitchOffset: number               // semitones right now from the bend curve (vibrato is reported separately)
  bend?: { phase: 'pre'|'rising'|'held'|'falling'; target: number; ghost: Fretted & {label: string};
           amount: '1/4'|'1/2'|'full'|'1 1/2'|'2'|'other' }
  vibrato?: { phase: number; depth: number }      // phase 0..1 of the current cycle
  slide?: { fromFret: number; toFret: number; t: number }
  labels: { degree: string; note: string; sounding: string }   // sounding: degree of the current pitch
  flags: FretEvent['flags']
}
interface UpcomingMarker { eventId; string; fret; finger?: 0|1|2|3|4; leadTicks: number;
                           labels: { degree: string; note: string } }
```

`progress` is what a renderer uses for a duration ring: a thin arc that empties as the note runs out.

`frameAt` is pure and cheap: binary search for the active window, then evaluate curves. Budget: median under 0.5 ms.

### 5.2 Behavior rules

The reference video sets the feel: a diagram, a persistent scale context, color by finger, and bends and vibrato that visibly move. The rules in the right-hand column are our own. Where they differ from what a viewer sees in the video, the difference is deliberate.

| Behavior | In the reference video | Our rule |
|---|---|---|
| Note on | instant | hard cut in one frame; any attack pulse is a renderer nicety that never delays the color change |
| Note length | lit for the note's duration | lit for exactly the event's duration, then back to the context state |
| Repeated note | hard to tell apart | if the same string and fret is re-struck with less than 50 ms of gap, end the earlier marker 50 ms early (visual only) |
| Anticipation | none, which is its biggest usability gap: at full speed a learner cannot get a finger there in time | setting `lookahead` with values `off`, `next`, `bar`; default `next`: the next group is drawn as hollow rings from the moment the current group starts. `bar` shows the rest of the bar as small gray dots. `off` reproduces the video |
| Cue timing | not applicable | musical motion (bend curves, slides, vibrato) is in ticks, so it slows with the audio; renderer cues (attack pulse, link arcs, retrigger gap) are wall-clock, so they stay readable at 50% speed |
| Context layer | every note of the current pattern, labeled by scale degree, always visible | same (`context`, tier `current`) |
| Position change | the old pattern grays out and the new one appears | tier `dimmed` for one bar after the change |
| Out-of-pattern notes | shown in gray around the time they are used | `visiting`: from one bar before first use to one bar after last use |
| Color of a played note | the fretting finger | `colorBy: 'finger'` is supported and is the default in Play when fingerings exist or are inferred with confidence; otherwise `role`. The palettes are ours (`04-ui-design.md`) |
| Bend drawn along the string | used for quick half-step bends: the marker glides toward the target fret | supported as depiction `along`: one fret space per semitone |
| Bend drawn across the strings | used for slow whole-step bends: the marker pushes sideways, with a ring left at the origin and a ghost marker at the target fret; the sideways distance varies for the same bend | **default depiction `across`**: exactly 0.5 string spacing per semitone, clamped at 1.5; origin ring and ghost target always shown; ghost appears at note-on |
| Bend direction | toward the low strings on the strings shown | strings 1 to 3 deflect toward the lower-pitched side, strings 4 to N toward the higher-pitched side (how the hand actually moves them) |
| Label during a bend | whatever static label the marker happens to pass over | `labels.sounding`: the degree of the current pitch, switching at the half-way point between semitones |
| Vibrato | a sideways wobble on the opposite side from bends | depth 0.2 (slight) or 0.35 (wide) spacing, 5.5 or 6.5 Hz, onset after min(150 ms, 25% of the note); one-sided, toward the same side that string bends to; on a bent note it adds to the bend deflection |
| Slides | the marker travels; a chord slide moves together | same; travel is linear over the slide's span |
| Hammer-on, pull-off | instant jump | new marker with `via: 'hammer'` or `'pull'`; the renderer draws a link arc from the previous marker for 120 ms |
| Whole-neck view | fixed, never scrolls | camera policy `full` available; default is `follow` (see `04-ui-design.md` section 3) |
| Tab under the board | none | ours has the ribbon; it is the main addition over the video |
| Bar cursor | a chord grid with the current bar highlighted | `NowPlayingVM` exposes the form grid when a piece has 12 to 32 bars and a chord track |

Ghost suppression: a `ContextMarker` whose position lies inside the area an active marker travels through (bend deflection or slide path) gets `suppressed: true` for the life of that event. The mockups showed this collision first: a bent G-string note lands on the D-string marker below it.

The depiction (`across` or `along`) is a view-model setting, not an engine one: the frame carries `pitchOffset` and the ghost; `viewmodels` turns them into pixel-free displacements.

The numbers most likely to change at the first visual review are named constants in `viewmodels`: deflection per semitone (0.5), the string where bend direction flips (between strings 3 and 4), and vibrato depth. They are tuned by eye when a renderer exists, not rewritten.

### 5.3 Hand positions, fingering and the automatic lens track

1. **Hand positions.** Segment the timeline into spans where one four-fret hand position covers every fretted note (index may reach back one fret, pinky forward one). Dynamic programming minimizes position changes and total travel. Output: `HandPosition[]`.
2. **Fingering.** A file's own fingerings win. Otherwise finger = fret minus anchor plus 1, clamped to 1 to 4, with two overrides: a bent note prefers the ring finger when the anchor allows it, and consecutive notes on one fret across adjacent strings are a barre with the same finger. Mark as `inferred`.
3. **Lens track.** For each hand position, pick the position of the key's scale (pentatonic box first, then CAGED) that contains the most of that span's notes; ties go to the pattern already in use. Emit a segment with a title built from the scale, the pattern number and the CAGED letter. Notes outside the chosen pattern become `visiting`.
4. **Key.** From the file's key signature when present; otherwise `detectKey` over the timeline's pitch classes weighted by duration.

Chord-relative relabelling ("intervals relative to E" over the IV chord) is v1.x: it needs a judgment about when a phrase outlines a chord, and a wrong guess is worse than no relabel.

### 5.4 Clocks and transport

- **MetricClock**: position advances with the audio clock through the tempo map, scaled by speed (25% to 100%; pitch is unchanged because audio is synthesised from events, not time-stretched). Loop A to B on bar or group boundaries. Count-in of 0, 1 or 2 bars.
- **StepClock**: position advances one `EventGroup` per user action (tap, pedal, arrow key). A group with a bend or slide plays its motion at nominal tempo on arrival, then holds its final state. Step mode needs only the order of events, so it works when timing confidence is low.
- The transport is a pure reducer: `transport(state, action) -> state`, where actions are `play`, `pause`, `seek`, `step`, `setSpeed`, `setLoop`, `tick(audioTime)`. The web runtime binds it to `AudioContext.currentTime` and one `requestAnimationFrame` loop.
- A user-set latency offset (-300 to +300 ms) shifts the visual clock against the audio clock for Bluetooth outputs.

---

## 6. Import pipeline

```
file bytes -> detect format -> importer -> Score + ImportReport -> choose track -> compile -> Timeline
```

```ts
interface ImportReport {
  format: 'gp3'|'gp4'|'gp5'|'gpx'|'gp'|'musicxml'|'alphatex'|'pdf'
  tracks: { id; name; strings: number; tuning: number[]; capo: number; isPercussion: boolean; noteCount: number }[]
  confidence: { sequence: number; timing: number; articulation: number }
  issues: { severity: 'info'|'warn'|'error'; code: string; where?: {bar: number}; message: string }[]
}
```

**The split that makes PDF tractable.** Sequence fidelity (which string and fret, in what order, with what articulation marks) and timing fidelity (rhythm) are separate. A Guitar Pro file has both at 1.0. A tab PDF with a text layer gives sequence at high confidence and timing at low confidence. The player has a clock for each case: metric when timing is trustworthy, step when it is not. So a PDF import with no rhythm at all is still a usable lesson in step mode.

| Path | Phase | How | Honest status |
|---|---|---|---|
| Guitar Pro 3 to 8, MusicXML, alphaTex | v1 | alphaTab adapter | deterministic; the adapter is about 1,500 lines with tests |
| MusicXML without a tab staff | v1 | accepted with a string-assignment pass (lowest position that keeps the hand still) and `sequence` capped at 0.6 | flagged in the report |
| PDF, born digital (vector text and glyphs) | built 2026-12-22 | `@gt/pdftab` reads the PDF with pdf.js into alphaTex, which goes through the alphaTab adapter like any file (below) | vector tabs (Guitar Pro 6 to 8 exports and the like) read with the study's accuracy; typed (ASCII) tabs read with their rhythm guessed and said to be; pictures of a tab and scans are refused |
| PDF or photo, scanned | not planned | optical recognition | Soundslice, the commercial leader, lists bends as unsupported in its PDF import. Do not promise this |
| On-screen tab from video | v2 | the existing youtube-tab-pdf skill produces a PDF, which then takes the PDF path | same dependency |
| Sync to a recording or video | v2 | sync points mapping ticks to media time (alphaTab already has a sync-point model) | design only |

The confidence fields, the step clock and the import report existed from day one so that a PDF could be taken without changing the player. It was.

### 6.0 How a PDF is imported (`@gt/pdftab`, web app `src/import/pdf.ts`)

```
PDF bytes -> pdf.js (lazy, own worker) -> operator list -> @gt/pdftab -> alphaTex + PdfTabReport
alphaTex -> import worker (importScore, as any file) -> Score + ImportReport
ImportReport + PdfTabReport -> format 'pdf', reader's issues, lowered confidence
```

- `@gt/pdftab` is a pure package (no importer, engine or UI): `readPdfTab(bytes, pdfjs, { title })` never throws and returns `{ ok, alphaTex, title, artist, report }` or `{ ok: false, kind, message }`. It is handed pdf.js, so it carries no copy and the app loads pdf.js only when a PDF is opened. alphaTex is the whole contract between it and the importer, so the importer is unchanged.
- Readers, in order: **vector** (fret numbers as text on a drawn staff; rhythm from the notation staff, or from stems, beams and flags under a tab-only staff; techniques from the marks above the staff and the curves and slanted lines drawn on it), then **text** (a tab typed in monospaced text; the rhythm is a guess and the report says so). A PDF made of pictures of a tab, or a scan, is refused: the picture reader of the feasibility study needs glyph templates that were cut from a commercial PDF and cannot ship.
- The report (`PdfTabReport`) says which reader, how many bars and notes, which bars' rhythm did not add up (their notes are spaced by where they sit on the page), whether the whole rhythm is a guess, whether tempo and tuning were read, and what was skipped.
- The session (`session/library.ts`, `readFile`) tells a PDF by its first bytes, reads it with `SessionDeps.readPdf`, imports the alphaTex through the same import worker, and turns the `ImportReport` into a PDF's: format `pdf`, the reader's doubts as issues, confidence capped (sequence 0.85 or 0.7, timing 0.85 less what is guessed, or 0.3 when the whole rhythm is a guess, articulation 0.7 or 0.4). Under 0.5, timing makes Play use the step clock. The item stores the PDF's own bytes with its file name; a track that was not saved is read again from them.
- The page's policy is unchanged: pdf.js runs with `isEvalSupported` off and no WebAssembly, and its worker is a file of the app's own origin (`worker-src 'self'`).

### 6.1 What the owner's library says (measured 2026-12-09)

A read-only pass over the tab library (`Music/` on the media drive) and a headless alphaTab 1.9.0 run over every Guitar Pro file in it. Aggregates only; no file names were recorded. The script is `tools/library-soak.mjs` in this folder. It uses only alphaTab's public API and is the baseline for the engine's own corpus soak (WP-35).

| Question | Answer |
|---|---|
| How much of the library can v1 import? | 1,242 of 1,995 tab folders (62%) contain a Guitar Pro file. 753 folders (38%) are PDF only and wait for v2 |
| Formats | 711 `.gp5`, 440 `.gpx`, 418 `.gp`, 161 `.gp4`, 128 `.gp3`; 2,914 PDFs |
| Parse success | 1,846 of 1,858 (99.4%); 12 corrupt `.gp5` files fail with a clean error |
| Files with bends | 991 (54%), holding 33,748 bent notes |
| Files with slides / hammer-ons and pull-offs / vibrato | 1,175 (64%) / 1,103 (60%) / 465 (25%) |
| Files with grace notes / dead notes / harmonics / whammy bar / tapping | 635 / 956 / 235 / 126 / 47 |
| Bend sizes | full 60%, half 21%, quarter 10%, one and a half 2%, two steps 0.6% |
| Bend shapes | plain bend 58%, custom 15%, pre-bend 8%, bend and release 6%, hold 4%, release 4%, pre-bend and release 3% |
| Bend curves with more than 2 points | 22% (up to 28 points) |
| Files that carry left-hand fingering | 16 (0.9%) |
| Files with a key signature set | 392 (21%) |
| Files with repeats / tempo changes / capo / chord diagrams | 304 / 272 / 158 / 689 |
| Staves by string count | 6-string 4,983; 4-string 773; 5-string 103; 7-string 16 |
| Six-string tunings | standard 86%, E flat standard 6%, drop D 2%, then D standard, drop C, drop D flat |

What this changes in the design:

1. **Guitar Pro first is the right call, and PDF matters more than "later" suggests.** v1 covers 62% of the library on day one. The other 38% is the case for funding pdf2gp v2 as the next project after this one.
2. **Fingering inference is the normal case, not a fallback.** 99% of files have none. Color-by-finger lives or dies on WP-34.
3. **Key detection is the normal case.** Four files in five have no key signature.
4. **Bend values need a guard.** In 133 files (7%, all `.gp5`) bends arrive as 25, 50, 100 or 150 where 1, 2, 4 or 6 quarter tones are meant: those files were written by software that scales bends 25 times larger than Guitar Pro does, and alphaTab passes the result through. Unguarded, a full bend in those files would be drawn 25 times too large. The adapter rule is in `03-engine-modules.md` section 4.
5. **Compile bends from their points, never from `bendType`.** 15% of bends are classed "custom" (alphaTab logs "unsupported bend type" for them), and 22% have more than two points.
6. **Bass and extended range are present on day one.** One stave in seven is a bass. The importer defaults to the first six-string, non-percussion track; the web session picks past it to a track with notes that is not named as another part (04-ui-design.md section 5.4, UX-13a), and the N-string engine is not optional.
7. **Whammy bar appears in 7% of files.** v1 reports it and ignores it; v1.x maps whammy points onto the pitch curve of every note sounding under them.

---

## 7. Audio

Principle: **what you see is what you hear.** The same `PitchCurve` that moves a marker drives the pitch of the voice, so a bend cannot be visually early or late against its sound.

- `audioplan` (pure) turns a timeline window into events: `{time, voice, midi, velocity, duration, pitchAutomation?, mute?}` for guitar, plus click, drum and bass events from the generators. `planWindow(t0, t1)` is called by the scheduler with a 25 ms tick and 100 to 150 ms lookahead (2 s when the page is hidden, because browsers throttle background timers to about one tick per second).
- The web **audio sink** renders plans: a multisampled guitar voice (pitch through `playbackRate` or `detune` automation for bends, vibrato and slides), palm-mute filter, dead-note noise burst, strum spread of 15 to 25 ms per string, drum samples, a click. Karplus-Strong is the fallback when samples have not loaded.
- One transport owns time. alphaTab's own synth is not used in v1: it would be a second clock, and its beat-level events are too coarse to drive the neck.
- v1 plays the chosen guitar track plus click. Drum and bass tracks from the file are mapped to our drum and bass voices when present. Full multi-track playback through a soundfont is v1.x.
- iOS: unlock on first gesture, set `navigator.audioSession.type = 'playback'` where available so the silent switch does not mute practice, keep the screen awake while playing.
- Sample sets must have a recorded license (candidates seen in the references: tonejs-instruments guitar samples, CC BY 3.0; Virtuosity Drums, CC0).

Microphone input (tuner, play-along checking) is out of v1.

---

## 8. View-models

`viewmodels` converts engine output into things a renderer can draw without knowing music.

| VM | Built from | Carries |
|---|---|---|
| `NeckVM` | instrument, viewport, orientation, handedness | fret wire positions (0..1), string positions, inlay frets, fret numbers, nut or capo, open-string column |
| `MarkerVM[]` | `FretboardFrame` + `NeckVM` + settings | x and y in neck units, `along` and `across` displacement, tier, role, color key, label text, shape key, `a11yLabel`, z-order |
| `StringVM[]` | active bends and vibrato | per-string deflection point for drawing the bent string |
| `TabRibbonVM` | timeline, tick window | bars, columns at proportional x, fret numbers per line, glyph list (bend arrow with amount, release, vibrato, slur, slide, palm-mute span, let-ring span, harmonic, dead, ghost, tap), playhead x, loop span |
| `ChordDiagramVM` | voicing | base fret, rows, dots with roles, barres, open and muted marks, fingers, "n of N" |
| `NowNextVM` | chord spans, tick | current and next chord with diagrams, bars remaining |
| `TransportVM` | transport state | playing, speed, tempo, loop, count-in, clock mode, bar n of N, which controls are enabled |
| `StrumGridVM` | pattern, tick | slots with direction, contact or air swing, accent, mute kind, count label, current slot |
| `MetronomeVM`, `ExerciseVM`, `PracticeLogVM`, `LibraryVM`, `ImportVM`, `ProgressionVM`, `ContextVM`, `LensPickerVM`, `PositionVM`, `LensDetailVM`, `BendGaugeVM`, `NowPlayingVM` | their engines | see `04-ui-design.md` section 5 |

Label collisions are resolved here, not in the renderer: active over upcoming over visiting over context; a suppressed context marker has no label.

---

## 9. Persistence and sharing

- Local first. IndexedDB holds the library (imported file bytes, the compiled score, user edits, practice history). No accounts in v1. The owner's own PDF-in-localStorage experiment hit the 5 to 10 MB quota; files never go in localStorage.
- One profile document: settings, practice log, per-item stats (`bestBpm`, `lastPlayed`, loops used), saved lenses.
- Export and import of the whole profile as one JSON file (the fix for "saved data is per address", which the archive README calls out).
- **State in the URL** for Explore and Practice: a versioned compact codec (`v1.` prefix, then fields for key, tuning, capo, lens, position, exercise or pattern, tempo). Round-trip tested. Imported songs are not shareable by URL.
- Schema migrations are pure functions `migrate(n -> n+1)` with fixtures for every version.

---

## 10. Budgets

| Budget | Target |
|---|---|
| `frameAt` | median under 0.5 ms, p99 under 2 ms |
| Frame rate in Play on the target device (chosen when UI is scheduled) | 60 fps with 40 context markers, 6 active, 2 concurrent bends |
| Import and compile of a 5-minute, 6-track GP file | under 1.5 s |
| Voicing finder for one chord, standard tuning | under 20 ms or 1,000 candidates, whichever comes first |
| Audio to visual offset after calibration | under 30 ms |
| App shell, before samples | under 250 KB gzipped, excluding alphaTab (loaded on first import) |
| Works offline after first load | yes, including samples (P4) |

---

## 11. Failure modes the design has to survive

| Situation | Behavior |
|---|---|
| File tuning or capo differs from the app's current setting | Play adopts the track's instrument; the context bar shows it; leaving Play restores the user's setting |
| Track has 7 or 8 strings, or is a bass | engine is N-string from the start; the neck draws N strings; UI polish for these is v2 |
| Bend wider than 2 steps, pre-bends, bend then release, whammy dips | the pitch curve is arbitrary; deflection clamps at 1.5 string spacings while the gauge and label show the true amount |
| Bend tied across beats | compiled to one event with a multi-segment curve (alphaTab marks continuation with `isContinuedBend` and `bendOrigin`) |
| Two notes on one string overlap (let ring into the next note) | the later note cuts the earlier one |
| Bend released into a pull-off, or pulled off while still bent | if the curve is back at 0, hand off normally; if not, the bent marker snaps to rest at the hand-off and the new note starts on its own string line |
| Unison bend (the bent note reaches the pitch of a note held on the next string) | both markers stay; the ghost target's label matches the neighbor's. Deflection is capped at 0.5 spacing while a sounding marker occupies the neighboring string within one fret |
| Double-stop bend or chord slide | notes in one group with the same curve move together; suppression ignores siblings |
| Loop wraps from B to A | with lookahead on, the first group at A is shown as upcoming during the last group before B |
| Trill or tremolo picking faster than 8 strikes a second | the marker stays lit with a "tr" badge instead of flickering |
| Bend marked on an open string | not physical; the curve is kept for audio, the marker does not move, and the import report carries a warning |
| Repeats, endings, D.S. | unrolled into playback order; the ribbon shows unrolled bars with source bar numbers; loop points live on the unrolled timeline |
| Tempo or time-signature change mid-piece | handled by the tempo map and bar spans; speed scaling applies on top |
| Swing or triplet feel flag | applied when compiling ticks, not in the renderer |
| Grace notes | before-the-beat graces steal time from the previous event; on-the-beat graces from their own |
| Natural harmonic | marker stays at the touched fret with a diamond shape; label shows the sounding note |
| Dead or ghost note | marker shape changes (cross, bracket); role color is kept |
| Speed changed during a bend | curves are in ticks, so they rescale with tempo; no jump |
| Step mode lands on a chord | the whole group is one step |
| Notation-only MusicXML | string assignment pass, confidence capped, warning in the report |
| File has no key signature | key detection, with the result shown and editable in the header |
| Fingering unknown and inference is poor (wide stretches, position ambiguity) | `colorBy` falls back to `role`; fingers are never shown as fact when inferred with low confidence |
| Three lenses overlaid | not allowed; overlay is capped at one |
| URL longer than about 2,000 characters | the codec refuses and offers file export instead |
| Tab in the background | scheduler lookahead grows to 2 s; visuals stop; position stays correct on return |
| Bluetooth output delay | latency offset setting with a tap-to-calibrate helper |
| Corrupt or unsupported file | typed error in the import report; nothing is added to the library |
