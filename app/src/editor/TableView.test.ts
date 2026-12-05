// @vitest-environment jsdom
// The table view draws again only the row whose slide changed, so typing stays quick in a big quiz.

import { act, createElement, useReducer, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "../app-context";
import { NO_CONTEXT } from "../quiz";
import type { Quiz, Slide } from "../types";
import { historyReducer, startHistory, type History } from "./history";
import { clickSlide, FIRST, resolveSelection, type Selection } from "./selection";
import { newSlide } from "./slides";
import { TableView } from "./TableView";

/** How often each slide's property rows were built, by slide id: once per drawing of its row. */
const built = vi.hoisted(() => new Map<string, number>());
vi.mock("./properties", async (original) => {
  const actual = await original<typeof import("./properties")>();
  return {
    ...actual,
    slideProperties: (...args: Parameters<typeof actual.slideProperties>) => {
      const id = args[1].slide.id;
      built.set(id, (built.get(id) ?? 0) + 1);
      return actual.slideProperties(...args);
    },
  };
});
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => undefined) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const quiz: Quiz = { schemaVersion: 1, title: "Quiz", theme: null, slides: ["a", "b", "c"].map((id) => newSlide("question", id)) };

describe("TableView", () => {
  let root: Root;
  let history: History;
  let selection: Selection;

  beforeEach(async () => {
    built.clear();
    function Editor() {
      const [state, send] = useReducer(historyReducer, quiz, startHistory);
      const [selected, select] = useState<Selection>(FIRST);
      history = state;
      selection = selected;
      const { index, selected: ids } = resolveSelection(selected, state.present.slides, false);
      // A new function on every render, as the editor's is.
      const editingFor = (slide: Slide) => ({
        slide,
        context: NO_CONTEXT,
        categories: [],
        update: (change: (s: Slide) => Slide, field?: string) => send({ type: "edit", edit: { type: "updateSlide", id: slide.id, update: change }, merge: field, at: 0 }),
        chooseMedia: () => undefined,
        trimSound: () => undefined,
        trimVideo: () => undefined,
        normalizeSound: () => undefined,
      });
      return createElement(TableView, {
        quiz: state.present,
        current: index,
        selected: new Set(ids),
        onSelect: (i, keys) => select((now) => clickSlide(now, state.present.slides, i, keys)),
        onOpen: () => undefined,
        editingFor,
      });
    }
    const box = document.createElement("div");
    document.body.append(box);
    root = createRoot(box);
    await act(async () => root.render(createElement(AppProvider, { show: () => undefined, children: createElement(Editor) })));
  });
  afterEach(() => act(() => root.unmount()));

  const type = (row: number, text: string) =>
    act(async () => {
      const input = document.querySelectorAll<HTMLInputElement>('.slide-table tbody tr input[aria-label="Obsah"]')[row];
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

  it("draws again only the row typed into, through the latest editing", async () => {
    const before = new Map(built);
    await type(1, "Kolik?");
    expect(history.present.slides.map((slide) => (slide.type === "question" ? slide.text : ""))).toEqual(["", "Kolik?", ""]);
    expect(built.get("b")).toBeGreaterThan(before.get("b")!);
    expect(built.get("a")).toBe(before.get("a"));
    expect(built.get("c")).toBe(before.get("c"));
    // The row typed into again changes the slide as it is now.
    await type(1, "Kolik je?");
    expect(history.present.slides[1]).toMatchObject({ text: "Kolik je?" });
    expect(built.get("a")).toBe(before.get("a"));
  });

  const rows = () => [...document.querySelectorAll<HTMLTableRowElement>(".slide-table tbody tr")];
  /** Clicks into the content cell of `row`, as a mouse does: the button goes down, focus comes in, the click. */
  const clickInto = (row: number, keys: { ctrlKey?: boolean; shiftKey?: boolean } = {}) =>
    act(async () => {
      const input = rows()[row].querySelector<HTMLInputElement>('input[aria-label="Obsah"]')!;
      input.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, ...keys }));
      input.focus();
      input.dispatchEvent(new MouseEvent("click", { bubbles: true, ...keys }));
    });
  const highlighted = () => rows().map((row) => row.className);

  it("highlights every selected row, the current one apart, as Ctrl and Shift clicks select them", async () => {
    await clickInto(0);
    await clickInto(2, { ctrlKey: true });
    expect(highlighted()).toEqual(["selected also", "", "selected"]);
    expect(resolveSelection(selection, history.present.slides, false).selected).toEqual(["a", "c"]);
    // Shift selects from the anchor, the slide clicked last with Ctrl, as in the slide list.
    await clickInto(1, { shiftKey: true });
    expect(resolveSelection(selection, history.present.slides, false).selected).toEqual(["b", "c"]);
    expect(highlighted()).toEqual(["", "selected", "selected also"]);
    // A plain click selects the row alone, as in the slide list.
    await clickInto(0);
    expect(highlighted()).toEqual(["selected", "", ""]);
  });

  it("selects a row alone when focus comes into it by Tab, and keeps the selection when it comes into a selected row", async () => {
    await clickInto(0);
    await clickInto(1, { ctrlKey: true });
    await act(async () => rows()[0].querySelector<HTMLInputElement>('input[aria-label="Obsah"]')!.focus());
    expect(highlighted()).toEqual(["selected also", "selected", ""]);
    await act(async () => rows()[2].querySelector<HTMLInputElement>('input[aria-label="Obsah"]')!.focus());
    expect(highlighted()).toEqual(["", "", "selected"]);
  });
});
