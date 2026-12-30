import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button, Glyph, TextField, TextLink } from "../../design";
import { safeText } from "../../design/text";
import { usePopup } from "../../parts";
import { useCommands, usePractice } from "../../session";
import { useFieldError, useSay } from "./Status";

/** The longest name, as Rename has it. */
const NAME_CHARS = 120;

/** Another one from what is on the page: a button, and under it the box for its name. */
function SaveAsNew({ offered, onSaved }: { readonly offered: string; readonly onSaved: () => void }): ReactNode {
  const { practice } = useCommands();
  const { open, setOpen, box, field, pop, close } = usePopup((shown) => shown.querySelector("input")?.select());
  const [typed, setTyped] = useState<string | null>(null);
  const error = useFieldError();
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const r = practice.save(typed ?? offered);
    if (r.ok) onSaved();
    else error.show(r.message);
  };
  return (
    <div ref={box} className="practice-new">
      <Button
        ref={field}
        aria-expanded={open}
        onClick={() => {
          setTyped(null);
          error.clear();
          setOpen(!open);
        }}
      >
        Save as new
      </Button>
      {open ? (
        <div ref={pop} className="practice-new-pop">
          <form noValidate aria-label="Save as new" onSubmit={submit}>
            <TextField
              label="Name"
              autoComplete="off"
              maxLength={NAME_CHARS}
              value={typed ?? offered}
              error={error.text}
              onChange={(text) => {
                setTyped(text);
                error.clear();
              }}
            />
            <Button type="submit">Save</Button>
            <Button onClick={close}>Cancel</Button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The one Save of a page, beside its title: what is on the page as it is set up, with its tempo and its tuning. Once that
 * is among the saved practice a link to it stands here instead, until something is changed. What was opened from there is
 * saved in its place, or as a new one under another name. Next to it, the same lesson on paper.
 */
export function SaveHere(): ReactNode {
  const kept = usePractice((s) => s.kept);
  const from = usePractice((s) => s.from);
  const { practice } = useCommands();
  const say = useSay();
  const box = useRef<HTMLSpanElement>(null);
  // The button goes away with the focus on it: the link that takes its place has it then.
  const pressed = useRef(false);
  useLayoutEffect(() => {
    if (kept === "saved" && pressed.current) box.current?.querySelector("a")?.focus({ preventScroll: true });
    pressed.current = false;
  }, [kept]);
  if (kept === null) return null;
  const saved = (): void => {
    pressed.current = true;
    say("Saved in Saved practice");
  };
  const save = (): void => {
    // Why it was refused stands on the page, and is said there. That one was updated is said by the message with its Undo.
    if (!practice.save().ok) return;
    if (from === null) saved();
    else pressed.current = true;
  };
  const print = (): void => {
    if (practice.printLesson().ok) say("The PDF is ready");
  };
  return (
    <>
      <span ref={box} className="practice-save" data-part="save">
        {kept === "saved" ? (
          <>
            <Glyph name="tick" />
            <TextLink href="#/saved">In Saved practice</TextLink>
          </>
        ) : (
          <>
            <Button disabled={kept === "held"} onClick={save}>
              Save
            </Button>
            {from === null || kept === "held" ? null : <SaveAsNew offered={safeText(from.next, NAME_CHARS)} onSaved={saved} />}
          </>
        )}
      </span>
      <span className="practice-save" data-part="pdf">
        <Button disabled={kept === "held"} onClick={print}>
          Generate PDF
        </Button>
      </span>
    </>
  );
}

/** The name the player gave what is on the page, `null` when it has none. */
export const useGivenName = (): string | null => usePractice((s) => (s.from?.named === true ? safeText(s.from.title, NAME_CHARS) : null));
