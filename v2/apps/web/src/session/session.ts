/** Puts the parts of the session together. */

import { createCore } from "./core";
import type { SessionDeps } from "./deps";
import { createExplorer } from "./explore";
import { createLibrary, type Library } from "./library";
import { createPlayer, type Loaded, type Player } from "./play";
import { createPractice, type Practice } from "./practice";
import { createShell } from "./shell";
import type { Session } from "./types";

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
  const player = createPlayer(core, { open: library.open, silenceOthers: () => parts.practice?.silence() });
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
  const shell = createShell(core, {
    player,
    practice,
    silence() {
      practice.silence();
      player.pause();
    },
  });

  const loaded = Promise.all([core.load(), library.load()]).then(() => undefined);
  // The player goes back to where the last visit was once the Library is read, and `ready` waits for that.
  const ready = loaded.then(
    () => player.restore(true),
    () => player.restore(false).then(() => loaded),
  );

  return {
    play: player,
    explore: explorer,
    practice,
    library,
    shell,
    ready,
    left: null,
    restore: () => Promise.resolve("library"),
    enterScreen(screen) {
      const from = core.screen();
      if (from === screen) return;
      if (from === "play") player.leave();
      if (from === "practice") practice.silence();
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
      deps.importHost.dispose();
      core.storage.close();
    },
  };
}
