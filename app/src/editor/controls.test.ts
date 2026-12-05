// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "../app-context";
import { Dialog, NumberBox, Popup } from "./controls";
import { useCurrentItem } from "./Thumbnails";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), message: vi.fn() }));
vi.mock("../api", () => ({ api: {} }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  // jsdom lays nothing out: every control counts as shown, and nothing resizes.
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  HTMLElement.prototype.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
});

let root: Root;
beforeEach(() => {
  const box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const button = (label: string, tabIndex?: number) => createElement("button", { type: "button", key: label, tabIndex }, label);
const named = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === label) as HTMLElement;
function tab(from: HTMLElement, shiftKey = false) {
  act(() => void from.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true })));
}

describe("Popup", () => {
  it("keeps Tab going round its own controls, past those taken off the Tab order", () => {
    const behind = document.createElement("button");
    document.body.append(behind);
    behind.focus();
    act(() => root.render(createElement(Popup, { x: 0, y: 0, onClose: () => undefined, className: "menu", role: "menu", children: [button("A"), button("B"), button("Off", -1)] })));
    named("B").focus();
    tab(named("B"));
    expect(document.activeElement).toBe(named("A"));
    tab(named("A"), true);
    expect(document.activeElement).toBe(named("B"));
  });
});

describe("Dialog", () => {
  const dialog = (onClose: () => void, staysOpen: boolean) =>
    createElement(AppProvider, { show: () => undefined, children: createElement(Dialog, { title: "Quiz", onClose, footer: null, staysOpen, children: button("OK") }) });

  it("closes on a click beside it, unless it stays open", () => {
    for (const staysOpen of [false, true]) {
      const onClose = vi.fn();
      act(() => root.render(dialog(onClose, staysOpen)));
      const backdrop = document.querySelector(".dialog-backdrop") as HTMLElement;
      act(() => void backdrop.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
      expect(onClose).toHaveBeenCalledTimes(staysOpen ? 0 : 1);
    }
  });
});

function List({ items, current }: { items: string[]; current: number }) {
  const item = useCurrentItem(current);
  return createElement(
    "ol",
    null,
    items.map((id, i) => createElement("li", { key: id, ...item(i) }, id)),
  );
}

describe("useCurrentItem", () => {
  it("gives the focus to the current item when the focused one is deleted", () => {
    act(() => root.render(createElement(List, { items: ["a", "b", "c"], current: 1 })));
    const b = document.querySelectorAll("li")[1];
    act(() => b.focus());
    act(() => root.render(createElement(List, { items: ["a", "c"], current: 1 })));
    expect(document.activeElement?.textContent).toBe("c");
  });

  it("leaves the focus where it is when the list does not have it", () => {
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    act(() => root.render(createElement(List, { items: ["a", "b"], current: 0 })));
    elsewhere.focus();
    act(() => root.render(createElement(List, { items: ["b"], current: 0 })));
    expect(document.activeElement).toBe(elsewhere);
  });
});

/** A list in two parts, as the slide list's fixed items above its slides: one Tab stop over both. */
function TwoPartList({ current }: { current: string | number }) {
  const item = useCurrentItem<string | number>(current);
  return createElement(
    "nav",
    { className: "thumbnails" },
    createElement("ol", null, ["welcome", "registration"].map((id) => createElement("li", { key: id, ...item(id) }, id))),
    createElement("ol", null, ["a", "b"].map((id, i) => createElement("li", { key: id, ...item(i) }, id))),
  );
}

describe("useCurrentItem over a list in parts", () => {
  it("takes the focus from a fixed item to the first slide as the current item moves there", () => {
    act(() => root.render(createElement(TwoPartList, { current: "registration" })));
    const registration = document.querySelectorAll("li")[1];
    act(() => registration.focus());
    expect([...document.querySelectorAll("li")].map((li) => li.tabIndex)).toEqual([-1, 0, -1, -1]);
    act(() => root.render(createElement(TwoPartList, { current: 0 })));
    expect(document.activeElement?.textContent).toBe("a");
    act(() => root.render(createElement(TwoPartList, { current: "welcome" })));
    expect(document.activeElement?.textContent).toBe("welcome");
  });
});

describe("NumberBox", () => {
  /** Draws a box of `value`, every number it gives going to `given`, and returns its text field. */
  function numberBox(value: number, given: number[], limits: { min?: number; max?: number; step?: number } = {}) {
    const box = createElement(NumberBox, { label: "Number", value, onChange: (n: number) => given.push(n), ...limits });
    act(() => root.render(createElement(AppProvider, { show: () => undefined, children: box })));
    return document.querySelector<HTMLInputElement>("input[type=number]")!;
  }
  /** Types `text` into `field` as the browser would, one change at a time. */
  function type(field: HTMLInputElement, text: string) {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    for (let i = 1; i <= text.length; i++) {
      act(() => {
        setValue.call(field, text.slice(0, i));
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
    }
  }
  const leave = (field: HTMLInputElement) => act(() => void field.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));

  it("never gives a fraction for whole steps: none while typing, the nearest whole number on leaving", () => {
    const given: number[] = [];
    const field = numberBox(20, given, { min: 0, max: 100 });
    type(field, "50.5");
    expect(given.every(Number.isInteger)).toBe(true);
    leave(field);
    expect(given[given.length - 1]).toBe(51);
  });

  it("rounds a negative fraction to the nearest whole number, not toward 0", () => {
    const given: number[] = [];
    const field = numberBox(0, given, { min: -10, max: 10 });
    type(field, "-2.7");
    leave(field);
    expect(given.every(Number.isInteger)).toBe(true);
    expect(given[given.length - 1]).toBe(-3);
  });

  it("brings a rounded number within its limits", () => {
    const given: number[] = [];
    const field = numberBox(5, given, { min: 0, max: 100, step: 5 });
    type(field, "100.7");
    leave(field);
    expect(given[given.length - 1]).toBe(100);
  });

  it("gives fractions for a fractional step, as typed", () => {
    const given: number[] = [];
    const field = numberBox(1, given, { min: 0, max: 10, step: 0.1 });
    type(field, "2.35");
    expect(given[given.length - 1]).toBe(2.35);
    leave(field);
    expect(given[given.length - 1]).toBe(2.35);
  });
});
