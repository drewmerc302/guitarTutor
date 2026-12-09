import { describe, expect, expectTypeOf, it } from "vitest";
import type {
  ActiveMarker,
  Bend,
  ChordQualityId,
  ColorBy,
  FretboardFrame,
  FretEvent,
  FretEventId,
  ImportReport,
  LabelMode,
  Lens,
  NoteName,
  Result,
  ScaleId,
  Timeline,
  TransportAction,
} from "@gt/contracts";

// Exhaustive records: the type checker rejects a missing or an extra key, and
// the runtime length check pins the count.
const chordQualities: Record<ChordQualityId, true> = {
  maj: true,
  m: true,
  dim: true,
  aug: true,
  sus2: true,
  sus4: true,
  "5": true,
  "6": true,
  m6: true,
  "6/9": true,
  "7": true,
  maj7: true,
  m7: true,
  m7b5: true,
  dim7: true,
  mMaj7: true,
  "9": true,
  maj9: true,
  m9: true,
  "11": true,
  m11: true,
  "13": true,
  add9: true,
  madd9: true,
  "7sus4": true,
  "7b9": true,
  "7#9": true,
  "7#11": true,
  "7b13": true,
  "7alt": true,
};

const scaleIds: Record<ScaleId, true> = {
  ionian: true,
  dorian: true,
  phrygian: true,
  lydian: true,
  mixolydian: true,
  aeolian: true,
  locrian: true,
  "melodic-minor": true,
  "dorian-b2": true,
  "lydian-augmented": true,
  "lydian-dominant": true,
  "mixolydian-b6": true,
  "locrian-natural-2": true,
  altered: true,
  "harmonic-minor": true,
  "locrian-natural-6": true,
  "ionian-augmented": true,
  "dorian-sharp-4": true,
  "phrygian-dominant": true,
  "lydian-sharp-2": true,
  ultralocrian: true,
  "harmonic-major": true,
  "dorian-b5": true,
  "phrygian-b4": true,
  "lydian-b3": true,
  "mixolydian-b2": true,
  "lydian-augmented-sharp-2": true,
  "locrian-bb7": true,
  "major-pentatonic": true,
  "minor-pentatonic": true,
  "major-blues": true,
  "minor-blues": true,
  "whole-tone": true,
  "diminished-half-whole": true,
  "diminished-whole-half": true,
  augmented: true,
  "double-harmonic": true,
  "hungarian-minor": true,
  hirajoshi: true,
  "in-sen": true,
  "bebop-dominant": true,
};

type Via = "pick" | "hammer" | "pull" | "slide" | "tap" | "tie";

describe("theory identifiers", () => {
  it("ChordQualityId has exactly the 30 qualities", () => {
    expect(Object.keys(chordQualities)).toHaveLength(30);
    expectTypeOf<"M">().not.toExtend<ChordQualityId>();
    expectTypeOf<"min">().not.toExtend<ChordQualityId>();
    expectTypeOf<"ø">().not.toExtend<ChordQualityId>();
  });

  it("ScaleId has exactly the 41 catalogue ids", () => {
    expect(Object.keys(scaleIds)).toHaveLength(41);
  });

  it("NoteName is a spelled note, not a string", () => {
    expectTypeOf<string>().not.toExtend<NoteName>();
    expectTypeOf<NoteName["letter"]>().toEqualTypeOf<"A" | "B" | "C" | "D" | "E" | "F" | "G">();
    expectTypeOf<NoteName["accidental"]>().toEqualTypeOf<-2 | -1 | 0 | 1 | 2>();
  });
});

describe("Result", () => {
  it("narrows on ok", () => {
    const narrow = (r: Result<number, "too-many-tones" | "no-candidates">): void => {
      if (r.ok) {
        expectTypeOf(r.value).toEqualTypeOf<number>();
      } else {
        expectTypeOf(r.reason).toEqualTypeOf<"too-many-tones" | "no-candidates">();
        expectTypeOf(r.message).toEqualTypeOf<string | undefined>();
      }
    };
    expectTypeOf(narrow).toBeFunction();
  });
});

describe("score", () => {
  it("Bend.kind lists the eight kinds", () => {
    expectTypeOf<Bend["kind"]>().toEqualTypeOf<
      | "bend"
      | "release"
      | "bendRelease"
      | "hold"
      | "prebend"
      | "prebendBend"
      | "prebendRelease"
      | "custom"
    >();
    expectTypeOf<Bend["points"][number]>().toEqualTypeOf<{ at: number; semitones: number }>();
  });
});

describe("import", () => {
  it("ImportReport.format lists the formats", () => {
    expectTypeOf<ImportReport["format"]>().toEqualTypeOf<
      "gp3" | "gp4" | "gp5" | "gpx" | "gp" | "musicxml" | "alphatex" | "pdf"
    >();
  });
});

describe("timeline", () => {
  it("FretEvent has the specified fields", () => {
    expectTypeOf<keyof FretEvent>().toEqualTypeOf<
      | "id"
      | "tick"
      | "duration"
      | "string"
      | "fret"
      | "midi"
      | "finger"
      | "fingerSource"
      | "fingerConfidence"
      | "via"
      | "pitch"
      | "vibrato"
      | "slide"
      | "flags"
      | "strum"
      | "src"
    >();
    expectTypeOf<FretEvent["via"]>().toEqualTypeOf<Via>();
    expectTypeOf<FretEvent["id"]>().toEqualTypeOf<FretEventId>();
    expectTypeOf<"3840/2">().toExtend<FretEventId>();
    expectTypeOf<FretEvent["finger"]>().toEqualTypeOf<0 | 1 | 2 | 3 | 4 | undefined>();
    expectTypeOf<FretEvent["fingerSource"]>().toEqualTypeOf<"file" | "inferred" | undefined>();
    expectTypeOf<keyof FretEvent["flags"]>().toEqualTypeOf<
      "palmMute" | "letRing" | "dead" | "ghost" | "staccato" | "harmonic" | "accent"
    >();
  });

  it("Timeline.ppq is the literal 960", () => {
    expectTypeOf<Timeline["ppq"]>().toEqualTypeOf<960>();
  });
});

describe("transport", () => {
  it("TransportAction covers the seven actions", () => {
    expectTypeOf<TransportAction["type"]>().toEqualTypeOf<
      "play" | "pause" | "seek" | "step" | "setSpeed" | "setLoop" | "tick"
    >();
    expectTypeOf<Extract<TransportAction, { type: "tick" }>["audioTime"]>().toEqualTypeOf<number>();
  });
});

describe("lens", () => {
  it("labels and colorBy are closed unions", () => {
    expectTypeOf<Lens["labels"]>().toEqualTypeOf<LabelMode>();
    expectTypeOf<LabelMode>().toEqualTypeOf<"degree" | "note" | "finger" | "none">();
    expectTypeOf<Lens["colorBy"]>().toEqualTypeOf<ColorBy>();
    expectTypeOf<ColorBy>().toEqualTypeOf<"role" | "finger" | "inversion" | "shape">();
  });

  it("overlay nests at most one level", () => {
    type Overlay = NonNullable<Lens["overlay"]>;
    expectTypeOf<Overlay>().not.toHaveProperty("overlay");
  });
});

describe("frame", () => {
  it("FretboardFrame has the specified fields", () => {
    expectTypeOf<keyof FretboardFrame>().toEqualTypeOf<
      | "tick"
      | "seconds"
      | "segment"
      | "title"
      | "context"
      | "visiting"
      | "active"
      | "upcoming"
      | "bar"
      | "camera"
    >();
    expectTypeOf<FretboardFrame["camera"]>().toEqualTypeOf<{ loFret: number; hiFret: number }>();
  });

  it("ActiveMarker.bend.amount and via are closed unions", () => {
    type ActiveBend = NonNullable<ActiveMarker["bend"]>;
    expectTypeOf<ActiveBend["amount"]>().toEqualTypeOf<
      "1/4" | "1/2" | "full" | "1 1/2" | "2" | "other"
    >();
    expectTypeOf<ActiveBend["phase"]>().toEqualTypeOf<"pre" | "rising" | "held" | "falling">();
    expectTypeOf<ActiveMarker["via"]>().toEqualTypeOf<Via>();
    expectTypeOf<ActiveMarker["flags"]>().toEqualTypeOf<FretEvent["flags"]>();
  });
});
