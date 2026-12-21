import { describe, expect, it } from "vitest";
import { NO_BATCH, enqueue, finishOne, placeWords, takeNext, type Batch } from "../../src/screens/library/queue";

describe("a run of files", () => {
  it("takes files in the order they were dropped", () => {
    let batch: Batch<string> = enqueue(NO_BATCH, ["a", "b", "c"]);
    expect(batch).toEqual({ waiting: ["a", "b", "c"], total: 3, done: 0 });
    const order: string[] = [];
    for (let next = takeNext(batch); next !== null; next = takeNext(batch)) {
      order.push(next.file);
      batch = finishOne(next.batch);
    }
    expect(order).toEqual(["a", "b", "c"]);
    expect(batch).toEqual(NO_BATCH);
  });

  it("says where the file in hand is only when there are several", () => {
    let batch: Batch<string> = enqueue(NO_BATCH, ["a"]);
    expect(placeWords(batch)).toBeNull();
    batch = enqueue(NO_BATCH, ["a", "b", "c"]);
    expect(placeWords(batch)).toBe("File 1 of 3");
    batch = finishOne(takeNext(batch)?.batch ?? batch);
    expect(placeWords(batch)).toBe("File 2 of 3");
    batch = finishOne(takeNext(batch)?.batch ?? batch);
    expect(placeWords(batch)).toBe("File 3 of 3");
  });

  it("adds files dropped while one is in hand to the same run", () => {
    let batch: Batch<string> = enqueue(NO_BATCH, ["a", "b"]);
    batch = takeNext(batch)?.batch ?? batch;
    batch = enqueue(batch, ["c"]);
    expect(batch).toEqual({ waiting: ["b", "c"], total: 3, done: 0 });
    expect(placeWords(batch)).toBe("File 1 of 3");
  });

  it("starts a new run from one when the last one is over", () => {
    let batch: Batch<string> = enqueue(NO_BATCH, ["a", "b"]);
    for (let next = takeNext(batch); next !== null; next = takeNext(batch)) batch = finishOne(next.batch);
    batch = enqueue(batch, ["c"]);
    expect(batch).toEqual({ waiting: ["c"], total: 1, done: 0 });
  });

  it("has nothing to take from an empty run, and ignores a finish that nothing waits for", () => {
    expect(takeNext(NO_BATCH)).toBeNull();
    expect(finishOne(NO_BATCH)).toEqual(NO_BATCH);
  });

  it("can drop what has not started", () => {
    const batch = enqueue(NO_BATCH, ["a", "b", "c"]);
    const first = takeNext(batch);
    expect(first?.batch.waiting).toEqual(["b", "c"]);
  });
});
