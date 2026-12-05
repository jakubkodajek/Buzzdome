// @vitest-environment jsdom
// The editor hook against a stand-in for the backend's draft (`editor.rs`): the draft's quiz, the
// pointer's unsaved flag (what closing the app reads), and the quiz file.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Quiz } from "../types";

const backend = vi.hoisted(() => {
  const state = {
    draftId: "draft-1",
    draftQuiz: null as unknown,
    pointerUnsaved: false,
    file: null as unknown,
    saveFails: false,
    finishSave: null as null | (() => void),
    updates: 0,
  };
  const copy = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;
  const draftOf = (id: string, quiz: unknown, unsaved: boolean) => ({
    id,
    quiz,
    sourcePath: "C:\\Kvizy\\a.quiz",
    savesInPlace: true,
    unsaved,
    sourceChanged: false,
    mediaRoot: "/m/",
    problems: [],
    warnings: [],
    dropped: [],
  });
  const api = {
    editorLoad: async () => draftOf(state.draftId, state.draftQuiz, state.pointerUnsaved),
    editorUpdate: async (_draft: string, quiz: unknown, unsaved: boolean) => {
      state.updates++;
      state.draftQuiz = copy(quiz);
      state.pointerUnsaved = unsaved;
      return { problems: [], warnings: [] };
    },
    editorPending: async () => {
      state.pointerUnsaved = true;
    },
    // The file is written until the test says it is done.
    editorSave: (_draft: string, quiz: unknown) =>
      new Promise((resolve, reject) => {
        state.finishSave = () => {
          if (state.saveFails) {
            reject({ code: "file", action: "write", path: "C:\\Kvizy\\a.quiz", detail: "No space left on device" });
            return;
          }
          state.draftQuiz = copy(quiz);
          state.file = copy(quiz);
          state.pointerUnsaved = false;
          resolve({ path: "C:\\Kvizy\\a.quiz", savesInPlace: true });
        };
      }),
    recentFiles: async () => [],
    forgetRecentFile: async () => undefined,
    logProblem: async () => undefined,
  };
  return { state, api };
});
vi.mock("../api", () => ({ api: backend.api }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => undefined) }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ setTitle: async () => undefined }) }));

import { AppProvider } from "../app-context";
import { isUnsaved } from "./editor-state";
import { useQuizEditor, type QuizEditor } from "./useQuizEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => act(async () => new Promise((r) => setTimeout(r, 20)));
const title = (quiz: unknown) => (quiz as Quiz).title;

describe("useQuizEditor", () => {
  let root: Root;
  let editor: QuizEditor;
  const open = () => editor.state as Extract<QuizEditor["state"], { status: "open" }>;

  beforeEach(async () => {
    const start = { schemaVersion: 1, title: "A", slides: [] } as unknown as Quiz;
    Object.assign(backend.state, { draftId: "draft-1", draftQuiz: start, pointerUnsaved: false, file: start, saveFails: false, finishSave: null, updates: 0 });
    function Probe() {
      editor = useQuizEditor(() => undefined);
      return null;
    }
    const box = document.createElement("div");
    document.body.append(box);
    root = createRoot(box);
    await act(async () => root.render(createElement(AppProvider, { show: () => undefined, children: createElement(Probe) })));
    await flush();
    expect(editor.state.status).toBe("open");
  });
  afterEach(() => act(() => root.unmount()));

  /** Renames the quiz to B, starts saving it, runs `during` while the file is written, then lets the save end. */
  const saveB = async (during: () => Promise<void>) => {
    await act(async () => editor.edit({ type: "setTitle", title: "B" }));
    await flush();
    let saving: Promise<boolean> = Promise.resolve(false);
    await act(async () => {
      saving = editor.save();
    });
    await flush();
    await during();
    await act(async () => backend.state.finishSave!());
    await act(async () => void (await saving));
    await flush();
  };

  it("keeps an Undo pressed while Save runs unsaved, so closing the app asks", async () => {
    await saveB(async () => {
      await act(async () => editor.undo());
      await flush();
    });
    expect(title(backend.state.file)).toBe("B");
    expect(title(open().history.present)).toBe("A");
    expect(isUnsaved(open())).toBe(true);
    expect(title(backend.state.draftQuiz)).toBe("A");
    expect(backend.state.pointerUnsaved).toBe(true);
  });

  it("keeps an edit made while Save runs unsaved", async () => {
    await saveB(async () => {
      await act(async () => editor.edit({ type: "setTitle", title: "C" }));
      await flush();
    });
    expect(title(backend.state.file)).toBe("B");
    expect(title(backend.state.draftQuiz)).toBe("C");
    expect(backend.state.pointerUnsaved).toBe(true);
  });

  it("marks the draft saved after an Undo and a Redo back to the quiz being saved", async () => {
    await saveB(async () => {
      await act(async () => editor.undo());
      await flush();
      await act(async () => editor.redo());
      await flush();
    });
    expect(title(open().history.present)).toBe("B");
    expect(isUnsaved(open())).toBe(false);
    expect(title(backend.state.draftQuiz)).toBe("B");
    expect(backend.state.pointerUnsaved).toBe(false);
  });

  it("leaves the draft as the file after a failed save and an Undo meanwhile", async () => {
    backend.state.saveFails = true;
    await saveB(async () => {
      await act(async () => editor.undo());
      await flush();
    });
    // The file still holds A, as does the draft: nothing unsaved.
    expect(title(backend.state.file)).toBe("A");
    expect(title(open().history.present)).toBe("A");
    expect(isUnsaved(open())).toBe(false);
    expect(title(backend.state.draftQuiz)).toBe("A");
    expect(backend.state.pointerUnsaved).toBe(false);
  });
});
