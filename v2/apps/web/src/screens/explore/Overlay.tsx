import type { NoteName } from "@gt/contracts";
import { useEffect, useRef, type ReactNode } from "react";
import { Button, Select } from "../../design";
import { Sheet } from "../../parts";
import type { ExploreCommands, ExploreState, OverlayChoice } from "../../session";

const sameNote = (a: NoteName, b: NoteName): boolean => a.letter === b.letter && a.accidental === b.accidental;

/** The root of a lens as the pickers say it: the key's own note when none is chosen. */
function rootLabel(roots: ExploreState["roots"], root: NoteName | undefined): string {
  return (roots.find((r) => root !== undefined && sameNote(r.note, root)) ?? roots[0])?.label ?? "";
}

/**
 * One lens over the first, a scale or a chord, chosen in a sheet: in the toolbar over the neck (DX-05), "Add overlay",
 * or what is laid over with the ways to change it and take it away. `open` is the screen's, so that More can open it too.
 */
export function OverlayControls({
  state,
  commands,
  open,
  onOpen,
  sheet = true,
}: {
  state: ExploreState;
  commands: ExploreCommands;
  open: boolean;
  onOpen(open: boolean): void;
  /** The sheet is drawn here; false where the controls are in More, which closes before the sheet opens (the screen draws it then). */
  sheet?: boolean;
}): ReactNode {
  const { overlay } = state;
  // The button that opens the sheet is not always the one that is there when it closes: after a pick Add becomes Change, and after Remove it is Add again. The focus goes to whichever is there, never to the page.
  const area = useRef<HTMLSpanElement>(null);
  const back = useRef(false);
  useEffect(() => {
    if (!back.current || open) return;
    back.current = false;
    area.current?.querySelector<HTMLElement>("[data-overlay-open]")?.focus();
  });
  return (
    <span className="explore-overlay" ref={area}>
      {overlay === null ? (
        <Button data-overlay-open="" aria-haspopup="dialog" aria-label="Add overlay" onClick={() => onOpen(true)}>
          + Add overlay
        </Button>
      ) : (
        <>
          <span className="explore-overlay-name">
            Over it <strong>{overlay.title}</strong>
          </span>
          <Button data-overlay-open="" aria-haspopup="dialog" aria-label="Change overlay" onClick={() => onOpen(true)}>
            Change
          </Button>
          <Button
            aria-label="Remove overlay"
            onClick={() => {
              back.current = true;
              commands.clearOverlay();
            }}
          >
            Remove
          </Button>
        </>
      )}
      {sheet ? (
        <OverlaySheet
          state={state}
          commands={commands}
          open={open}
          onClose={() => {
            back.current = true;
            onOpen(false);
          }}
        />
      ) : null}
    </span>
  );
}

/** The sheet where the overlay is chosen. */
export function OverlaySheet({ state, commands, open, onClose }: { state: ExploreState; commands: ExploreCommands; open: boolean; onClose(): void }): ReactNode {
  return (
    <Sheet open={open} onClose={onClose} title="Overlay">
      <OverlayPicker state={state} commands={commands} />
    </Sheet>
  );
}

const NONE = "";

function OverlayPicker({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const choice: OverlayChoice | undefined = state.overlay?.choice;
  const chord = choice?.type === "chord" ? choice : undefined;
  const set = (next: OverlayChoice): void => {
    commands.setOverlay(next);
  };
  return (
    <div className="explore-picker">
      <p className="explore-hint">Lay a second scale or chord over the first. Cyan is the first, yellow the second, green where they meet.</p>
      <Select
        label="Scale"
        options={[{ value: NONE, label: "Choose a scale" }, ...state.picker.scales.map((s) => ({ value: s.id as string, label: s.name }))]}
        value={choice?.type === "scale" ? choice.scale : NONE}
        onChange={(id) => {
          const scale = state.picker.scales.find((s) => s.id === id);
          if (scale !== undefined) set({ type: "scale", scale: scale.id });
        }}
      />
      <Select
        label="Chord type"
        options={[{ value: NONE, label: "Choose a chord type" }, ...state.qualities.map((q) => ({ value: q.value as string, label: q.label }))]}
        value={chord?.quality ?? NONE}
        onChange={(id) => {
          const quality = state.qualities.find((q) => q.value === id);
          if (quality !== undefined) set(chord?.root === undefined ? { type: "chord", quality: quality.value } : { type: "chord", root: chord.root, quality: quality.value });
        }}
      />
      {chord === undefined ? null : (
        <Select
          label="Chord root"
          options={state.roots.map((r) => ({ value: r.label, label: r.label }))}
          value={rootLabel(state.roots, chord.root)}
          onChange={(l) => {
            const root = state.roots.find((r) => r.label === l);
            if (root !== undefined) set({ type: "chord", root: root.note, quality: chord.quality });
          }}
        />
      )}
    </div>
  );
}
