import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NeckView } from "../../src/neck";
import { ChordDiagram, NowNext, StrumGrid, TabRibbon, Toast } from "../../src/parts";
import { BLUES, importFixture, must, sessionRig, textFile, type SessionRig } from "./rig";

/** The blues, open in the player. */
async function playing(): Promise<SessionRig> {
  const r = await sessionRig();
  must(await r.session.library.commands.openItem(await importFixture(r, BLUES)));
  return r;
}

const frame = (r: SessionRig) => {
  const f = r.session.play.frame.get();
  if (f === null) throw new Error("nothing is loaded");
  return f;
};

describe("what the shared parts need from the session", () => {
  it("fits their props", async () => {
    const r = await playing();
    const { play, practice, shell } = r.session;
    play.commands.seekBar(4);
    play.commands.loopCurrentBar();
    const f = frame(r);
    const ribbon = createElement(TabRibbon, {
      ribbon: f.ribbon,
      span: f.span,
      loop: play.getState().transport?.loop,
      width: 1180,
      onSeek: play.commands.seekToTick,
      onLoop: play.commands.setLoop,
    });
    expect(renderToString(ribbon)).toContain("start of bar 4");
    const { neck, markers, strings, title, nowMs, cut, bends, vibrato } = f;
    const size = { width: 1180, height: 400 };
    expect(renderToString(createElement(NeckView, { neck, markers, strings, size, title, mode: "play", nowMs, cut, bends, vibrato }))).toContain("svg");
    const { commands } = r.session.library;
    must(commands.addChord("Am"));
    must(commands.openInPlayer());
    const { nowNext } = play.getState();
    if (nowNext === null) throw new Error("a progression has chords");
    expect(renderToString(createElement(NowNext, { vm: nowNext }))).toContain("Now");

    const { exercise, strumming } = practice.getState();
    const diagram = strumming.progression.chords[0]?.diagram ?? null;
    if (exercise.preview === null || diagram === null) throw new Error("nothing to preview");
    expect(renderToString(createElement(TabRibbon, { ...exercise.preview, form: "still", width: 600 }))).toContain("svg");
    expect(renderToString(createElement(ChordDiagram, { vm: diagram }))).toContain("svg");
    expect(renderToString(createElement(StrumGrid, { vm: { ...strumming.grid, current: practice.beat.get().strumSlot } }))).toContain("svg");
    expect(renderToString(createElement(Toast, { message: shell.getState().toast }))).toContain("status");
  });

  it("gives the ribbon whole bars, from the one before to two after, and the same span while they hold", async () => {
    const r = await playing();
    const { commands } = r.session.play;
    commands.seekBar(5);
    commands.play();
    r.world.seconds(0.5);
    const a = frame(r);
    r.world.advance(100);
    const b = frame(r);
    expect(b).not.toBe(a);
    expect(b.span).toBe(a.span);
    expect(b.ribbon.glyphs).toBe(a.ribbon.glyphs);
    expect(a.ribbon.bars.map((bar) => bar.index + 1)).toEqual([4, 5, 6, 7]);
    const [first, last] = [a.ribbon.bars[0], a.ribbon.bars[a.ribbon.bars.length - 1]];
    expect([first?.x0, last?.x1]).toEqual([0, 1]);
  });

  it("cuts on a seek, a loop's return and a new piece, and never on an ordinary move of the camera", async () => {
    const r = await sessionRig();
    const id = await importFixture(r, BLUES);
    // Low on the neck, then high: the camera has to follow.
    const bar = (fret: number): string => `${String(fret)}.3 ${String(fret + 2)}.3 ${String(fret)}.2 ${String(fret + 2)}.2`;
    const { importFile, acceptImport } = r.session.library.commands;
    must(await importFile(textFile("far.atex", `\\title "Far"\n\\tempo 120\n.\n:4 ${[2, 2, 14, 14].map(bar).join(" | ")}\n`)));
    const far = await acceptImport();
    must(far);
    must(await r.session.library.commands.openItem(far.id ?? ""));
    const { commands } = r.session.play;
    commands.play();
    r.world.seconds(1);
    const start = frame(r);
    const necks = new Set([start.neck]);
    while (r.session.play.getState().transport?.playing === true) {
      r.world.advance(200);
      necks.add(frame(r).neck);
      expect(frame(r).cut).toBe(start.cut);
    }
    expect(necks.size).toBeGreaterThan(1);

    commands.seekBar(2);
    const sought = frame(r).cut;
    expect(sought).not.toBe(start.cut);

    commands.loopCurrentBar();
    commands.play();
    let before = frame(r);
    let returns = 0;
    for (let i = 0; i < 400; i++) {
      r.world.advance(20);
      const now = frame(r);
      if (now.tick < before.tick) {
        returns++;
        expect(now.cut).not.toBe(before.cut);
      } else expect(now.cut).toBe(before.cut);
      before = now;
    }
    expect(returns).toBeGreaterThan(0);

    commands.pause();
    const paused = frame(r).cut;
    must(await commands.openItem(id));
    expect(frame(r).cut).not.toBe(paused);
  });

  it("gives every toast its own id, also with the same words", async () => {
    const r = await sessionRig();
    const { commands } = r.session.explore;
    must(commands.saveLens("Box"));
    const first = r.session.shell.getState().toast;
    must(commands.saveLens("Box"));
    const second = r.session.shell.getState().toast;
    expect(second?.text).toBe(first?.text);
    expect(second?.id).not.toBe(first?.id);
  });
});
