import { useId, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "./primitives";

/** What every field has: a label over it, and a line of help or of what is wrong under it. */
interface FieldBase {
  label: string;
  hint?: string | undefined;
  /** What is wrong with the value, in words; marks the field as invalid. */
  error?: string | undefined;
}

type Native<T extends "input" | "select"> = Omit<ComponentProps<T>, "className" | "style" | "value" | "onChange" | "id" | "type" | "children">;

/** The text under a field, and the attributes that tie the two together. */
function useNote({ hint, error }: Omit<FieldBase, "label">): { note: ReactNode; tie: { id: string; "aria-describedby"?: string; "aria-invalid"?: true } } {
  const id = useId();
  const noteId = `${id}-note`;
  const text = error ?? hint;
  return {
    note:
      text === undefined ? null : (
        <p id={noteId} className={error === undefined ? "op-field-hint" : "op-field-error"}>
          {text}
        </p>
      ),
    tie: { id, ...(text === undefined ? {} : { "aria-describedby": noteId }), ...(error === undefined ? {} : { "aria-invalid": true }) },
  };
}

export interface TextFieldProps extends FieldBase, Native<"input"> {
  value: string;
  onChange(value: string): void;
}

/** One line of text. */
export function TextField({ label, hint, error, value, onChange, ...rest }: TextFieldProps): ReactNode {
  const { note, tie } = useNote({ hint, error });
  return (
    <div className="op-field">
      <label htmlFor={tie.id}>{label}</label>
      <input className="op-input" type="text" value={value} onChange={(e) => onChange(e.target.value)} {...rest} {...tie} />
      {note}
    </div>
  );
}

/** A search box with a button that empties it. */
export function SearchField({ label, hint, error, value, onChange, ...rest }: TextFieldProps): ReactNode {
  const { note, tie } = useNote({ hint, error });
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="op-field" role="search">
      <label htmlFor={tie.id}>{label}</label>
      <div className="op-field-row">
        <input ref={input} className="op-input op-search" type="search" value={value} onChange={(e) => onChange(e.target.value)} {...rest} {...tie} />
        {value === "" ? null : (
          <Button
            onClick={() => {
              onChange("");
              input.current?.focus();
            }}
          >
            Clear
          </Button>
        )}
      </div>
      {note}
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
  const { note, tie } = useNote({ hint, error });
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
      {note}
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

export function Checkbox({ label, checked, onChange, ...rest }: CheckboxProps): ReactNode {
  return (
    <label className="op-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} {...rest} />
      <span>{label}</span>
    </label>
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

/** A number on a scale: drag it, or type it. What is typed counts from Enter or on leaving the box, moved into the range. */
export function Range({ label, value, min, max, step = 1, unit = "", disabled = false, onChange }: RangeProps): ReactNode {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const commit = (): void => {
    const number = typed === null || typed.trim() === "" ? Number.NaN : Number(typed.replace(",", ".").replace("\u2212", "-"));
    setTyped(null);
    if (Number.isFinite(number) && fit(number, { min, max, step }) !== value) onChange(fit(number, { min, max, step }));
  };
  const spoken = `${label}${unit === "" ? "" : ` in ${unit}`}, typed`;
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
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <input
          className="op-input op-range-typed"
          type="text"
          inputMode={min < 0 ? "text" : Number.isInteger(step) ? "numeric" : "decimal"}
          autoComplete="off"
          aria-label={spoken}
          value={typed ?? String(value)}
          disabled={disabled}
          onChange={(e) => setTyped(e.target.value)}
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
export function FilePicker({ label, hint, accept, disabled = false, onFile }: FilePickerProps): ReactNode {
  const { note, tie } = useNote({ hint });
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
      {note}
    </div>
  );
}

export interface DisclosureProps {
  summary: string;
  children: ReactNode;
}

/** More on request, folded away until then. */
export function Disclosure({ summary, children }: DisclosureProps): ReactNode {
  return (
    <details className="op-disclosure">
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
  const keys = (e: KeyboardEvent): void => {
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
      <div ref={row} role="tablist" aria-label={label} tabIndex={-1} onKeyDown={keys}>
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
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`}>
        {children}
      </div>
    </div>
  );
}
