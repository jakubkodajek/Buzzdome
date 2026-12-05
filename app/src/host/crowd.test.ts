import { describe, expect, it } from "vitest";
import { chunks, LEADERBOARD_COLUMNS, LEADERBOARD_ROWS, leaderboardPages, longestWord, MAX_WAITING_CELLS, queueStrip, registerCells, waitingBuzzers, waitingStrip } from "./crowd";

describe("waitingStrip", () => {
  it("gives every waiting buzzer a cell while they fit, in more rows as more wait", () => {
    expect(waitingStrip(0)).toEqual({ rows: 2, shown: 0, more: 0 });
    expect(waitingStrip(20)).toEqual({ rows: 2, shown: 20, more: 0 });
    expect(waitingStrip(21)).toEqual({ rows: 3, shown: 21, more: 0 });
    expect(waitingStrip(34)).toEqual({ rows: 3, shown: 34, more: 0 });
    expect(waitingStrip(MAX_WAITING_CELLS)).toEqual({ rows: 3, shown: MAX_WAITING_CELLS, more: 0 });
  });

  it("keeps to three rows of numbers big enough to find one's own, however many wait", () => {
    for (let waiting = 21; waiting <= 100; waiting += 1) expect(waitingStrip(waiting).rows, `${waiting}`).toBe(3);
  });

  it("past the strip's cells counts the rest in its last cell, so no buzzer goes unmentioned", () => {
    expect(waitingStrip(MAX_WAITING_CELLS + 1)).toEqual({ rows: 3, shown: MAX_WAITING_CELLS - 1, more: 2 });
    expect(waitingStrip(60)).toEqual({ rows: 3, shown: MAX_WAITING_CELLS - 1, more: 60 - MAX_WAITING_CELLS + 1 });
    expect(waitingStrip(100)).toEqual({ rows: 3, shown: MAX_WAITING_CELLS - 1, more: 100 - MAX_WAITING_CELLS + 1 });
  });
});

describe("leaderboardPages", () => {
  const teams = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

  it("cuts a list in pieces", () => {
    expect(chunks([], 3)).toEqual([]);
    expect(chunks([1, 2, 3, 4], 3)).toEqual([[1, 2, 3], [4]]);
  });

  it("puts every team on a page, in ranking order, columns of ten", () => {
    expect(leaderboardPages(teams(8))).toEqual([[teams(8)]]);
    const pages = leaderboardPages(teams(47));
    expect(pages.map((page) => page.map((column) => column.length))).toEqual([[10, 10], [10, 10], [7]]);
    expect(pages.flat(2)).toEqual(teams(47));
    expect(LEADERBOARD_ROWS * LEADERBOARD_COLUMNS).toBe(20);
  });
});

describe("queueStrip", () => {
  const turns = (states: ("answering" | "wrong" | "right" | "waiting")[]) => states.map((state, i) => ({ buzzer: i + 1, state }));

  it("shows every buzz while they fit", () => {
    const few = turns(["wrong", "answering", "waiting"]);
    expect(queueStrip(few)).toEqual({ shown: few, more: 0 });
  });

  it("keeps the one answering, the wrong one before it and the next waiting, and counts the rest", () => {
    const { shown, more } = queueStrip(turns(["wrong", "wrong", "answering", ...Array(17).fill("waiting")]));
    expect(shown.map((turn) => turn.buzzer)).toEqual([2, 3, 4]);
    expect(more).toBe(17);
  });

  it("keeps the last one judged when none answers, and the first waiting when the first answers", () => {
    expect(queueStrip(turns(["wrong", "wrong", "wrong", "wrong", "wrong"])).shown.map((turn) => turn.buzzer)).toEqual([3, 4, 5]);
    expect(queueStrip(turns(["answering", "waiting", "waiting", "waiting", "waiting"])).shown.map((turn) => turn.buzzer)).toEqual([1, 2, 3]);
  });

  it("keeps the next team in turn when none is lit and some still wait", () => {
    expect(queueStrip(turns(["wrong", "wrong", "wrong", "waiting", "waiting"])).shown.map((turn) => turn.buzzer)).toEqual([2, 3, 4]);
    expect(queueStrip(turns(["waiting", "waiting", "waiting", "waiting"])).shown.map((turn) => turn.buzzer)).toEqual([1, 2, 3]);
  });
});

describe("longestWord", () => {
  it("counts the characters of a name's longest word, letters with diacritics as one", () => {
    expect(longestWord("Ředitelství pro nepřetržitou zábavu Šumperk")).toBe(12);
    expect(longestWord("Čeští Ježci")).toBe(5);
    expect(longestWord("")).toBe(0);
  });

  it("ends a word where a line may break: at a space and after a dash", () => {
    expect(longestWord("Ústav pro studium záhad, Ostrava-Poruba")).toBe(8);
    expect(longestWord("Zlatá Čeština — Špičkoví")).toBe(8);
    expect(longestWord("  Tým \t Dvacet ")).toBe(6);
  });
});

describe("waitingBuzzers", () => {
  it("lists the buzzers still to answer by number, not in the ranking order the view gives", () => {
    const player = (buzzer: number, answered = false, enabled = true) => ({ buzzer, answered, enabled });
    expect(waitingBuzzers([player(5), player(3), player(1, true), player(2), player(4), player(6, false, false)])).toEqual([2, 3, 4, 5]);
  });
});

describe("registerCells", () => {
  const on = (...buzzers: number[]) => buzzers.map((buzzer) => ({ buzzer }));
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

  it("numbers the buzzers from 1 to the highest registered, at least 20", () => {
    expect(registerCells([])).toEqual(range(1, 20));
    expect(registerCells(on(1, 5))).toEqual(range(1, 20));
    expect(registerCells(on(3, 42))).toEqual(range(1, 42));
    expect(registerCells(on(100))).toEqual(range(1, 100));
  });

  it("draws every registered buzzer above 100 too, in order, after the first 100", () => {
    expect(registerCells(on(1, 2, 3, 4, 5, 150))).toEqual([...range(1, 100), 150]);
    expect(registerCells(on(300, 7, 101, 65535))).toEqual([...range(1, 100), 101, 300, 65535]);
    // A buzzer registered twice (as a team edits) still gets one cell.
    expect(registerCells(on(150, 150))).toEqual([...range(1, 100), 150]);
  });
});
