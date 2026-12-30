import { useState, type FormEvent, type ReactNode } from "react";
import { Button, TextField } from "../design";
import { usePopup } from "./usePopup";

export interface NameFormProps {
  /** What the form does, for its name when it is read out: "New list". */
  title: string;
  /** Over the box; "Name" when left out. */
  label?: string;
  /** What is in the box to start with. */
  offered: string;
  maxLength: number;
  /** The word on its button. */
  verb?: string;
  /** Takes the name; answers why it cannot be that, or `null` when it is done. */
  onSave(name: string): string | null;
  onCancel?: () => void;
}

/** A box for a name, with the button that takes it. */
export function NameForm({ title, label = "Name", offered, maxLength, verb = "Save", onSave, onCancel }: NameFormProps): ReactNode {
  const [typed, setTyped] = useState<string | null>(null);
  const [wrong, setWrong] = useState<{ text: string; times: number } | null>(null);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const text = onSave(typed ?? offered);
    setWrong((was) => (text === null ? null : { text, times: (was?.times ?? 0) + 1 }));
  };
  return (
    <form className="op-name-form" noValidate aria-label={title} onSubmit={submit}>
      <TextField
        label={label}
        autoComplete="off"
        maxLength={maxLength}
        value={typed ?? offered}
        // The same words a second time still change, so that they are read out again.
        error={wrong === null ? undefined : `${wrong.text}${wrong.times % 2 === 0 ? "\u00a0" : ""}`}
        onChange={(text) => {
          setTyped(text);
          setWrong(null);
        }}
      />
      <Button type="submit">{verb}</Button>
      {onCancel === undefined ? null : <Button onClick={onCancel}>Cancel</Button>}
    </form>
  );
}

export interface NamePopupProps extends Omit<NameFormProps, "title" | "label" | "onCancel"> {
  /** The words on the button that opens it. */
  label: string;
  /** What it is called when it is read out, where the words on it do not say enough. */
  name?: string;
}

/** A button, and under it the box for a name. */
export function NamePopup({ label, name, onSave, ...rest }: NamePopupProps): ReactNode {
  const { open, setOpen, box, field, pop, close } = usePopup((shown) => shown.querySelector("input")?.select());
  return (
    <div ref={box} className="op-pop">
      <Button ref={field} aria-label={name} aria-expanded={open} onClick={() => setOpen(!open)}>
        {label}
      </Button>
      {open ? (
        <div ref={pop} className="op-pop-panel">
          <NameForm
            title={name ?? label}
            {...rest}
            onCancel={close}
            onSave={(typed) => {
              const wrong = onSave(typed);
              if (wrong === null) close();
              return wrong;
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
