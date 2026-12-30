import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, Heading } from "../design";
import { sheetOpened } from "../parts/openSheets";
import { setInstallAsked, useInstallAsked } from "../session";
import { askToInstall, useBestAsApp } from "./install";
import { InstallSteps, Sign } from "./InstallSteps";

/** Whether it shows: a phone or a tablet, in a browser that can make the site an app, that has not been told. */
export function useAppOffer(): boolean {
  const way = useBestAsApp();
  const asked = useInstallAsked();
  return way !== null && asked === "no";
}

/** The Share button in the bar of a browser, and the line to press in the menu it opens. */
function ShareMenu(): ReactNode {
  return (
    <svg className="shell-app-picture" viewBox="0 0 360 132" aria-hidden="true" focusable="false">
      <rect x={2} y={40} width={136} height={40} rx={8} />
      <rect className="shell-app-quiet" x={12} y={50} width={72} height={20} rx={10} />
      <circle className="shell-app-press" cx={112} cy={60} r={17} />
      <path transform="translate(100 47.5)" d="M8 9H4V22H20V9H16M12 15V2M7.5 6.5L12 2L16.5 6.5" />
      <path d="M146 60H168M161 53L168 60L161 67" />
      <rect x={176} y={2} width={182} height={128} rx={8} />
      <path className="shell-app-thin" d="M176 44H358M176 88H358" />
      <rect className="shell-app-quiet" x={190} y={17} width={76} height={12} rx={6} />
      <rect className="shell-app-press" x={177.5} y={45} width={179} height={42} />
      <text x={190} y={72}>
        Add to Home Screen
      </text>
      <path transform="translate(328 55) scale(0.9)" d="M3 3H21V21H3ZM12 7.5V16.5M7.5 12H16.5" />
      <rect className="shell-app-quiet" x={190} y={103} width={104} height={12} rx={6} />
    </svg>
  );
}

/**
 * Says once, over the page, that the site is best as an app, on a phone or a tablet that has it open in a browser: with a picture
 * of where to press on an iPhone or an iPad, and with the browser's own question elsewhere. Closed, it does not come back on this
 * device; Install app stays in the bar. It is outside the app itself, which is hidden on a phone held upright.
 */
export function BestAsApp(): ReactNode {
  const way = useBestAsApp();
  const open = useAppOffer();
  const [all, setAll] = useState(false);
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
  if (!open) return null;
  return (
    <div className="op shell-over">
      <dialog
        ref={dialog}
        className="shell-app"
        data-part="best-as-app"
        aria-labelledby={heading}
        onCancel={(e) => {
          e.preventDefault();
          setInstallAsked();
        }}
      >
        <div className="shell-app-head">
          <Heading level={2} size={36}>
            <span id={heading}>Works best as an app</span>
          </Heading>
          <Button aria-label="Close, and use it in the browser" onClick={setInstallAsked}>
            <svg className="shell-app-x" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <path d="M3 3L17 17M17 3L3 17" />
            </svg>
          </Button>
        </div>
        {way === "ask" ? (
          <>
            <p>A bigger neck and tab, with no browser bars, and its own icon.</p>
            <Button
              large
              onClick={() => {
                setInstallAsked();
                askToInstall();
              }}
            >
              Install app
            </Button>
          </>
        ) : all ? (
          <InstallSteps />
        ) : (
          <>
            <p>A bigger neck and tab, with no browser bars, and its own icon.</p>
            <ShareMenu />
            <p>
              Press <strong>Share</strong> <Sign of="share" /> in the bar of the browser, then <strong>Add to Home Screen</strong>. No Share there? It is behind the three dots.
            </p>
            <Button onClick={() => setAll(true)}>All the steps</Button>
          </>
        )}
      </dialog>
    </div>
  );
}
