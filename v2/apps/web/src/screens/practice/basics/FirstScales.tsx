import { useLayoutEffect, useState, type ReactNode } from "react";
import { Choice } from "../../../design";
import { useCommands, useExplore, useShell, type AllCommands } from "../../../session";
import { DrillTab } from "../ExerciseNeck";
import { LessonTransport } from "../LessonTransport";
import { BASICS_NAMES } from "../words";
import { Lesson, LessonFingers, LessonNeck, LessonTitle } from "./Lesson";

const SCALES = [
  { value: "minor-pentatonic", mode: "aeolian", label: "Pentatonic", title: "A minor pentatonic", line: "Five notes, one finger for each fret. Most rock and blues solos live here." },
  { value: "ionian", mode: "ionian", label: "Major", title: "A major", line: "Seven notes: do, re, mi. The bright one, that most melodies come from." },
  { value: "aeolian", mode: "aeolian", label: "Minor", title: "A minor", line: "Seven notes with a darker sound. Try it over an A minor chord." },
] as const;
type FirstScale = (typeof SCALES)[number]["value"];

/** Windows lower than this have the tab trimmed to what its notes need. */
const LOW_WINDOW = 740;

/** Puts one of the three on the neck. */
export function showScale(explore: AllCommands["explore"], scale: FirstScale): void {
  explore.setKey({ letter: "A", accidental: 0 }, scale === "ionian" ? "ionian" : "aeolian");
  explore.setLens({ type: "scale", scale });
}

/** Three scales at one place on the neck, each with its tab. */
export function FirstScales(): ReactNode {
  const { state } = useExplore();
  const { explore, practice } = useCommands();
  const [across, setAcross] = useState(916);
  const height = useShell((s) => s.window.height);
  const { choice } = state;
  const on = choice.type === "scale" ? SCALES.find((s) => s.value === choice.scale) : undefined;
  useLayoutEffect(() => {
    practice.openTopic("scales");
    if (on === undefined) showScale(explore, "minor-pentatonic");
    // Once, as the page opens.
  }, []);
  return (
    <Lesson
      name={BASICS_NAMES["first-scales"]}
      rail={
        <>
          <LessonTransport />
          <Choice<FirstScale> legend="Scale" chips options={SCALES} value={on?.value ?? "minor-pentatonic"} onChange={(scale) => showScale(explore, scale)} />
        </>
      }
    >
      <LessonTitle name={on?.title ?? ""} line={on?.line ?? ""} />
      <LessonNeck onAcross={setAcross} />
      <LessonFingers ring="A, the note to start and end on" />
      <DrillTab across={across} trimmed={height < LOW_WINDOW} />
      <p className="basics-how">Play it up from the thick string and back down, one note on each click. When it is clean five times in a row, press +5.</p>
    </Lesson>
  );
}

