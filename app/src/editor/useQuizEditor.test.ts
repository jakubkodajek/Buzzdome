// @vitest-environment jsdom
// The editor hook against a stand-in for the backend's draft (`editor.rs`): the draft's quiz, the
// pointer's unsaved flag (what closing the app reads), and the quiz file.

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Quiz, QuizChange, Slide } from "../types";

const backend = vi.hoisted(() => {
  const state = {
    draftId: "draft-1",
    draftQuiz: null as unknown,
    pointerUnsaved: false,
    file: null as unknown,
    saveFails: false,
    finishSave: null as null | (() => void),
    /** Ends the file operation under way (open, new or close) with what it gives. */
    finish: null as null | ((value: unknown) => void),
    fail: null as null | ((error: unknown) => void),
    updates: 0,
  };
  /** A file operation that runs until the test ends it; `then` is what the backend does once it ends with a value. */
  const held = <T>(then: (value: T) => unknown) =>
    new Promise((resolve, reject) => {
      state.finish = (value) => resolve(then(value as T));
      state.fail = reject;
    });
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
    editorOpen: () =>
      held((picked: { id: string; quiz: unknown } | null) => {
        if (!picked) return null;
        state.draftId = picked.id;
        state.draftQuiz = picked.quiz;
        return draftOf(picked.id, picked.quiz, false);
      }),
    editorNew: (title: string) =>
      held(() => {
        state.draftId = "draft-new";
        state.draftQuiz = { schemaVersion: 1, title, slides: [] };
        return draftOf(state.draftId, state.draftQuiz, false);
      }),
    editorClose: () => held(() => undefined),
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
import { makeAsked } from "./ai-changes";
import { isUnsaved } from "./editor-state";
import { newSlide } from "./slides";
import { useQuizEditor, type QuizEditor } from "./useQuizEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => act(async () => new Promise((r) => setTimeout(r, 20)));
const title = (quiz: unknown) => (quiz as Quiz).title;
/** A billboard slide with `id` and a title. */
const billboard = (id: string, title: string): Slide => ({ ...(newSlide("billboard", id) as Extract<Slide, { type: "billboard" }>), title });

describe("useQuizEditor", () => {
  let root: Root;
  let editor: QuizEditor;
  const open = () => editor.state as Extract<QuizEditor["state"], { status: "open" }>;

  beforeEach(async () => {
    const start = { schemaVersion: 1, title: "A", slides: [billboard("a", "Round 1")] } as unknown as Quiz;
    Object.assign(backend.state, { draftId: "draft-1", draftQuiz: start, pointerUnsaved: false, file: start, saveFails: false, finishSave: null, finish: null, fail: null, updates: 0 });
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

  describe("an AI reply that arrives while a file operation replaces the quiz", () => {
    const changes: QuizChange[] = [{ type: "insertSlides", after: "a", slides: [billboard("ai-new-1", "Round 2")] }];
    const titles = () => open().history.present.slides.map((slide) => ("title" in slide ? slide.title : ""));
    const latest = () => ({ quiz: editor.state.status === "open" ? editor.state.history.present : null, draftId: editor.state.status === "open" ? editor.state.draftId : null });
    /** Starts `operation`, lets the reply for draft-1 arrive while it runs, then ends it with `end`; what the reply did. */
    const replyDuring = async (operation: () => Promise<unknown>, end: () => void, wanted = () => true) => {
      const asked = open().history.present;
      let running: Promise<unknown> = Promise.resolve();
      await act(async () => {
        running = operation();
      });
      await flush();
      expect(editor.status.busy).not.toBeNull();
      const updates = backend.state.updates;
      let replied: Promise<Awaited<ReturnType<typeof makeAsked>>> = Promise.resolve({ notMade: "closed" });
      await act(async () => {
        replied = makeAsked(editor, latest, "draft-1", asked, changes, wanted);
      });
      await flush();
      // Nothing is made, or reported, while the operation runs.
      expect(backend.state.updates).toBe(updates);
      await act(async () => end());
      await act(async () => void (await running));
      await flush();
      return { result: await replied, writes: backend.state.updates - updates };
    };

    it("is made once a File > Open is cancelled and the same quiz is still open", async () => {
      const { result, writes } = await replyDuring(() => editor.openQuiz(), () => backend.state.finish!(null));
      expect(result).toMatchObject({ made: 1, skipped: 0 });
      expect(titles()).toEqual(["Round 1", "Round 2"]);
      expect(writes).toBe(1);
      expect(backend.state.pointerUnsaved).toBe(true);
    });

    it("is made once a File > New fails and the same quiz is still open", async () => {
      const { result, writes } = await replyDuring(() => editor.newQuiz("Nový"), () => backend.state.fail!({ code: "noDraft" }));
      expect(result).toMatchObject({ made: 1 });
      expect(titles()).toEqual(["Round 1", "Round 2"]);
      expect(writes).toBe(1);
    });

    it("is reported as not made once File > Open opened another quiz", async () => {
      const other = { schemaVersion: 1, title: "B", slides: [billboard("o", "Other")] };
      const { result, writes } = await replyDuring(() => editor.openQuiz(), () => backend.state.finish!({ id: "draft-2", quiz: other }));
      expect(result).toEqual({ notMade: "otherQuiz" });
      expect(open().draftId).toBe("draft-2");
      expect(titles()).toEqual(["Other"]);
      expect(writes).toBe(0);
    });

    it("is reported as not made once File > New made another quiz", async () => {
      const { result, writes } = await replyDuring(() => editor.newQuiz("Nový"), () => backend.state.finish!(null));
      expect(result).toEqual({ notMade: "otherQuiz" });
      expect(open().draftId).toBe("draft-new");
      expect(writes).toBe(0);
    });

    it("is reported as not made once File > Close closed the quiz", async () => {
      const { result, writes } = await replyDuring(() => editor.closeQuiz(), () => backend.state.finish!(null));
      expect(result).toEqual({ notMade: "closed" });
      expect(editor.state.status).not.toBe("open");
      expect(writes).toBe(0);
    });

    it("is not made when the quizmaster stopped it while File > Open ran", async () => {
      let stopped = false;
      const { result, writes } = await replyDuring(
        () => editor.openQuiz(),
        () => {
          stopped = true;
          backend.state.finish!(null);
        },
        () => !stopped,
      );
      expect(result).toEqual({ notMade: "cancelled" });
      expect(titles()).toEqual(["Round 1"]);
      expect(writes).toBe(0);
    });

    it("is reported as not made once the quizmaster left Studio, so the panel never claims it", async () => {
      const asked = open().history.present;
      const updates = backend.state.updates;
      await act(async () => root.unmount());
      // The Studio that asked is gone; what it last saw still names the same draft.
      const result = await makeAsked(editor, latest, "draft-1", asked, changes);
      await flush();
      expect(result).toEqual({ notMade: "closed" });
      expect(backend.state.updates).toBe(updates);
    });

    it("is made at once when no file operation runs", async () => {
      const result = await act(async () => makeAsked(editor, latest, "draft-1", open().history.present, changes));
      await flush();
      expect(result).toMatchObject({ made: 1 });
      expect(titles()).toEqual(["Round 1", "Round 2"]);
    });
  });
});
