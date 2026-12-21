import { useEffect, useRef, useState, type ReactNode } from "react";
import { useExplore, type LensChoice, type LensType } from "../../session";
import { Band } from "./Band";
import { DetailStrip } from "./DetailStrip";
import { ExploreNeck } from "./ExploreNeck";
import { LensRail } from "./LensRail";
import "./explore.css";

/** What a confirmation was for, so that it goes when the lens changes. */
interface Said {
  text: string;
  title: string;
}

/**
 * Explore: look at a scale, chord, arpeggio, triads or a set of intervals on the
 * neck, hear it, keep it, or practise it. The key, tuning and capo are set in the
 * context bar; the neck here is a keyboard grid (04 section 8).
 */
export function ExploreScreen(): ReactNode {
  const { state, commands } = useExplore();
  // Each kind of lens comes back as it was left.
  const left = useRef<Partial<Record<LensType, LensChoice>>>({});
  useEffect(() => {
    left.current[state.type] = state.choice;
  }, [state.type, state.choice]);
  const [said, setSaid] = useState<Said | null>(null);
  const [link, setLink] = useState<Said | null>(null);

  const first = (type: LensType): LensChoice => {
    switch (type) {
      case "scale": {
        const scale = state.picker.scales[0];
        return scale === undefined ? { type: "scale", scale: "minor-pentatonic" } : { type: "scale", scale: scale.id };
      }
      case "intervals":
        return { type, degrees: ["1", "3", "5"] };
      default:
        return { type, quality: "maj" };
    }
  };

  const save = (): void => {
    const title = state.title;
    if (commands.saveLens().ok) setSaid({ text: "Saved", title });
  };
  const copy = (): void => {
    const title = state.title;
    void commands.copyLink().then((r) => {
      if (r.ok) {
        setSaid({ text: "Link copied", title });
        setLink(null);
      } else if (r.link !== undefined) setLink({ text: r.link, title });
    });
  };

  return (
    <div className="explore">
      <h1 className="explore-h1">Explore</h1>
      <LensRail state={state} commands={commands} onType={(type) => commands.setLens(left.current[type] ?? first(type))} />
      <ExploreNeck state={state} commands={commands} />
      <div className="explore-band">
        <Band state={state} commands={commands} />
        <DetailStrip
          state={state}
          commands={commands}
          status={said !== null && said.title === state.title ? said.text : ""}
          link={link !== null && link.title === state.title ? link.text : null}
          onSave={save}
          onCopy={copy}
        />
      </div>
    </div>
  );
}
