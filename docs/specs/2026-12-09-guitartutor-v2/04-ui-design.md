# 04. UI, layout and design language

Part of the Guitar Tutor v2 design. Read `README.md` first. **Deferred by the owner on 2026-12-09:** no UI work is scheduled until the engine is complete, verified and passing (Gate E), and nothing here is implemented before a harness demo (Gate H). The mockups and the device assumptions below are to be revisited at that point.

Mockups for the four directions below (phone Explore plus tablet Play for each): https://claude.ai/artifact/AKciB95v6Upx1v1K9S3saR

The generator that produced them is throwaway (`/private/tmp/claude-501/s/658936977275/scratchpad/ui/gen.py`); the tokens that matter are recorded in section 4.

---

## 1. Principles

1. **It is an instrument panel, not a form.** The current app spends about 60% of the screen on chips and segmented controls and leaves the neck as a strip at the bottom. v2 inverts that: the neck is the largest thing on the screen, aiming at 55% of the viewport in Explore and 45% in Play (the tab ribbon takes most of the rest). Its shape comes first: where those shares would break the shape rule of section 3, the neck stays smaller.
2. **One neck.** Every screen that shows a fretboard uses the same `NeckView` fed by the same `FretboardFrame`. Tools in this category often ship three or four different necks (different fret counts, spacing rules and inlays) because each feature got its own UI. This rule prevents that. Practice follows it too: an exercise plays on the same `NeckView` in Practice, built from the same frames the player makes (`src/session/picture.ts`), not on a second drawing of its own (decided 2026-12-21, after the owner pressed Start on an exercise and heard only a click).
3. **The 3-foot rule.** Play, Stage and the metronome must be readable with a guitar on your lap and the device on a stand about 1 meter away. Concretely: active marker at least 36 CSS px in diameter on a tablet, chord names in Now/Next at least 56 px, transport targets at least 56 px, never more than 7 controls visible while playing.
4. **Stand distance is the design case; the device is open.** The owner practices with a screen on a music stand. On 2026-12-09 the owner decided that the web comes first and a tablet-specific view may come later or not at all, so the first target is a browser window in landscape (about 1,180 x 820 and up). Phone portrait is secondary. This still reverses the phone-first assumption the current app makes.
5. **Color carries one meaning at a time.** In Explore, color means role in the lens (root, chord tone, scale tone). In Play, the context layer goes monochrome and saturated color is reserved for what is sounding now; that color means either the fretting finger or the note's role, by one setting (`colorBy`), never both. Color is never the only carrier: shape and label repeat the information (section 8).
6. **Motion is either time or response.** Things move because the music is playing or because the user did something. No entrance animations, no hover lifts, no staggered pop-in.
7. **No decoration that the engine cannot explain.** Every visible element maps to a field in a view-model (section 5). If a mockup contains something with no view-model field, the mockup is wrong, not the engine.

Anti-patterns that are banned (each one was observed in a reference and is why they look alike): cream background with a serif display face and a terracotta accent; near-black with one acid accent; identical rounded cards floating on soft shadows; letter-spaced uppercase eyebrow labels over every control; pill buttons for everything; icon-only navigation; gradient glows; a "describe what you want" prompt box as a hero; emoji; fake device chrome.

---

## 2. Information architecture

The engine idea (Lens x Timeline, see `02-architecture.md`) gives the navigation directly. A lens decides what theory is shown. A timeline decides what is sounding. Each destination is one combination.

| Destination | Lens | Timeline | What the user does |
|---|---|---|---|
| **Explore** | user-chosen | none (frozen) | Study a scale, chord, arpeggio, triad set or interval on the neck. Tap to hear. Overlay two lenses to see the intersection. |
| **Play** | automatic (follows the music), user can pin | a Library item | Watch and play along with a tab, exercise, progression or strumming pattern. |
| **Practice** | set by the generator | generated | Exercise generator, strumming, metronome, speed trainer, practice log, in that order. The exercise plays on a neck in Practice itself, and every generator output also opens in the same player as Play. |
| **Library** | n/a | storage | Imported songs, saved progressions, saved exercises, saved lenses. Import lives here. |

**The top bar (UX-02a).** The bar holds the four places and Settings, and nothing else: Explore, Practice, Play, Library, in that order (look something up, drill it, play it, keep it), with the wordmark at the left and Settings at the right as a command that opens the Settings sheet. It is one row of 60 px that never wraps, never shifts and is the same on every screen: the same places in the same positions, and only the place you are in is marked, by a heavy bar under its name and by `aria-current="page"`, never by an ink fill (ink fill means "chosen" in a control, section 6.1). When the bar is narrower than 56 rem the wordmark goes first, then the places are set closer; the row is never allowed to grow taller or to wrap, also at 200% text. On a phone held upright the four places are the bottom bar in the same order, with the current place marked by a heavy border over its name, and the top strip holds the name of the screen and Settings. There is no Lens readout and no "Key and tuning" box. Each screen's own title says what it shows (Explore: the lens; Practice: the exercise; Play: the song).

**One subject to a screen (UX-03a).** There is no shared key, lens or context. Explore owns its view (root, type, position), Practice owns its drill (the root of the exercise and, apart, the key of strumming), the progression builder owns the key of the progression, and Play uses the key of the song and never writes it anywhere else. Each owner keeps its own subject on the device, beside the place the player was last on, and on a first visit each starts from the same key (A minor). The owner's control for it is in its own form: Explore has a Key field first in the rail for a scale (a dial of twelve notes and a mode list; a chord's Root is its own field); Practice has Root in the exercise form and Key and Mode in the strumming form; the builder has Key and Mode over its chords. Screens hand a subject on only by an explicit copy: "Practice this" copies Explore's view into Practice's drill, "Back to Explore" copies the drill's view the other way, and each chord under "Chords it fits" is a link that opens that chord in Explore. After a copy the two are independent: changing one is never seen in the other. A shared link carries the key of the screen it opens, opening one changes that screen only, and links made before this change still open.

**Tuning and capo (UX-02a).** Tuning and capo are set in Settings and nowhere else. A neck that is not in standard tuning with no capo has a small readout beside it with the words ("Drop D, capo 2") that opens Settings; a standard neck has no readout. Play's header shows the tuning of the song as a fact beside the key and tempo, and says in one plain line when it differs from the tuning in Settings (the song's is used while it plays, and the player's own comes back on leaving).

**Labels (UX-02a).** What the markers say (Degrees, Notes, Fingers, None) is one preference for the whole app. It is a row of choices beside every neck (Explore's rail, Practice's exercise neck, Play's header) and the same choice appears in Settings; changing it in either place changes it in both.

**Stage** is a mode of Play, entered with one tap or the F key: chrome hides, Now/Next grows, wake lock is requested.

Deep links: every Explore and Practice state has a URL (see `02-architecture.md` section 9). There are no per-scale or per-chord pages.

---

## 3. Responsive rules

Breakpoints are driven by neck legibility, not by device names. The renderer works in (string, fret) coordinates and receives a `NeckTransform` (orientation, handedness, viewport); nothing in the engine knows about pixels.

| Class | Condition | Neck | Ribbon | Chrome |
|---|---|---|---|---|
| **Stand** (primary) | width >= 900 and height >= 600 | horizontal, string 1 on top, 9 to 15 frets visible | above the neck, 2 bars | context bar top, transport bottom |
| **Hand** | width < 600, portrait | vertical (nut on top, string 6 on the left, like a chord box), 5 to 7 frets visible | above the neck, 1 to 2 bars | bottom tab bar with labels, context bar collapses to one line |
| **Hand landscape** | height < 500 | horizontal, full bleed | hidden by default, swipe down to reveal | transport overlays, auto-hides after 3 s while playing |
| **Desk** | width >= 1280 | horizontal, up to 24 frets | above | adds a right-hand inspector (lens details, import report) |

Rules that hold in every class:

- **Shape.** The neck always looks like a fretboard: long and low. The board (the whole length of the drawing, open-string column included, by the outer edges of the strings' lanes, without the fret numbers) is at least 4 times as long as it is high, for any number of frets, and the strings are never more than 46 x S px apart (CX-03). This replaces the per-fret rule (frets at least twice as long as the strings are apart), which made a whole neck about 9 to 1 and too thin; the owner chose a whole 24-fret neck at about 4 to 1 with strings 41 px apart as the look of a guitar neck, and rejected a 12-fret neck at about 2.7 to 1 with strings 56 px apart as too spread out (ledger J82). Stage keeps 1.5 times per fret. Where a whole neck would need strings closer than a marker allows, the strings stay at that least spacing and the neck still fits the width on a window of Desk size (no scrolling sideways there); on smaller windows it scrolls. Height that is left over goes to other things or stays empty; it never pulls the strings apart. Where a wide window shows a short stretch of neck, Explore shows more frets instead of wider ones. An upright neck (Hand) has the same rule along its own length as far as the marker sizes below allow. (Decided 2026-12-21 by the owner: on a large window the neck had stretched into a square, which nobody reads as a fretboard. 4 to 1 is the shape Play has at 1180 x 820. In a narrower drawing the marker sizes below win: Explore beside its rail is about 2.7 to 1 at 1180 x 820 and 3.7 to 1 at 1440 x 900.) The neck of an exercise in Practice follows the same rule through the same function as Play's (`neckHeight` in `src/neck/height.ts`): at 1180 x 820 it is at the least height the markers need, and in a wide window the shape allows.
- Minimum marker diameter 28 px in Explore, 36 px for the active marker in Play on Stand. If the computed diameter would fall below the minimum, the viewport shows fewer frets; the neck never shrinks its markers to fit. (Superseded in part by 3.1, CX-03: on short windows the string spacing may go down to 26 px and the markers scale with it below 30 px.)
- Touch targets at least 44 x 44 px; transport at least 56 px on Stand.
- **Camera.** In Play, the visible fret window follows the music. `viewportFor(timeline, t, policy)` (an engine function, tested) returns `{loFret, hiFret}`, planned from the notes of the whole piece: every fretted note is in view when it starts, the window is 10 frets wide (more only when notes sounding together need it), it moves as rarely as that allows, on bar lines and in rests where it can, and never during a sustained bend. The renderer eases a move over 400 ms. Policies: `follow`, `fixed`, `full`.
- Left-handed mirrors the long axis. Vertical plus left-handed puts string 6 on the right.
- Fret spacing: proportional (rule of 18, ratio 0.9439 per fret) when 12 or more frets are visible, uniform when fewer. Uniform spacing in a narrow window keeps markers equally sized, which matters more than realism at that scale.
- ~~Rotating the whole UI 90 degrees and asking the user to turn the phone is explicitly rejected.~~ Superseded by 3.1 (CX-07): a window under 600 px wide asks to be turned sideways or widened.

### 3.1 One screen to play from, at every size (CX-01a to CX-09, ledger J77)

Decided 2026-12-22 by the owner from the compact-layout mocks (`docs/ux-compact/mocks/`). The owner's screens: an LG 38-inch ultrawide (3840 x 1600) full screen and at half width, iPad mini, iPad 11-inch, MacBook Air 13-inch. The layout follows the window's width and height, never the device. Supersedes the Hand class and the phone-upright layout in the table above; where this section and the table disagree, this section wins.

- **The fit rule.** From 1000 x 510 (iPad mini in Safari, bars showing) up, what you play from fits in the window together with no scrolling: the neck, the tab where the screen has one, and the play controls. Settings and details may scroll. Checked at 1000 x 510, 744 x 1000, 1194 x 690, 1470 x 830, 1920 x 1460, 2560 x 1440 and 3840 x 1460. A sideways phone (844 x 340) is best effort: reported, not required.
- **Tab text never shrinks to fit.** Where there is less room the tab shows fewer bars at its normal size.
- **CX-01a Explore controls.** The control panel scrolls with the page, never inside itself. Show is one row of five choices across the top; Key is two rows of six. Under about 420 px tall Show goes back to a list in the panel.
- **CX-02 Explore result.** The result title and its actions (Hear it, Practice this, Save this view, Copy link) sit directly under the neck on smaller windows, so they are on the first screen; on wide windows (from about 1400 px of page width) they move to a column beside the neck. "Wide" means room after scaling: the window is at least 1400 px wide divided by the scale S (and by the text size), so the half ultrawide at 1920 x 1460 (S 1.6) keeps the result under a full-width neck while 1470 x 830, 2560 x 1440 and 3840 x 1460 put it beside (owner, ledger J78).
- **CX-03 Neck height.** String spacing comes from the height left over after the other parts of the play area: at least 26 px, at most 46 px (both times the scale below), and still bound by the shape rule above. Markers scale with the spacing only below 30 px. On short windows (under 720 px tall) the spacing may go below 26 px, only as far as needed for the neck, tab and controls to fit without a page scroll, and never below 20 px; the tab never shrinks instead (owner, ledger J78). Colors and marker kinds never change.
- **CX-04a Practice.** The title block is one line (label, title, Change, notes and bars, today's minutes, History). Neck, tab and a sticky control bar of one row fit together. At 1000 px wide and up, Speed up by itself, Count-in, Click and Open in Play stay in the bar; below that they move into More. The settings below keep bottom padding so nothing hides under the bar.
- **CX-05 Play.** One control row: Play, Back to start, a speed control (minus, a speed field, plus, with the 50, 75 and 100 percent presets in a pop-up), Loop, Clear, More, Stand view (into More under 1000 px wide). Title, Bar, Key and Tempo are one slim line above the tab. Shape name and finger legend sit below the controls, or beside the tab on wide windows.
- **CX-06 Home Screen install.** The app has a web app manifest (standalone display, name, icons, theme color) and the Apple meta tags, so it can be added to an iPad's Home Screen and open without Safari's bars.
- **CX-07 Narrow windows.** Under about 600 px wide (a phone held upright, Slide Over, a narrow desktop window) the app shows one calm screen instead of the layout: a heading and one line asking to turn the phone sideways or make the window wider. The upright-phone layout is removed. The message is for touch screens only (a coarse pointer and no hover): a window with a mouse, a narrow desktop window or a browser zoomed in far, never shows it, and is laid out at a minimum width of 600 px with the page scrolling sideways.
- **CX-08 Short windows.** Under about 450 px tall the app shows a small notice once per device, "Best viewed on a tablet or computer. Everything works here too.", with an OK button; it never covers the play controls and does not come back after OK.
- **CX-09 Large windows scale up and use the width.** One UI scale S = the smaller of width / 1200 and height / 830, kept between 1 and 1.8. Type, controls and touch targets, the top bar, the neck's spacing limits, markers and the tab all scale by S, so the app is never smaller than on an iPad and never balloons. Leftover width shows more content before it shows margin: more frets in Explore and Play where the shape rule allows, more bars of tab ahead in Play (the playhead near the left), Practice's settings in a column beside the neck and tab, Play's song details, shape and finger legend in a column beside the tab. Leftover height is split evenly above and below the play area. At 1470 x 830 and below S is 1 and the layout is the one above.

---

### 3.2 The neck first: compact chrome and color (DX-01 to DX-10, ledger J80, J81)

Decided 2026-12-22 by the owner from the dense mocks (`docs/ux-dense/mocks/`, palette D). The owner's words: the controls were "enormous", "crowding the fretboard into a tiny box in the middle of a 38" wide screen"; "focus on what's important, the fretboard, the notes, the scales, the guitar information. the UI should get out of the way of that." Where this section and section 3.1 disagree, this section wins; the fit rule of 3.1 stands.

- **DX-01 Only the music scales.** The neck (its spacing, markers, rings, fret numbers), the tab and the chord charts grow with the window by the scale S of 3.1 (CX-09). Chrome does not: type, controls, the top bar, the rail and their gaps have one size on every window. This replaces the CX-09 rule that type, controls and the top bar scale by S. The 3.1 text-size floor of 16 x S px applies to the music's own labels (fret numbers, tab digits, marker labels); chrome text has the fixed sizes below.
- **DX-02 Density follows the pointer.** With a mouse or trackpad (`pointer: fine`): controls 32 px tall, list rows 28 px, control text 14 px (commands 16 px in the display face), side padding 9 px, gaps 6 px, top bar 44 px, rail 236 px, key chips 30 px. On touch (`pointer: coarse`): controls and list rows 44 px, text 16 px (commands 18 px), padding 12 px, gaps 8 px, top bar 52 px, rail 272 px, key chips 44 px. A control is as wide as its words plus padding; no control stretches to fill a column except a list row.
- **DX-03 Palette D, amp tolex.** The top bar is charcoal `#1e1c1a` with cream lettering `#efe4cc`; the current place is marked by a 3 px tan bar `#d8c49a`. The rail is `#2e2b28` with cream text, tan headers and tan rules, faded text `#bdb3a0`. Section headers on paper are oxblood `#8e1c16`. A chosen choice is ink `#121212` with cream lettering and a check; on the rail it has a tan edge. Go is red `#b3261e` with white lettering. The play area stays paper. All text meets WCAG AA (contrast numbers on the mocks' index page). Neck colors, marker kinds, rings and the finger colors never change, and the finger legend keeps the finger colors.
- **DX-04 Go is the palette's red, not yellow.** Yellow is chord tone and the index finger on the neck, so no control is yellow. Section 6.1 rule 2 now reads "one red Go control a screen at most".
- **DX-05 Explore.** A rail on the left (Show as two rows of choices, Key as twelve chips in two rows, the type or scale as a list of 28 px rows with "All N ..." at the end, Labels as one row). Over the neck, one toolbar row: the result title, Hear it, Practice this, Save this view, Copy link, the position control (CAGED, Boxes, Whole neck and the box stepper) and Add overlay. Under the neck, one info row: the legend, the formula, notes and facts. Below about 1250 px of main column the toolbar and the info row each take two rows; on touch below 1250 px the quieter actions (Practice this, Save this view, Copy link, Add overlay) fold into More. Content starts right under the top bar: no vertical centering.
- **DX-06 One neck frame in Explore.** Scale, Chord, Arpeggio, Triads and Intervals all draw the neck in the same box at the same position for a given window; the rows above and below take a height set by the window width alone, so switching modes changes markers and the result line, never the neck's box. The whole neck (0 to 24) shows whenever a fret can be at least 44 px wide on average (from about 1400 px wide); below that the neck shows frets 0 to 12 with a "Frets 0 to 12 | 12 to 24" pager, which replaces Lower frets and Higher frets.
- **DX-07 Fret numbers never collide.** When the frets are too narrow for every number at the label size, only the inlay frets are numbered (3, 5, 7, 9, 12, 15, 17, 19, 21, 24), on every screen.
- **DX-08 Practice.** The rail holds the picker and settings (Pattern and Accents share a row, Rhythm is a field, Open in Play is here); the neck comes first, the tab under it, the transport at the bottom in one row from 1000 px wide. Under about 1250 px wide the rail folds away as today, so the neck keeps its room on the iPads.
- **DX-09 Play.** No rail. One info row (title, bar, key, tempo, the shape on the neck, Stay on this shape, the finger legend), then the tab, then the neck, then the transport. The playhead sits at a quarter of the tab's width. The neck keeps the window that follows the music at every width, as many frets as the shape rule (section 3) allows with the strings at their largest spacing, so it is as tall as the rule permits; it never switches to the whole neck, which would cut the neck to about a quarter of the window (found while building, 2026-12-22).
- **DX-10 Touch rails scroll by themselves.** On touch, where a rail's 44 px controls do not fit the window's height, the rail scrolls on its own and the neck stays put. This reverses CX-01a's "the panel scrolls with the page" for touch only.
- **Hear it stops.** While Explore's Hear it sounds it reads Stop, and pressing it stops the sound at once; pressing it again starts from the beginning.

Left open for the next pass: what fills the empty height under the neck on tall windows (1920 x 1460, 3840 x 1460); a chrome size setting (S, M, L) for the ultrawide; the touch Play tab at 1000 x 510 (94 px tall, small digits).

## 4. Design language: four directions

All four use the same layout skeleton, the same components and the same view-models. They differ in material, typography and how marker roles are drawn. Pick one; the tokens below are enough for an implementation agent to build it.

Common to all four: system color scheme is respected only where the direction defines both modes; type scale is 13 / 15 / 18 / 24 / 36 / 56 / 96; spacing unit 4 px; the neck never uses drop shadows.

### A. Custom Color

Guitar finish and pickguard vernacular. Flat car-paint color fields, a white sheet with a 3-ply edge (white, black, white), a maple neck.

| Token | Value |
|---|---|
| Typeface | Jost (400, 500, 600, 700); fallback Futura, Avenir Next |
| Ground | Surf green `#A5D6BC` (Explore), Lake Placid blue `#28587F` (Play) |
| Ink | `#151515` |
| Sheet | `#FFFFFF` with edge `0 0 0 3px #FFF, 0 0 0 6px #151515, 0 0 0 9px #FFF` |
| Accent | Fiesta red `#C3352B` |
| Neck | maple `#E8C686`, frets `#6F6A5E` 3.5 px, strings `#2A2A2A` 1.2 to 3.1 px, inlays ink |
| Markers | chord tone = red disc, scale tone = black disc, root = red disc with ring; labels white |
| Active (Play) | red disc with halo; bend shown by string deflection plus a ladder gauge (E, 1/2, full) |

- Strength: friendliest of the four, strong identity from two color fields, light UI that works in a bright room. Red on maple and black on maple both pass 4.5:1 for labels.
- Risk: only two marker colors, so a third role (for example blue note, or "outside") needs shape, not color. Needs a designed dark mode (swap ground to black finish, keep maple).
- Build cost: low to medium. No textures. The 3-ply edge is one box-shadow.

### B. Overprint

Gig-poster and risograph vernacular. Newsprint ground, wood-type headlines, two spot inks that multiply where they overlap.

| Token | Value |
|---|---|
| Typefaces | Big Shoulders Display (700 to 900) for headlines and numerals; Zilla Slab (400 to 700) for text |
| Ground | newsprint `#E5E2DA` |
| Ink | `#121212` |
| Spot inks | cyan `#22A7E0`, yellow `#FFD800`, drawn with `mix-blend-mode: multiply` |
| Neck | no fill, ink frets 3 px, ink strings 1.2 to 2.9 px |
| Markers | scale = cyan disc, chord = yellow disc, both = the green that the overlap produces, root = solid ink disc with reversed label |
| Active (Play) | solid ink disc with a yellow offset print; bend drawn as a heavy arrow with the amount in wood type ("FULL") |

- Strength: the visual idea is the engine idea. Two lenses overlaid show their intersection with no legend to learn, which is exactly what Explore is for. Headline-scale type passes the 3-foot rule easily. Cheapest to build correctly.
- Risk: multiply does not work on a dark ground, so dark mode needs its own rule (screen blend on a black ground, with inks swapped to their complements) and must be designed, not derived. Three or more overlaid lenses turn to mud; cap overlays at two.
- Build cost: low. Flat fills only. Paper-colored knockout discs are needed under labels so strings do not strike through them.

### C. Blackface

Amplifier control-panel vernacular. Woven grille cloth, a black panel with white legends, an ebony neck in a chrome bezel, jewel lamps.

| Token | Value |
|---|---|
| Typefaces | Barlow (400 to 600) for text; Barlow Condensed (500 to 700), tracked 0.09em, for panel legends |
| Grille | `#BAB6A4` with a 4 px woven repeat |
| Panel | `#0C0C0C`, legends `#F5F2EA` |
| Neck | ebony `#1C1716`, chrome bezel `#DCDCDC` 3 px, frets `#B9B9B9`, strings `#CFCFCF`, inlays `#D9D4C6` |
| Markers | scale tone = ivory `#F1EDDF` ring, chord tone = amber `#F2A93B` ring, root = filled ivory |
| Active (Play) | red jewel `#D8182C` with glow; bend shown on a VU-style meter in steps |
| Controls | rotary selectors (Key has 12 positions in circle-of-fifths order), bat switches, a jewel lamp for "live" |

- Strength: the most charming screenshot and the best in a dark room or on stage. The circle-of-fifths key knob is a real idea: adjacent positions are adjacent keys.
- Risk: this is the one I would not pick for the whole app. Rotary controls are poor on touch (they need a drag gesture, a tap fallback and an accessible alternative, three implementations per control). Every new feature needs a new piece of hardware drawn. Panel legends are uppercase and tracked, which is the single allowed exception to the "no uppercase eyebrow" rule and only because amp panels really are lettered that way. It is skeuomorphic, which dates quickly.
- Build cost: high. Textures, bezels, knob hit-testing, lamp states.

### D. Marked-up Tab

Engraved method-book vernacular. A white page, black engraving, and the marks a student adds: highlighter, red pen, pencil.

| Token | Value |
|---|---|
| Typefaces | Old Standard TT (400, 400 italic, 700) for text and engraving; Caveat (500, 700) for hand annotations only |
| Page | `#FFFFFF`, ink `#000000` |
| Marks | highlighter yellow `#FFE83D` and green `#9AF07E` (multiply), red pen `#CC1626`, pencil `#4A4A4A` |
| Neck | line drawing, frets 1.6 px, strings 0.9 to 2.1 px, no fill, drawn like a figure in a book |
| Markers | scale tone = open engraved circle, chord tone = highlighter swipe behind it, root = red-pen circle around it, fingering = pencil numeral beside it |
| Active (Play) | filled black note head with a red-pen ring; bend is the engraved tab arrow itself, thickened |

- Strength: the calmest, and the best fit for a tab-centered Play screen because the tab is the page. Printing and PDF export look identical to the screen for free.
- Risk: weakest at 3 feet. Thin engraving and a handwriting face are hard to read from a stand; the active marker has to be much heavier than the style wants. Handwriting must never carry required information (it fails text-scaling and dyslexia guidance), so every pencil note needs a typeset equivalent for assistive technology.
- Build cost: medium. No textures, but the hand-drawn marks need real variation (3 or 4 swipe and circle shapes with rotation) or they look stamped.

### Recommendation

**B. Overprint**, with A as the runner-up. B is the only direction where the look is derived from what the engine computes (set overlap), it is the cheapest to build and to extend, and it reads from across a room. Take one thing from C into B: the circle-of-fifths ordering for the key picker (as a flat dial, not a skeuomorphic knob). Take one thing from D: the tab ribbon drawn as real engraving, black on paper.

### What the frame analysis changes

The canvas was drawn before the reference video had been measured frame by frame. The measured behavior (`02-architecture.md` section 5.2) changes the Play neck in every direction. The layout and tokens stand; these details supersede the mockups:

| Mockup shows | Build this instead |
|---|---|
| Lens notes as faint ghosts during playback | a full-strength monochrome context layer: every note of the current pattern, labeled by degree, always visible. The played note is that same circle recoloured |
| One accent color for "sounding now" | `colorBy` setting: finger (default when fingering is known or confidently inferred) or role. Each direction needs five finger tokens (`finger.1` to `finger.4`, `finger.T`) and a legend chip |
| Bend drawn as a deflected string plus a gauge | marker deflects across the strings; an origin ring stays at the fretted position, a stem joins ring to marker, and a ghost target sits at the fret whose pitch the bend reaches, labeled with that degree and the amount ("full"). The gauge stays as a secondary readout |
| No position cue | when the hand moves, the old pattern dims for one bar and the new one draws at full strength; a title line above the neck names it ("B minor pentatonic, box 1 (E shape)") |
| No anticipation | hollow rings on the next group (setting: off, next, bar) |
| Nothing for form | a bar grid with the current bar marked, for pieces of 12 to 32 bars with a chord track |

Finger palettes per direction, chosen to stay inside each one's vocabulary (index, middle, ring, pinky, thumb):

| Direction | Finger tokens |
|---|---|
| A Custom Color | maple `#E8C686`, green `#A5D6BC`, red `#C3352B`, blue `#28587F`, ink `#151515` outline |
| B Overprint | yellow `#FFD800`, cyan `#22A7E0`, magenta `#E0338A` (a third process ink, used nowhere else), green (cyan over yellow), ink `#121212` outline |
| C Blackface | amber `#F2A93B`, ivory `#F1EDDF`, red `#D8182C`, chrome `#DCDCDC`, legend white outline |
| D Marked-up Tab | no color coding: a pencil numeral beside the note head, as a teacher would write it |

In B, cyan and yellow mean set membership in Explore and fingers in Play. That is allowed by principle 5 because the overlay is an Explore feature and never appears during playback. A finger numeral is always shown with the color (inside the marker when labels are set to finger, as a corner badge otherwise), so color is never the only carrier.

Open item for whichever direction is chosen: a designed dark mode is a separate work package (WP-59), not a token swap.

---

## 5. Screens, bound to view-models

Each region names the view-model (VM) that feeds it and the engine commands it can send. VM shapes are defined in `02-architecture.md` section 8. UI code never calls theory or fretboard functions directly; it reads VMs and dispatches commands.

### 5.0 Start page, empty screens and reopening (UX-05a, UX-06a, UX-07b)

**Start page.** A bare address (no `#`, or `#/`) opens the start page when nothing has been saved on the device; `#/start` always does, and the wordmark in the top bar is a link to it. On a phone the bar has no wordmark (the strip names the screen), so the page is reached by the address only. A link to a screen (`#/library`, `#/play`) opens that screen and never the start page first. The top bar is the same bar with no place marked current. The page holds, in this order and nothing else: the headline "Pick up the guitar", one sentence ("Learn the notes, drill with a click, or play along with a tab. Choose one to begin."), three doors, the line "Nothing makes a sound until you press something.", and one link for people who have a file ("Already have a file? Add it in the Library"). No question, sign-up, tour or welcome back.

Each door is one command drawn as a whole card: its title, "Opens" and the screen, and a line saying what is on that screen when it opens. A press silences the player and the drill, changes nothing else, and lands on a screen that is already set up and silent:

| Door | Opens | Lands on |
|---|---|---|
| Learn a scale or chord | Explore | A minor pentatonic, box 1 |
| Practice with a click | Practice | the same scale as a drill, 80 bpm (`FIRST_TEMPO`), no speed trainer, ready to start |
| Play along with a tab | Play | the demo piece, paused at bar 1, full speed, no loop, count-in as it was; with the demo piece deleted, Play's empty state, and the door's line says "Add a file of your own to play along with." |

Phone: the doors stack, one under the other, and at 390 by 844 all three and the link are on the first screen; at 320 by 640 the page scrolls, with nothing cut off or sideways. Until the Continue page exists (ledger J71, not built) the start page shows only while nothing has been saved; after that a bare address reopens the screen that was left, and the page is reached by the wordmark.

**The demo piece** is the repo's own "Minor blues in B" (`fixtures/blues-12bar-bm`), shipped as an asset of the web app (`src/assets/minor-blues-in-b.atex`) and added to the Library on the first launch. It is a Library item like any other, marked "Demo" in its row, and can be deleted; deleting sticks (a device note, `guitar-tutor-subject-demo`, "in" or "gone"), and Undo puts it back. Settings, in "On this device", has "Bring back the demo piece" (inert while it is in the Library).

**Empty states (UX-06a).** Play with nothing open, a Library with nothing in it, History with no sessions, Saved views with none, and a search that matches nothing each have: one sentence, one main action, something to try, and a faded example. The example is a figure with a dashed frame, a caption that says "Example of ..." (so no one takes it for their own data), `aria-hidden` and `inert`: it cannot be focused or pressed. Something to try is the demo blues as the one yellow Go, or, when the demo piece is gone, a plain "Bring back the demo piece" (never a second yellow). A search with no match has no picture: it says what was searched for, offers "Clear the search" and the three closest names (by shared letter pairs) as buttons.

| Screen | Sentence | Main action | Something to try |
|---|---|---|---|
| Play, nothing open | A tab scrolls past while the neck shows where your fingers go. | Add a file | Try the demo blues (Go) / Bring back the demo piece; Build a progression in the Library |
| Library, empty | Songs, progressions, exercises and saved views live here. | Add a file | Bring back the demo piece |
| History, none | Nothing to fill in: start any drill and it is logged by itself. | Start a drill | the example entry |
| Saved views, none | Save a view from Explore and it appears here. | Go to Explore | the example view |

**Reopening as it was left (UX-07b).** The app reopens the screen the last visit ended on, in the state it was left in: Play (the song, the bar, the speed, the loop, the count-in), Practice (the drill, its tempo, its choices and speed trainer), Explore (root, type, position). Each of these was already kept on the device; this adds the screen itself (`guitar-tutor-subject-screen`) and one line under the bar, in words, naming what came back ("Back where you left off: Minor blues in B, bar 9, at 75% speed, looping bars 9 to 11."), with "Start over" (puts that screen back to its first state: Play to bar 1, full speed, no loop; Practice to the first drill; Explore to A minor pentatonic, box 1) and "Got it". The line is said once to a screen reader, stays until answered or until another screen is shown, and the focus goes to the screen after either button. Restoring never starts a sound. The Library says nothing. What is restored is per device: Settings says "Where you left off is kept on this device only. A saved copy does not carry it to another."

**Phone strip (UX-12m).** While Play has a piece open the strip shows the piece's title in the place of "Play", on one line, cut with an ellipsis, with the whole title in the accessible name; with no piece it says "Play".

**Library row (UX-10a).** The line under a title says what it is, when it was last played and, for the piece that was last open in Play and is not at bar 1, "stopped at bar 9" (from the place note, section 5.2).

### 5.1 Explore

| Region | VM | Content | Commands |
|---|---|---|---|
| Context bar | `ContextVM` | Key, tuning and capo, lens summary ("A minor pentatonic, position 1, over Am7"), label mode | `setKey`, `setTuning`, `setCapo`, `setLabelMode` |
| Neck | `NeckVM` + `FretboardFrame` | markers by role, ghost notes, position outline, open-string column | `auditionNote(string, fret)`, `dragViewport`, `toggleDegree` |
| Lens rail | `LensPickerVM` | lens type (Scale, Chord, Arpeggio, Triads, Intervals), then the form below, overlay slot | `setLens`, `setRoot`, `setType`, `setOverlay`, `clearOverlay` |
| Position stepper | `PositionVM` | system (CAGED by letter, 3NPS 1 to 7, boxes 1 to 5, whole neck), previous and next | `setPositionSystem`, `stepPosition` |
| Detail strip | `LensDetailVM` | formula, spelled notes, mood word, parent scale, chords it fits | `auditionLens`, `sendToPractice`, `saveLens`, `copyLink` |

Notes:
- **The form (UX-09b, decided 2026-12-21).** The rail below the lens type is, in order: a row of the twelve roots, C to B, one tap each, with the usual names (C#, Eb, F#, Ab, Bb), the root of the lens on view marked; a row of everyday types, one tap each; then "All 30 types". There are no sheets and no dials in Explore: the root is a row, and for a scale or a set of intervals the root is Explore's own key (the key's mode is no longer set here; a scale carries its own). Everyday chord types: major, minor, 7, m7, maj7, sus4, dim. Everyday scales: Major, Natural minor, Minor pentatonic, Major pentatonic, Blues. Arpeggio and triads show the everyday types they have. A type in use that is not an everyday one is added to the row, marked, so that the screen always says which one it is. "All 30 types" for a chord opens the chart (below) and reads "Show on the neck" while it shows, the only way back; for the other lenses it opens a list of every type under plain headings (modes of the major scale, pentatonic and blues, melodic minor and its modes, harmonic minor and its modes, harmonic major and its modes, other scales), none of them an everyday type again. The type stays when the root changes: C sharp m7, then D, gives D m7 (`setRoot`, `setType`; the lists are in `src/session/music.ts`, no engine change). The search box of UX-09a is not built; it waits for feedback from friends (J71).
- **One name for one thing (UX-12e).** "Major" and "Natural minor" are the words the app gives the Ionian and Aeolian scales, in the lists, in the title of the lens and in the detail ("A natural minor", never "A aeolian" beside "A minor"); the other modes keep their catalogue names, and "Blues" is the minor blues.
- **The answer to a chord (UX-09a rule 6, changed by section 3.2 DX-05 and DX-06).** The shape is shown on the neck itself, which holds one frame in every lens, so there is no separate box beside or under it. The toolbar over the neck carries the chord's name, "1 of 6" between Previous and Next, and "See all 6 shapes", which opens a sheet of every shape as small boxes, each a button that puts that shape on the neck. The chord designer's name and detail take the toolbar's place while it is on; the notes it builds are on the neck.
- Chord lens also has the chord designer, a tap-to-build mode that names what you built.
- Chord lens also has a chart (decision J69, from the owner's printed chord poster). "All 30 types" in the rail puts a chart of upright chord boxes in the place of the neck: for the root of the lens (the key note unless one was picked), one card for each chord type the engine knows, in a guitarist's order (the seven everyday types of the root row first, major, minor, 7, m7, maj7, sus4, dim, then 6, m6, sus2, aug, then the rest), each card with its name in print ("Am7") and in words ("A minor 7"). The box is the kit's large `ChordDiagram`, the size of the Strumming boxes (the 3-foot rule of section 1) and never stretched to its cell; the cards fill the width in as many columns as it holds (three at 1180 by 820; on large windows the cards scale with S as everything else does, section 3.1 CX-09, so 1889 by 1449 also shows three, larger) and make one column that scrolls on a phone, with nothing scrolling sideways. The other shapes of a chord (open shape, barres up the neck, from the voicings the engine gives, in neck order) are stepped through on the card itself, "Open shape, 1 of 6" with Previous and Next, and not laid out as a row of small boxes: one box for each chord is what reads at a glance on a poster, and a row of six would turn 28 chords into a wall. A box is a button: pressing it sounds the shape as a strum and makes it the voicing of the neck view, marked on the chart by a heavy frame and "on the neck"; the chart stays so that the next chord can be heard at once, and "Show on the neck" (one button, in the rail, not repeated above the chart) goes back to the neck, where Previous and Next carry on from that shape. The chart has one line of instruction ("Press a box to hear the chord and put it on the neck."). On a phone the rail splits for the chart (UX-12n): the root row and "Show on the neck" above it, the rest (the choice of lens, overlay, labels) below it, so that the first box is on the first screen. Each box has a name a screen reader can use: "A minor, open, frets x 0 2 2 1 0, fingers 2 3 1". Changing the key or the root redraws the chart. The chord builder is off while the chart shows. Commands: `setChordView`, `showVoicing`.
- Triads lens shows the three inversions plus the octave on one string set, colored by inversion when "Compare inversions" is on, otherwise by chord tone.
- Intervals lens accepts a typed filter ("b3, 5, root") in addition to chips.
- "Send to Practice" turns the current lens and position into an exercise (the generator's input is a lens), which is the cross-tool link every reference lacks. The button says "Practice this" and opens Practice on Exercises with that lens's exercise ready and the focus on Start, so one press plays it. Chord, Arpeggio and Triads lenses make an exercise as well as scales do (the generator reads the chord, not the string set of a triad lens). A chord the arpeggio shapes do not have (suspended, power, sixth, ninth, minor-major seventh) is not an empty screen: Practice says which chord, and to choose a major, minor, diminished, augmented or seventh chord or a scale, with the way back to Explore. Intervals cannot be sent.

### 5.2 Play

| Region | VM | Content | Commands |
|---|---|---|---|
| Header | `NowPlayingVM` | title, section, "Bar n of N" as a readout, current chord and key | `openTrackPicker`, `toggleStage` |
| Tab ribbon | `TabRibbonVM` | proportional-time tab for the visible bars, playhead, technique glyphs, the loop (see Transport) | `seekToTick`, `setLoopBars(from, to)` by the two ends of the loop, `clearLoop` |
| Lens title | `NowPlayingVM.title` | what the context layer is showing right now, in words ("B minor pentatonic, box 1 (E shape)"); tap to pin or change | `pinLens`, `unpinLens` |
| Neck | `NeckVM` + `MarkerVM[]` + `StringVM[]` | context layer (current and dimmed tiers), visiting notes, active markers with bend ring, stem and ghost target, upcoming rings, bent strings | `setCameraPolicy`, `setColorBy`, `setLookahead`, `setBendDepiction` |
| Form grid | `NowPlayingVM.form` | one cell per bar with its chord, current bar marked (only when the piece has 12 to 32 bars and chords) | `seekBar` |
| Bend gauge | `BendGaugeVM` | current bend in steps against target (hidden when nothing bends); in the transport it takes the room of the controls that go away while playing (nothing moves), in Stage it is always there; paused in the normal view only the neck's full-bend ghost shows, and Step mode has none | none |
| Transport | `TransportVM` | three groups, see "Transport" below | `play`, `pause`, `backToStart`, `setSpeed`, `setCountIn`, `setClockMode`, `stepForward`, `stepBack`, `seekBar`, `loopCurrentBar`, `setLoopBars`, `clearLoop` |

**Transport (UX-08a, UX-12l, UX-12m).** One row at desk and stand widths, two rows on a phone. Nothing in it appears, goes away or changes size while a piece plays or when a loop is set or moved (J66); the loop toggle's face and the back button are as wide for their longer words as for their shorter ones.

- **Play** is first and is the one yellow Go; it becomes Pause. Next to it is **Back to start**, which reads **To loop start** while a loop is set.
- **Speed**: the presets 50, 75 and 100 (a Choice; the preset that is on is ink-filled), then minus and plus in steps of 5 with the percent between, 25 to 100. At a speed that is not a preset (70, say) no preset is filled and the number stands alone.
- **Loop**: one Toggle whose second line names the bars ("off", "bar 9", "bars 9 to 12"), and **Clear** beside it (aria-disabled while there is no loop). Pressing Loop starts the loop on the current bar. The loop is drawn on the tab: the part of the page that is outside it fades to paper at 70%, and two ends of 48 px (on a phone as well, whatever scale the tab is drawn at) are dragged to bar lines and snap to them. The ends never pass each other. Dragging the tab itself only seeks; it never makes or resizes a loop. The session maps bars to ticks (`setLoopBars`). Each end is a slider by bars: the arrow keys move it one bar and the spoken value is "start of bar 9" or "end of bar 12". If the whole loop is off the page, the whole page fades.
- **More** is a field button; its second line states what is set ("count-in: off", "count-in: 1 bar", "play by: step") and it opens a sheet with Count-in, Play by (Time or Step; inert while a piece plays, and replaced by its reason when the timing is unclear), the **Bar** stepper, and **Neck options**, which stays reachable while a piece plays (UX-12l). The sheet gives the focus back to the More button when it closes. More is not offered in Stage.
- **Stand view** stays in the row on desk and stand widths.
- **Bend gauge**: takes the room between the groups and Stand view while a bend plays.
- **Phone** (UX-12m): the first row is Play and To loop start; the second is the speed stepper, Loop and More. The presets, Clear and the row's Stand view do not fit: Loop clears itself when it is turned off, and Stand view moves into More. The Position control on the tab is 44 px wide.
- **Large windows**: captions of the transport are 16 px or more from 1600 px wide.
- **Where the player was**: the place note also holds the speed (only when it is not 100) and the loop, `{ id, bar, speed?, loop?: { from, to } }`, so a return restores them with the bar.

Notes:
- **Bends.** Default depiction is `across`: the marker moves 0.5 string spacing per semitone toward the side that string is really bent to, and the string line bends with it. The label inside the moving marker is the degree of the pitch sounding at that instant, so a whole-step bend from the 4th reads 4, then b5, then 5 as it arrives at the ghost. `along` (marker glides up the string to the target fret) is offered as an alternative because the reference video uses both; pick one per user, not per note.
- **Fingers.** When the file has no fingering, the engine infers it from hand position and marks it as inferred. The legend shows "fingering: suggested" in that case, and color falls back to role when the inference is weak.
- **Step mode** advances one event group per tap, pedal press or arrow key. It is the only mode offered when an import has low timing confidence, and it is always available otherwise.
- The ribbon is drawn by us from `TabRibbonVM` (numbers on lines, bend arrows with amounts, vibrato, slurs, slides, palm-mute and let-ring spans, bar lines, optional stems). Full engraved pages are a v1.x feature using alphaTab's renderer.
- Stage mode: ribbon collapses to one bar, `NowNextVM` shows the current chord at 56 px or more with its diagram and the next chord beside it.
- The import report is reachable from the header whenever an item has warnings.
- **Nothing open (decided 2026-12-21 by the owner).** Play is the first tab, so with nothing open it is not an instruction to go elsewhere: it lists the Library right there. Songs come first, the one played last at the top and then the newest added, each opened with one press; progressions and exercises follow under their own heading; saved lenses stay in Explore. "Add a file" sits under the list: a file chosen there is added to the Library and opened at once (the import notes are in the header as for any song). A Library with nothing of the player's own in it (empty, or holding only the demo piece) is the empty state of section 5.0 (UX-06a): one sentence ("A tab scrolls past while the neck shows where your fingers go."), "Add a file", "Try the demo blues" as the one yellow Go (when the demo piece was deleted, a plain "Bring back the demo piece" in its place), a link to build a progression, and a faded example of a tab. The Library tab stays where renaming, deleting, exporting and building progressions happen; Play does not link to it. After a failed open the focus goes to the first way out in the list. **Where the player was (decided 2026-12-21; the line that says so is in 5.0).** A reload or a fresh visit to Play opens the piece that was open, paused at the bar it was at (bars, not beats: a piece goes back to the start of its bar), so Play shows it at once and not the list. The place is a library item and a bar, kept by the page on this device in a note of its own beside the unsaved profile (`SessionDeps.place`, one `localStorage` key); it is not in the profile, not in an exported copy and not on another device. It is written when a piece opens, on every seek and at every bar passed, and cleared when that item is deleted or a piece that is not in the Library (a lens, a chord, an exercise) is shown. The piece opens in the player without leaving the screen the visit starts on. A piece that is gone, a bar past its end, a note that cannot be read or storage the browser refuses: nothing opens, the Library list shows, nothing is said, and the note is cleared. While it opens the status is "loading" as for any open, so the list does not flash first. Why not the profile: `lastPlayed` is only a day, and the frozen profile parser drops other fields.

### 5.3 Practice

Practice is one page for one drill (UX-04a, with UX-12g, 12h, 12i and 12k; the drill through the keys is ledger J70). It replaces the four tools (Exercises, Strumming, Metronome, Log) and the tabs that held them.

**The page, top to bottom.** The caption "Practicing"; the drill's name as the title with Change beside it, and at the right today's minutes and History; the neck and tab (or what the drill looks like); "How to play it"; and the transport, pinned under all of it. Nothing above the transport scrolls it away, and on a phone it sits above the bottom bar.

| Drill | What it is | VM and commands |
|---|---|---|
| A scale or arpeggio | the exercise over the drill's own lens (root, scale or arpeggio, positions), on the shared neck over a full tab | `ExerciseVM`, `setExerciseLens`, `setExerciseSystem`, `stepExercisePosition`, `setExercise` |
| Strumming | a chord, or a progression with its own key, in a pattern; the arrow grid with the slot that sounds, the chord or the chords of the progression | `StrumGridVM`, `setPattern`, `setStrumChord`, `setStrumWhat`, `setStrumKey`, `setStrumProgression`, `toggleDone` |
| Through the keys | one thing (a note, a chord, an arpeggio or one position of a scale) moved through twelve keys: what, order (fourths, fifths, half steps), bars per key (1, 2, 4), first key. The key that sounds is named large and the next faint; the neck follows | `setKeys`, `drillMade` (`src/session/drill.ts`) |
| Just a click | beats in a bar, the accent grid, subdivision, swing, silent bars, Stop after | `MetronomeVM`, `setBeats`, `setSubdivision`, `setSwing`, `cycleAccent`, `setSilentBars`, `setTimer` |

**Rules, decided 2026-12-22 (UX-04a).**

- **The transport is the same for every drill and never moves.** Start (the one yellow Go, which becomes Stop and says the drill: "Start A minor pentatonic, box 1"), minus 5, the tempo, plus 5, Tap, Speed up by itself, Count-in, Click, Open in Play. A control that does not apply is disabled where it is (the click drill has no count-in, no click to switch and nothing to open). The tempo moves in steps of 5, in steps of 1 while a step button is held, and the number is a box that can be typed in (Enter keeps it, Escape leaves it). The slider is gone. While a drill sounds the number is the tempo in force, which the speed trainer moves.
- **Speed up by itself** says its setting in words on its second line ("off", "+4 bpm every 2 laps") and opens its numbers (add, every, up to) in a sheet. It counts laps of the drill; a lap is the piece's bars (three for a scale box, twelve times the bars per key for the keys); the click counts bars. It drives the exercise, the strumming and the keys drill alike.
- **Count-in** switches the app's own count-in setting between none and one bar. That setting is shared with Play. **Click** puts the metronome under a scale, the keys or a strumming (the strumming has no click of its own).
- **Change** opens the picker, a sheet: "Pick up again" lists about five drills played before, most recent first, each with the tempo it reached, and "Start something new" offers the four kinds, each with its own form (root, scale or arpeggio and positions; one chord or a progression with its key; what goes through the keys, the order, the bars and the first key; the beats, accents, subdivision, swing, silent bars and Stop after). What is chosen is on the page at once. A drill is set only by the picker, by a drill picked up again, or by "Practice this" in Explore, which copies Explore's view across once; Practice never reads Explore's view by itself.
- **Never empty.** A first visit opens on A minor pentatonic, box 1, at 80 bpm (`FIRST_TEMPO`, Practice's own; the app's default of 90 is for Play).
- **Each drill remembers its tempo, speed trainer and choices on the device**, under one id per thing practiced (`guitar-tutor-subject-practice-drills`, validated when read: what cannot be read leaves the first drill). The page opens on the drill it was left on.
- **The log writes itself.** One entry appears after 60 seconds of playing and grows a minute at a time; the same drill on the same day is one entry, with the tempo it started at and the one it ended at. An entry holds the name, the minutes and both tempos; any entry can be deleted, which takes its minutes out of the day, the streak and the heat map. "Add a session by hand" (an entry too) and "Note for next time" stay. History (one press from the head) holds the entries, streak, best streak, the 16-week heat map, the focus split, the best tempo per library item, and "Take today out of the log". Entries are kept in `guitar-tutor-subject-practice-log`, capped at 300.
- **Words (UX-12h, 12i).** A progression's name shows its steps as the key has them ("Three-chord rock (I, IV, V)" in major, "(i, iv, v)" in minor; `presetLabel` in `src/session/progression.ts`, used by Practice and the Library's builder). Open in Play looks and reads the same for every kind of drill.
- **One thing sounds.** What starts stops what was sounding, the player included; leaving Practice stops everything. Choosing another drill stops what sounded.
- **Phones.** At 390 wide the transport is two short rows above the bottom bar (Start, the tempo and Tap; then Speed up by itself with Count-in, Click and Open in Play), under 190 px, with the neck and Start on the screen together; it holds at 320. Lying down (the shell's hand-landscape class) it is one row: Start, the tempo and More, which opens a sheet with the rest.
- **The exercise on the neck** is as before: the shared `NeckView` over a full `TabRibbon`, frames from `src/session/picture.ts`, 60 frames a second, one height for the whole drill, sideways scroll when the window is too narrow, and nothing else on the page drawn again for a frame. The keys drill plays on the same deck, so its neck moves from key to key at the same rate.
- **Choices look the same everywhere** (section 6.1, rule 4): up to five is a row, more is a list; Pattern, Accents and the divisions of a beat are lists.

Every "open in player" lands on the Play screen with a generated timeline. There is one player.

### 5.4 Library

| Region | VM | Content | Commands |
|---|---|---|---|
| List | `LibraryVM` | items by kind (Song, Progression, Exercise, Lens), search; each row a verb button, the title with one line under it, and More | `openItem`, `deleteItem`, `renameItem`, `exportItem` |
| Import | `ImportVM` | one "Add a file", a quiet dashed strip to drop on, and, only for a file with something to warn about, the confirm panel: detected format, track list, import report (sequence, timing and articulation confidence, issues) | `importFile`, `chooseTrack`, `acceptImport`, `noteAdded` |
| Progression builder | `ProgressionVM` | key and mode, diatonic palette with numerals, preset list, chord lane with bars per chord, voicing per chord ("n of N"), per-chord scale suggestions | `addChord`, `setBars`, `reorder`, `cycleVoicing`, `lockVoicing`, `applyPreset`, `openInPlayer` |

Notes (UX-10a, decided 2026-12-21):
- **A row** is a verb button, the title with one line under it (what it is, how it went: format or kind, best tempo, when it was last played, "Import had warnings"), and More. The verb says where it goes: Play for a song or a progression, Practice for an exercise, Open for a saved view. The verb and More are the only controls in a row; the title is text. Where an item stopped is not kept by the session, so the line does not say it.
- **One file with nothing to warn about** (no issue above `info`) is read, added and opened in Play at once, with the small note "Added Minor blues in B to your Library" and its Undo; Undo takes the file out and goes back to where the player was (`acceptImport("open")`, `src/screens/library/addFlow.ts`).
- **A file with warnings** stops at the confirm panel, which lists them; its main button is "Add and play".
- **Several files at once** are added (a file with warnings still stops at the panel, whose button then reads "Add to the Library" and opens nothing) and the Library stays. One note at the end says how many ("Added 3 files to your Library") and its Undo takes them all out (`acceptImport("quiet")`, `noteAdded`). Ten files never open ten songs: only exactly one opens.
- **One "Add a file"** on the page; the drop zone is a quiet dashed strip of one line, or the dashed box with that one button when the Library is empty. The whole page also takes a drop.
- All of this is decided in `src/screens/library/addFlow.ts`: what a file read by the session needs before it is added (`needsConfirm`) and what adding does (`howToAdd`). Another kind of file joins the flow there.
- **Focus after an add.** A file that stops at the panel has the focus on the panel's heading. A file that is added without the panel puts the focus on the new row's verb (or on Add a file when no row can be found), never on the page body, because the panel unmounts at once and the heading is not focused for it.

**A PDF (decided 2026-12-22).** "Add a file", the drop strip and a drop on the page take a `.pdf` like any other file; it is told by its first bytes (`%PDF-`), not its name. It joins the flow in `addFlow.ts`: **a PDF always stops at the confirm panel**, even when the reader had no warning, because it is a reading of a drawing and the player should see what was and was not sure before the notes go on the neck.
- The panel says PDF as the format, and its issue list is the PDF reader's: one line for each bar whose rhythm did not add up (listed by bar), one for a whole PDF whose rhythm could not be read (or a typed tab, which has none), one for a tuning the PDF does not print, one for anything skipped (repeat marks, pages past the 60th), and a note to check it against the page. The reader's sentences are the titles of those lines (they start with `PDF: ` in the issue's message, the contract having no code of its own for them; `screens/library/report.ts` strips it).
- Trust is shown as for any file, and a PDF is never "Reliable": notes and techniques are at best "Mostly right". A rhythm that is a guess lowers timing below the clock's floor, so Play steps through the notes one at a time and says so (`timingNote`).
- A PDF the reader refuses (pictures of a tab, a scan, nothing readable, too many bars) fails the import in the reader's own words and a next step: "This PDF is a scan. GuitarTutor cannot read scanned tabs."
- The Library keeps the PDF itself; Export gives the PDF back, and a track that was not saved is read from it again, the same way each time.
- pdf.js and the reader (`@gt/pdftab`) are loaded the first time a PDF is opened. The Library's drop copy names PDF among the formats.

**Tracks, folders and removing many (UX-13, decided 2026-12-23).** Drew's usability notes: a Guitar Pro file opened on an empty first track and played silence; a track could not be changed while a piece played, so the button looked broken; there was no way to add a folder; and removing many pieces took one Delete each.

*UX-13a The track a file opens on.* The importer's default (`packages/importers`, frozen: the first six-string track that is not percussion) is not used as it is. The web session picks the track, in this order:
1. the first track that is not percussion, has at least one note, has at least six strings, and whose name does not read as another part (case ignored: vocal, voice, vox, bass, drum, perc, keys, piano, organ, synth);
2. else the first track that is not percussion and has at least one note;
3. else the importer's default; else the first track.

The rule lives in one function in `src/session`, with unit tests for each step.

- **The list opens on every file with more than one playable track** (a track that is not percussion and has notes), with the default above already chosen. One file added on its own stops at the confirm panel for it, whose track list is that list, even when there is nothing to warn about. Several files added at once (and a folder) never stop for it: they take the default, and the list opens the first time each one is played. Once a track is chosen in either place, the item keeps it and later opens go straight to it.
- **The list shows each track's name, string count and number of notes** ("Lead guitar, 6 strings, 1,204 notes"). A track with no notes is listed last as "No notes" and cannot be chosen, unless no track has notes.
- **The track button in Play's info row shows the current track's name**, not only "Track".

*UX-13b Changing the track while a piece plays.* The track button is never inert: while a piece plays it opens the list and the piece keeps playing under it. Choosing a track switches at the same point in the piece and, if it was playing, keeps playing, with the same tempo, speed, loop and count settings. A paused piece stays paused at the same point. A point past the end of the new track goes to the start of its last bar. The "Pause to change this" reason is removed from the track button (it stays for Play by).

*UX-13c Adding a folder.* "Add a folder" sits beside "Add a file", as the lesser of the two. It opens the browser's folder picker (`webkitdirectory`), and a folder dropped on the page or the strip is taken the same way; subfolders are included. Where the browser cannot pick a folder, the button is not shown.
- **Reading the folder.** Every file is told by its first bytes, as for one file (only the first few bytes are read at this stage). A panel then says what was found and asks what to add: "Found 214 Guitar Pro files and 96 PDFs in 120 folders." The choices are Guitar Pro, PDFs and Both; Guitar Pro is chosen to start with, and a choice with nothing found is not shown. The panel also says how many of those are already in the Library and will be skipped, and how many other files are left out. The button names the count ("Add 214 files"), and Cancel adds nothing.
- **Already in the Library means the same bytes.** Each item keeps a hash of its file's bytes, made in plain script (not `crypto.subtle`, which a page on the LAN address over http does not have). Items stored before this get theirs from their stored bytes the first time the Library loads. The same file twice in one folder is added once. A file added on its own that is already in the Library is not added again: the note says "Already in your Library: Little Wing" and offers Open. Two different files of the same song (a Guitar Pro file and a PDF, two arrangements) are two items.
- **Adding.** One line says "Adding 37 of 214" with Stop; Stop keeps what was already added. A PDF added with a folder does not stop at the confirm panel: its warnings stay on its row ("Import had warnings"), and the same goes for any other file with warnings. At the end, one note says how many were added and how many could not be read ("Added 210 files to your Library. 4 could not be read."), with one Undo for all of them and "Show the 4", which lists each file's name and the reader's reason. If the device runs out of room, adding stops, says so, and keeps what was added. Nothing opens in Play.

*UX-13d Removing many.* A "Select" button in the list's header turns on select mode.
- In select mode every row's verb and More give way to a checkbox labeled with the item's title, and a click anywhere on the row toggles it. Shift-click selects the range from the last row clicked.
- The header carries "Select all" (what the list shows now, after the search and the kind), the count ("37 selected"), "Delete 37" (shown once anything is selected) and Done. Escape and Done leave select mode.
- "Delete 37" takes them all out at once, with no confirm dialog, as a single delete has none: one note says "Deleted 37 items" with one Undo for all of them. The "Deleted items" list shows the set as one entry ("37 items") with one Undo, so a set counts as one of the entries it keeps.
- The checkboxes and buttons follow DX-02 (32 px with a mouse, 44 px on touch), and the count is announced through the status region as it changes.

### 5.5 Settings sheet

Opened by the Settings command at the right of the top bar (section 2), or by the tuning readout beside a neck; its open state lives in the session, so either way the sheet is the same one. Close gives the focus back to what opened it. It holds: tuning (presets plus per-string) and capo 0 to 12, which are set nowhere else; handedness; labels (the same choice as the row beside every neck); audio output latency offset (-300 to +300 ms, with a tap-to-calibrate helper); data export and import; and the hands-free key map. It has no key: a key belongs to the screen that uses it (section 2). While Play shows a song's own tuning the tuning and capo here are not changed, and the sheet says so. Note-name spelling, metronome sound and theme are not offered, because the session cannot do them yet.

---

## 6. Component inventory (independent of direction)

`ContextBar`, `NeckView` (layers, back to front: board, inlays, strings, outline, context dimmed, context current, visiting, upcoming, bend ring and stem, ghost target, active), `Marker`, `FingerLegend`, `LensTitle`, `FormGrid`, `PositionOutline`, `TabRibbon`, `Playhead`, `LoopHandles`, `Transport`, `SpeedStepper`, `BendGauge`, `LensRail`, `PickerSheet`, `PositionStepper`, `ChordDiagram`, `VoicingCarousel`, `NowNext`, `StrumGrid`, `AccentGrid`, `TempoDial`, `Heatmap`, `ImportReport`, `LibraryRow`, `Toast` (large, at the top of the window, for hands-free feedback such as "95 bpm"; in the center it would cover the neck; after an add it is a small note with Undo, see 6.3).

Each component takes one VM prop and emits commands. No component computes music.

### 6.1 Control roles (UX-01a, ledger J74)

Every control on every screen is one of seven kinds, drawn one way and only from `src/design/`. Each says its kind in a `data-control` attribute, which the stylesheet draws from and the browser test `e2e/controls.spec.ts` checks on every screen at 1180 by 820 and 390 by 844.

| Kind | What it is for | How it is drawn | In the kit |
|---|---|---|---|
| Command | Does something now. | Wood type (Big Shoulders 800) on paper in a 3 px ink box with a hard 4 px print shadow; pressed, it moves into its shadow. | `Button`; also a `Stepper`'s two buttons, a `Disclosure`'s summary, a `FilePicker` |
| Go | The one command of a screen that starts sound. | A command in yellow with a play glyph (pause or stop while it sounds). | `Go` |
| Choice | One of a few, or a set where several can be chosen. | Flat, slab text, a 2 px ink edge; the chosen one takes ink, paper lettering and a check. | `Choice`, `Select` (five options or fewer), `ChoiceButton` |
| Toggle | On or off. | A choice of two lines: the name, and the state in words ("off", "on", "bar 6"); on, it takes ink and a check. | `Toggle` |
| Field | Takes typing, or opens a list. | Tinted (ink at a 7% screen, `--op-tint`), a 2 px ink edge, slab text; an arrow when it opens a list, a magnifier when it searches. | `TextField`, `SearchField`, `Select` (six or more), `Range`, `FieldButton` |
| Place or link | Goes somewhere. | A place: wood type with no box, the current one heavier with a 5 px bar under it (on a phone's bottom bar, a bar along its top). A link: slab text, underlined, with an arrow. | `Tabs`, the shell's places, `TextLink`, `LinkButton` |
| Readout | Tells, and is no control. | A small caption over its value; never boxed, never underlined. | `Readout` |

The rules, each with a test:

1. Ink fill means chosen, and nothing else: a chosen choice, a toggle that is on, the current cell of an instrument. A command or a place is never filled. (A message is no control: it is ink with paper lettering, as J58 has it.)
2. One Go control a screen at most, drawn in the palette red (section 3.2 DX-04; it was yellow until J81). Play: Play (Pause while it plays; Next note in Step). Stand view: the same Play. Explore: Hear it. Practice: Start (Stop while it runs). The Library, Settings, Play with nothing open and the progression builder have none.
3. The spot inks (cyan, yellow, magenta, green) are never the edge or the text of a control, and cyan is on no control at all: they belong to the neck, the markers and the fingers.
4. The same kind of choice is drawn the same way: up to five options are a row of choices, six or more a list (a field). `ROW_MAX` in `src/design/kinds.tsx` holds the five. Two are kept as they are and say so: the strumming patterns are a list of choices, each with its level (`data-list`), and the note dial is a dial.
5. A disabled control keeps a dashed edge and stays where it is.
6. Every target is at least 44 px each way on touch; with a mouse or trackpad controls are 32 px tall and list rows 28 px (section 3.2 DX-02).

The instruments (the neck, the tab, the form, the chord diagrams and chart, the strum and accent grids, the heat map, the chords of a progression) draw their own inks and are not controls of the kit; the kit leaves them as they were.

### 6.2 Words on the screen (UX-11a, UX-12a, ledger J68)

This spec and the code keep "lens" and "Stage" as names of their own. What a person reads or hears (the screen, the names a screen reader gives, announcements and refusals) says:

| The spec and the code | The screen |
|---|---|
| Explore's lens rail | Show |
| Save lens | Save this view |
| A saved lens; the Library's Lenses | A saved view; Saved views |
| Play's lens readout | Shape on the neck |
| Stage, Leave Stage | Stand view, Leave stand view |
| Keep this pattern (pin the lens) | Stay on this shape |
| Lower, Higher (the frets in view) | Lower frets, Higher frets |
| Open in player | Open in Play |
| Ionian, Aeolian as the key's mode | Major, Minor |

Everything a person reads is in American English. `e2e/words.spec.ts` reads every screen for the old words and for British spelling.

**Dates (decided 2026-12-23).** Every date a person reads or hears is written year, month, day, with leading zeros: 2026-12-20 ("Played 2026-12-20, stopped at bar 9"). Where the day of the week helps (Practice's history and the names of the heatmap's days), its short name comes first: "Mon 2026-12-21", "Mon 2026-12-21: 25 minutes". A month on its own, as the head of a heatmap column, keeps its short name ("Dec"). One function writes a date for every screen. `e2e/words.spec.ts` also reads every screen for a date written day first or with a month name.

### 6.3 The note after an add (UX-12b, ledger J58)

Adding a file says so in a note, not in the large message: about 340 px wide (21.25rem, less on a window narrower than that plus the margins), set under the top bar at the end of the line, in line with the page's own margin (at the top of the window when there is no top bar, as in Stage). It is ink with paper lettering, 18 px Zilla Slab, and carries Undo, a command of the full 44 px. Undo takes the file out of the Library for good (it is not among the deleted items to put back), closes it in Play if it was opened, and goes back to the screen the player added it from. The note goes by itself after eight seconds or more (`noteMs`: four seconds longer than a message that only tells). J58 stands for it otherwise: it is at the top of the window, never in the center or over the neck, and it covers no control of the top bar. Every other message stays large and offers nothing to tap.

---

## 7. Motion

| Motion | Driver | Reduced-motion fallback |
|---|---|---|
| Marker note-on: color changes in one frame (no fade), then a scale pulse 1.15 to 1.0 over 120 ms wall-clock | event onset | color change only |
| Marker note-off: hard cut back to the context state | event end | same |
| Duration ring emptying around the active marker | `progress` of the event | static ring |
| Bend: marker and string deflect; origin ring, stem and ghost target stay put | `pitchOffset` each frame | no travel: marker stays on the origin, ghost target and amount label shown, gauge fills |
| Vibrato: one-sided wobble of marker and string | vibrato phase | static squiggle badge on the marker |
| Slide: marker travels between frets; notes in a chord travel together | `slide.t` | marker jumps at the end |
| Hammer-on or pull-off: arc from the previous marker, 120 ms wall-clock | event onset with `via` | "H" or "P" badge |
| Position change: old pattern dims, new pattern draws (cut, no cross-fade) | lens segment change | same |
| Camera move | `viewportFor` | instant cut |
| Ribbon scroll | playhead | paged, one bar at a time |

Nothing else animates. The render loop is one `requestAnimationFrame` that calls `frameAt(t)` and diff-updates the active layer; the context layers re-render only when the lens segment or viewport changes (the engine keeps the `context` array identity stable inside a segment so this check is one comparison).

---

## 8. Accessibility

- Text and essential glyphs meet 4.5:1 (3:1 at 24 px and above). Each direction's marker roles also differ in lightness and in shape: root has a ring or fill inversion, chord tone and scale tone differ in fill, the active marker is larger and has a halo.
- Every marker has an accessible name built by the engine (`MarkerVM.a11yLabel`): "D, string 5, fret 5, fourth of A minor, index finger". Times are spoken as "bar 3, beat 2", never as raw numbers (never "Beat 1.3333333333333333").
- The neck is a grid for assistive technology: arrow keys move by string and fret, Enter or Space auditions.
- Everything in Play is operable without touching the screen: Space or Page Down toggles play, arrows change tempo or step, L sets loop to the current bar, F toggles Stage. Page-turner pedals send Page Up and Page Down, which is why those are bound. A setting limits the shortcuts to Space and the pedal keys. Each key answers with a message, except in Step mode, where the next note lighting up is the answer, and for Stage, which everyone can see (it is only read out).
- Real `<button>`, `<a>`, `<input>` and `<label>` elements. Icon buttons have text labels on Stand and Desk and `aria-label` on Hand.
- Honor `prefers-reduced-motion`, `prefers-color-scheme` and text scaling up to 200% without clipping the context bar (it wraps to two lines).
- Handwriting (direction D) and uppercase panel legends (direction C) never carry information that is not also available as plain text.

The a11y gate (`a11y-reviewer`) runs on every UI work package; see `05-delivery-plan.md`.
