import { useLayoutEffect, useMemo, type ReactNode } from "react";
import { Choice } from "../../../design";
import { ChordDiagram } from "../../../parts";
import { BAR_CHORDS, lessonBox, lessonChord, lessonShape, OPEN_CHORDS, useCommands, useExplore, usePractice, type FirstChord } from "../../../session";
import { LessonTransport } from "../LessonTransport";
import { PatternGrid } from "../PatternGrid";
import { BASICS_NAMES } from "../words";
import { Lesson, LessonFingers, LessonNeck, LessonTitle } from "./Lesson";

const STRUMS = [
  { value: "S03", label: "Down on each beat" },
  { value: "S08", label: "Down, down-up" },
];

const GROUPS: readonly { name: string; chords: readonly FirstChord[] }[] = [
  { name: "Start with these eight, easiest first", chords: OPEN_CHORDS },
  { name: "Then F, and the full bar", chords: BAR_CHORDS },
];

/** "Em" as it is said, and which of the two shapes of F it is. */
function chordName({ label, chord }: FirstChord): string {
  const minor = chord.endsWith("m");
  const which = label === chord ? "" : label.endsWith("easy") ? ", the easy one" : ", the full bar";
  return `${minor ? chord.slice(0, -1) : chord} ${minor ? "minor" : "major"}${which}`;
}

/** Which strings are strummed, and where the first finger lies flat. */
function hint({ frets, fingers }: FirstChord): string {
  const left = [...frets].filter((c) => c === "x").length;
  const flat = [...fingers].filter((c) => c === "1").length > 1;
  const strings = left === 0 ? "Strum all six strings." : left === 1 ? "Leave the thickest string alone: it has an \u00d7 in the box below." : "Leave the two thickest strings alone: they have an \u00d7 in the box below.";
  return flat ? `Lay your index finger flat across the strings of its fret. ${strings}` : strings;
}

/** One big neck with one chord on it, and under it every chord there is to learn as a box: a press puts that one on the neck and sounds it. */
export function FirstChords(): ReactNode {
  const { state } = useExplore();
  const { explore, practice } = useCommands();
  const patternId = usePractice((s) => s.strumming.patternId);
  const { choice, voicingIndex } = state;
  const all = [...OPEN_CHORDS, ...BAR_CHORDS];
  const on = choice.type !== "chord" ? undefined : all.find((c) => {
    const { root, quality } = lessonChord(c);
    return choice.quality === quality && choice.root?.letter === root.letter && choice.root.accidental === root.accidental && lessonShape(c) === voicingIndex;
  });
  const pick = (chord: FirstChord): void => {
    explore.setLens({ type: "chord", ...lessonChord(chord) });
    explore.pickVoicing(lessonShape(chord));
  };
  useLayoutEffect(() => {
    practice.openTopic("chords");
    if (on === undefined) {
      const [first] = OPEN_CHORDS;
      if (first !== undefined) explore.setLens({ type: "chord", ...lessonChord(first) });
    }
    if (!STRUMS.some((s) => s.value === patternId)) practice.setPattern("S03");
    // Once, as the page opens.
  }, []);
  return (
    <Lesson
      name={BASICS_NAMES["first-chords"]}
      rail={
        <>
          <LessonTransport />
          <Choice legend="Strum" chips options={STRUMS} value={patternId} onChange={practice.setPattern} />
        </>
      }
    >
      <LessonTitle name={on === undefined ? "" : chordName(on)} line={on === undefined ? "" : hint(on)} />
      <LessonNeck steady />
      <LessonFingers ring="The note the chord is named after" />
      <PatternGrid low short />
      <div className="basics-chords" data-part="chord-boxes">
        {GROUPS.map(({ name, chords }) => (
          <section key={name}>
            <h3>{name}</h3>
            <ul>
              {chords.map((c) => (
                <li key={c.label}>
                  <Box chord={c} on={c === on} onPress={() => pick(c)} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Lesson>
  );
}

function Box({ chord, on, onPress }: { readonly chord: FirstChord; readonly on: boolean; readonly onPress: () => void }): ReactNode {
  const box = useMemo(() => lessonBox(chord), [chord]);
  return (
    <button type="button" className="explore-shape basics-chord" data-control="command" aria-pressed={on} onClick={onPress}>
      <span className="basics-chord-name">{chord.label}</span>
      {box === null ? null : <ChordDiagram vm={box} bare nameBeside />}
    </button>
  );
}

