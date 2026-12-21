import type { ComponentProps, ReactNode } from "react";

/** What every field has: a label over it, and a line of help or of what is wrong under it. */
interface FieldBase {
  label: string;
  hint?: string | undefined;
  /** What is wrong with the value, in words; marks the field as invalid. */
  error?: string | undefined;
}

type Native<T extends "input" | "select"> = Omit<ComponentProps<T>, "className" | "style" | "value" | "onChange" | "id" | "type" | "children">;

export interface TextFieldProps extends FieldBase, Native<"input"> {
  value: string;
  onChange(value: string): void;
}

export interface SelectProps<T extends string | number> extends FieldBase, Native<"select"> {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange(value: T): void;
}

export interface CheckboxProps extends Native<"input"> {
  label: string;
  checked: boolean;
  onChange(checked: boolean): void;
}

export interface RangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Printed after the typed value and spoken with it, for example "%" or "ms". */
  unit?: string;
  disabled?: boolean;
  onChange(value: number): void;
}

export interface FilePickerProps {
  label: string;
  hint?: string;
  /** Endings and types the file dialog offers, for example ".gp5,.gpx". A dropped file is handed over whatever it is. */
  accept?: string;
  disabled?: boolean;
  onFile(file: File): void;
}

export interface DisclosureProps {
  summary: string;
  children: ReactNode;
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

export const TextField: (props: TextFieldProps) => ReactNode = () => null;

export const SearchField: (props: TextFieldProps) => ReactNode = () => null;

export const Select: <T extends string | number>(props: SelectProps<T>) => ReactNode = () => null;

export const Checkbox: (props: CheckboxProps) => ReactNode = () => null;

export const Range: (props: RangeProps) => ReactNode = () => null;

export const FilePicker: (props: FilePickerProps) => ReactNode = () => null;

export const Disclosure: (props: DisclosureProps) => ReactNode = () => null;

export const Tabs: <T extends string>(props: TabsProps<T>) => ReactNode = () => null;
