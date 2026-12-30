import { useLayoutEffect, type ReactNode } from "react";
import type { BasicsPage } from "../../../session";
import { SaidProvider, StatusLine } from "../Status";
import { FirstChords } from "./FirstChords";
import { FirstScales } from "./FirstScales";
import { FirstSong, FirstSongs } from "./FirstSongs";
import { HowToPractice } from "./HowToPractice";
import "../../explore/explore.css";
import "../practice.css";
import "./basics.css";

/**
 * The pages for who has just begun: the drills of Practice with next to nothing to choose. They stand in the frame of the
 * full pages, on drills of their own (session/basics.ts).
 */
export function BasicsScreen({ page, song }: { readonly page: BasicsPage; readonly song: string | undefined }): ReactNode {
  useLayoutEffect(() => void window.scrollTo(0, 0), [page, song]);
  return (
    <SaidProvider>
      <StatusLine />
      <div className="practice-page" data-screen="practice" data-topic={page} data-view="drill">
        {page === "first-chords" ? <FirstChords /> : page === "first-scales" ? <FirstScales /> : page === "how-to-practice" ? <HowToPractice /> : song === undefined ? <FirstSongs /> : <FirstSong />}
      </div>
    </SaidProvider>
  );
}

