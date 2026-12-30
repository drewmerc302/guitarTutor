import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Button, ChoiceButton, Disclosure, ListRow, ListRows, Select, useLists } from "../../design";
import { stepInGroup } from "../../design/kinds";
import type { ExploreCommands, ExploreState, TypeList } from "../../session";
import { typeLine } from "./helpLines";
import { heard } from "./say";
import { useSay } from "./Status";

/**
 * The twelve roots in one row, C to B (UX-09b). One tap, no sheet: the root of the lens on view is the one marked,
 * and a type chosen before stays when the root changes.
 */
export function RootRow({ state, commands, legend }: { state: Pick<ExploreState, "rootRow">; commands: Pick<ExploreCommands, "setRoot">; legend: string }): ReactNode {
  if (useLists()) {
    return (
      <Select
        label={legend}
        options={state.rootRow.map((r) => ({ value: r.label, label: r.label }))}
        value={state.rootRow.find((r) => r.on)?.label ?? ""}
        onChange={(label) => {
          const to = state.rootRow.find((r) => r.label === label);
          if (to !== undefined) commands.setRoot(to.note);
        }}
      />
    );
  }
  return (
    <div className="explore-roots" data-roots="">
      <p className="explore-legend" aria-hidden="true">
        {legend}
      </p>
      <RadioChips label={legend} className="explore-pick-grid" data-twelve="">
        {state.rootRow.map((r) => (
          <Chip key={r.label} on={r.on} onClick={() => commands.setRoot(r.note)}>
            {r.label}
          </Chip>
        ))}
      </RadioChips>
    </div>
  );
}

/** One chip of a group of one choice: a radio, checked when chosen, the one stop for Tab in its group. */
export function Chip({ on, onClick, children }: { on: boolean; onClick(): void; children: ReactNode }): ReactNode {
  return (
    <ChoiceButton chip pressed={on} role="radio" aria-checked={on} aria-pressed={undefined} tabIndex={on ? 0 : -1} onClick={onClick}>
      {children}
    </ChoiceButton>
  );
}

/** The radio chips of a group that can be chosen. */
const chipsOf = (box: HTMLElement | null): HTMLButtonElement[] =>
  [...(box?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])].filter((chip) => !chip.disabled && chip.getAttribute("aria-disabled") !== "true");

/**
 * A row of chips that is one choice (the key, the root, a chord type): a radio group, as the scale list is (a11y gate
 * finding 4). Tab reaches its checked chip, or its first where none is; the arrow keys, Home and End move to a chip and
 * choose it.
 */
export function RadioChips({ label, className, children, ...rest }: { label: string; className: string; children: ReactNode; "data-twelve"?: string }): ReactNode {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const chips = chipsOf(box.current);
    const checked = chips.findIndex((chip) => chip.getAttribute("aria-checked") === "true");
    chips.forEach((chip, i) => {
      chip.tabIndex = i === Math.max(0, checked) ? 0 : -1;
    });
  });
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const chips = chipsOf(box.current);
    const next = stepInGroup(event.key, chips.findIndex((chip) => chip === document.activeElement), chips.length);
    const chip = next === null ? undefined : chips[next];
    if (chip === undefined) return;
    event.preventDefault();
    chip.focus();
    chip.click();
  };
  return (
    // The focus is on the group's radios, one of them a stop for Tab (as in ListRows); the group itself takes none.
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus
    <div ref={box} role="radiogroup" aria-label={label} className={className} onKeyDown={onKeyDown} {...rest}>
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
 * The everyday types, one tap each; the one in use stays marked even when it is not an everyday one. Then "See all 30 as boxes": for a
 * chord that is the chart of boxes, for the others the rest in a list under plain headings.
 */
export function TypeRows({ state, commands, legend, allNoun }: {
  state: Pick<ExploreState, "type" | "types"> & Partial<Pick<ExploreState, "chordView">>;
  /** The chart needs a neck to take the place of: where there is none the types are all in the list. */
  commands: Pick<ExploreCommands, "setType"> & Partial<Pick<ExploreCommands, "setChordView">>;
  legend: string;
  allNoun: string;
}): ReactNode {
  const say = useSay();
  const { types } = state;
  const lists = useLists();
  if (types === null) return null;
  const everyday = types.everyday.some((o) => o.value === types.value) ? types.everyday : [...types.everyday, { value: types.value, label: labelOf(types) }];
  const charted = state.type === "chord" && state.chordView === "chart";
  const pick = (value: string): void => void commands.setType(value);
  const all = types.rest === "chart" ? `See all ${String(types.count)} as boxes` : `All ${String(types.count)} ${allNoun}`;
  // Each list is one choice: a radio group, its heading its name, the arrow keys moving and choosing.
  const rest = (
    <Disclosure summary={all}>
      {types.groups.map((g) => (
        <div key={g.heading} className="explore-types">
          <p className="explore-legend" aria-hidden="true">
            {g.heading}
          </p>
          <ListRows label={g.heading}>
            {g.options.map((o) => (
              <ListRow key={o.value} pressed={o.value === types.value} line={typeLine(state.type, o.value)} onClick={() => pick(o.value)}>
                <Words text={o.label} />
              </ListRow>
            ))}
          </ListRows>
        </div>
      ))}
    </Disclosure>
  );
  // In the thin column all of them are in one list, the everyday ones first.
  const everyType = (
    <Select
      label={legend}
      options={[
        ...everyday.map((o) => ({ value: o.value, label: o.label, group: "Everyday" })),
        ...types.groups.flatMap((g) => g.options.filter((o) => !everyday.some((e) => e.value === o.value)).map((o) => ({ value: o.value, label: o.label, group: g.heading }))),
      ]}
      value={types.value}
      onChange={pick}
    />
  );
  if (lists && state.type === "scale") return everyType;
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
  // The chart takes the place of the neck: the change of the whole main column is said (a11y gate finding 10).
  const toggleChart = (): void => {
    const to = charted ? "neck" : "chart";
    commands.setChordView?.(to);
    say((s) => heard(to === "chart" ? `Chart of all ${String(s.types?.count ?? types.count)} chord types of ${s.rootRow.find((r) => r.on)?.label ?? ""}`.trim() : `${s.title} on the neck`));
  };
  if (lists) {
    return (
      <>
        {everyType}
        {types.rest === "chart" ? (
          <div className="explore-all">
            <Button data-all-types="" onClick={toggleChart}>
              {charted ? "Show on the neck" : all}
            </Button>
          </div>
        ) : null}
      </>
    );
  }
  return (
    <div className="explore-type-block">
      <div className="explore-types" data-types="">
        <p className="explore-legend" aria-hidden="true">
          {legend}
        </p>
        <RadioChips label={legend} className="explore-pick-grid explore-type-chips">
          {everyday.map((o) => (
            <Chip key={o.value} on={o.value === types.value} onClick={() => pick(o.value)}>
              <Words text={o.label} />
            </Chip>
          ))}
        </RadioChips>
      </div>
      <div className="explore-all">
        {types.rest === "chart" ? (
          <Button data-all-types="" onClick={toggleChart}>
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
