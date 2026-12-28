/** Puts the parts of the session together. */

import { OK, createCore, refuse } from "./core";
import type { SessionDeps } from "./deps";
import { createExplorer, type Explorer } from "./explore";
import { DEMO_ID, createLibrary, type Library } from "./library";
import { createPlayer, type Loaded, type Player } from "./play";
import { FIRST_TEMPO, createPractice, type Practice } from "./practice";
import { createShell } from "./shell";
import type { Door, Screen, Session } from "./types";

const SCREENS: readonly Screen[] = ["play", "explore", "practice", "library"];
const A = { letter: "A", accidental: 0 } as const;

/** Builds the app's one session on its dependencies. Nothing sounds, and no audio engine is made, before a command needs it. */
export function createSession(deps: SessionDeps): Session {
  const core = createCore(deps);
  const explorer = createExplorer(core);
  // The drill in Practice has a view of its own, so that nothing Explore shows is read there (UX-03a).
  const drill = createExplorer(core, "practice-exercise");

  // The parts call each other only from commands, when all of them exist.
  const parts: { library?: Library; player?: Player; practice?: Practice } = {};
  const showInPlayer = (loaded: Loaded): void => {
    parts.player?.load(loaded);
    deps.navigate("play");
  };

  const library = createLibrary(core, {
    explorer,
    play: showInPlayer,
    openInPlayer: (id) => player.commands.openItem(id),
    onItemChanged: (id, title) => parts.player?.itemChanged(id, title),
  });
  parts.library = library;
  const player = createPlayer(core, {
    open: library.open,
    silenceOthers: () => parts.practice?.silence(),
    bookmarks: library.bookmarks,
    setBookmarks: library.setBookmarks,
  });
  parts.player = player;
  const practice = createPractice(core, {
    explorer,
    drill,
    play: showInPlayer,
    silencePlayer: player.pause,
    add: library.add,
    titles: library.titles,
  });
  parts.practice = practice;
  library.onStale(practice.refresh);
  library.onStale(player.refresh);
  /** A minor pentatonic, box 1, on a view of the neck: the first thing Explore and the drill show. */
  const aMinorBox1 = (view: Explorer): void => {
    view.commands.setLens({ type: "scale", scale: "minor-pentatonic" });
    view.commands.setKey(A, "aeolian");
    view.commands.setPositionSystem("box");
  };
  /** The drill on the page is that scale at the first tempo, with no speed trainer, ready to start. */
  const firstDrill = (): void => {
    practice.commands.changeDrill("scale");
    aMinorBox1(drill);
    practice.commands.setTrainer(null);
    practice.commands.setTempo(FIRST_TEMPO);
  };

  const shell = createShell(core, {
    player,
    practice,
    silence() {
      practice.silence();
      player.pause();
    },
    async door(door: Door) {
      switch (door) {
        case "learn":
          aMinorBox1(explorer);
          core.deps.navigate("explore");
          return OK;
        case "practice":
          firstDrill();
          core.deps.navigate("practice");
          return OK;
        case "play": {
          if (!library.getState().demo.here) {
            core.deps.navigate("play");
            return OK;
          }
          const opened = await player.commands.openItem(DEMO_ID);
          return opened.ok ? OK : opened.reason === "replaced" ? OK : refuse(opened.reason, opened.message);
        }
      }
    },
    startOver(screen) {
      if (screen === "play") {
        player.commands.pause();
        player.commands.clearLoop();
        player.commands.setSpeed(1);
        // The loop is gone, so this is the start of the piece.
        player.commands.backToStart();
      } else if (screen === "practice") firstDrill();
      else if (screen === "explore") aMinorBox1(explorer);
    },
  });
  const keptScreen = core.kept("screen");
  /** The screen the last visit ended on, if it left one that is a screen. */
  const left = ((): Screen | null => {
    const text = keptScreen.read();
    return SCREENS.find((s) => s === text) ?? null;
  })();

  const loaded = Promise.all([core.load(), library.load()]).then(() => undefined);
  // The player goes back to where the last visit was once the Library is read, and `ready` waits for that.
  const ready = loaded.then(
    () => player.restore(true),
    () => player.restore(false).then(() => loaded),
  );

  /** One line about what came back on a screen, or `null` when there is nothing to say. */
  function restoredWords(screen: Screen): { screen: Screen; text: string } | null {
    const say = (what: string): { screen: Screen; text: string } => ({ screen, text: `Back where you left off: ${what}.` });
    if (screen === "play") {
      const { status, nowPlaying, transport } = player.getState();
      if (status !== "ready" || nowPlaying === null || transport === null) return null;
      const speed = Math.round(transport.speed * 100);
      const loop = transport.loop;
      const parts = [
        nowPlaying.title,
        `bar ${String(transport.bar)}`,
        ...(speed < 100 ? [`at ${String(speed)}% speed`] : []),
        ...(loop === null ? [] : [loop.fromBar === loop.toBar ? `looping bar ${String(loop.fromBar)}` : `looping bars ${String(loop.fromBar)} to ${String(loop.toBar)}`]),
      ];
      return say(parts.join(", "));
    }
    if (screen === "practice") {
      const { drill: now, tempo, metronome } = practice.getState();
      return say(`${now.title}, at ${String(tempo)} bpm${metronome.trainer === null ? "" : ", speeding up by itself"}`);
    }
    if (screen === "explore") return say(explorer.getState().title);
    return null;
  }

  return {
    play: player,
    explore: explorer,
    practice,
    library,
    shell,
    ready,
    left,
    async restore() {
      await ready;
      const screen = left ?? "library";
      shell.setRestored(restoredWords(screen));
      return screen;
    },
    enterScreen(screen) {
      keptScreen.write(screen);
      shell.shown(screen);
      const from = core.screen();
      if (from === screen) return;
      if (from === "play") player.leave();
      if (from === "practice") practice.silence();
      if (from === "explore") explorer.silence();
      core.setScreen(screen);
    },
    setWindowSize: shell.setWindowSize,
    async flush() {
      await Promise.all([core.flush(), library.settled()]);
    },
    dispose() {
      shell.dispose();
      practice.dispose();
      player.dispose();
      core.dismissToast();
      library.dispose();
      core.storage.close();
    },
  };
}
