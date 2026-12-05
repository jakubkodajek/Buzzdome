// @vitest-environment jsdom

import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "./app-context";
import { newSlide } from "./editor/slides";
import { SlideMedia } from "./slide-media";
import type { GameView, Slide } from "./types";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), message: vi.fn() }));
vi.mock("./media", async (original) => ({
  ...(await original<typeof import("./media")>()),
  useMediaUrl: () => (reference: string | null) => (reference ? `asset://${reference}` : null),
}));
/** How many times the show's video was mounted: each mount runs its autoplay and intro pause from the start. */
let mounts = 0;
vi.mock("./slide-video", () => ({
  ShowVideo: () => {
    useEffect(() => void mounts++, []);
    return null;
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
beforeEach(() => {
  mounts = 0;
  const box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const slide = { ...newSlide("question", "q"), video: { file: "media/clip.webm", autoplay: true } } as Slide;

function draw(view: Partial<GameView>) {
  const live = { view: { slideIndex: 3, askings: 1, videoPlays: 0, ...view } as GameView, clock: null };
  act(() => root.render(createElement(AppProvider, { show: () => undefined, children: createElement(SlideMedia, { slide, className: "media", live }) })));
}

describe("the show's slide video", () => {
  it("starts over when the question is restarted", () => {
    draw({ askings: 1 });
    draw({ askings: 1, videoPlays: 1 });
    expect(mounts).toBe(1);
    draw({ askings: 2, videoPlays: 0 });
    expect(mounts).toBe(2);
  });
});
