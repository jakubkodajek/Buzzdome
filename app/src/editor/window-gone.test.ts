// @vitest-environment jsdom

import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "../app-context";
import type { TonedNotice } from "../notice";
import type { Quiz, Slide } from "../types";
import type { OpenQuiz } from "./editor-state";
import { newSlide, setSound } from "./slides";
import { useSoundTools, type SoundTools } from "./useSoundTools";
import { useClosedWhenGone } from "./window-gone";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), message: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (path: string) => `asset://${path}`, invoke: vi.fn() }));
vi.mock("./TrimDialog", () => ({ TrimDialog: () => createElement("div", { className: "trim-stub" }) }));
vi.mock("./VideoTrimDialog", () => ({ VideoTrimDialog: () => createElement("div", { className: "trim-stub" }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let notices: TonedNotice[];
const show = (notice: TonedNotice) => notices.push(notice);
beforeEach(() => {
  notices = [];
  const box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

function quizOf(slides: Slide[]): OpenQuiz {
  const quiz = { slides } as unknown as Quiz;
  return { draftId: "d", history: { past: [], present: quiz, future: [] }, mediaRoot: "/media" } as unknown as OpenQuiz;
}

describe("the trim window", () => {
  let tools: SoundTools;
  function Harness({ open }: { open: OpenQuiz }) {
    tools = useSoundTools(open, () => true);
    return createElement("div", null, tools.windows);
  }
  const draw = (open: OpenQuiz) => act(() => root.render(createElement(AppProvider, { show, children: createElement(Harness, { open }) })));

  it("closes and gives the keys back when its slide loses the sound it trims", () => {
    const slide = setSound(newSlide("question", "s1"), "media/a.mp3");
    draw(quizOf([slide]));
    act(() => tools.trim("s1", "sound"));
    expect(document.querySelector(".trim-stub")).not.toBeNull();
    expect(tools.windowOpen).toBe(true);
    draw(quizOf([setSound(slide, null)]));
    expect(document.querySelector(".trim-stub")).toBeNull();
    expect(tools.windowOpen).toBe(false);
    expect(notices.map((n) => n.tone)).toEqual(["warn"]);
    // The sound back (Undo) does not bring the window back unasked.
    draw(quizOf([slide]));
    expect(tools.windowOpen).toBe(false);
  });
});

describe("a slide's Edit dialog", () => {
  let shown = false;
  let open: (id: string) => void;
  function Harness({ slides, quizOpen }: { slides: string[]; quizOpen: boolean }) {
    const [dialog, setDialog] = useState<string | null>(null);
    open = setDialog;
    shown = useClosedWhenGone(dialog !== null, dialog !== null && slides.includes(dialog), quizOpen, () => setDialog(null), "editSlideGone");
    return null;
  }
  const draw = (slides: string[], quizOpen = true) => act(() => root.render(createElement(AppProvider, { show, children: createElement(Harness, { slides, quizOpen }) })));

  it("closes, says so once and gives the keys back when its slide is removed meanwhile, and stays closed after Undo", () => {
    draw(["a", "b"]);
    act(() => open("b"));
    expect(shown).toBe(true);
    draw(["a"]);
    expect(shown).toBe(false);
    draw(["a", "b"]);
    expect(shown).toBe(false);
    expect(notices.map((n) => n.tone)).toEqual(["warn"]);
  });

  it("closes with nothing to say when the quiz closes", () => {
    draw(["a"]);
    act(() => open("a"));
    draw([], false);
    expect(shown).toBe(false);
    expect(notices).toEqual([]);
  });
});
