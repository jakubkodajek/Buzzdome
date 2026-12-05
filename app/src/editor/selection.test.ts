import { describe, expect, it } from "vitest";
import type { Quiz, Slide } from "../types";
import { applyEdit, type Edit } from "./history";
import {
  afterLast,
  asShown,
  clickSlide,
  FIRST,
  firstItem,
  insertSlides,
  lastItem,
  moveByOne,
  moveToGap,
  positions,
  removeSlides,
  resolveSelection,
  selectAll,
  selectFixed,
  selectOne,
  selectPartOf,
  step,
  type Selection,
} from "./selection";

const slide = (id: string): Slide => ({ id, type: "billboard", title: id, text: "", notes: "", picture: null, video: null, sound: null, background: null });
const slides = ["a", "b", "c", "d", "e"].map(slide);
const quiz: Quiz = { schemaVersion: 4, title: "", theme: null, slides } as unknown as Quiz;

const order = (edit: Edit | null) => (edit ? applyEdit(quiz, edit) : quiz).slides.map((s) => s.id).join("");
const plain = { ctrl: false, shift: false };
const ctrl = { ctrl: true, shift: false };
const shift = { ctrl: false, shift: true };

/** The ids of the selected slides that exist, where the list shows the fixed items. */
const selectedIds = (selection: Selection, among: Slide[]) => resolveSelection(selection, among, true).selected;

/** The selected ids, the one on the canvas marked with *. */
function shown(selection: Selection): string {
  return selectedIds(selection, slides)
    .map((id) => (selection.kind === "slides" && id === selection.id ? `${id}*` : id))
    .join(" ");
}

describe("clicking slides", () => {
  it("selects one slide, or adds and removes slides with Ctrl", () => {
    let selection = clickSlide(FIRST, slides, 1, plain);
    expect(shown(selection)).toBe("b*");
    selection = clickSlide(selection, slides, 3, ctrl);
    expect(shown(selection)).toBe("b d*");
    selection = clickSlide(selection, slides, 0, ctrl);
    expect(shown(selection)).toBe("a* b d");
    selection = clickSlide(selection, slides, 1, ctrl);
    expect(shown(selection)).toBe("a* d");
    // Taking out the slide on the canvas shows the last one selected before it.
    selection = clickSlide(selection, slides, 0, ctrl);
    expect(shown(selection)).toBe("d*");
    expect(selection.index).toBe(3);
    // The last selected slide stays.
    expect(shown(clickSlide(selection, slides, 3, ctrl))).toBe("d*");
    expect(shown(clickSlide(selection, slides, 4, plain))).toBe("e*");
  });

  it("selects a range from the last plain or Ctrl click with Shift", () => {
    let selection = clickSlide(FIRST, slides, 1, plain);
    selection = clickSlide(selection, slides, 3, shift);
    expect(shown(selection)).toBe("b c d*");
    // The range starts at the same slide again.
    expect(shown(clickSlide(selection, slides, 0, shift))).toBe("a* b");
    selection = clickSlide(selectOne(slides, 0), slides, 4, ctrl);
    expect(shown(clickSlide(selection, slides, 2, { ctrl: true, shift: true }))).toBe("a c* d e");
  });

  it("selects every slide, keeping the one on the canvas", () => {
    expect(shown(selectAll(selectOne(slides, 2), slides, 2))).toBe("a b c* d e");
  });

  it("forgets slides that are gone", () => {
    const selection: Selection = { ...selectOne(slides, 0), others: ["zz", "c"] };
    expect(selectedIds(selection, slides)).toEqual(["a", "c"]);
    expect(positions(slides, ["d", "a"])).toEqual([0, 3]);
  });
});

describe("changing several slides at once", () => {
  it("removes and inserts them as one change", () => {
    expect(order(removeSlides([3, 1]))).toBe("ace");
    expect(order(insertSlides([slide("x"), slide("y")], 2))).toBe("abxycde");
  });

  it("moves them together into a gap, in their order", () => {
    expect(order(moveToGap(slides, ["b", "d"], 0))).toBe("bdace");
    expect(order(moveToGap(slides, ["a", "c"], 5))).toBe("bdeac");
    expect(order(moveToGap(slides, ["a", "e"], 3))).toBe("bcaed");
    expect(moveToGap(slides, ["b", "c"], 1)).toBeNull();
    expect(moveToGap(slides, ["b", "c"], 3)).toBeNull();
  });

  it("moves them one place up or down each, unless one is at the end", () => {
    expect(order(moveByOne(slides, ["b", "d"], -1))).toBe("badce");
    expect(order(moveByOne(slides, ["b", "c"], 1))).toBe("adbce");
    expect(moveByOne(slides, ["a", "c"], -1)).toBeNull();
    expect(moveByOne(slides, ["e"], 1)).toBeNull();
  });

  it("selects a fixed item in place of every slide, and a click on a slide selects that slide alone", () => {
    let selection = clickSlide(FIRST, slides, 1, plain);
    selection = clickSlide(selection, slides, 3, ctrl);
    selection = selectFixed(selection, slides, "welcome");
    // No slide stays selected, so Delete, Cut, Copy, Duplicate and Move have nothing to act on.
    expect(selection).toEqual({ kind: "fixed", item: "welcome", index: 3 });
    expect(selectedIds(selection, slides)).toEqual([]);
    expect(moveByOne(slides, selectedIds(selection, slides), -1)).toBeNull();
    expect(clickSlide(selection, slides, 2, ctrl).kind).toBe("slides");
    expect(shown(clickSlide(selection, slides, 2, ctrl))).toBe("c*");
    expect(shown(clickSlide(selection, slides, 4, plain))).toBe("e*");
    expect(selectOne(slides, 0).kind).toBe("slides");
  });
});

describe("what is really selected", () => {
  const three = slides.slice(0, 3);

  it("selects the slide shown when the editor opens, so slide actions act on it", () => {
    const resolved = resolveSelection(FIRST, three, true);
    expect(resolved).toMatchObject({ fixed: null, index: 0, selected: ["a"] });
    expect(resolved.slide?.id).toBe("a");
    // Ctrl adds to the slide shown, not to nothing.
    expect(shown(clickSlide(FIRST, three, 2, ctrl))).toBe("a c*");
  });

  it("selects the slide at the kept place once the selected one is gone, with the others still there", () => {
    const gone: Selection = { ...selectOne(slides, 1), id: "zz", others: ["d", "yy"] };
    const resolved = resolveSelection(gone, slides, true);
    expect(resolved.index).toBe(1);
    expect(resolved.selected).toEqual(["b", "d"]);
    expect(resolveSelection({ ...selectOne(slides, 4), id: "zz" }, three, true)).toMatchObject({ index: 2, selected: ["c"] });
    expect(resolveSelection(FIRST, [], true)).toMatchObject({ index: -1, slide: null, selected: [] });
  });

  it("shows a fixed item where the list has them, else the slide at its place", () => {
    const welcome = selectFixed(selectOne(slides, 2), slides, "welcome");
    expect(resolveSelection(welcome, slides, true)).toEqual({ fixed: "welcome", index: -1, slide: null, selected: [], selectedSlides: [], element: "slide" });
    expect(resolveSelection(welcome, slides, false)).toMatchObject({ fixed: null, index: 2, selected: ["c"] });
  });

  it("keeps the place where the slide shown is now when a fixed item is selected", () => {
    // The slide shown (c) was moved up to the top since it was selected.
    const moved = ["c", "a", "b", "d", "e"].map(slide);
    const welcome = selectFixed(selectOne(slides, 2), moved, "welcome");
    expect(welcome.index).toBe(0);
    expect(resolveSelection(welcome, moved, false).slide?.id).toBe("c");
    expect(resolveSelection(step(welcome, moved, 1, false)!, moved, false).slide?.id).toBe("a");
    // The place of a fixed item stays as it was when the next one is selected.
    expect(selectFixed(welcome, moved, "registration").index).toBe(0);
    expect(selectFixed(selectOne([], 3), [], "welcome").index).toBe(3);
  });

  it("selects a part of the slide shown in place of a fixed item where the list has none", () => {
    const welcome = selectFixed(selectOne(slides, 2), slides, "welcome");
    expect(asShown(welcome, slides, true)).toBe(welcome);
    const table = asShown(welcome, slides, false);
    expect(table).toEqual(selectOne(slides, 2));
    expect(selectPartOf(table, slides, 2, "title")).toEqual(selectOne(slides, 2, "title"));
  });

  it("puts copies after the last selected slide, nowhere without one", () => {
    expect(afterLast(slides, ["d", "b"])).toBe(4);
    expect(afterLast(slides, [])).toBeNull();
  });

  it("keeps a fixed item selected when a part of the slide would be", () => {
    const welcome = selectFixed(FIRST, slides, "welcome");
    expect(selectPartOf(welcome, slides, -1, "slide")).toBe(welcome);
    const part: Selection = { ...selectOne(slides, 1, "title"), others: [] };
    expect(selectPartOf(part, slides, 1, "slide")).toEqual(selectOne(slides, 1));
  });
});

describe("going through the list with the keys", () => {
  const at = (selection: Selection | null) => {
    if (selection === null) return null;
    const resolved = resolveSelection(selection, slides, true);
    return resolved.fixed ?? resolved.slide?.id;
  };

  it("goes from the welcome screen through the registration to the slides and back", () => {
    let selection: Selection | null = selectFixed(FIRST, slides, "welcome");
    expect(step(selection, slides, -1, true)).toBeNull();
    selection = step(selection, slides, 1, true);
    expect(at(selection)).toBe("registration");
    selection = step(selection!, slides, 1, true);
    expect(at(selection)).toBe("a");
    expect(at(step(selection!, slides, -1, true))).toBe("registration");
    expect(step(selectOne(slides, 4), slides, 1, true)).toBeNull();
  });

  it("goes to the first and last item, nowhere when it is there", () => {
    expect(at(firstItem(selectOne(slides, 2), slides, true))).toBe("welcome");
    expect(firstItem(selectFixed(FIRST, slides, "welcome"), slides, true)).toBeNull();
    expect(at(lastItem(selectFixed(FIRST, slides, "welcome"), slides, true))).toBe("e");
    expect(lastItem(selectOne(slides, 4), slides, true)).toBeNull();
  });

  it("goes through the slides only where the list has no fixed items", () => {
    expect(step(selectOne(slides, 0), slides, -1, false)).toBeNull();
    expect(firstItem(selectOne(slides, 0), slides, false)).toBeNull();
    expect(at(firstItem(selectOne(slides, 3), slides, false))).toBe("a");
    expect(step(FIRST, [], 1, false)).toBeNull();
  });
});
