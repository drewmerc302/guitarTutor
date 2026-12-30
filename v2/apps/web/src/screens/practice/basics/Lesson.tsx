import { useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { Lists, Rail, useDensity, useScale } from "../../../design";
import { Swatch } from "../../../neck";
import { FingerLegend } from "../../../parts";
import { useExplore } from "../../../session";
import { ExploreNeck } from "../../explore/ExploreNeck";
import { frameSize, SHORT_WINDOW } from "../../explore/size";
import { StatusProvider } from "../../explore";
import { PageHead } from "../TopicHead";
import { TunerButton } from "../Tuner";
import { useThin } from "../useWidth";

/** The frame of a page: its name and what little there is to choose on the left, and the page itself. */
export function Lesson({ name, back, rail, main, children }: { readonly name: string; readonly back?: { readonly name: string; readonly href: string }; readonly rail?: ReactNode; readonly main?: Ref<HTMLDivElement>; readonly children: ReactNode }): ReactNode {
  const density = useDensity();
  const thin = useThin();
  const { state } = useExplore();
  return (
    <StatusProvider state={state}>
      <div className="explore-host">
        <div className="explore" data-density={density} data-thin={thin ? "" : undefined}>
          <Rail label="Choose" className="explore-rail">
            <Lists on={thin}>
              <PageHead name={name} {...(back === undefined ? {} : { back })} />
              {rail}
              <TunerButton />
            </Lists>
          </Rail>
          <div className="explore-main basics-main" ref={main}>
            {children}
          </div>
        </div>
      </div>
    </StatusProvider>
  );
}

/** What is on the neck, and a line about it. */
export function LessonTitle({ name, line }: { readonly name: string; readonly line: string }): ReactNode {
  return (
    <header className="basics-title">
      <h2 data-part="drill-name">{name}</h2>
      <p>{line}</p>
    </header>
  );
}

const ROOT = "root";

/** What the numbers and colors stand for, and what the note in a ring is. */
export function LessonFingers({ ring }: { readonly ring: string }): ReactNode {
  return (
    <div className="basics-fingers" role="group" aria-label="What the numbers and colors mean">
      <span>Number and color: which finger</span>
      <FingerLegend compact />
      <span className="basics-ring">
        <Swatch colorKey="role:root" role={ROOT} fingers />
        {ring}
      </span>
    </div>
  );
}

/** The neck, as wide as the page and as high as what stands over and under it leaves. `across` is told the width. */
export function LessonNeck({ onAcross, steady = false }: { readonly onAcross?: (across: number) => void; /** It does not light with the notes. */ readonly steady?: boolean }): ReactNode {
  const { state, commands } = useExplore();
  const scale = useScale();
  const host = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ across: 916, room: 0 });
  useLayoutEffect(() => {
    const read = (): void => {
      const neck = host.current;
      const area = neck?.closest<HTMLElement>(".explore-neck-area");
      const main = neck?.closest<HTMLElement>(".basics-main");
      if (neck === null || area === null || area === undefined || main === null || main === undefined) return;
      const style = getComputedStyle(main);
      const after = [...main.children].slice([...main.children].indexOf(area) + 1) as HTMLElement[];
      const under = after.reduce((sum, el) => sum + el.offsetHeight + (parseFloat(style.rowGap) || 0), parseFloat(style.paddingBottom) || 0);
      const next = { across: neck.clientWidth, room: Math.max(0, Math.floor(window.innerHeight - neck.getBoundingClientRect().top - window.scrollY - under)) };
      setBox((was) => (was.across === next.across && was.room === next.room ? was : next));
      onAcross?.(next.across);
    };
    read();
    window.addEventListener("resize", read);
    const watch = new ResizeObserver(read);
    for (const el of host.current?.closest(".basics-main")?.children ?? []) watch.observe(el);
    return () => {
      window.removeEventListener("resize", read);
      watch.disconnect();
    };
  });
  const across = Math.max(1, Math.floor(box.across / scale));
  const size = frameSize(state.neck, across, box.room / scale, window.innerHeight < SHORT_WINDOW);
  return <ExploreNeck state={state} commands={commands} host={host} across={across} size={size} paged={false} steady={steady} />;
}

