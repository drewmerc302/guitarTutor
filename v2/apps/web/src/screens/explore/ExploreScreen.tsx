import { useEffect, useRef, useState, type ReactNode } from "react";
import { useExplore, useShell, type LensChoice, type LensType } from "../../session";
import { useScale } from "../../design";
import { Band } from "./Band";
import { DetailStrip } from "./DetailStrip";
import { ExploreChart } from "./ExploreChart";
import { ExploreNeck } from "./ExploreNeck";
import { LensRail } from "./LensRail";
import { StatusProvider } from "./Status";
import "./explore.css";

/** What a refused copy gave instead, so that it goes when the lens changes. */
interface Said {
  text: string;
  title: string;
}

/** Pixels of window height from which a desk sets the words and controls round the neck larger. */
const TALL_PX = 1200;

/**
 * Explore: look at a scale, chord, arpeggio, triads or a set of intervals on the
 * neck, hear it, keep it, or practice it. The key, tuning and capo are set in the
 * context bar; the neck here is a keyboard grid (04 section 8).
 */
export function ExploreScreen(): ReactNode {
  const { state, commands } = useExplore();
  const desk = useShell((s) => s.layout === "desk");
  // A desk as tall as a large screen stood upright: the neck keeps its shape, and what is read round it is set larger, for reading from where the guitar is played.
  // At the UI scale S (CX-09) the window is measured in the pixels of S = 1: a window that is tall because it is large has no more height than that, and the scale does what the zoom did.
  const scale = useScale();
  const tall = useShell((s) => s.layout === "desk" && s.window.height / scale >= TALL_PX);
  // A phone, upright or on its side: the neck and its positions first, in the window together; the choice of lens comes after them, for the page to scroll to.
  const upright = useShell((s) => s.layout === "hand-landscape");
  // Each kind of lens comes back as it was left.
  const left = useRef<Partial<Record<LensType, LensChoice>>>({});
  useEffect(() => {
    left.current[state.type] = state.choice;
  }, [state.type, state.choice]);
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

  // Saving and copying are announced by the shell, once; what is left here is the link a browser would not copy.
  const copy = (): void => {
    const title = state.title;
    void commands.copyLink().then((r) => {
      if (r.ok) setLink(null);
      else if (r.link !== undefined) setLink({ text: r.link, title });
    });
  };

  const detail = <DetailStrip state={state} commands={commands} link={link !== null && link.title === state.title ? link.text : null} onCopy={copy} />;

  // The chord lens as a chart: a long page of boxes in place of the neck.
  const charted = state.type === "chord" && state.chordView === "chart";
  // A phone has the rail under the neck; under a chart that is a long way down from the root and the way back to the neck.
  const railFirst = !upright || charted;

  const onType = (type: LensType): void => void commands.setLens(left.current[type] ?? first(type));
  const split = upright && charted;
  // A tablet: the lens and its picker above the neck; the overlay and the labels under the position.
  const narrow = useShell((s) => s.window.width < 900);
  const stand = !desk && !upright && !charted && narrow;
  const rail = <LensRail state={state} commands={commands} onType={onType} {...(split ? { split: "tail" as const } : stand ? { split: "top" as const } : {})} />;

  return (
    <StatusProvider state={state}>
      <div className="explore-host">
        <div className="explore" data-desk={desk ? "" : undefined} data-tall={tall ? "" : undefined} data-upright={upright ? "" : undefined} data-chart={charted ? "" : undefined}>
          <h1 className="explore-h1">Explore</h1>
          {split ? <LensRail state={state} commands={commands} onType={onType} split="head" /> : railFirst ? rail : null}
          {charted ? <ExploreChart state={state} commands={commands} /> : <ExploreNeck state={state} commands={commands} />}
          {charted && (desk || upright) ? null : (
            <div className="explore-band">
              <Band state={state} commands={commands} />
              {desk || upright ? null : detail}
            </div>
          )}
          {stand ? <LensRail state={state} commands={commands} onType={onType} split="bottom" /> : null}
          {upright ? (
            <>
              {railFirst && !split ? null : rail}
              <div className="explore-after">{detail}</div>
            </>
          ) : null}
          {/* On a desk the lens in words stands on the right, under the neck; on a smaller window it is the second half of the band. */}
          {desk ? (
            <aside className="explore-inspector" aria-label="Inspector">
              {detail}
            </aside>
          ) : null}
        </div>
      </div>
    </StatusProvider>
  );
}
