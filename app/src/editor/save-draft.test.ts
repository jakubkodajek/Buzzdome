import { describe, expect, it, vi } from "vitest";
import type { ChangedChoice } from "../confirm";
import type { Quiz, SavedDraft } from "../types";
import { saveDraft, type SaveDraftDeps } from "./save-draft";

const QUIZ: Quiz = { schemaVersion: 1, title: "Final", theme: null, slides: [] };
const PICKER = { filter: "Quiz files", fileName: "Final" };
const SAVED: SavedDraft = { path: "/q/final.quiz", savesInPlace: true };
const SAVED_AS: SavedDraft = { path: "/q/final 2.quiz", savesInPlace: true };
const CHANGED = { code: "quizFileChanged", name: "final.quiz" };

/** A stand-in backend whose saves give `results` in turn (an object with a `code` is thrown), and a question answered `choice`. */
function deps(results: unknown[], choice: ChangedChoice = "cancel") {
  const queue = [...results];
  const d = {
    editorSave: vi.fn<SaveDraftDeps["editorSave"]>(async () => {
      const result = queue.shift() ?? SAVED;
      if (typeof result === "object" && result !== null && "code" in result) throw result;
      return result as SavedDraft | null;
    }),
    confirmChanged: vi.fn<SaveDraftDeps["confirmChanged"]>(async () => choice),
  };
  return d;
}

describe("saveDraft", () => {
  it("saves once, not overwriting, when the file is as it was", async () => {
    const d = deps([SAVED]);
    await expect(saveDraft(d, "draft-1", QUIZ, false, PICKER)).resolves.toBe(SAVED);
    expect(d.editorSave.mock.calls).toEqual([["draft-1", QUIZ, false, false, PICKER]]);
    expect(d.confirmChanged).not.toHaveBeenCalled();
  });

  it("asks once about a changed file, and Overwrite writes over it", async () => {
    const d = deps([CHANGED, SAVED], "overwrite");
    await expect(saveDraft(d, "draft-1", QUIZ, false, PICKER)).resolves.toBe(SAVED);
    expect(d.confirmChanged.mock.calls).toEqual([["final.quiz"]]);
    expect(d.editorSave.mock.calls).toEqual([
      ["draft-1", QUIZ, false, false, PICKER],
      ["draft-1", QUIZ, false, true, PICKER],
    ]);
  });

  it("saves as another file when the quizmaster chooses Save as", async () => {
    const d = deps([CHANGED, SAVED_AS], "saveAs");
    await expect(saveDraft(d, "draft-1", QUIZ, false, PICKER)).resolves.toBe(SAVED_AS);
    expect(d.confirmChanged).toHaveBeenCalledTimes(1);
    expect(d.editorSave.mock.calls[1]).toEqual(["draft-1", QUIZ, true, false, PICKER]);
  });

  it("saves nothing more on Cancel, as a cancelled file picker", async () => {
    const d = deps([CHANGED], "cancel");
    await expect(saveDraft(d, "draft-1", QUIZ, false, PICKER)).resolves.toBeNull();
    expect(d.editorSave).toHaveBeenCalledTimes(1);
  });

  it("throws any other failure as it is, without asking", async () => {
    const full = { code: "file", action: "write", path: "/q/final.quiz", detail: "No space left on device" };
    const d = deps([full], "overwrite");
    await expect(saveDraft(d, "draft-1", QUIZ, false, PICKER)).rejects.toBe(full);
    expect(d.confirmChanged).not.toHaveBeenCalled();
    expect(d.editorSave).toHaveBeenCalledTimes(1);
  });

  it("does not ask in a loop when the retry is refused too", async () => {
    const again = { code: "quizFileChanged", name: "final 2.quiz" };
    const d = deps([CHANGED, again], "saveAs");
    await expect(saveDraft(d, "draft-1", QUIZ, false, PICKER)).rejects.toBe(again);
    expect(d.confirmChanged).toHaveBeenCalledTimes(1);
    expect(d.editorSave).toHaveBeenCalledTimes(2);
  });
});
