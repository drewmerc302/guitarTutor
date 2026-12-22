import type { ReactNode } from "react";
import { Button, ChoiceButton, Disclosure } from "../../design";
import type { ExploreCommands, ExploreState, TypeList } from "../../session";

/**
 * The twelve roots in one row, C to B (UX-09b). One tap, no sheet: the root of the lens on view is the one marked,
 * and a type chosen before stays when the root changes.
 */
export function RootRow({ state, commands, legend }: { state: ExploreState; commands: ExploreCommands; legend: string }): ReactNode {
  return (
    <fieldset className="explore-roots" data-roots="">
      <legend>{legend}</legend>
      <div className="explore-pick-grid" data-twelve="">
        {state.rootRow.map((r) => (
          <ChoiceButton key={r.label} pressed={r.on} onClick={() => commands.setRoot(r.note)}>
            {r.label}
          </ChoiceButton>
        ))}
      </div>
    </fieldset>
  );
}

/** The label of the type in use, wherever it is listed. */
function labelOf(types: TypeList): string {
  const all = [...types.everyday, ...types.groups.flatMap((g) => g.options)];
  return all.find((o) => o.value === types.value)?.label ?? "";
}

/**
 * The everyday types, one tap each; the one in use stays marked even when it is not an everyday one. Then "All 30 types": for a
 * chord that is the chart of boxes, for the others the rest in a list under plain headings.
 */
export function TypeRows({ state, commands, legend, allNoun }: { state: ExploreState; commands: ExploreCommands; legend: string; allNoun: string }): ReactNode {
  const { types } = state;
  if (types === null) return null;
  const everyday = types.everyday.some((o) => o.value === types.value) ? types.everyday : [...types.everyday, { value: types.value, label: labelOf(types) }];
  const charted = state.type === "chord" && state.chordView === "chart";
  const pick = (value: string): void => void commands.setType(value);
  return (
    <>
      <fieldset className="explore-types" data-types="">
        <legend>{legend}</legend>
        <div className="explore-pick-grid">
          {everyday.map((o) => (
            <ChoiceButton key={o.value} pressed={o.value === types.value} onClick={() => pick(o.value)}>
              <Words text={o.label} />
            </ChoiceButton>
          ))}
        </div>
      </fieldset>
      {types.rest === "chart" ? (
        <Button data-all-types="" onClick={() => commands.setChordView(charted ? "neck" : "chart")}>
          {charted ? "Show on the neck" : `All ${String(types.count)} ${allNoun}`}
        </Button>
      ) : (
        <Disclosure summary={`All ${String(types.count)} ${allNoun}`}>
          {types.groups.map((g) => (
            <fieldset key={g.heading} className="explore-types">
              <legend>{g.heading}</legend>
              <div className="explore-pick-grid">
                {g.options.map((o) => (
                  <ChoiceButton key={o.value} pressed={o.value === types.value} onClick={() => pick(o.value)}>
                    <Words text={o.label} />
                  </ChoiceButton>
                ))}
              </div>
            </fieldset>
          ))}
        </Disclosure>
      )}
    </>
  );
}

/** A name with a note in brackets, "Diminished (half-whole)": the note stays whole, so that a narrow button wraps between the words and not inside one. */
function Words({ text }: { text: string }): ReactNode {
  const at = text.indexOf(" (");
  if (at < 0) return text;
  // One box, so that the button (a flex row) keeps the words in one flow.
  return (
    <span>
      {text.slice(0, at + 1)}
      <span style={{ whiteSpace: "nowrap" }}>{text.slice(at + 1)}</span>
    </span>
  );
}
