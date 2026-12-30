import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../../design";
import { TOUR_STEPS, tour, useCommands, usePlay, useTour } from "../../session";

interface Step {
  name: string;
  /** What to do, and what it is good for. */
  line: string;
  /** The control it is about; without one the card stands in the middle. */
  at?: string;
}

const STEPS: readonly Step[] = [
  { name: "Play along", line: "The tab slides past the yellow line. On the neck, every note lights up at its fret, with the finger to use. Press Play and watch a few bars.", at: "[data-part=\u0027play\u0027]" },
  { name: "Jump to the solo", line: "Each box is a bar, and the parts have names. Press Solo on the map, then watch bar 4: the string on the neck bends as far as yours should.", at: ".play-map-wrap" },
  { name: "Slow it down", line: "Too fast? Take the speed down while it plays. The notes stay in tune.", at: ".play-speed" },
  { name: "Loop the hard bars", line: "Press Loop and choose the first and last bar, 3 to 6 for one. They repeat until you clear the loop.", at: "[data-part=\u0027loop-field\u0027]" },
  { name: "Now a song of yours", line: "Add a Guitar Pro file or a PDF tab and it plays like this one. Bookmarks keeps a bar under a name, so you can jump back to it from your songs months later.", at: "[data-part=\u0027bookmark\u0027]" },
];

interface Place {
  /** The control, where it is in the window. */
  spot: { left: number; top: number; width: number; height: number } | null;
  left: number;
  top: number;
}

const EDGE = 12;
const AIR = 8;

/** Puts the card over its control, or under it where there is more room, inside the window. */
function placeOf(card: HTMLElement, selector: string | undefined): Place {
  const box = card.getBoundingClientRect();
  const [wide, high] = [document.documentElement.clientWidth, window.innerHeight];
  const within = (x: number, most: number): number => Math.max(EDGE, Math.min(x, most - EDGE));
  const el = selector === undefined ? undefined : [...document.querySelectorAll<HTMLElement>(`.play ${selector}`)].find((e) => e.checkVisibility());
  const at = el?.getBoundingClientRect();
  if (at === undefined || at.bottom < 0 || at.top > high) return { spot: null, left: within((wide - box.width) / 2, wide - box.width), top: within((high - box.height) / 2, high - box.height) };
  const over = at.top - box.height - 2 * AIR;
  return {
    spot: { left: at.left - AIR, top: at.top - AIR, width: at.width + 2 * AIR, height: at.height + 2 * AIR },
    left: within(at.left - AIR, wide - box.width),
    top: within(over >= EDGE ? over : at.bottom + 2 * AIR, high - box.height),
  };
}

const same = (a: Place | null, b: Place): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The card of the tour (session/tour.ts): what to try, beside the control it is about, which has a yellow frame. It
 * takes nothing away: every control works while it shows. The rest of the page is dimmed only while nothing plays.
 */
export function Tour(): ReactNode {
  const step = useTour();
  return step === null ? null : <TourCard step={step} />;
}

function TourCard({ step }: { readonly step: number }): ReactNode {
  const playing = usePlay((s) => s.transport?.playing ?? false);
  const { shell } = useCommands();
  const card = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const { name, line, at } = STEPS[step] ?? { name: "", line: "" };
  const last = step === TOUR_STEPS - 1;
  useLayoutEffect(() => {
    // The controls move with the window and as the song is drawn: they are looked at as long as the card shows.
    const look = (): void => {
      if (card.current !== null) {
        const next = placeOf(card.current, at);
        setPlace((now) => (same(now, next) ? now : next));
      }
    };
    look();
    const timer = window.setInterval(look, 200);
    window.addEventListener("resize", look);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("resize", look);
    };
  }, [at]);
  return (
    <>
      {place?.spot == null ? null : <div className="tour-spot" data-dim={playing ? undefined : ""} style={place.spot} aria-hidden="true" />}
      <div ref={card} className="tour-card" data-part="tour" role="group" aria-label="Tour of the player" style={place === null ? { visibility: "hidden" } : { left: place.left, top: place.top }}>
        <div role="status">
          <p className="tour-count">{`Step ${String(step + 1)} of ${String(TOUR_STEPS)}`}</p>
          <h2>{name}</h2>
          <p>{line}</p>
        </div>
        <div className="tour-buttons">
          {step === 0 ? null : <Button onClick={() => tour.show(step - 1)}>Back</Button>}
          {last ? (
            <>
              <Button onClick={() => shell.openScreen("library")}>Add a song</Button>
              <Button onClick={() => tour.show(null)}>Done</Button>
            </>
          ) : (
            <>
              <Button data-part="tour-next" onClick={() => tour.show(step + 1)}>
                Next
              </Button>
              <Button onClick={() => tour.show(null)}>End the tour</Button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

