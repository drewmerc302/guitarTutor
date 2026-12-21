# 03. Engine modules: APIs, algorithms and tests-first cases

Part of the Guitar Tutor v2 design. Read `README.md` and `02-architecture.md` first. Each section here is the specification for one or more work packages in `05-delivery-plan.md`. Signatures are indicative; `contracts` (WP-01) fixes the exact types.

For every module the order of work is: write the listed test cases, watch them fail, implement. Test ids (for example `TH-SP-3`) are what briefs cite under "Tests first". Each list is the minimum; property tests from `05-delivery-plan.md` section 5 are added on top.

This chapter is a clean-room specification. Every algorithm, constant, name and data shape in it is our own, derived from general music theory and from how a hand works on a guitar neck. It contains no code, data tables, constants or identifiers taken from any other product. Implement from this text and from first principles. Do not consult other guitar applications, their source, or any research notes about them.

---

## 1. theory

### 1.1 Notes and spelling (WP-10)

API: `pc(note)`, `spell(key, pitchClass)`, `spellScale(tonic, scaleDef)`, `spellChord(root, chordDef)`, `preferFlats(tonic, scaleDef)`, `parseNote(text)`, `transposeNote(note, semitones, key)`.

Algorithm: for seven-note scales, degree i takes letter `LETTERS[(tonicLetter + i) % 7]`; the accidental is whatever makes that letter hit the target pitch class (range -2 to +2). For other scales, choose sharps or flats by whichever key signature has fewer accidentals and avoid double accidentals. Chord tones are spelled from the chord root by interval number (a b7 is always a seventh above the root's letter).

| Id | Case |
|---|---|
| TH-SP-1 | E major spells E F# G# A B C# D# |
| TH-SP-2 | F major spells F G A Bb C D E |
| TH-SP-3 | F# major contains E#, not F |
| TH-SP-4 | F Mixolydian contains Eb, not D# |
| TH-SP-5 | Db is preferred over C# for the major key on pitch class 1 (5 flats against 7 sharps) |
| TH-SP-6 | Ab major triad spells Ab C Eb, never G# C D# |
| TH-SP-7 | A minor pentatonic spells A C D E G; Eb minor pentatonic uses flats |
| TH-SP-8 | `parseNote` accepts "F#", "Gb", "f♯", rejects "H" with a typed failure |

### 1.2 Scales and modes (WP-11)

API: `SCALES` (catalogue), `getScale(id)`, `modesOf(parentId)`, `parentOf(scaleId)`, `scalePcs(tonic, id)`, `characteristicTones(id)`, `pentatonicsWithin(scaleId)`.

Catalogue: 41 entries to start, written by us from interval formulas: the seven modes of each of major, melodic minor, harmonic minor and harmonic major (28); major and minor pentatonic; major and minor blues; whole tone; both diminished scales; augmented; and a small exotic set (double harmonic, Hungarian minor, hirajoshi, in-sen, bebop dominant). Each entry carries: intervals, name, aliases, parent and degree where it is a mode, characteristic tone or tones, one mood word, and the chord qualities it fits. Names, mood words and descriptions are written by us. `pentatonicsWithin` returns the pentatonics whose notes are a subset of a seven-note scale (one seven-note scale contains several).

| Id | Case |
|---|---|
| TH-SC-1 | every catalogue entry's pitch-class set equals Tonal's for the same name (oracle), for all 12 tonics |
| TH-SC-2 | Dorian is mode 2 of major; `parentOf('dorian')` returns major, degree 2 |
| TH-SC-3 | Lydian's characteristic tone is #4; Dorian's is natural 6; Phrygian's is b2 |
| TH-SC-4 | minor blues is [0,3,5,6,7,10]; major blues is [0,2,3,4,7,9] |
| TH-SC-5 | `pentatonicsWithin('ionian')` includes the major pentatonic on 1 and on 5 |
| TH-SC-6 | no two catalogue ids share an interval set unless listed as aliases |

### 1.3 Chords (WP-12)

API: `CHORDS` (30 qualities, listed under `parseChord`), `parseChord(text)`, `chordPcs(symbol)`, `nameChord(pitchClasses, bass?)`, `harmonise(tonic, scaleId, level)`, `romanNumeral(key, symbol)`, `chordToneRole(symbol, pc)`.

- `parseChord`: root with accidental; quality tokens (maj, M, m, min, -, dim, o, aug, +, sus2, sus4, 5, 6, m6, 6/9, 7, maj7, m7, m7b5, ø, dim7, mMaj7, 9, maj9, m9, 11, m11, 13, add9, madd9, 7sus4, 7b9, 7#9, 7#11, 7b13, 7alt) plus other spellings of the same qualities (7M, M7, M9, m7M, mM7, sus, 7sus, add2, madd2, and a bracketed tone as in (add9), m(add9), 6(9), m7(b5), 7(b9), 7(#9), 7(#11), 7(b13)); optional slash bass. It keeps the quality it parsed and never folds an extended chord down to its triad.
- `nameChord`: match a pitch-class set against templates for every possible root; score exact matches over no-fifth matches over inversions; return the best name plus alternatives, with slash notation when the bass is not the root.
- `harmonise`: stack thirds on each degree of any seven-note scale to triads, sevenths, ninths, elevenths or thirteenths; name the result through `nameChord`'s table.
- `romanNumeral`: lowercase for minor, `°` for diminished, `+` for augmented, accidentals for borrowed degrees (bVII).

| Id | Case |
|---|---|
| TH-CH-1 | `parseChord('F#m7b5/C')` gives root F#, quality m7b5, bass C |
| TH-CH-2 | `parseChord('Cmaj7')` keeps maj7 (never folded down to C) |
| TH-CH-3 | `harmonise('A', 'aeolian', 'triad')` gives Am Bdim C Dm Em F G |
| TH-CH-4 | `harmonise('C', 'ionian', 'seventh')` gives Cmaj7 Dm7 Em7 Fmaj7 G7 Am7 Bm7b5 |
| TH-CH-5 | `nameChord({C,E,G}, bass E)` gives C/E; `{C,E,Bb}` gives C7 (no fifth) |
| TH-CH-6 | `romanNumeral(C major, Bb)` gives bVII; `(A minor, E)` gives V |
| TH-CH-7 | chord pitch-class sets equal Tonal's for every quality and root (oracle) |
| TH-CH-8 | harmonising melodic minor yields mMaj7 on i and m7b5 on vi |

### 1.4 Harmony (WP-13)

API: `detectKey(chordsOrPcs, weights?)`, `scalesForChord(symbol, key)`, `resolvePreset(preset, key)`, `transposeProgression(chords, semitones, key)`, `capoChart(chords, maxFret)`, `nextChordSuggestions(progression, key, mode)` (v1.x).

- `detectKey`: score each of 24 keys by diatonic fit, tie-break on first and last chord; return the top three with scores. A duration-weighted pitch-class variant serves imported timelines.
- `scalesForChord`: candidates are the modes of the key's parent scale on the chord's root, the matching pentatonic, and the arpeggio. Score: contains every chord tone (large); the mode's characteristic tone is a chord tone (bonus); a dominant chord needs a mode with its tritone. Return ordered, best first, each tagged with its parent key.
- `resolvePreset`: a preset is `{name, degrees, qualities?}` in scale-degree terms; resolve against any key and mode. We author our own preset list (the common named progressions are facts; a curated third-party library is not ours to copy).
- `capoChart`: for capo 0 to 7, transpose the shapes down and flag frets where every chord is an open shape.

| Id | Case |
|---|---|
| TH-HA-1 | `detectKey([G, D, Em, C])` ranks G major first |
| TH-HA-2 | in C major, `scalesForChord(Fmaj7)` ranks F Lydian first; Em7 gives E Phrygian; Am7 gives A Aeolian |
| TH-HA-3 | `scalesForChord(G7, C major)` ranks G Mixolydian first and never ranks a mode without B and F above it |
| TH-HA-4 | I V vi IV resolved in E gives E B C#m A |
| TH-HA-5 | Andalusian (i bVII bVI V) in A minor gives Am G F E |
| TH-HA-6 | `capoChart([G, D, Em, C])` gives shapes D A Bm G at capo 5 and C G Am F at capo 7, and each row reports how many of its shapes are open-position chords |
| TH-HA-7 | 12-bar blues preset in a minor key uses i7 iv7 v7 or the minor-blues form, not major I IV V |

---

## 2. fretboard

### 2.1 Instrument (WP-14)

API: `TUNINGS` (standard, half and whole step down, drop D, drop C, DADGAD, open G, open D, open E, open A, open C, plus 7 and 8-string and bass presets), `makeInstrument(tuning, capo, frets)`, `noteAt(inst, string, fret)`, `fretsFor(inst, string, pc)`, `noteMap(inst, pcs)`.

| Id | Case |
|---|---|
| NK-IN-1 | standard tuning string 1 fret 0 is MIDI 64; string 6 fret 0 is MIDI 40 |
| NK-IN-2 | capo 2: `noteAt(string 6, fret 0)` is MIDI 42 |
| NK-IN-3 | `noteMap` for {A,C,D,E,G} in standard tuning over frets 5 to 8 gives the 12 notes of box 1 |
| NK-IN-4 | a 7-string instrument reports 7 strings and string 7 is MIDI 35 |
| NK-IN-5 | drop D changes only string 6 |

### 2.2 Positions (WP-15)

API: `positions(inst, tonic, scaleId, system)`, `positionContaining(positions, notes)`, `cagedLetterFor(position)`, `outline(position)`.

- **Pentatonic boxes**: five two-notes-per-string shapes, one starting on each scale degree on the lowest string; shift an octave when a note would fall below the nut.
- **3NPS**: seven positions; position k starts on degree k on the lowest string and takes exactly three consecutive scale degrees per string. Invariant: 3 x string count notes. The highest string is where an off-by-one hides (17 notes instead of 18 on a six-string); the test pins 18.
- **CAGED**: five positions anchored on the five open-chord root locations, labelled by shape letter, never "position 1 to 5" (numbers hide which open chord the position grows from).
- `outline` returns the cell rectangles a position occupies, merged into one rectilinear polygon, so a renderer can draw a shape outline without geometry code.
- `positionContaining` picks the position that covers the most of a set of notes; used by the automatic lens track.

| Id | Case |
|---|---|
| NK-PO-1 | A minor pentatonic box 1 is frets 5,8 / 5,7 / 5,7 / 5,7 / 5,8 / 5,8 from string 6 to string 1 |
| NK-PO-2 | every 3NPS position of every seven-note scale in every key has exactly 18 notes on a 6-string |
| NK-PO-3 | the five CAGED positions of C major together cover every C major note between frets 0 and 12 |
| NK-PO-4 | A major CAGED positions are labelled, in ascending fret order from the nut, A G E D C |
| NK-PO-5 | adjacent pentatonic boxes share exactly one note per string (the upper note of one is the lower note of the next) |
| NK-PO-6 | positions work in drop D and on 7 strings (counts scale with string count) |
| NK-PO-7 | `outline` of box 1 returns one closed polygon with no holes |

### 2.3 Voicings (WP-16)

API: `voicings(inst, symbol, opts)`, `cagedForms(inst, symbol)`, `authoredOpenShapes(symbol)`, `assignFingers(voicing)`, `describeVoicing(voicing, symbol)`.

Three sources, merged and de-duplicated, authored and CAGED first:

1. **Authored open shapes**: a small table we write (the standard open chords and common extensions), with fingerings.
2. **CAGED forms** for major, minor, 7, maj7, m7: the five movable forms transposed to the root.
3. **Finder** for everything else and for any tuning. The constraints come from the hand, not from any existing tool. A hand covers four adjacent frets with one finger each, so fretted notes lie within a window of 4 frets (5 above fret 12, where frets are narrow). At most four fingers, a barre counting as one. No open string sounds behind a barre. No muted string sits between two sounded strings (it cannot be damped reliably); strings below the bass note may be muted. Harmonic rules: the lowest sounded note is the root unless a slash bass is given; every required tone is present; the perfect fifth is the first tone that may be dropped, and only when the chord has four or more tones. Search string by string inside each window (muted, open or fretted), pruning as soon as a constraint fails. Rank by, in order: fewer fingers, smaller span, lower position, more sounded strings, a doubled root over a doubled third. Stop at a budget of 20 ms or 1,000 candidates, whichever comes first. Return at most 6, taking the best from each of three neck regions (frets 0 to 4, 5 to 9, 10 and up) before any second choice.

`describeVoicing` tags each sounded string's role (root, third, fifth, seventh, extension, doubling) and lists omitted tones.

| Id | Case |
|---|---|
| NK-VO-1 | C major in standard tuning includes x32010 first and x35553 and 8-10-10-9-8-8 |
| NK-VO-2 | C7 includes x32310; Cmaj7 x32000; Cm x35543; Cdim x3454x; Csus4 x33011 |
| NK-VO-3 | every returned voicing's pitch classes are a subset of the chord's and include all required tones (property, all qualities, all roots) |
| NK-VO-4 | no voicing needs more than four fingers or spans more than the allowed frets (property) |
| NK-VO-5 | G/B has B as its lowest sounded note |
| NK-VO-6 | in DADGAD, D5 returns a voicing using open strings 6, 5, 4 |
| NK-VO-7 | a chord with more tones than strings returns the typed failure `too-many-tones`, not an exception |
| NK-VO-8 | `describeVoicing(x32310, C7)` lists the fifth as omitted |
| NK-VO-9 | finder runs under 20 ms for one chord (benchmark, not a unit test) |

### 2.4 Triads and arpeggios (WP-17)

Triads API: `triadVoicings(inst, root, quality, stringSet, maxFret)`, `nearestTriad(prev, root, quality, stringSets)`, `triadPath(chords, opts)`, `cagedShapeForTriad(voicing)`.

Algorithm: for each inversion order the tones low to high across three adjacent strings; find frets per string; keep combinations that rise in pitch with a span of at most 4. `nearestTriad` picks the inversion that minimises total fret movement from the previous grip. `cagedShapeForTriad` maps a grip to the CAGED form whose window contains it.

Arpeggios API: `arpeggioShapes(inst, root, quality)`, `sweepOrder(shape)`.

No shape table is authored by hand. Shapes are generated: for each CAGED window of the root (from §2.2), take every chord tone inside the window, at most two per string, ordered by pitch; assign fingers one per fret from the window's lowest fret. The result is `ArpeggioShape {form, notes: [{string, fret, degree, finger}]}`.

| Id | Case |
|---|---|
| NK-TR-1 | C major on strings 3-2-1: root position frets 5,5,3; first inversion 9,8,8; second inversion 0,1,0 |
| NK-TR-2 | every triad voicing has three distinct chord tones and a span of at most 4 (property) |
| NK-TR-3 | four string sets x three inversions exist for every major and minor triad within 15 frets |
| NK-TR-4 | `nearestTriad` from C root position (5,5,3) to F major on the same set returns the grip with the smallest movement (5,6,5) |
| NK-TR-5 | `triadPath([C, G, Am, F])` never moves more than 4 frets between consecutive grips |
| NK-AR-1 | D major, C form: notes are within frets 2 to 5 and start on string 5 fret 5 |
| NK-AR-2 | every generated note is a chord tone of its quality at every root (property) |
| NK-AR-3 | 9 qualities x 5 forms exist (major, minor, maj7, m7, 7, dim, aug, m7b5, dim7) |

### 2.5 Voice-leading sequence selection (WP-18)

API: `selectVoicings(chords, candidatesPerChord, {locks, overrides, loop})`.

Algorithm: shortest path through a layered graph, one layer per chord and one node per candidate voicing, solved by dynamic programming: `cost[i][c] = base(c) + min over p of (cost[i-1][p] + move(p, c))`. Both terms are ours, built from what makes a chord change hard for a hand. `move(p, c)` = 1.0 x (distance in frets between the two hand positions) + 0.5 x (number of strings whose fretted note changes) - 0.25 x (number of strings that keep the same fret, the pivot fingers), and 0 when the shape stays the same. `base(c)` is the voicing's place in the finder's list, scaled to 0..3.5. The weights are starting values; the tests below fix behaviour, not the weights. Locked slots pin a candidate. With `loop: true` add the cost of returning from the last chord to the first, because a looping progression is played as a cycle.

| Id | Case |
|---|---|
| NK-VL-1 | C, G, Am, F in open position selects the four open shapes |
| NK-VL-2 | locking chord 2 to a barre at fret 10 pulls chords 1 and 3 up the neck |
| NK-VL-3 | the result is optimal against brute force for 4 chords x 6 candidates (property) |
| NK-VL-4 | a chord with no candidates returns a typed failure naming the chord |
| NK-VL-5 | with `loop`, the last-to-first move is never the largest in the cycle when an alternative exists |
| NK-VL-6 | on the finder's output, common progressions in open keys take the usual open shapes (G D Em C is 320003 xx0232 022000 x32010), and so does one chord alone |

---

## 3. score (WP-19)

API: `validate(score)`, `unroll(score)`, `transpose(score, semitones, {refret})`, `sliceBars(score, from, to)`, `trackInstrument(track)`, `scoreFromEvents(events, meta)` (for generators).

- `validate` returns a list of issues using the rules in `02-architecture.md` section 4.3.
- `unroll` expands repeats, numbered endings and jumps into playback order and returns the mapping from unrolled bars to source bars.
- `transpose` with `refret: 'same-shape'` moves every fret by n and fails if any fret leaves 0 to 24; with `refret: 'same-position'` it reassigns strings to stay in the original hand position.

| Id | Case |
|---|---|
| SC-1 | a note whose pitch disagrees with tuning plus capo plus fret is reported |
| SC-2 | two overlapping notes on one string in one voice are reported |
| SC-3 | a bar whose beats do not fill the time signature is reported, with the bar number |
| SC-4 | a 4-bar repeat with first and second endings unrolls to 7 bars in the right order |
| SC-5 | `transpose(+2)` then `transpose(-2)` is the identity (property) |
| SC-6 | `transpose(+12, same-shape)` on a piece using fret 14 fails with a typed reason |
| SC-7 | `sliceBars` keeps ties that start inside the slice and trims those that start before it |

---

## 4. importers (WP-20)

API: `detectFormat(bytes, filename?)`, `importScore(bytes, opts)` returning `{ok, score, report}`.

alphaTab adapter mapping (the adapter is the only code that knows alphaTab's types):

| alphaTab | Ours |
|---|---|
| `Note.string` (1 is lowest) | `string = stringCount + 1 - n` |
| `staff.tuning`, `staff.capo` | `Instrument` |
| `Beat.playbackStart`, `playbackDuration` | `tick`, `duration` (already 960 per quarter) |
| `bendType`, `bendPoints[{offset 0..60, value in quarter tones}]` | `Bend.kind`, `points[{at: offset/60, semitones: value/2}]` |
| `isContinuedBend`, `bendOrigin`, `isTieDestination`, `tieOrigin` | `tieFrom`; the compiler merges |
| `vibrato` (note or beat) | `vibrato` |
| `isHammerPullOrigin` and destination, `slideOutType` legato or shift, `slideInType`, slide out up or down | `link`, `slideIn`, `slideOut` |
| `isPalmMute`, `isLetRing`, `isDead`, `isGhost`, `isStaccato`, `accentuated` | flags |
| `harmonicType`, `harmonicValue` | `harmonic` |
| `leftHandFinger` | `finger` when set |
| `Beat.graceType`, `pickStroke`, `brushType`, `tap` | `grace`, `pick`, `strum`, `tap` |
| master bar repeats, alternate endings, tempo automations, time signature, key signature, triplet feel, section | `MasterBar` |
| whammy bar points | recorded as an issue `whammy-ignored` in v1 |

Confidence for these formats is 1.0 for sequence, timing and articulation, reduced by issues (notation-only track, percussion, empty track).

Normalisation rules, each found by running alphaTab over the owner's 1,858 files (`02-architecture.md` section 6.1):

1. **Bend value guard.** Valid bend values are 0 to 12 quarter tones. A value above 12 is divided by 25 and the file gets one info issue `bend-units-rescaled` (133 real files need this; the bad values seen are exactly 25, 50, 100 and 150).
2. **Points, not types.** `Bend.kind` is derived from the points (start value, peak, end value), not copied from `bendType`; a "custom" bend is just a curve.
3. **Default track.** The first non-percussion stave with six strings; otherwise the first non-percussion stave.
4. **Corrupt files.** alphaTab throws on truncated data; the adapter returns `{ok: false}` with code `corrupt-file` and alphaTab's console output is silenced (it writes a stack trace per failure).
5. **Size and time caps.** Files over 20 MB or imports over 5 s are refused. The slowest real file took 0.46 s.

| Id | Case |
|---|---|
| IM-1 | each fixture in `v2/fixtures/` imports with zero error-level issues |
| IM-2 | the bend-full fixture yields one note with `Bend.kind = 'bend'` and points ending at 2.0 semitones |
| IM-3 | string numbering: a note written on the high e string in alphaTex arrives as string 1 |
| IM-4 | drop D capo 2 fixture reports tuning [64,59,55,50,45,38] and capo 2 |
| IM-5 | a 7-string fixture reports 7 strings |
| IM-6 | random bytes return `{ok: false}` with code `unrecognised-format` |
| IM-7 | a notation-only MusicXML track gets `sequence <= 0.6` and a warning |
| IM-8 | `importScore` round-trips through alphaTab's alphaTex exporter for the fixtures (import, export, import gives an equal Score) |
| IM-9 | the report lists every track with name, string count, tuning and note count |
| IM-10 | bend units are pinned against real files supplied by the owner in `v2/fixtures/real/`: one GP5 file and one GP7 file saved from Guitar Pro, each with a half, a full and a one-and-a-half step bend, import as 1.0, 2.0 and 3.0 semitones. Registered as a pending test when the files are absent |
| IM-11 | bend guard: points with values 25, 50, 100 and 150 import as 0.5, 1.0, 2.0 and 3.0 semitones, and the report carries exactly one `bend-units-rescaled` issue for the file |
| IM-12 | a bend whose `bendType` is Custom with points (0, 0), (30, 4), (60, 0) imports with `kind: 'bendRelease'` and a three-point curve |
| IM-13 | a truncated file returns `{ok: false, code: 'corrupt-file'}` and writes nothing to the console |
| IM-14 | a file whose first track is a 4-string bass and second is a 6-string guitar proposes the guitar as the default track |

Security gate: the adapter treats files as untrusted. Size cap (20 MB), a time budget, no evaluation of file content, errors never include raw bytes.

---

## 5. timeline

### 5.1 Compiler (WP-21)

API: `compile(score, trackId, opts)` returning `Timeline`; `tempoMap(score)`; `ticksToSeconds`, `secondsToTicks`.

Steps:

1. Unroll the score. Build the tempo map and bar spans.
2. Emit one `FretEvent` per note, then merge tied notes into the origin event (extend duration; concatenate bend curves across the tie so a held bend stays up).
3. Convert bends: map each point's `at` across the merged duration to ticks; guarantee a point at tick 0 and at the end; pre-bends start at their value.
4. Links: a hammer or pull destination gets `via`; a legato slide becomes `slide {toFret, startTick}` on the origin event, occupying the last 25% of its duration or 120 ms at the local tempo, whichever is shorter, and the destination gets `via: 'slide'`; slide in and out use a two-fret travel.
5. Vibrato: `startTick` is min(150 ms, 25% of the duration) after onset.
6. String exclusivity: when a new event starts on a string that is still sounding, truncate the earlier one, unless the new one is its tie.
7. Let ring extends an event until the next event on that string or the end of the bar span marked let-ring.
8. Grace notes: before-the-beat graces take 1/32 of a quarter (at most half the previous event) from the previous event; on-the-beat graces from their own.
9. Group events that start on the same tick into `EventGroup`s; strummed groups get per-string strum order.
10. Chord spans: from beat chord symbols when present; otherwise leave empty (inference is v1.x).

| Id | Case |
|---|---|
| TL-1 | each WP-04 fixture compiles to exactly its hand-written event table |
| TL-2 | events are sorted by tick, and no two overlap on one string (property over all fixtures and generated scores) |
| TL-3 | bend-full: curve is [(0, 0), (end of rise, 2.0), (duration, 2.0)] |
| TL-4 | bend tied across two beats: one event, duration is the sum, curve holds 2.0 through the tie |
| TL-5 | bend and release: curve returns to 0 by the end |
| TL-6 | pre-bend and release: curve starts at 2.0 |
| TL-7 | repeat with endings: bar spans are in playback order and `sourceBar` maps back |
| TL-8 | tempo change: `ticksToSeconds` is continuous and piecewise linear; a bar at 120 bpm after a bar at 60 bpm is half as long |
| TL-9 | hammer chain 5 h 7 h 8 on one string: three events, the second and third with `via: 'hammer'`, each ending where the next begins |
| TL-10 | legato slide 7 to 9: origin has `slide.toFret = 9`; destination has `via: 'slide'` |
| TL-11 | grace before the beat shortens the previous event and does not move the main note |
| TL-12 | a strummed six-note chord is one group with strum indices 0 to 5 in the right direction |
| TL-13 | `secondsToTicks(ticksToSeconds(t)) = t` for every tick (property) |

### 5.2 Clocks and transport (WP-22)

API: `initialTransport(timeline)`, `transport(state, action)`, `positionAt(state, audioTime)`, `nextGroup(timeline, tick)`, `prevGroup`.

State: `{mode: 'metric'|'step', playing, tick, anchor: {audioTime, tick}, speed, loop?: {a, b}, countIn, group}`.

| Id | Case |
|---|---|
| TR-1 | play at speed 1 for 2 s of audio time at 60 bpm advances 1,920 ticks |
| TR-2 | speed 0.5 advances half as far; changing speed mid-play does not jump the position |
| TR-3 | with loop A to B, the position wraps to A when it reaches B, and wraps again after another loop length |
| TR-4 | a one-bar count-in delays tick 0 by one bar at the current tempo and reports negative beats during it |
| TR-5 | step forward moves to the next group's tick; step back to the previous; both clamp at the ends |
| TR-6 | pause then play resumes from the paused tick with a new anchor |
| TR-7 | seek to a bar sets the tick to that bar's start in both modes |
| TR-8 | the reducer never mutates its input (property) |

### 5.3 Hand positions and fingering (WP-34)

API: `handPositions(timeline)`, `inferFingers(timeline, hands)`.

Algorithm: see `02-architecture.md` section 5.3. Dynamic programming over groups; state is the anchor fret; cost is a shift penalty plus travel; a position covers frets anchor-1 to anchor+4. Open strings never force a shift. Fingering confidence per event is high when the fret lies in anchor to anchor+3, lower for stretches.

| Id | Case |
|---|---|
| HP-1 | a lick entirely inside frets 7 to 10 yields one position anchored at 7 |
| HP-2 | box 1 then box 2 of A minor pentatonic yields two positions with the change at the first note that needs it |
| HP-3 | open strings between fretted notes at fret 7 do not create a position at the nut |
| HP-4 | inferred fingers for box 1 at fret 5: fret 5 index, fret 7 ring, fret 8 pinky |
| HP-5 | a bent note at anchor+2 is assigned the ring finger |
| HP-6 | a file-supplied fingering is never overwritten |
| HP-7 | position count is minimal against brute force on short random lines (property) |

---

## 6. lens

### 6.1 Lens resolution and the automatic lens track (WP-23)

API: `resolveLens(inst, lens)` returning `ContextMarker[]`; `intersect(a, b)`; `autoLens(timeline, key)` returning `LensTrack`; `lensTitle(lens)`; `lensFromExerciseInput(...)`.

- `resolveLens`: note map for the scale or chord, filtered to the position if any, each note tagged with role (root, chord tone, scale tone), labels (degree relative to key or chord, note name spelled by key) and, for an overlay, which lens it belongs to (`a`, `b`, `both`).
- `autoLens`: one segment per hand position, pattern chosen by `positionContaining`; title from `lensTitle`.
- A chord tone that is not in the overlaid scale is tagged `outside`, so the clash is visible.

| Id | Case |
|---|---|
| LE-1 | A minor pentatonic, box 1: 12 markers, roots at string 6 fret 5, string 4 fret 7, string 1 fret 5 |
| LE-2 | overlaying Am7 on A minor pentatonic box 1 tags A, C, E, G as `both` and D as `a` only |
| LE-3 | C major triad over C minor pentatonic tags E as `outside` |
| LE-4 | `degreesRelativeTo: 'chord'` relabels E as 1 over an E7 chord in the key of B minor |
| LE-5 | `autoLens` on the 12-bar B minor blues fixture yields the segments in its hand-written expectation, with titles |
| LE-6 | `lensTitle` for B minor pentatonic box 1 reads "B minor pentatonic, box 1 (E shape)" |
| LE-7 | hidden degrees are removed from the result |

### 6.2 `frameAt` and camera (WP-24)

API: `frameAt(timeline, lensTrack, resolved, tick, opts)` returning `FretboardFrame`; `viewportFor(timeline, tick, policy, prev)`.

Evaluation:

1. Find the segment for the tick; `context` is that segment's resolved markers (same array identity while the segment is unchanged); markers of the previous segment are included with tier `dimmed` for one bar after a change.
2. Active events: binary search for events with `tick <= t < tick + duration`, applying the 50 ms retrigger rule.
3. For each active event compute `progress`, `pitchOffset` (linear interpolation on the curve), bend phase, the ghost target (`fret + round(target)` on the same string, labelled with the target's degree), vibrato phase (from `startTick` and rate), slide `t`.
4. `labels.sounding`: degree of `midi + round(pitchOffset)`.
5. `visiting`: events outside the segment's pattern within one bar either side of the tick.
6. `upcoming`: the next group when lookahead is on.
7. Suppression: mark context markers that lie on the bend's travel (the neighbouring string at the same fret, toward the deflection side, when the target is 1 semitone or more) or on a slide's path.

| Id | Case |
|---|---|
| FR-1 | golden frames for every fixture at three chosen ticks match exactly |
| FR-2 | bend-full on string 3 fret 9 in B minor, halfway through a linear rise: `pitchOffset = 1.0`, phase `rising`, ghost at string 3 fret 11 labelled "5", `labels.sounding = "b5"` |
| FR-3 | the same event after the rise: `pitchOffset = 2.0`, phase `held`, sounding "5" |
| FR-4 | the context marker at string 4 fret 9 is `suppressed` during that bend and not before or after |
| FR-5 | at a tick between two notes with a gap, `active` is empty and `context` is unchanged |
| FR-6 | re-striking one note with a 10 ms gap produces a frame with no active marker in the 50 ms before the second strike |
| FR-7 | vibrato phase is 0 before `startTick` and cycles at the configured rate after it |
| FR-8 | slide 7 to 9: `slide.t` goes 0 to 1 over the slide span and the marker's fret remains 7 until the destination event starts |
| FR-9 | `frameAt` is pure: same inputs, deeply equal output; and total over [0, end] (property) |
| FR-10 | `context` array identity is stable across ticks within one segment |
| FR-11 | `viewportFor` with policy `follow` has every fretted note in view when it starts, does not change during a sustained bend, and moves as few times as that allows with a 10-fret window (owner decision 2026-12-21; it replaces "at most once per two bars", which left up to a quarter of the notes of a busy solo out of view) |
| FR-12 | benchmark: median under 0.5 ms on the 12-bar fixture |
| FR-13 | lookahead `next`: during a group, `upcoming` holds exactly the next group's notes; `off` leaves it empty; `bar` holds the remaining groups of the bar |
| FR-14 | with a loop set, the frame for the last group before B lists the first group at A as upcoming |
| FR-15 | a double-stop bend (two notes, same curve) reports the same `pitchOffset` for both and suppresses neither |
| FR-16 | a unison bend against a sounding note on the next string caps the reported deflection hint at 0.5 and keeps both markers |
| FR-17 | a bend to 1.0 semitones reports `amount: '1/2'`; 2.0 reports `'full'`; 3.0 reports `'1 1/2'`; 0.5 reports `'1/4'` |
| FR-18 | a bend that has not returned to 0 when a pull-off starts ends cleanly: the frame at the hand-off tick has one active marker on that string, at rest |

---

## 7. generators

### 7.1 Metronome (WP-25)

API: `resolveMetronome(input)`, `clicks(cfg, fromBar, toBar)` (pure iterator of `{time, bar, beat, sub, level, audible}`), `tempoFromTaps(tapTimes, now)`, `trainerTempo(cfg, bar)`.

Config: bpm 20 to 400; beats per bar 1 to 16; beat unit; subdivision 1, 2, 3, 4, 5, 6 or 8; swing 50 to 75% (only with subdivision 2); a level per click (accent, normal, soft, silent); count-in bars; speed trainer `{step, everyBars, target}`; silent bars `{play, mute}` during which clicks are `audible: false` but still emitted so the display keeps running; timer.

| Id | Case |
|---|---|
| ME-1 | 4/4 at 120: clicks at 0, 0.5, 1.0, 1.5 s in bar 1 |
| ME-2 | swing 66%: the off-beat eighth lands at 0.66 of the beat |
| ME-3 | trainer +5 every 2 bars from 100 to 120 reaches 120 at bar 9 and holds |
| ME-4 | silent bars 2 on, 2 off: bars 3 and 4 are inaudible, bar 5 audible |
| ME-5 | `tempoFromTaps` with taps 500 ms apart returns 120; ignores a tap under 120 ms after the last; resets after 3 s |
| ME-6 | `resolveMetronome` clamps every field and drops swing when subdivision is not 2 |
| ME-7 | 6/8 with a dotted-quarter pulse at 60 puts eighths 1/3 s apart |

### 7.2 Exercises and pick sequencer (WP-26)

API: `exercise(input)` returning a `Score`; `pickSequence(notes, opts)`.

Input: a lens (scale or arpeggio in a position), a pattern, a rhythm, a direction, an accent rule.

| Group | Options |
|---|---|
| Pattern | straight; double pick; groups of 3, 4, 5, 6; in thirds; in fourths; diatonic triads; string skip; one note per string (arpeggio); spider 1-2-3-4 |
| Rhythm | eighths, triplets, sixteenths, quintuplets, sextuplets |
| Direction | up, down, up and down (top note not repeated) |
| Accent | beat, start of group, string change, backbeat, chord tones, none |
| Picking | alternate (default), economy on string changes for one-per-string; strokes are emitted on each beat |

The sequence ends on the root, held to the end of the bar. Legato option marks ascending same-string pairs as hammer-ons and descending as pull-offs.

| Id | Case |
|---|---|
| EX-1 | groups of 3 over an 8-note list yields index groups 0-1-2, 1-2-3, 2-3-4 and so on |
| EX-2 | A minor pentatonic box 1, straight, up and down, eighths: 23 notes (12 up, 11 down), the last being the root, held to the end of bar 3 |
| EX-3 | the last event is the root and ends on a bar line |
| EX-4 | alternate picking starts down and alternates strictly; double pick repeats each note |
| EX-5 | accent "beat" marks exactly the notes on beats |
| EX-6 | triplets place three notes per beat at 320-tick spacing |
| EX-7 | every generated score passes `validate` (property over random inputs) |
| EX-8 | "in thirds" on C major from C yields C E, D F, E G as scale-degree pairs |

### 7.3 Strumming (WP-27)

API: `parsePattern(text)`, `slotTicks(pattern)`, `hand(pattern)`, `countLabels(pattern)`, `strumScore(pattern, voicing, bars)`.

Pattern model: `{meter, slotsPerBeat: 2|3|4, swing, bars: string[], accents?, tripletHand: 'alternate'|'reset'}`. One character per slot:

| Char | Meaning |
|---|---|
| `D` `U` | strum down, up |
| `d` `u` | light strum |
| `x` | left-hand mute (chuck), direction from the pendulum |
| `p` | palm-muted strum |
| `b` | bass string only |
| `s` | staccato strum |
| `.` | no contact (the hand still swings) |

`hand` returns, per slot, the direction the hand is moving and whether it touches the strings: the steady down-up pendulum that strumming is built on (the hand keeps swinging and misses the strings on purpose). A pattern whose written direction contradicts the pendulum is a validation warning, not an error. `strumScore` spreads a strum across the voicing's strings (down is low to high) and uses fewer strings for upstrokes.

Content: an original graded set written by us in this grammar, about 30 patterns for v1, ordered from all downstrokes to syncopated sixteenths. No third-party pattern list is bundled or consulted.

| Id | Case |
|---|---|
| ST-1 | `D.DU.UDU` in 4/4 with 2 slots per beat: hand is D U D U D U D U; contacts at slots 0, 2, 3, 5, 6, 7 |
| ST-2 | swing eighths: the second slot of each beat lands at 2/3 of the beat |
| ST-3 | swing sixteenths: slots land at 0, 1/3, 1/2, 5/6 of the beat |
| ST-4 | count labels: eighths "1 + 2 + 3 + 4 +"; sixteenths "1 e + a"; triplets "1 + a" |
| ST-5 | triplets with `alternate`: beat 2 starts with an up swing |
| ST-6 | a pattern with `U` on a down-swing slot produces a warning |
| ST-7 | `strumScore` for a down strum on x32010 emits strings 5 to 1 in order, 15 to 25 ms apart at 90 bpm |
| ST-8 | 6/8 pattern at tempo 60 (dotted quarter) has six slots per bar |

### 7.4 Backing, lite (WP-28)

API: `backing(progression, groove, opts)` returning drum hits, comping strums and bass notes as plans.

v1: a deterministic loop. Grooves are data: kick, snare and hat grids per meter (six for 4/4: rock, half-time, shuffle, sixteenth funk, four on the floor, soft; two each for 3/4 and 6/8). Comping reuses strum patterns over the selected voicings (WP-18 picks them). Bass plays the root on kick hits. v1.x adds variation: a seeded re-roll on each pass, fills at phrase ends, and bass approach notes into the next chord.

| Id | Case |
|---|---|
| BK-1 | all hit times lie inside their bar |
| BK-2 | the bass plays only chord roots in v1 |
| BK-3 | a chord lasting half a bar changes the comping and bass at the half bar |
| BK-4 | same inputs and seed give the same plan |
| BK-5 | swing is ignored for 6/8 |

---

## 8. practice (WP-29)

API: `addSession(log, date, minutes, focus)`, `streak(log, today)`, `heatmap(log, weeks)`, `recordAttempt(stats, itemId, {bpm, clean})`, `lapTrainer(cfg, lap)`, `itemWeight(stats)`.

- Log: minutes per local date, minutes per focus, a note to self for the next session, best streak. Extended with per-item stats `{bestBpm, lastPlayed, laps}` so the Library can show progress per song or exercise.
- `lapTrainer`: raise the tempo by `step` every `every` laps up to `max`.
- `itemWeight`: `1 + 4 x (1 - p)`, where `p = (correct + 1) / (attempts + 2)` (accuracy with Laplace smoothing, so an unseen item starts at weight 3 and no item ever drops out). Exposed now, used by quizzes in v1.x.

| Id | Case |
|---|---|
| PR-1 | three consecutive days give a streak of 3 |
| PR-2 | a streak ending yesterday still counts today until the day ends; a gap of one full day resets it |
| PR-3 | heatmap levels by minutes in a day: 0 is empty, then 1 to 19, 20 to 39, 40 to 59, 60 or more |
| PR-4 | dates use the local calendar day; a session at 23:59 and one at 00:01 are different days |
| PR-5 | `lapTrainer` step 4 every 2 laps from 80 to 100 reaches 100 at lap 11 and holds |
| PR-6 | `bestBpm` only increases when the attempt is marked clean |
| PR-7 | `itemWeight` is 3.00 for an unseen item, 1.33 after 10 correct of 10, and 4.67 after 0 correct of 10 |

---

## 9. audioplan (WP-30)

API: `planWindow(sources, t0, t1)` returning `AudioEvent[]`; `guitarEvents(timeline, range)`; `clickEvents`, `drumEvents`, `bassEvents`.

A guitar event carries start time, MIDI note, velocity (from accent and flags), duration, `pitchAutomation` (the bend curve in seconds plus vibrato depth and rate), and voice flags (palm mute, dead, harmonic). Windows are half-open, so consecutive windows neither drop nor duplicate an event.

| Id | Case |
|---|---|
| AP-1 | the union of events from consecutive windows equals the events of one large window (property) |
| AP-2 | a bend event's automation, sampled at its midpoint, equals `frameAt`'s `pitchOffset` at the same tick |
| AP-3 | speed 0.5 doubles every time and duration and leaves MIDI notes unchanged |
| AP-4 | a dead note has no pitch automation and a duration of at most 60 ms |
| AP-5 | looping from B to A produces no event that crosses the loop point |

AP-2 is the test that enforces "what you see is what you hear".

---

## 10. viewmodels (WP-31)

API: one builder per view-model in `02-architecture.md` section 8.

Key rules: fret wire positions use the rule of 18 when 12 or more frets are visible and uniform spacing otherwise; markers sit at the centre of the fret space; orientation and handedness are applied here as a transform; bend depiction `across` converts `pitchOffset` to 0.5 string spacings per semitone (clamped at 1.5) toward the side given in `02-architecture.md` section 5.2, `along` converts to one fret space per semitone; `a11yLabel` is built here.

| Id | Case |
|---|---|
| VM-1 | uniform spacing for a 6-fret viewport; proportional for a 15-fret viewport starting at the nut, with fret 12's wire at half the scale length |
| VM-2 | horizontal: string 1 on top, left-handed mirrors x; vertical: nut on top, string 6 on the left, left-handed puts it on the right |
| VM-3 | a full bend on string 3 in `across` mode displaces the marker by 1.0 string spacing toward string 4 |
| VM-4 | the same bend in `along` mode displaces it by two fret spaces toward the bridge |
| VM-5 | `a11yLabel` reads "E, string 3, fret 9, fourth of B minor, ring finger" and contains no decimal numbers |
| VM-6 | `TabRibbonVM` places a bend glyph with the text "full" on the bend-full fixture and "1/2" on bend-half |
| VM-7 | ribbon columns are proportional to ticks inside a bar, and the playhead x is monotonic in tick |
| VM-8 | `ChordDiagramVM` for x32010 has base fret 1, three dots, two open marks, one muted mark, root flagged on string 5 |
| VM-9 | a suppressed context marker yields no label |
| VM-10 | `TransportVM` disables the Time clock option when `confidence.timing < 0.5` |

---

## 11. persistence (WP-32)

API: `encodeState(state)`, `decodeState(text, defaults)`, `migrate(doc)`, `exportProfile(doc)`, `importProfile(json)`.

| Id | Case |
|---|---|
| PE-1 | `decodeState(encodeState(s)) = s` for random valid states (property) |
| PE-2 | an unknown version prefix decodes to defaults with a typed warning |
| PE-3 | hostile input (overlong, wrong types, script text) decodes to defaults and never throws |
| PE-4 | a typical Explore state encodes to under 80 characters |
| PE-5 | each schema version's fixture migrates to the current version |
| PE-6 | `importProfile` rejects a file over the size cap or with the wrong shape, leaving the current profile untouched |

---

## 12. CLI (WP-33)

`gt inspect <file>` prints the import report. `gt frames <file> --track n --from-bar a --to-bar b --fps 30 --format ascii|json` prints frames. `gt lens "<description>"` prints a resolved lens as an ASCII neck. `gt golden --update` regenerates golden frames and refuses to run without a reason string, which it writes into the commit message template.

The ASCII neck is one line per string, string 1 on top, one cell per fret, with degree labels, brackets around active markers and a trailing note for bends:

```
tick 2880  bar 1 beat 4.0  B minor pentatonic, box 1 (E shape)
        7     8     9     10    11
e |--1--|-----|-----|--b3-|-----|
B |--5--|-----|-----|--b7-|-----|
G |--b3-|-----|-[4]>|-----|-(5)-|   bend 1.50 of 2.00, rising
D |--b7-|-----|-- --|-----|-----|   (1 suppressed)
A |--4--|-----|--5--|-----|-----|
E |--1--|-----|-----|--b3-|-----|
```

| Id | Case |
|---|---|
| CL-1 | `gt inspect` on each fixture prints its expected report |
| CL-2 | `gt frames` output for each fixture equals the committed golden file |
| CL-3 | `gt golden --update` without a reason exits non-zero |
