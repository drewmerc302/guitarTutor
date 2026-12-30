import { memo, useEffect, useId, useLayoutEffect, type ReactNode } from "react";
import { FieldButton, Tick } from "../../design";
import { StrumArrows, usePopup } from "../../parts";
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
 * The strumming pattern: a field with its name and its strums as arrows, which opens all of them over the page. A press
 * on one picks it and closes the list; the arrow keys move through them and leave it open; Escape or a press outside closes.
 * It opens beside the rail or, in a row under the page (`row`), over that row.
 */
export function StrumField({ row = false }: { readonly row?: boolean }): ReactNode {
  const id = useId();
  const pattern = usePractice((s) => s.strumming.patterns.find((p) => p.id === s.strumming.patternId));
  const { open, setOpen, box, field, pop, close } = usePopup((shown) => shown.querySelector<HTMLElement>("input:checked")?.focus());
  useLayoutEffect(() => {
    const list = pop.current;
    if (!open || list === null) return undefined;
    // In the top layer: the rail scrolls by itself, and would cut it off.
    list.showPopover();
    const place = (): void => {
      const from = (row ? field.current?.closest("[data-part=transport]") : field.current?.closest(".op-rail"))?.getBoundingClientRect();
      const beside = !row && from !== undefined && window.innerWidth >= NARROW;
      const left = beside ? from.right + GAP : GAP;
      list.style.setProperty("--practice-strum-left", `${String(left)}px`);
      list.style.left = `${String(left)}px`;
      list.style.bottom = `${String(row && from !== undefined ? window.innerHeight - from.top + GAP : GAP)}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      list.hidePopover();
    };
  }, [open, row, field, pop]);
  // The one that is chosen is in sight where the list is taller than its room.
  useEffect(() => {
    if (open) pop.current?.querySelector("input:checked")?.closest("label")?.scrollIntoView({ block: "nearest" });
  }, [open, pop]);
  const name = pattern?.name ?? "Choose";
  return (
    <div ref={box} className={row ? "song-field" : "op-field practice-strum"} data-part="strum-field">
      {row ? null : (
        <span className="op-header" aria-hidden="true">
          Strum
        </span>
      )}
      <FieldButton
        ref={field}
        caption={row ? "Strum" : undefined}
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
      <div ref={pop} id={id} className="practice-strum-pop" role="group" aria-label="Strumming patterns" popover="manual">
        {open ? <StrumList onPick={close} /> : null}
      </div>
    </div>
  );
}
