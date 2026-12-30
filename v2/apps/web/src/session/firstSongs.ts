/**
 * The songs of the first lessons: traditional, with two, three or four open chords, a chord a bar. They are not in the
 * Library, and what is done with them leaves it alone. The chords were set for this app; the words are old ones, all
 * in print before 1931, in the spelling of today.
 */

import { demoSheetOf, type SongOpening } from "./demoSheet";
import type { SheetSong } from "./song";

/** Two chords back and forth, which is what a change is practiced with. */
export const WARM_UP = "em-am";

/** Patterns of downstrokes, one on each beat. */
const FOUR = "S03";
const THREE = "S04";

/** Each in the marks that demoSheetOf reads. */
const SONGS: readonly { id: string; title: string; pattern: string; bpm: number; text: string }[] = [
  {
    id: WARM_UP,
    title: "Em and Am, back and forth",
    pattern: FOUR,
    bpm: 60,
    text: `
[Em][Am][Em][Am]
[Em][Am][Em][Am]`,
  },
  {
    // Percy Montrose, in College Songs, edited by Henry Randall Waite, 1887.
    id: "clementine",
    title: "Clementine",
    pattern: THREE,
    bpm: 80,
    text: `
{comment: Verse 1}
In a [G]cavern, in a [G]canyon, exca[G]vating for a [D]mine,
Dwelt a [D]miner, forty-[G]niner, and his [D]daughter, Clemen[G]tine.
{comment: Chorus}
Oh my [G]darling, oh my [G]darling, oh my [G]darling Clemen[D]tine,
You are [D]lost and gone for[G]ever, dreadful [D]sorry, Clemen[G]tine.
{comment: Verse 2}
Light she [G]was, and like a [G]fairy, and her [G]shoes were number [D]nine,
Herring [D]boxes, without [G]topses, sandals [D]were for Clemen[G]tine.
{comment: Chorus}
Oh my [G]darling, oh my [G]darling, oh my [G]darling Clemen[D]tine,
You are [D]lost and gone for[G]ever, dreadful [D]sorry, Clemen[G]tine.`,
  },
  {
    // Traditional, in The American Songbag by Carl Sandburg, 1927.
    id: "down-in-the-valley",
    title: "Down in the Valley",
    pattern: THREE,
    bpm: 80,
    text: `
{comment: Verse 1}
[G]Down in the [G]valley,[G] the [G]valley so [D]low,[D]
[D]Hang your head [D]over,[D] [D]hear the wind [G]blow.[G]
{comment: Verse 2}
[G]Hear the wind [G]blow, [G]dear, [G]hear the wind [D]blow,[D]
[D]Hang your head [D]over,[D] [D]hear the wind [G]blow.[G]
{comment: Verse 3}
[G]Writing this [G]letter,[G] con[G]taining three [D]lines,[D]
[D]Answer my [D]question:[D] [D]will you be [G]mine?[G]
{comment: Verse 4}
[G]Roses love [G]sunshine,[G] [G]violets love [D]dew,[D]
[D]Angels in [D]heaven[D] [D]know I love [G]you.[G]`,
  },
  {
    // Stephen Foster, 1848: the first verse and the chorus. The verse that follows them in print has a slur, and is left out.
    id: "oh-susanna",
    title: "Oh! Susanna",
    pattern: FOUR,
    bpm: 80,
    text: `
{comment: Verse}
I [G]came from Ala[G]bama with my [G]banjo on my [D]knee,
I'm [G]going to Loui[G]siana, my [D]true love for to [G]see.
It [G]rained all night the [G]day I left, the [G]weather it was [D]dry,
The [G]sun so hot I [G]froze to death, Su[D]sanna, don't you [G]cry.
{comment: Chorus}
[C]Oh! Su[C]sanna, oh, [G]don't you cry for [D]me,
I've [G]come from Ala[G]bama with my [D]banjo on my [G]knee.`,
  },
  {
    // A spiritual, author unknown, in Spirituals Triumphant, Old and New, edited by Edward Boatner, 1927.
    id: "saints",
    title: "When the Saints Go Marching In",
    pattern: FOUR,
    bpm: 80,
    text: `
{comment: Verse 1}
Oh, when the [G]saints [G]go marching [G]in,[G]
Oh, when the [G]saints go [G]marching [D]in,[D]
Oh, Lord, I [G]want to [G]be in that [C]number,[C]
When the [G]saints go [D]marching [G]in.[G]
{comment: Verse 2}
Oh, when the [G]sun [G]refuse to [G]shine,[G]
Oh, when the [G]sun re[G]fuse to [D]shine,[D]
Oh, Lord, I [G]want to [G]be in that [C]number,[C]
When the [G]saints go [D]marching [G]in.[G]`,
  },
  {
    // John Newton, in Olney Hymns, 1779.
    id: "amazing-grace",
    title: "Amazing Grace",
    pattern: THREE,
    bpm: 80,
    text: `
{comment: Verse 1}
A[G]mazing [G]grace! how [C]sweet the [G]sound
That [G]saved a [Em]wretch like [D]me![D]
I [G]once was [G]lost, but [C]now am [G]found,
Was [Em]blind, but [D]now I [G]see.[G]
{comment: Verse 2}
'Twas [G]grace that [G]taught my [C]heart to [G]fear,
And [G]grace my [Em]fears re[D]lieved;[D]
How [G]precious [G]did that [C]grace ap[G]pear
The [Em]hour I [D]first be[G]lieved![G]
{comment: Verse 3}
Through [G]many [G]dangers, [C]toils, and [G]snares,
I [G]have al[Em]ready [D]come;[D]
'Tis [G]grace has [G]brought me [C]safe thus [G]far,
And [Em]grace will [D]lead me [G]home.[G]`,
  },
  {
    // Traditional, in Traditional Tunes by Frank Kidson, 1891, with the second line as in The Nursery Rhymes of England, 1842.
    id: "scarborough-fair",
    title: "Scarborough Fair",
    pattern: THREE,
    bpm: 80,
    text: `
{comment: Verse 1}
Oh, [Am]where are you [Am]going? To [G]Scarborough [Am]Fair,[Am]
[C]Parsley, [Am]sage, rose[D]mary, and [Am]thyme;[Am]
Re[Am]member [C]me to a [C]lass who lives [G]there,[G]
For [Am]once she [G]was a [G]true love of [Am]mine.[Am]
{comment: Verse 2}
And [Am]tell her to [Am]make me a [G]cambric [Am]shirt,[Am]
[C]Parsley, [Am]sage, rose[D]mary, and [Am]thyme;[Am]
With[Am]out any [C]seam or [C]needle[G]work,[G]
And [Am]then she shall [G]be a [G]true love of [Am]mine.[Am]
{comment: Verse 3}
And [Am]tell her to [Am]wash it in [G]yonder dry [Am]well,[Am]
[C]Parsley, [Am]sage, rose[D]mary, and [Am]thyme;[Am]
Where no [Am]water [C]sprung, nor a [C]drop of rain [G]fell,[G]
And [Am]then she shall [G]be a [G]true love of [Am]mine.[Am]`,
  },
];

export const FIRST_SONGS: readonly (SheetSong & { opening: SongOpening })[] = SONGS.map(({ id, title, pattern, bpm, text }) => ({
  id,
  title,
  artist: null,
  sheet: { ...demoSheetOf(text).sheet, title },
  timing: null,
  opening: { pattern, bpm },
}));

/** What the list of them says: each with its chords, once each, in the order they come. */
export const firstSongs: readonly { id: string; title: string; chords: readonly string[] }[] = FIRST_SONGS.map(({ id, title, sheet }) => ({
  id,
  title,
  chords: [...new Set(sheet.sections.flatMap((s) => s.lines.flatMap((l) => l.chords.map((c) => c.name))))],
}));
