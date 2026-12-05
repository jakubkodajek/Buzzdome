// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "../app-context";
import type { TonedNotice } from "../notice";
import type { Quiz } from "../types";
import type { OpenQuiz } from "./editor-state";
import type { Edit } from "./history";
import { newSlide, setSound } from "./slides";
import { useSoundTools, type SoundTools } from "./useSoundTools";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), message: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (path: string) => `asset://${path}`, invoke: vi.fn() }));
vi.mock("./normalize", async (original) => ({
  ...(await original<typeof import("./normalize")>()),
  measureSound: () => Promise.resolve({}),
  normalizedGain: () => ({ gainDb: -3, status: "changed", message: "normalizeDone" }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let notices: TonedNotice[];
const show = (notice: TonedNotice) => notices.push(notice);
beforeEach(() => {
  notices = [];
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const slide = setSound(newSlide("question", "s1"), "media/a.mp3");
const open = { draftId: "d", history: { past: [], present: { slides: [slide] } as unknown as Quiz, future: [] }, mediaRoot: "/media" } as unknown as OpenQuiz;

describe("normalizing one sound", () => {
  let tools: SoundTools;
  const normalizeWith = async (taken: boolean) => {
    const edits: Edit[] = [];
    function Harness() {
      tools = useSoundTools(open, (edit) => {
        edits.push(edit);
        return taken;
      });
      return null;
    }
    act(() => root.render(createElement(AppProvider, { show, children: createElement(Harness) })));
    await act(async () => tools.normalize("s1"));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    return edits;
  };

  it("says it is done once the editor took the new gain", async () => {
    expect(await normalizeWith(true)).toHaveLength(1);
    expect(notices.map((n) => n.tone)).toEqual(["info"]);
  });

  it("does not say it is done when the editor no longer takes edits (Studio left, or another quiz opening)", async () => {
    expect(await normalizeWith(false)).toHaveLength(1);
    expect(notices.map((n) => n.tone)).toEqual(["warn"]);
  });
});
