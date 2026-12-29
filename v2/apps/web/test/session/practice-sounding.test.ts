import { describe, expect, it } from "vitest";
import { must, sessionRig, type SessionRig } from "./rig";

/** An arpeggio with no shape on the neck: the drill through the keys cannot be made of it. */
const NO_SHAPE = { kind: "arpeggio", quality: "maj9", shape: "up", pace: 2 } as const;
/** Long enough for the click's timer to stop it, a little after the minute that is logged first. */
const TIMER_SECONDS = 70;

type Kind = "click" | "strumming" | "scale" | "keys";
type State = "silent" | Kind;

const history = (r: SessionRig) => r.session.practice.getState().history;
const minutes = (r: SessionRig): number => history(r).reduce((sum, e) => sum + e.minutes, 0);

/** What the screen is told sounds, the three ways it is told. */
function sounds(r: SessionRig): { playing: string | null; click: boolean; strumming: boolean } {
  const s = r.session.practice.getState();
  return { playing: s.playing, click: s.metronome.running, strumming: s.strumming.sounding };
}

const told = (state: State) => ({ playing: state === "silent" ? null : state, click: state === "click", strumming: state === "strumming" });

/** A session where `state` has sounded for just over a minute, so that there is an entry of it. */
async function sounding(state: State): Promise<SessionRig> {
  const r = await sessionRig();
  const { commands } = r.session.practice;
  commands.setTimer(TIMER_SECONDS);
  if (state !== "silent") must(commands.start(state));
  r.world.seconds(61);
  expect(sounds(r)).toEqual(told(state));
  return r;
}

interface Action {
  name: string;
  act(r: SessionRig): void;
  /** What sounds afterwards. */
  after(was: State): State;
}

const ACTIONS: readonly Action[] = [
  ...(["click", "strumming", "scale", "keys"] as const).map(
    (kind): Action => ({ name: `start ${kind}`, act: (r) => void must(r.session.practice.commands.start(kind)), after: () => kind }),
  ),
  { name: "stop", act: (r) => r.session.practice.commands.stop(), after: () => "silent" },
  { name: "changeDrill", act: (r) => void must(r.session.practice.commands.changeDrill("click")), after: () => "silent" },
  { name: "the click's timer", act: (r) => r.world.seconds(15), after: (was) => (was === "click" ? "silent" : was) },
  {
    name: "a change to a drill that cannot be made",
    act: (r) => void must(r.session.practice.commands.setKeys({ thing: NO_SHAPE })),
    after: (was) => (was === "keys" ? "silent" : was),
  },
  {
    name: "start of a drill that cannot be made",
    act(r) {
      // Set up first, which by itself ends a drill through the keys.
      must(r.session.practice.commands.setKeys({ thing: NO_SHAPE }));
      expect(r.session.practice.commands.start("keys")).toMatchObject({ ok: false });
    },
    after: () => "silent",
  },
];

describe("practice: what sounds", () => {
  for (const was of ["silent", "click", "strumming", "scale", "keys"] as const) {
    it.each(ACTIONS)(`${was}, then $name`, async ({ act, after }) => {
      const r = await sounding(was);
      act(r);
      const now = after(was);
      expect(sounds(r)).toEqual(told(now));
      // Past what was already handed to the audio clock.
      r.world.seconds(1);
      const handed = r.sink.handedOver().length;
      const logged = minutes(r);
      r.world.seconds(5);
      if (now === "silent") {
        expect(r.sink.handedOver().length).toBe(handed);
        r.world.seconds(120);
        r.session.practice.commands.stop();
        expect(minutes(r)).toBe(logged);
      } else {
        expect(r.sink.handedOver().length).toBeGreaterThan(handed);
      }
    });
  }

  it("logs a drill that stops by itself up to then, and nothing after", async () => {
    const r = await sessionRig();
    const { commands } = r.session.practice;
    must(commands.start("keys"));
    r.world.seconds(100);
    must(commands.setKeys({ thing: NO_SHAPE }));
    expect(sounds(r)).toEqual(told("silent"));
    expect(history(r).map((e) => e.minutes)).toEqual([2]);
    r.world.seconds(600);
    commands.stop();
    expect(history(r).map((e) => e.minutes)).toEqual([2]);
    expect(r.session.practice.getState().log.todayMinutes).toBe(2);
  });

  it("goes on counting, from now and into a new entry, when the entry of what sounds is deleted", async () => {
    const r = await sessionRig();
    const { commands } = r.session.practice;
    must(commands.start("click"));
    r.world.seconds(130);
    const first = history(r)[0]?.id ?? "";
    must(commands.deleteEntry(first));
    expect(history(r)).toHaveLength(0);
    expect(sounds(r)).toEqual(told("click"));
    r.world.seconds(59);
    expect(history(r)).toHaveLength(0);
    r.world.seconds(2);
    expect(history(r)).toMatchObject([{ title: "Just a click", minutes: 1 }]);
    expect(history(r)[0]?.id).not.toBe(first);
    commands.stop();
    expect(history(r).map((e) => e.minutes)).toEqual([1]);
    expect(r.session.practice.getState().log.todayMinutes).toBe(1);
  });
});
