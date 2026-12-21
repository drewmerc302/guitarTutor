/** The small amount of state machinery the facades share. No framework. */

import type { Facade } from "./types";

export interface Emitter {
  emit(): void;
  subscribe(listener: () => void): () => void;
}

/** Listeners that are told one after the other; one that throws is reported and the others still run. */
export function createEmitter(): Emitter {
  const listeners = new Set<() => void>();
  return {
    emit() {
      for (const listener of [...listeners]) {
        try {
          listener();
        } catch (error) {
          console.error("session: a listener threw", error);
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** True when both objects have the same fields, compared by identity. */
export function sameFields(a: object, b: object): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  );
}

/** Remembers the last result under each name while its inputs are the same objects. */
export type Memo = <T>(name: string, inputs: readonly unknown[], make: () => T) => T;

export function createMemo(): Memo {
  const cells = new Map<string, { inputs: readonly unknown[]; value: unknown }>();
  return <T>(name: string, inputs: readonly unknown[], make: () => T): T => {
    const cell = cells.get(name);
    if (cell !== undefined && cell.inputs.length === inputs.length && cell.inputs.every((v, i) => Object.is(v, inputs[i]))) return cell.value as T;
    const value = make();
    cells.set(name, { inputs, value });
    return value;
  };
}

/** A facade whose state is worked out from the session's own variables. */
export interface View<S extends object, C> extends Facade<S, C> {
  /** Something the state is made from has changed. */
  refresh(): void;
  /** Told at every refresh, before anyone has worked the state out: for parts that read this one. */
  onStale(listener: () => void): () => void;
}

/**
 * The state is built when it is read, or at once when somebody listens. A new
 * state equal to the old one field by field is dropped, so `build` keeps the
 * parts that did not change (see {@link createMemo}) and readers are not woken
 * for nothing.
 */
export function createView<S extends object, C>(build: () => S, commands: C): View<S, C> {
  const { emit, subscribe } = createEmitter();
  const staleness = createEmitter();
  let state: S | undefined;
  let stale = true;
  let listening = 0;
  /** The state the listeners know: another part may have had a newer one built before they are told. */
  let told: S | undefined;
  const settle = (): void => {
    if (!stale && state !== undefined) return;
    stale = false;
    const next = build();
    if (state === undefined || !sameFields(state, next)) state = next;
  };
  return {
    commands,
    getState() {
      settle();
      return state as S;
    },
    subscribe(listener) {
      settle();
      if (listening === 0) told = state;
      listening++;
      const stop = subscribe(listener);
      let on = true;
      return () => {
        if (on) listening--;
        on = false;
        stop();
      };
    },
    onStale: staleness.subscribe,
    refresh() {
      stale = true;
      staleness.emit();
      if (listening === 0) return;
      settle();
      if (state === told) return;
      told = state;
      emit();
    },
  };
}
