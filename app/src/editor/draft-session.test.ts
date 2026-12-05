import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorDraft, Quiz } from "../types";
import { BUSY, DraftSession, heldIn, type DraftApi } from "./draft-session";

const quiz = (title: string): Quiz => ({ schemaVersion: 1, title, theme: null, slides: [] });
const draft = (id: string, title = id): EditorDraft => ({ id, quiz: quiz(title), sourcePath: null, savesInPlace: false, unsaved: false, sourceChanged: false, mediaRoot: "/d/", problems: [], warnings: [], dropped: [] });
const FULL_DISK = { code: "file", action: "write", path: "/d/quiz.json", detail: "No space left on device" };

/** A promise with its resolver, to finish a backend call when a test says so. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const PICKER = { filter: "Quiz files" };
/** Recent files the backend lists. */
const [BIG, OTHER] = ["big", "other"];

/** A stand-in for the backend: one current draft (or none), and a record of every call. */
function fakeApi(start = "draft-1") {
  let current: string | null = start;
  const calls: string[] = [];
  const draftApi = {
    editorLoad: vi.fn(async () => (current === null ? null : draft(current))),
    editorNew: vi.fn(async () => draft((current = "draft-new"))),
    editorOpen: vi.fn(async (recent: string | null) => draft((current = `draft-${recent ?? "picked"}`))),
    editorClose: vi.fn(async () => {
      current = null;
    }),
    editorPending: vi.fn(async () => undefined),
    editorUpdate: vi.fn(async (id: string, written: Quiz) => {
      calls.push(`update ${id} ${written.title}`);
      if (current === null) throw { code: "noDraft" };
      if (id !== current) throw { code: "draftChanged" };
      return { problems: [], warnings: [] };
    }),
    editorSave: vi.fn(async (id: string, saved: Quiz, saveAs: boolean) => {
      calls.push(`save ${id} ${saved.title}${saveAs ? " as" : ""}`);
      if (id !== current) throw { code: "draftChanged" };
      return { path: "/q.quiz", savesInPlace: true };
    }),
    editorAddMedia: vi.fn(async () => "media/a.png"),
    editorImportSheet: vi.fn(),
    editorExportSheet: vi.fn(),
    editorTestRun: vi.fn(async () => undefined),
  } satisfies DraftApi;
  /** Makes `id` the current draft behind the editor's back. */
  const replaceBehind = (id: string) => (current = id);
  return { draftApi, calls, replaceBehind };
}

describe("DraftSession", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("starts no file operation while another runs, so Ctrl+S cannot save the old quiz into the one opening", async () => {
    const { draftApi, calls } = fakeApi();
    const session = new DraftSession(draftApi);
    const opening = deferred<EditorDraft>();
    draftApi.editorOpen.mockImplementationOnce(() => opening.promise);
    const open = session.exclusive("open", (api) => api.editorOpen(BIG, PICKER));
    expect(session.getStatus().busy).toBe("open");
    expect(await session.exclusive("save", (api) => api.editorSave("draft-1", quiz("Old"), false, false, PICKER))).toBe(BUSY);
    opening.resolve(draft("draft-big"));
    expect(await open).toEqual(draft("draft-big"));
    expect(session.getStatus().busy).toBe(null);
    expect(calls).toEqual([]);
  });

  it("writes before a file operation given after it, and the operation's failure is the caller's", async () => {
    const { draftApi, calls } = fakeApi();
    const session = new DraftSession(draftApi);
    session.write("draft-1", quiz("A"), true, () => undefined);
    session.write("draft-1", quiz("B"), true, () => undefined);
    await session.exclusive("save", (api) => api.editorSave("draft-1", quiz("B"), true, false, PICKER));
    // Writes still waiting collapse into the latest.
    expect(calls).toEqual(["update draft-1 B", "save draft-1 B as"]);
    await expect(session.exclusive("save", async () => Promise.reject(FULL_DISK))).rejects.toBe(FULL_DISK);
    expect(session.getStatus().busy).toBe(null);
  });

  it("tries a change that could not be written again until it is, and says so meanwhile", async () => {
    const { draftApi, calls } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    draftApi.editorUpdate.mockRejectedValueOnce(FULL_DISK).mockRejectedValueOnce(FULL_DISK);
    const checked = vi.fn();
    session.write("draft-1", quiz("A"), true, checked);
    await vi.advanceTimersByTimeAsync(0);
    expect(session.getStatus().notWritten).toBe(FULL_DISK);
    await vi.advanceTimersByTimeAsync(1000);
    expect(session.getStatus().notWritten).toBe(FULL_DISK);
    await vi.advanceTimersByTimeAsync(1000);
    expect(session.getStatus().notWritten).toBe(null);
    expect(checked).toHaveBeenCalledTimes(1);
    expect(draftApi.editorUpdate).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual(["update draft-1 A"]);
  });

  it("lets a later change take the place of one waiting to be tried again", async () => {
    const { draftApi, calls } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    draftApi.editorUpdate.mockRejectedValueOnce(FULL_DISK);
    session.write("draft-1", quiz("A"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    session.write("draft-1", quiz("B"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual(["update draft-1 B"]);
    expect(session.getStatus().notWritten).toBe(null);
  });

  it("writes a failing change that is then saved as saved, also when its retry came due during the save", async () => {
    for (const saveMs of [0, 1500]) {
      const { draftApi, calls } = fakeApi();
      const session = new DraftSession(draftApi, 1000);
      draftApi.editorUpdate.mockRejectedValueOnce(FULL_DISK);
      const a = quiz("A");
      session.write("draft-1", a, true, () => undefined);
      await vi.advanceTimersByTimeAsync(0);
      const save = session.exclusive("save", async (api) => {
        const saved = await api.editorSave("draft-1", a, false, false, PICKER);
        await vi.advanceTimersByTimeAsync(saveMs);
        session.saved("draft-1", a);
        return saved;
      });
      await save;
      await vi.advanceTimersByTimeAsync(5000);
      // The failed write is not in `calls`; the retry gives way to the write as saved.
      expect(calls).toEqual(["save draft-1 A", "update draft-1 A"]);
      expect(draftApi.editorUpdate).toHaveBeenCalledTimes(2);
      expect(draftApi.editorUpdate).toHaveBeenLastCalledWith("draft-1", a, false, expect.any(Number));
      expect(session.getStatus().notWritten).toBe(null);
    }
  });

  it("leaves a change made after the quiz that was saved unsaved", async () => {
    const { draftApi } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    draftApi.editorUpdate.mockRejectedValueOnce(FULL_DISK);
    const b = quiz("B");
    session.write("draft-1", b, true, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    await session.exclusive("save", async (api) => {
      await api.editorSave("draft-1", quiz("A"), false, false, PICKER);
      session.saved("draft-1", quiz("A"));
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(draftApi.editorUpdate).toHaveBeenLastCalledWith("draft-1", b, true, expect.any(Number));
  });

  it("writes a change waiting behind the save as unsaved when it differs from the quiz saved, though it was given as saved", async () => {
    const { draftApi } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    const [a, b] = [quiz("A"), quiz("B")];
    session.write("draft-1", b, true, () => undefined);
    await session.exclusive("save", async (api) => {
      await api.editorSave("draft-1", b, false, false, PICKER);
      // An Undo while the file was written: back to A, which was the saved quiz then.
      session.write("draft-1", a, false, () => undefined);
      session.saved("draft-1", b);
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(draftApi.editorUpdate).toHaveBeenLastCalledWith("draft-1", a, true, expect.any(Number));
    expect(draftApi.editorPending).toHaveBeenCalled();
  });

  it("writes a change waiting behind the save as saved when it is the quiz saved, though it was given as unsaved", async () => {
    const { draftApi } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    const b = quiz("B");
    session.write("draft-1", b, true, () => undefined);
    await session.exclusive("save", async (api) => {
      await api.editorSave("draft-1", b, false, false, PICKER);
      // An Undo and a Redo while the file was written: back to B, given as unsaved then.
      session.write("draft-1", b, true, () => undefined);
      session.saved("draft-1", b);
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(draftApi.editorUpdate).toHaveBeenLastCalledWith("draft-1", b, false, expect.any(Number));
  });

  it("writes the editor's quiz again after a save of another, as the save put the saved quiz in the draft", async () => {
    const { draftApi } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    const [a, b] = [quiz("A"), quiz("B")];
    session.write("draft-1", a, true, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    await session.exclusive("save", async (api) => {
      await api.editorSave("draft-1", b, false, false, PICKER);
      session.saved("draft-1", b);
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(draftApi.editorUpdate).toHaveBeenCalledTimes(2);
    expect(draftApi.editorUpdate).toHaveBeenLastCalledWith("draft-1", a, true, expect.any(Number));
  });

  it("lets go of a write for a draft another has replaced, and of the old draft's failing changes", async () => {
    const { draftApi, calls } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    draftApi.editorUpdate.mockRejectedValueOnce(FULL_DISK);
    session.write("draft-1", quiz("A"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(session.getStatus().notWritten).toBe(FULL_DISK);
    // Opening another quiz cancelled keeps the change trying.
    await session.exclusive("open", async () => false);
    expect(session.getStatus().notWritten).toBe(FULL_DISK);
    await session.exclusive("open", async (api) => {
      const opened = await api.editorOpen(OTHER, PICKER);
      session.replaced(opened?.id ?? null);
      return opened;
    });
    expect(session.getStatus().notWritten).toBe(null);
    // A write of the old quiz given late is refused and dropped, not tried again.
    session.write("draft-1", quiz("A2"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual(["update draft-1 A2"]);
    expect(session.getStatus().notWritten).toBe(null);
  });

  it("lets go of a late write once the draft is closed, rather than trying it again for ever", async () => {
    const { draftApi, calls } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    await session.load();
    await session.exclusive("close", async (api) => {
      await api.editorClose();
      session.replaced(null);
    });
    session.write("draft-1", quiz("Late"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual(["update draft-1 Late"]);
    expect(session.getStatus().notWritten).toBe(null);
  });

  it("counts a refusal for the open draft as a change not written, and keeps trying", async () => {
    const { draftApi, calls, replaceBehind } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    await session.load();
    replaceBehind("draft-2");
    session.write("draft-1", quiz("Shown"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(session.getStatus().notWritten).toEqual({ code: "draftChanged" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual(["update draft-1 Shown", "update draft-1 Shown"]);
  });

  it("tries the new draft's changes again once it replaced the old one, and loads it without the old one's", async () => {
    const { draftApi, calls } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    await session.load();
    draftApi.editorUpdate.mockRejectedValueOnce(FULL_DISK);
    session.write("draft-1", quiz("Old"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    await session.exclusive("open", async (api) => {
      const opened = await api.editorOpen(OTHER, PICKER);
      session.replaced(opened?.id ?? null);
    });
    expect((await session.load())?.quiz.title).toBe("draft-other");
    draftApi.editorUpdate.mockRejectedValueOnce(FULL_DISK);
    session.write("draft-other", quiz("New"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(session.getStatus().notWritten).toBe(FULL_DISK);
    await vi.advanceTimersByTimeAsync(1000);
    expect(session.getStatus().notWritten).toBe(null);
    expect(calls).toEqual(["update draft-other New"]);
  });

  it("runs a retry that comes due during an open after it, and lets it go once the open replaced the draft", async () => {
    const { draftApi, calls } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    await session.load();
    draftApi.editorUpdate.mockRejectedValueOnce(FULL_DISK);
    session.write("draft-1", quiz("A"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    const opening = deferred<EditorDraft>();
    draftApi.editorOpen.mockImplementationOnce(() => opening.promise);
    const open = session.exclusive("open", async (api) => {
      const opened = await api.editorOpen(BIG, PICKER);
      session.replaced(opened?.id ?? null);
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toEqual([]);
    opening.resolve(draft("draft-big"));
    await open;
    await vi.advanceTimersByTimeAsync(5000);
    // The retry was of the old draft, refused once it was replaced.
    expect(calls).toEqual(["update draft-1 A"]);
    expect(session.getStatus().notWritten).toBe(null);
  });

  it("tells the backend at once of an unsaved edit held back by a file operation, so closing asks", async () => {
    const { draftApi } = fakeApi();
    const session = new DraftSession(draftApi, 1000, 100);
    const saving = deferred<void>();
    const save = session.exclusive("save", () => saving.promise);
    session.write("draft-1", quiz("Typed"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(draftApi.editorPending).toHaveBeenCalledTimes(1);
    const [held, edit] = draftApi.editorPending.mock.calls[0] as unknown as [string, number];
    expect(held).toBe("draft-1");
    expect(draftApi.editorUpdate).not.toHaveBeenCalled();
    saving.resolve();
    await save;
    await vi.advanceTimersByTimeAsync(0);
    const written = draftApi.editorUpdate.mock.calls[0] as unknown as [string, Quiz, boolean, number];
    expect(written[3]).toBeGreaterThanOrEqual(edit);
  });

  it("does not tell the backend of an edit when nothing holds it back or it is the file's quiz", async () => {
    const { draftApi } = fakeApi();
    const session = new DraftSession(draftApi, 1000, 100);
    session.write("draft-1", quiz("A"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    const saving = deferred<void>();
    const save = session.exclusive("save", () => saving.promise);
    session.write("draft-1", quiz("Saved"), false, () => undefined);
    saving.resolve();
    await save;
    await vi.advanceTimersByTimeAsync(0);
    expect(draftApi.editorPending).not.toHaveBeenCalled();
    // Each write has a number of its own, counted up from the one given.
    expect(draftApi.editorUpdate.mock.calls.map((call) => (call as unknown as unknown[])[3])).toEqual([100, 101]);
  });

  it("keeps edits only while no other draft is taking the open one's place", async () => {
    const { draftApi } = fakeApi();
    const session = new DraftSession(draftApi);
    const seen: boolean[] = [];
    for (const operation of ["new", "open", "close", "save", "media", "import", "export", "testRun"] as const) {
      await session.exclusive(operation, async () => seen.push(session.editable()));
    }
    expect(seen).toEqual([false, false, false, true, true, true, true, true]);
    expect(session.editable()).toBe(true);
  });

  it("loads the draft with the change that could not be written yet", async () => {
    const { draftApi } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    draftApi.editorUpdate.mockRejectedValue(FULL_DISK);
    session.write("draft-1", quiz("Edited"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    const loaded = await session.load();
    expect(loaded?.quiz.title).toBe("Edited");
    expect(loaded?.unsaved).toBe(true);
    draftApi.editorUpdate.mockResolvedValue({ problems: [], warnings: [] });
    await vi.advanceTimersByTimeAsync(1000);
    expect((await session.load())?.quiz.title).toBe("draft-1");
  });

  it("peeks at the draft after the writes given before, without making it the open one", async () => {
    const { draftApi, calls } = fakeApi();
    const session = new DraftSession(draftApi);
    await session.load();
    session.write("draft-1", quiz("A"), true, () => undefined);
    const peeked = session.peek();
    draftApi.editorLoad.mockImplementation(async () => {
      calls.push("load");
      return draft("draft-2");
    });
    expect((await peeked)?.id).toBe("draft-2");
    expect(calls).toEqual(["update draft-1 A", "load"]);
    // Still the open one: its failed write is tried again, not let go as a replaced draft's.
    draftApi.editorUpdate.mockRejectedValueOnce({ code: "draftChanged" });
    session.write("draft-1", quiz("B"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(session.getStatus().notWritten).toEqual({ code: "draftChanged" });
  });

  it("tells its listeners when it gets busy and when writing fails", async () => {
    const { draftApi } = fakeApi();
    const session = new DraftSession(draftApi, 1000);
    const seen: unknown[] = [];
    const stop = session.subscribe(() => seen.push({ ...session.getStatus() }));
    await session.exclusive("testRun", async () => undefined);
    draftApi.editorUpdate.mockRejectedValueOnce(FULL_DISK);
    session.write("draft-1", quiz("A"), true, () => undefined);
    await vi.advanceTimersByTimeAsync(1000);
    stop();
    expect(seen).toEqual([
      { busy: "testRun", notWritten: null },
      { busy: null, notWritten: null },
      { busy: null, notWritten: FULL_DISK },
      { busy: null, notWritten: null },
    ]);
  });
});

describe("heldIn", () => {
  it("gives what was kept in the open draft, and nothing once another is open", () => {
    const copied = { draftId: "draft-1", value: "media/a.png" };
    expect(heldIn(copied, "draft-1")).toBe("media/a.png");
    expect(heldIn(copied, "draft-2")).toBe(null);
    expect(heldIn(copied, null)).toBe(null);
  });
});
