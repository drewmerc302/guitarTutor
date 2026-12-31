import { memo, useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { FieldButton, Tick } from "../../design";
import { StrumArrows, usePopup, type Popup } from "../../parts";
import { useCommands, usePractice, type PracticeState } from "../../session";

type Patterns = PracticeState["strumming"]["patterns"];

/** What the patterns of a level are about. */
const ABOUT: Readonly<Record<number, string>> = {
  1: "all down",
  2: "first ups",
  3: "ups with gaps",
  4: "light and muted",
  5: "bass and short",
  6: "swing and triplets",
  7: "six-eight",
  8: "sixteenths",
  9: "off the beat",
};
/** The levels that share a column, so that all the patterns are in sight at once on a wide window. */
const COLUMNS: readonly (readonly number[])[] = [[1, 2], [3, 4], [5, 6], [7, 8, 9]];

interface ListProps {
  /** A row was pressed; not for the arrow keys, which move through the list. */
  readonly onPick?: (() => void) | undefined;
}

/** Between the open list and what it stands beside, and the sides of the window. */
const GAP = 8;
/** A window this narrow has no room beside the rail. */
const NARROW = 900;

/**
 * Every pattern, easiest first, under the name of its level: one radio each, so the arrow keys move through them, and
 * each one row with its strums as arrows. Memoised: the sounding slot does not touch it.
 */
const PatternList = memo(function PatternList({ patterns, patternId, onPick }: ListProps & { readonly patterns: Patterns; readonly patternId: string }): ReactNode {
  const { practice } = useCommands();
  const group = useId();
  return (
    // A list of choices, not a row: each says whether it can be played, and the levels head their patterns, which a list box could not (UX-01a rule 4, the one list kept).
    <fieldset className="practice-patterns" data-part="patterns" data-list="" aria-label="Strum">
      {COLUMNS.map((levels) => (
        <div key={levels[0]}>
          {levels.map((level) => (
            <div key={level} className="practice-pattern-level-group" role="group" aria-labelledby={`${group}-level-${String(level)}`}>
              <p className="practice-pattern-level" id={`${group}-level-${String(level)}`}>
                <span>{`Level ${String(level)}`}</span> <span className="practice-pattern-about">{ABOUT[level]}</span>
              </p>
              {patterns
                .filter((p) => p.level === level)
                .map((p) => (
                  <label key={p.id} className="practice-pattern" data-control="choice" data-row="">
                    <input type="radio" name={group} checked={p.id === patternId} onChange={() => practice.setPattern(p.id)} onClick={(e) => (e.detail === 0 ? undefined : onPick?.())} />
                    <span className="practice-pattern-row">
                      <Tick />
                      <span className="practice-pattern-words">
                        <span className="practice-pattern-name">{p.name}</span>
                        {p.done ? <span className="practice-pattern-done">can play this</span> : null}
                      </span>
                      {p.meter === "4/4" ? null : <span className="practice-pattern-meter">{p.meter}</span>}
                      <StrumArrows slots={p.slots} slotsPerBeat={p.slotsPerBeat} />
                    </span>
                  </label>
                ))}
            </div>
          ))}
        </div>
      ))}
    </fieldset>
  );
});

/** The patterns to choose from, on the page that is shown. */
export function StrumList({ onPick }: ListProps): ReactNode {
  const { patterns, patternId } = usePractice((s) => s.strumming);
  return <PatternList patterns={patterns} patternId={patternId} onPick={onPick} />;
}

/**
 * The pop-up with all the patterns: a press on one picks it and closes the list; the arrow keys move through them and
 * leave it open; Escape or a press outside closes. `place` puts the open list where it belongs, again at each new size of the window.
 */
function usePatternList(place: (list: HTMLElement, field: HTMLElement) => void): Popup & { readonly id: string; readonly list: ReactNode } {
  const id = useId();
  const popup = usePopup((shown) => shown.querySelector<HTMLElement>("input:checked")?.focus());
  const { open, field, pop, close } = popup;
  const placed = useRef(place);
  placed.current = place;
  useLayoutEffect(() => {
    const list = pop.current;
    if (!open || list === null) return undefined;
    // In the top layer: the rail scrolls by itself, and would cut it off.
    list.showPopover();
    const again = (): void => {
      if (field.current !== null) placed.current(list, field.current);
    };
    again();
    window.addEventListener("resize", again);
    return () => {
      window.removeEventListener("resize", again);
      list.hidePopover();
    };
  }, [open, field, pop]);
  // The one that is chosen is in sight where the list is taller than its room.
  useEffect(() => {
    if (open) pop.current?.querySelector("input:checked")?.closest("label")?.scrollIntoView({ block: "nearest" });
  }, [open, pop]);
  const list = (
    <div ref={pop} id={id} className="practice-strum-pop" role="group" aria-label="Strumming patterns" popover="manual">
      {open ? <StrumList onPick={close} /> : null}
    </div>
  );
  return { ...popup, id, list };
}

const usePattern = (): Patterns[number] | undefined => usePractice((s) => s.strumming.patterns.find((p) => p.id === s.strumming.patternId));

/** The strumming pattern in the rail: a field with its name and its strums as arrows, which opens all of them beside the rail. */
export function StrumField(): ReactNode {
  const pattern = usePattern();
  const { open, setOpen, box, field, id, list } = usePatternList((shown, from) => {
    const rail = from.closest(".op-rail")?.getBoundingClientRect();
    const left = rail !== undefined && window.innerWidth >= NARROW ? rail.right + GAP : GAP;
    shown.style.setProperty("--practice-strum-left", `${String(left)}px`);
    shown.style.left = `${String(left)}px`;
    shown.style.bottom = `${String(GAP)}px`;
  });
  const name = pattern?.name ?? "Choose";
  return (
    <div ref={box} className="op-field practice-strum" data-part="strum-field">
      <span className="op-header" aria-hidden="true">
        Strum
      </span>
      <FieldButton
        ref={field}
        value={
          <span className="practice-strum-value">
            <span>{name}</span>
            {pattern === undefined ? null : <StrumArrows slots={pattern.slots} slotsPerBeat={pattern.slotsPerBeat} />}
          </span>
        }
        aria-label={`Strum: ${name}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      />
      {list}
    </div>
  );
}

/**
 * The strumming pattern of a song, large (`children`), with its name over it: the whole box is the button that opens all
 * the patterns. They open right under it, so that it shows the one picked; where the window is too low for that, over it.
 */
export function StrumBox({ children }: { readonly children: ReactNode }): ReactNode {
  const name = usePattern()?.name ?? "Choose";
  const { open, setOpen, box, field, id, list } = usePatternList((shown, from) => {
    const at = from.getBoundingClientRect();
    shown.style.left = `${String(Math.max(GAP, at.right - shown.offsetWidth))}px`;
    shown.style.top = `${String(Math.max(GAP, Math.min(at.bottom + GAP, window.innerHeight - GAP - shown.offsetHeight)))}px`;
  });
  return (
    <div ref={box} className="practice-strum-box" data-part="strum-field">
      {children}
      {/* Over the arrows, which stay beside it for a screen reader: inside a button they would not be read. */}
      <FieldButton ref={field} caption="Strum" value={name} aria-label={`Strum: ${name}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} />
      {list}
    </div>
  );
}
