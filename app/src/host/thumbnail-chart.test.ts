// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "../app-context";
import { newSlide } from "../editor/slides";
import { NO_CONTEXT } from "../quiz";
import type { Slide } from "../types";
import { SlideThumbnail } from "./SlideThumbnail";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), message: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (path: string) => `asset://${path}`, invoke: vi.fn(() => new Promise(() => {})) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom lays nothing out: the stage's size is never read.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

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

// An everyone-answers question, as a new one is.
const question = newSlide("question", "q") as Slide;

function draw(answerChart: boolean) {
  act(() =>
    root.render(
      createElement(AppProvider, {
        show: () => undefined,
        children: createElement(SlideThumbnail, { className: "thumbnail-stage", slide: question, index: 0, count: 1, context: NO_CONTEXT, answerChart }),
      }),
    ),
  );
}

describe("a slide drawn in Studio", () => {
  it("keeps the answers' room for the answer chart when the quiz shows it, as the projector does", () => {
    draw(true);
    expect(document.querySelector(".answers")?.classList.contains("chart-room")).toBe(true);
    draw(false);
    expect(document.querySelector(".answers")?.classList.contains("chart-room")).toBe(false);
  });
});
