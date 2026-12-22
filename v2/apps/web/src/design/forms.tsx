import { useId, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { hasTabStop } from "./focus";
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

/** One line of text. */
export function TextField({ label, hint, error, value, onChange, ...rest }: TextFieldProps): ReactNode {
  const { notes, tie } = useNotes({ hint, error });
  return (
    <div className="op-field">
      <label htmlFor={tie.id}>{label}</label>
      <input className="op-input" type="text" value={value} onChange={(e) => onChange(e.target.value)} {...rest} {...tie} />
      {notes}
    </div>
  );
}

/** A search box with a button that empties it. */
export function SearchField({ label, hint, error, value, onChange, ...rest }: TextFieldProps): ReactNode {
  const { notes, tie } = useNotes({ hint, error });
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="op-field" role="search">
      <label htmlFor={tie.id}>{label}</label>
      <div className="op-field-row">
        <input ref={input} className="op-input op-search" type="search" value={value} onChange={(e) => onChange(e.target.value)} {...rest} {...tie} />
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

export interface SelectProps<T extends string | number> extends FieldBase, Native<"select"> {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange(value: T): void;
}

/** One of many options; for a few, `Choice` shows them all. */
export function Select<T extends string | number>({ label, hint, error, options, value, onChange, ...rest }: SelectProps<T>): ReactNode {
  const { notes, tie } = useNotes({ hint, error });
  return (
    <div className="op-field">
      <label htmlFor={tie.id}>{label}</label>
      <select
        className="op-input op-select"
        value={value}
        onChange={(e) => {
          const chosen = options[e.target.selectedIndex];
          if (chosen !== undefined) onChange(chosen.value);
        }}
        {...rest}
        {...tie}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {notes}
    </div>
  );
}

export interface CheckboxProps extends Native<"input"> {
  label: string;
  /** What is wrong with the choice, in words. */
  error?: string | undefined;
  checked: boolean;
  onChange(checked: boolean): void;
}

export interface ToggleProps extends CheckboxProps {
  state?: string;
}

/** Stand-in. */
export function Toggle({ state, ...rest }: ToggleProps): ReactNode {
  void state;
  return <Checkbox {...rest} />;
}

export function Checkbox({ label, error, checked, onChange, ...rest }: CheckboxProps): ReactNode {
  const { notes, tie } = useNotes({ error });
  return (
    <div className="op-check-field">
      <label className="op-check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} {...rest} {...tie} />
        <span>{label}</span>
      </label>
      {notes}
    </div>
  );
}

export interface RangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Printed after the typed value and spoken with it, for example "%" or "ms". */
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
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-valuetext={`${value}${unit === "" ? "" : ` ${unit}`}`}
          {...(error === undefined || now?.wrong === true ? {} : described)}
          onChange={(e) => {
            setTyped(null);
            setSaid(null);
            onChange(Number(e.target.value));
          }}
        />
        <input
          className="op-input op-range-typed"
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
      <summary>{summary}</summary>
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
