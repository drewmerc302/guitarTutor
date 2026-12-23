import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Button, ChoiceButton, Disclosure, ListRow, ListRows } from "../../design";
import type { ExploreCommands, ExploreState, TypeList } from "../../session";

/**
 * The twelve roots in one row, C to B (UX-09b). One tap, no sheet: the root of the lens on view is the one marked,
 * and a type chosen before stays when the root changes.
 */
export function RootRow({ state, commands, legend }: { state: ExploreState; commands: ExploreCommands; legend: string }): ReactNode {
  return (
    <fieldset className="explore-roots" data-roots="">
      <legend>{legend}</legend>
      <Roving className="explore-pick-grid" data-twelve="">
        {state.rootRow.map((r) => (
          <ChoiceButton key={r.label} chip pressed={r.on} onClick={() => commands.setRoot(r.note)}>
            {r.label}
          </ChoiceButton>
        ))}
      </Roving>
    </fieldset>
  );
}

/**
 * A group of choices is one tab stop: the one chosen (or else the one last on), with the arrow keys, Home and End
 * moving the focus along the group. A choice is made with Enter or Space, as ever.
 */
function Roving({ children, ...rest }: { children: ReactNode; className: string; "data-twelve"?: string }): ReactNode {
  const box = useRef<HTMLDivElement>(null);
  const place = (on: HTMLElement | null): void => {
    const all = [...(box.current?.querySelectorAll("button") ?? [])];
    const stop = on !== null && all.includes(on as HTMLButtonElement) ? on : (all.find((b) => b.getAttribute("aria-pressed") === "true") ?? all[0]);
    for (const b of all) b.tabIndex = b === stop ? 0 : -1;
  };
  useLayoutEffect(() => {
    place(box.current?.contains(document.activeElement) === true ? (document.activeElement as HTMLElement) : null);
  });
  const key = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const all = [...e.currentTarget.querySelectorAll("button")];
    const at = all.findIndex((b) => b === document.activeElement);
    if (at < 0) return;
    const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? Math.min(at + 1, all.length - 1) : e.key === "ArrowLeft" || e.key === "ArrowUp" ? Math.max(at - 1, 0) : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    place(all[to] ?? null);
    all[to]?.focus();
  };
  return (
    // The keys come up from the buttons inside; the box itself takes none.
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={box} onKeyDown={key} {...rest}>
      {children}
    </div>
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
  const all = `All ${String(types.count)} ${allNoun}`;
  const rest = (
    <Disclosure summary={all}>
      {types.groups.map((g) =>
        state.type === "scale" ? (
          // A scale's list is one choice: a radio group, its heading its name, the arrow keys moving and choosing.
          <div key={g.heading} className="explore-types">
            <p className="explore-legend" aria-hidden="true">
              {g.heading}
            </p>
            <ListRows label={g.heading}>
              {g.options.map((o) => (
                <ListRow key={o.value} pressed={o.value === types.value} onClick={() => pick(o.value)}>
                  <Words text={o.label} />
                </ListRow>
              ))}
            </ListRows>
          </div>
        ) : (
          <fieldset key={g.heading} className="explore-types">
            <legend>{g.heading}</legend>
            <Roving className="op-list explore-list">
              {g.options.map((o) => (
                <ListRow key={o.value} pressed={o.value === types.value} onClick={() => pick(o.value)}>
                  <Words text={o.label} />
                </ListRow>
              ))}
            </Roving>
          </fieldset>
        ),
      )}
    </Disclosure>
  );
  // A scale's names are long: a list of rows, "All 41 scales" at its end (DX-05). A chord's types are short: chips, as the mocks have them, so that the rail fits a short window.
  // "All N ..." is at the end of the list, and outside its group: it is not one of the everyday choices.
  if (state.type === "scale") {
    return (
      <div className="explore-type-block">
        <div className="explore-types" data-types="">
          <p className="explore-legend" aria-hidden="true">
            {legend}
          </p>
          <ListRows label={legend}>
            {everyday.map((o) => (
              <ListRow key={o.value} pressed={o.value === types.value} onClick={() => pick(o.value)}>
                <Words text={o.label} />
              </ListRow>
            ))}
          </ListRows>
        </div>
        <div className="explore-all">{rest}</div>
      </div>
    );
  }
  return (
    <div className="explore-type-block">
      <fieldset className="explore-types" data-types="">
        <legend>{legend}</legend>
        <Roving className="explore-pick-grid explore-type-chips">
          {everyday.map((o) => (
            <ChoiceButton key={o.value} chip pressed={o.value === types.value} onClick={() => pick(o.value)}>
              <Words text={o.label} />
            </ChoiceButton>
          ))}
        </Roving>
      </fieldset>
      <div className="explore-all">
        {types.rest === "chart" ? (
          <Button data-all-types="" onClick={() => commands.setChordView(charted ? "neck" : "chart")}>
            {charted ? "Show on the neck" : all}
          </Button>
        ) : (
          rest
        )}
      </div>
    </div>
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
