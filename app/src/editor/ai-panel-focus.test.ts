// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppProvider } from "../app-context";
import type { Quiz } from "../types";
import { keyBelongsTo } from "./actions";
import { AiPanel } from "./AiPanel";

vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: vi.fn(), message: vi.fn() }));
vi.mock("../api", () => ({
  api: {
    aiLocalModel: vi.fn(() =>
      Promise.resolve({
        chosen: { url: "http://localhost:11434", model: "model" },
        defaultUrl: "http://localhost:11434",
        maxPromptChars: 4000,
        maxAttachments: 8,
        maxImages: 4,
        videoFrames: 4,
        imageSidePx: 1024,
        maxImageBytes: 1_000_000,
        maxTextChars: 10_000,
      }),
    ),
    listenerModel: vi.fn(() => Promise.resolve(null)),
    // The model writes for as long as the test runs.
    editorChatLocalModel: vi.fn(() => new Promise(() => {})),
    editorAskLocalModelCancel: vi.fn(() => Promise.resolve()),
    editorTranscribeCancel: vi.fn(() => Promise.resolve()),
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

describe("the AI panel while the model writes", () => {
  it("keeps the focus in its message box, so Backspace and Enter never reach the selected slide", async () => {
    const panel = createElement(AiPanel, {
      draftId: "draft",
      language: "cs",
      quiz: {} as Quiz,
      selected: 0,
      onChange: vi.fn(),
      onChooseModel: vi.fn(),
      onClose: vi.fn(),
    });
    await act(async () => root.render(createElement(AppProvider, { show: () => undefined, children: panel })));
    const box = document.querySelector<HTMLTextAreaElement>(".ai-composer textarea")!;
    box.focus();
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      set.call(box, "Kdo napsal R.U.R.?");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => void box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    const now = document.querySelector<HTMLTextAreaElement>(".ai-composer textarea")!;
    expect(now.disabled).toBe(false);
    expect(now.readOnly).toBe(true);
    expect(document.activeElement).toBe(now);
    // Whatever else in the panel has the focus keeps Delete and Backspace too.
    expect(keyBelongsTo(document.querySelector(".ai-panel button"), "Backspace")).toBe(true);
  });
});
