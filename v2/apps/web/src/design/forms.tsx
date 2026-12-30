import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { hasTabStop } from "./focus";
import { Glyph, Tick } from "./glyphs";
import { ROW_MAX } from "./kinds";
import { Button } from "./primitives";

/** What every field has: a label over it, and a line of help or of what is wrong under it. */
interface FieldBase {
  label: string;
  hint?: string | undefined;
  /** What is wrong with the value, in words; marks the field as invalid. */
  error?: string | undefined;
}

type Native<T extends "input" | "select"> = Omit<ComponentProps<T>, "className" | "style" | "value" | "onChange" | "id" | "type" | "children">;

/** The texts under a field, and the attributes that tie them to it. An error, and what the field `said` by itself, are put into a live region, which announces them. */
function useNotes({ hint, error, said }: Omit<FieldBase, "label"> & { said?: string | undefined }): { notes: ReactNode; tie: { id: string; "aria-describedby"?: string; "aria-invalid"?: true } } {
  const id = useId();
  const by = [...(hint === undefined ? [] : [`${id}-hint`]), ...(said === undefined ? [] : [`${id}-said`]), ...(error === undefined ? [] : [`${id}-error`])];
  return {
    notes: (
      <>
        {hint === undefined ? null : (
          <p id={`${id}-hint`} className="op-field-hint">
            {hint}
          </p>
        )}
        <div aria-live="polite">
          {said === undefined ? null : (
            <p id={`${id}-said`} className="op-field-hint">
              {said}
            </p>
          )}
          {error === undefined ? null : (
            <p id={`${id}-error`} className="op-field-error">
              {error}
            </p>
          )}
        </div>
      </>
    ),
    tie: { id, ...(by.length === 0 ? {} : { "aria-describedby": by.join(" ") }), ...(error === undefined ? {} : { "aria-invalid": true }) },
  };
}

export interface TextFieldProps extends FieldBase, Native<"input"> {
  value: string;
  onChange(value: string): void;
}

/** One line of text: a field, tinted, in an ink box. */
export function TextField({ label, hint, error, value, onChange, ...rest }: TextFieldProps): ReactNode {
  const { notes, tie } = useNotes({ hint, error });
  return (
    <div className="op-field">
      <label htmlFor={tie.id}>{label}</label>
      <input className="op-input" data-control="field" type="text" value={value} onChange={(e) => onChange(e.target.value)} {...rest} {...tie} />
      {notes}
    </div>
  );
}

/** A search box, with a magnifier, and a button that empties it. */
export function SearchField({ label, hint, error, value, onChange, ...rest }: TextFieldProps): ReactNode {
  const { notes, tie } = useNotes({ hint, error });
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="op-field" role="search">
      <label htmlFor={tie.id}>{label}</label>
      <div className="op-field-row">
        <span className="op-search-box">
          <Glyph name="search" className="op-search-glyph" />
          <input ref={input} className="op-input op-search" data-control="field" type="search" value={value} onChange={(e) => onChange(e.target.value)} {...rest} {...tie} />
        </span>
        {value === "" ? null : (
          <Button
            aria-label="Clear search"
            onClick={() => {
              onChange("");
              input.current?.focus();
            }}
          >
            Clear
          </Button>
        )}
      </div>
      {notes}
    </div>
  );
}

/** `group` is the heading an option stands under in a list; those of one group follow each other. */
type Option<T> = { value: T; label: string; group?: string | undefined };

const InLists = createContext(false);

/** Every choice inside is a list, however few its options: a thin column has no room for a row. */
export function Lists({ on, children }: { readonly on: boolean; readonly children: ReactNode }): ReactNode {
  return <InLists.Provider value={on}>{children}</InLists.Provider>;
}

/** Whether the choices here are drawn as lists. */
export const useLists = (): boolean => useContext(InLists);

/** The options by their headings, in their order; those with none stand by themselves. */
function groupsOf<T>(options: readonly Option<T>[]): { heading: string | undefined; options: Option<T>[] }[] {
  const groups: { heading: string | undefined; options: Option<T>[] }[] = [];
  for (const o of options) {
    const last = groups.at(-1);
    if (last !== undefined && last.heading === o.group) last.options.push(o);
    else groups.push({ heading: o.group, options: [o] });
  }
  return groups;
}

interface OneOfProps<T extends string | number> {
  name: string;
  options: readonly Option<T>[];
  value: T;
  onChange(value: T): void;
  hint?: string | undefined;
  error?: string | undefined;
  disabled?: boolean | undefined;
  /** A row of chips, each option a box of its own with a gap to the next, that wraps; else one box of options side by side. */
  chips?: boolean | undefined;
  /** Every option in sight, more than a row is meant to have. */
  all?: boolean | undefined;
}

/** The row: radio inputs in a fieldset, each one under a flat box that takes ink and a check when it is chosen. */
function Row<T extends string | number>({ name, options, value, onChange, hint, error, disabled, chips = false, all = false, again }: OneOfProps<T> & { again?: Again | undefined }): ReactNode {
  const group = useId();
  const { notes, tie } = useNotes({ hint, error });
  const described = { "aria-describedby": tie["aria-describedby"], "aria-invalid": tie["aria-invalid"] };
  return (
    <fieldset className="op-choice" {...described}>
      <legend>{name}</legend>
      <div className="op-choice-row" data-chips={chips ? "" : undefined} data-all={all ? "" : undefined}>
        {options.map((o) => (
          <label key={String(o.value)} className="op-choice-option" data-control="choice">
            <input
              type="radio"
              name={group}
              checked={o.value === value}
              aria-disabled={disabled === true ? true : undefined}
              aria-label={again !== undefined && o.value === value ? `${o.label}, ${again.says}` : undefined}
              onChange={() => {
                if (disabled !== true) onChange(o.value);
              }}
              // A press on the one that is chosen already changes nothing by itself. The arrow keys, which press as they go, find it not chosen yet.
              onClick={again !== undefined && disabled !== true && o.value === value ? again.onAgain : undefined}
              // Nor does the space bar click a radio that is chosen.
              onKeyDown={(e) => {
                if (again === undefined || disabled === true || o.value !== value || e.key !== " ") return;
                e.preventDefault();
                again.onAgain();
              }}
            />
            <span>
              <Tick />
              {o.label}
              {again !== undefined && o.value === value ? <Glyph name="arrow-right" className={again.turned ? "op-again op-again-turned" : "op-again"} /> : null}
            </span>
          </label>
        ))}
      </div>
      {notes}
    </fieldset>
  );
}

/** The list: a native select, tinted, with an arrow. */
function List<T extends string | number>({ name, options, value, onChange, hint, error, ...rest }: Omit<OneOfProps<T>, "chips" | "all"> & Native<"select">): ReactNode {
  const { notes, tie } = useNotes({ hint, error });
  return (
    <div className="op-field">
      <label htmlFor={tie.id}>{name}</label>
      <select
        className="op-input op-select"
        data-control="field"
        value={value}
        onChange={(e) => {
          const chosen = options[e.target.selectedIndex];
          if (chosen !== undefined) onChange(chosen.value);
        }}
        {...rest}
        {...tie}
      >
        {groupsOf(options).map((g) => {
          const all = g.options.map((o) => (
            <option key={String(o.value)} value={o.value}>
              {o.label}
            </option>
          ));
          return g.heading === undefined ? all : (
            <optgroup key={g.heading} label={g.heading}>
              {all}
            </optgroup>
          );
        })}
      </select>
      {notes}
    </div>
  );
}

export interface ChoiceProps<T extends string | number> {
  legend: string;
  options: readonly Option<T>[];
  value: T;
  onChange(value: T): void;
  /** Up to `ROW_MAX` options drawn as chips that wrap, rather than one box of options side by side. */
  chips?: boolean | undefined;
  /** Every option in sight however many: what a whole page shows, which is no place for a list. */
  all?: boolean | undefined;
  /** The chosen one pressed again turns it around: an arrow in it tells which way it is, and `says` tells it in words. */
  again?: Again | undefined;
}

export interface Again {
  turned: boolean;
  says: string;
  onAgain(): void;
}

/**
 * One of a few options. The same kind of choice is drawn the same way
 * everywhere (UX-01a rule 4): up to `ROW_MAX` options are a row of choices,
 * flat, with ink and a check on the chosen one; more are a list.
 */
export function Choice<T extends string | number>({ legend, chips, all = false, again, ...rest }: ChoiceProps<T>): ReactNode {
  const lists = useLists();
  return lists || (rest.options.length > ROW_MAX && !all) ? <List name={legend} {...rest} /> : <Row name={legend} chips={chips} all={all} again={again} {...rest} />;
}

export interface SelectProps<T extends string | number> extends FieldBase, Native<"select"> {
  options: readonly Option<T>[];
  value: T;
  onChange(value: T): void;
  /** Up to `ROW_MAX` options drawn as chips that wrap, rather than one box of options side by side. */
  chips?: boolean | undefined;
  /** A list however few the options, where there is no room for a row. */
  list?: boolean | undefined;
}

/** One of many options: a list. With `ROW_MAX` options or fewer it is the row of `Choice`, as every choice that short is. */
export function Select<T extends string | number>({ label, chips, list = false, ...rest }: SelectProps<T>): ReactNode {
  const lists = useLists();
  if (lists || list || rest.options.length > ROW_MAX) return <List name={label} {...rest} />;
  const { options, value, onChange, hint, error, disabled } = rest;
  return <Row name={label} options={options} value={value} onChange={onChange} hint={hint} error={error} disabled={disabled} chips={chips} />;
}

export interface ToggleProps extends Native<"input"> {
  label: string;
  /** The state in words, as the screen says it ("1 bar", "bars 9 to 12"); "on" and "off" when left out. */
  state?: string | undefined;
  /** What is wrong with the choice, in words. */
  error?: string | undefined;
  checked: boolean;
  onChange(checked: boolean): void;
}

/**
 * On or off: a native box under a face of two lines, the name and the state in
 * words, so that the state is never only implied. On, it takes ink and a check.
 */
export function Toggle({ label, state, error, checked, onChange, disabled, ...rest }: ToggleProps): ReactNode {
  const { notes, tie } = useNotes({ error });
  return (
    <div className="op-toggle-field">
      <label className="op-toggle" data-control="toggle">
        <input
          type="checkbox"
          checked={checked}
          aria-disabled={disabled === true ? true : undefined}
          onChange={(e) => {
            if (disabled !== true) onChange(e.target.checked);
          }}
          {...rest}
          {...tie}
        />
        <span className="op-toggle-face">
          <span className="op-toggle-name">{label}</span>{" "}
          <span className="op-toggle-state">
            <Tick />
            {state ?? (checked ? "on" : "off")}
          </span>
        </span>
      </label>
      {notes}
    </div>
  );
}

export interface CheckProps extends Native<"input"> {
  label: ReactNode;
  checked: boolean;
  /** Some of what it stands for is chosen and some is not: a dash in the box. */
  mixed?: boolean | undefined;
  /** A fact about the row, at its far end. */
  note?: ReactNode;
  onChange(checked: boolean): void;
}

/** A box to tick with its name after it, for choosing among the rows of a list: the box says the state, so there are no words for it. */
export function Check({ label, checked, mixed = false, note, onChange, ...rest }: CheckProps): ReactNode {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current !== null) box.current.indeterminate = mixed;
  }, [mixed]);
  return (
    <label className="op-check" data-control="check">
      <input ref={box} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} {...rest} />
      <span className="op-check-box" data-mixed={mixed ? "" : undefined}>
        <Tick />
      </span>
      <span className="op-check-name">{label}</span>{" "}
      {note}
    </label>
  );
}

export interface RangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Printed after the typed value and spoken with it, for example "%" or "ms"; "%" is spoken with no space before it. */
  unit?: string;
  /** What is wrong with the value, in words. What the box does not accept it says by itself. */
  error?: string | undefined;
  disabled?: boolean;
  onChange(value: number): void;
}

/** The nearest value the range can have. */
function fit(value: number, { min, max, step = 1 }: Pick<RangeProps, "min" | "max" | "step">): number {
  const stepped = min + Math.round((value - min) / step) * step;
  // Steps such as 0.1 leave a tail of digits.
  return Number(Math.min(max, Math.max(min, stepped)).toFixed(6));
}

/** What can be typed, in words. */
function takes({ min, max, step = 1, unit = "" }: Pick<RangeProps, "min" | "max" | "step" | "unit">): string {
  const whole = step === 1 && Number.isInteger(min);
  return `a ${whole ? "whole " : ""}number from ${min} to ${max}${unit === "" ? "" : ` ${unit}`}${whole ? "" : `, in steps of ${step}`}`;
}

/**
 * A number on a scale: drag it, or type it. What is typed counts from Enter or
 * on leaving the box. A number the range does not have is moved to the nearest
 * one, and what is not a number stays to be put right; the box says so.
 */
export function Range({ label, value, min, max, step = 1, unit = "", error, disabled = false, onChange }: RangeProps): ReactNode {
  const [typed, setTyped] = useState<string | null>(null);
  /** What the box has to say about what was typed, for as long as the value is the one it was said about. */
  const [said, setSaid] = useState<{ wrong: boolean; about: number } | null>(null);
  const now = said?.about === value ? said : null;
  /** What was typed and not taken over; gone once the value changes in another way. */
  const open = said === null || now !== null ? typed : null;
  const accepts = takes({ min, max, step, unit });
  const { notes, tie } = useNotes({
    error: now?.wrong === true ? `Type ${accepts}.` : error,
    said: now?.wrong === false ? `This takes ${accepts}, so it is now ${value}.` : undefined,
  });

  const commit = (): void => {
    if (open === null) return;
    const number = open.trim() === "" ? Number.NaN : Number(open.replace(",", ".").replace("\u2212", "-"));
    if (!Number.isFinite(number)) return setSaid({ wrong: true, about: value });
    const to = fit(number, { min, max, step });
    setTyped(null);
    setSaid(to === number ? null : { wrong: false, about: to });
    if (to !== value) onChange(to);
  };
  const { id, ...described } = tie;
  return (
    <div className="op-field">
      <label htmlFor={id}>{label}</label>
      <div className="op-field-row">
        <input
          id={id}
          className="op-range"
          data-control="field"
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-valuetext={`${value}${unit === "" || unit === "%" ? unit : ` ${unit}`}`}
          {...(error === undefined || now?.wrong === true ? {} : described)}
          onChange={(e) => {
            setTyped(null);
            setSaid(null);
            onChange(Number(e.target.value));
          }}
        />
        <input
          className="op-input op-range-typed"
          data-control="field"
          type="text"
          inputMode={min < 0 ? "text" : Number.isInteger(step) ? "numeric" : "decimal"}
          autoComplete="off"
          aria-label={`${label}${unit === "" ? "" : ` in ${unit}`}, typed`}
          {...described}
          value={open ?? String(value)}
          disabled={disabled}
          onChange={(e) => {
            setTyped(e.target.value);
            setSaid(null);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
        />
        {unit === "" ? null : (
          <span className="op-range-unit" aria-hidden="true">
            {unit}
          </span>
        )}
      </div>
      {notes}
    </div>
  );
}

export interface FilePickerProps {
  label: string;
  hint?: string;
  /** What is wrong with the file, in words. */
  error?: string | undefined;
  /** Endings and types the file dialog offers, for example ".gp5,.gpx". A dropped file is handed over whatever it is. */
  accept?: string;
  disabled?: boolean;
  onFile(file: File): void;
}

/** Chooses one file, from the file dialog or by dropping it on the box. */
export function FilePicker({ label, hint, error, accept, disabled = false, onFile }: FilePickerProps): ReactNode {
  const { notes, tie } = useNotes({ hint, error });
  const [over, setOver] = useState(false);
  return (
    <div
      className="op-file"
      data-control="command"
      data-over={over ? "" : undefined}
      onDragOver={(e) => {
        // Without this the browser would leave the page and open the file.
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file !== undefined && !disabled) onFile(file);
      }}
    >
      <input
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Emptied, so that choosing the same file again is a change too.
          e.target.value = "";
          if (file !== undefined) onFile(file);
        }}
        {...tie}
      />
      <label htmlFor={tie.id}>{label}</label>
      {notes}
    </div>
  );
}

export interface DisclosureProps {
  summary: string;
  children: ReactNode;
  /** Open when it is first drawn, for what the screen should not hide; the fold can still be closed. */
  defaultOpen?: boolean;
}

/** More on request, folded away until then. */
export function Disclosure({ summary, children, defaultOpen = false }: DisclosureProps): ReactNode {
  return (
    <details className="op-disclosure" open={defaultOpen}>
      <summary data-control="command">{summary}</summary>
      <div>{children}</div>
    </details>
  );
}

export interface TabsProps<T extends string> {
  /** Accessible name of the row of tabs. */
  label: string;
  tabs: readonly { id: T; label: string }[];
  value: T;
  onChange(id: T): void;
  /** What the chosen tab shows. */
  children: ReactNode;
}

/** Pages that take turns in one place. The arrow keys go from tab to tab. */
export function Tabs<T extends string>({ label, tabs, value, onChange, children }: TabsProps<T>): ReactNode {
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** With nothing in it to stop at, Tab stops at the panel itself, so that it can be read and scrolled. */
  const [stop, setStop] = useState(false);
  useLayoutEffect(() => {
    if (panel.current !== null) setStop(!hasTabStop(panel.current));
  }, [value, children]);
  const keys = (e: KeyboardEvent): void => {
    // With a modifier the key belongs to the browser or to a screen reader.
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const now = tabs.findIndex((t) => t.id === value);
    const to = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const at = (to + tabs.length) % tabs.length;
    const next = tabs[at];
    if (next === undefined) return;
    onChange(next.id);
    row.current?.querySelectorAll<HTMLElement>('[role="tab"]')[at]?.focus();
  };
  return (
    <div className="op-tabs">
      <div ref={row} role="tablist" aria-label={label}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            data-control="place"
            id={`${id}-${t.id}`}
            aria-selected={t.id === value}
            aria-controls={`${id}-panel`}
            tabIndex={t.id === value ? 0 : -1}
            onClick={() => onChange(t.id)}
            onKeyDown={keys}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div ref={panel} role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`} tabIndex={stop ? 0 : undefined}>
        {children}
      </div>
    </div>
  );
}
