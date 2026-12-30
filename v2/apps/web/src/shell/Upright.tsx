import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button, Heading } from "../design";
import { sheetOpened } from "../parts/openSheets";

const UPRIGHT = "(pointer: coarse) and (orientation: portrait)";

/** A tablet held upright. Beside another app on a tablet that lies on its side the window is high as well, and turning it would not help. */
const uprightNow = (): boolean => {
  const device = (screen as { orientation?: { type: string } }).orientation;
  return window.matchMedia(UPRIGHT).matches && device?.type.startsWith("landscape") !== true;
};

function follow(listener: () => void): () => void {
  const query = window.matchMedia(UPRIGHT);
  const device = (screen as { orientation?: EventTarget }).orientation;
  query.addEventListener("change", listener);
  device?.addEventListener("change", listener);
  return () => {
    query.removeEventListener("change", listener);
    device?.removeEventListener("change", listener);
  };
}

/**
 * Says that the app is best in landscape, over the page, for as long as a tablet is held upright. No web page can hold an iPad
 * in landscape: Safari has no lock, and an app on the Home Screen is not given one either. It goes by itself when the tablet is
 * turned, and is back the next time it is upright. Its button is for a tablet that has to stand that way.
 */
export function Upright({ off }: { /** A window too narrow for the app has a screen of its own that says so, and another message goes first. */ readonly off: boolean }): ReactNode {
  const upright = useSyncExternalStore(follow, uprightNow, () => false);
  const [kept, setKept] = useState(false);
  if (kept && !upright) setKept(false);
  const open = upright && !kept && !off;
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!open || el === null) return undefined;
    el.showModal();
    const closed = sheetOpened(el);
    return () => {
      closed();
      el.close();
    };
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className="shell-upright"
      data-part="upright"
      aria-labelledby={heading}
      onCancel={(e) => {
        e.preventDefault();
        setKept(true);
      }}
    >
      {open ? (
        <>
          <svg viewBox="0 0 120 84" aria-hidden="true" focusable="false">
            <rect className="shell-upright-from" x={34} y={3} width={52} height={78} rx={6} />
            <rect className="shell-upright-to" x={3} y={16} width={114} height={52} rx={6} />
          </svg>
          <Heading level={2} size={36}>
            <span id={heading}>Best viewed in landscape</span>
          </Heading>
          <p>Turn your tablet sideways to fit the neck and the tab. This closes by itself.</p>
          <Button onClick={() => setKept(true)}>Keep it upright</Button>
        </>
      ) : null}
    </dialog>
  );
}
