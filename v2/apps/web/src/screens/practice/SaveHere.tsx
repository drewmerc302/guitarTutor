import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Button, Glyph, TextLink } from "../../design";
import { useCommands, usePractice } from "../../session";
import { useSay } from "./Status";

/**
 * The one Save of a page, beside its title: what is on the page as it is set up, with its tempo and its tuning. Once that
 * is among the saved practice a link to it stands here instead, until something is changed. Next to it, the same lesson on
 * paper.
 */
export function SaveHere(): ReactNode {
  const kept = usePractice((s) => s.kept);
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
  const save = (): void => {
    const r = practice.save();
    pressed.current = r.ok;
    // Why it was refused stands on the page, and is said there.
    if (r.ok) say("Saved in Saved practice");
  };
  const print = (): void => {
    if (practice.printLesson().ok) say("The PDF is in your downloads");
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
        <Button disabled={kept === "held"} onClick={save}>
          Save
        </Button>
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
